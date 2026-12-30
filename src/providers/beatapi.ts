import { usd } from '../estimated-cost'
import { normalizePath, requestUrl, type App } from 'obsidian'
import { recordValue } from '../runtime-values'
import { decodeBeatApiSubmission, type BeatApiSubmission } from '../beatapi-submission'
import { getSeedanceReferenceLimits } from '../seedance-capabilities'
import { pollRequest, TaskPollingError, withTimeout, writeTaskResult } from '../task-errors'
import { sniffImageMime } from './image-upload-prep'
import type { ImageProvider, VideoGenerationContext, VideoProvider } from './types'

export const BEATAPI_BASE_URL = 'https://api.beatapi.io'
type Params = Record<string, unknown>
type AcceptedTask = { done: false; taskId: string }
const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000

async function accountFingerprint(key: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
	return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}


function isHttps(value: unknown): value is string {
	if (typeof value !== 'string' || !value.startsWith('https://')) return false
	try {
		const url = new URL(value)
		return !!url.hostname && !url.username && !url.password && !url.hash
	} catch {
		return false
	}
}

function references(value: unknown = [], limit: number): string[] {
	if (!Array.isArray(value) || value.length > limit || !value.every(isHttps)) {
		throw new Error(`Expected at most ${limit} HTTPS references.`)
	}
	return value
}

function choice(value: unknown, options: string[], label: string): string {
	const selected = typeof value === 'boolean' ? String(value) : value ?? options[0]
	if (typeof selected !== 'string' || !options.includes(selected)) throw new Error(`BeatAPI ${label} must be one of ${options.join(', ')}.`)
	return selected
}

function seedanceRequest(params: Params): Params {
	const mode = params.genMode ?? 'text-to-video'
	const limits = getSeedanceReferenceLimits('seedance-2.6')
	const images = references(params.refImages, limits.images)
	const videos = references(params.refVideos, limits.videos)
	const audios = references(params.refAudios, limits.audios)
	const total = images.length + videos.length + audios.length
	const body: Params = {
		resolution: choice(params.resolution === '4k' ? '4K' : params.resolution, ['720p', '1080p', '4K'], 'resolution'),
		generate_audio: choice(params.generate_audio, ['true', 'false'], 'audio') === 'true',
		aspect_ratio: choice(params.ratio, ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], 'ratio'),
	}
	const duration = params.duration ?? '5'
	if (mode !== 'video-edit') {
		const seconds = typeof duration === 'string' ? Number(duration) : duration
		if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 4 || seconds > 30) throw new Error('Seedance requires 4 to 30 whole seconds.')
		body.duration = seconds
	}
	if (mode === 'text-to-video') {
		if (total) throw new Error('Text to video does not accept references.')
	} else if (mode === 'first-frame' || mode === 'first-last-frame') {
		const count = mode === 'first-frame' ? 1 : 2
		if (images.length !== count || total !== count) throw new Error(`Expected exactly ${count} frame images.`)
		body.images = images
		body.aspect_ratio = 'adaptive'
	} else if (mode === 'image-ref' || mode === 'video-ref' || mode === 'video-edit' || mode === 'video-extend') {
		if (!total) throw new Error('Seedance requires at least one reference.')
		if (images.length) body.reference_images = images
		if (videos.length) body.reference_videos = videos
		if (audios.length) body.reference_audios = audios
		if (mode === 'video-edit' || mode === 'video-extend') {
			if (!videos.length) throw new Error('Editing or extending requires a video.')
			body.task_type = mode === 'video-edit' ? 'edit' : 'extend'
			body.aspect_ratio = 'adaptive'
		} else body.task_type = 'reference'
	} else throw new Error('Unsupported Seedance mode.')
	return body
}

function validId(value: unknown): value is string {
	return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)
}

export class BeatApiProvider implements ImageProvider, VideoProvider {
	name = 'BeatAPI'

	constructor(private apiKey: string, private app: App, private outputDir: string) {}

	private async prepare(kind: 'images' | 'videos', prompt: string, params: Params): Promise<BeatApiSubmission> {
		if (!prompt.trim() || Array.from(prompt.trim()).length > 5000) throw new Error('Enter a prompt of 1 to 5000 characters.')
		return {
			kind, key: crypto.randomUUID(), body: JSON.stringify({ ...params, prompt: prompt.trim() }),
			createdAt: Date.now(), account: await accountFingerprint(this.apiKey),
		}
	}

	/** Only the same persisted request may recover an unconfirmed submission. */
	async submitBeatApi(submission: BeatApiSubmission): Promise<AcceptedTask> {
		const request = decodeBeatApiSubmission(submission)
		if (!request || request.account !== await accountFingerprint(this.apiKey)) {
			throw new TaskPollingError('Restore the original BeatAPI connection before resuming this submission.', 'attention')
		}
		const age = Date.now() - request.createdAt
		if (age < 0 || age >= IDEMPOTENCY_WINDOW_MS - 60000) {
			throw new TaskPollingError('The BeatAPI submission recovery window has expired. Check your provider task history before starting a new generation.', 'attention')
		}
		const uncertain = new TaskPollingError('BeatAPI submission could not be confirmed. Checking will retry the same request without creating a new task.', 'retryable')
		try {
			const response = await withTimeout(requestUrl({
				url: `${BEATAPI_BASE_URL}/v1/${request.kind}/tasks`, method: 'POST', throw: false,
				headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': request.key },
				body: request.body,
			}), 60000, uncertain)
			if (response.status === 408 || response.status === 409 || response.status === 429 || response.status >= 500) throw uncertain
			if (response.status >= 400 && response.status < 500) {
				throw new TaskPollingError(`BeatAPI rejected the request (HTTP ${response.status}).`, response.status === 400 || response.status === 422 ? 'terminal' : 'attention')
			}
			const taskId = recordValue(recordValue(response.json).data).id
			if (response.status < 200 || response.status >= 300 || !validId(taskId)) throw uncertain
			return { done: false, taskId }
		} catch (error) {
			throw error instanceof TaskPollingError ? error : uncertain
		}
	}

	async prepareImage(prompt: string, params: Params = {}) {
		if (params.modelId !== 'seedream-5.5') throw new Error('Unsupported BeatAPI image model.')
		const images = references(params.refImages, 10)
		return this.prepare('images', prompt, {
			model: params.modelId,
			aspect_ratio: choice(params.aspectRatio, ['1:1', '4:3', '3:4', '16:9', '9:16', '2:3', '3:2', '21:9', 'auto'], 'ratio'),
			resolution: choice(params.resolution, ['2K', '1.5K', '1K'], 'resolution'),
			...(images.length ? { images } : {}),
		})
	}

	async prepareVideo(prompt: string, params: Params = {}, context?: VideoGenerationContext) {
		if (context?.catalogModelId !== 'seedance-2.6' || params.modelId !== 'seedance-2.6') throw new Error('Unsupported BeatAPI video model.')
		return this.prepare('videos', prompt, { model: params.modelId, ...seedanceRequest(params) })
	}

	async generateImage(prompt: string, params: Params = {}) {
		return this.submitBeatApi(await this.prepareImage(prompt, params))
	}

	async generateVideo(prompt: string, params: Params = {}, context?: VideoGenerationContext) {
		return this.submitBeatApi(await this.prepareVideo(prompt, params, context))
	}

	async checkImageStatus(_model: string, taskId: string, onProgress?: (phase: 'downloading') => void) {
		return this.check(taskId, 'image', onProgress)
	}

	async checkStatus(taskId: string, onProgress?: (phase: 'downloading') => void) {
		return this.check(taskId, 'video', onProgress)
	}

	private async check(taskId: string, kind: 'image' | 'video', onProgress?: (phase: 'downloading') => void) {
		if (!validId(taskId)) throw new TaskPollingError('Invalid BeatAPI task ID.', 'attention')
		const response = await pollRequest({
			url: `${BEATAPI_BASE_URL}/v1/tasks/${taskId}`, method: 'GET',
			headers: { Authorization: `Bearer ${this.apiKey}` },
		})
		const data = recordValue(recordValue(response.json).data)
		switch (data.status) {
			case 'queued': case 'processing': case 'editing': case 'composing':
				return { done: false as const, taskId }
			case 'failed': case 'canceled': case 'cancelled':
				throw new TaskPollingError('BeatAPI task failed or was canceled.', 'terminal')
			case 'succeeded': break
			default: throw new TaskPollingError('Unknown BeatAPI task status.', 'attention')
		}
		const output = recordValue(data.output)
		const media = Array.isArray(output.media) ? output.media.map(recordValue) : []
		const url = media.find(item => item.type === kind && isHttps(item.url))?.url ?? output.url
		if (!isHttps(url)) throw new TaskPollingError('Missing BeatAPI result URL.', 'attention')

		onProgress?.('downloading')
		// Hosted media must never receive the provider key.
		const { arrayBuffer } = await pollRequest(url, 180000)
		const receivedAt = Date.now()
		const ext = kind === 'image' ? sniffImageMime(arrayBuffer)?.slice(6) : 'mp4'
		if (!ext || (kind === 'video' && new TextDecoder().decode(arrayBuffer.slice(4, 8)) !== 'ftyp')) throw new TaskPollingError('Invalid BeatAPI result.', 'attention')
		const directory = normalizePath(this.outputDir)
		const filePath = normalizePath(`${directory}/beatapi_${kind}_${taskId}.${ext}`)
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(directory)) await adapter.mkdir(directory)
		await writeTaskResult(adapter, filePath, arrayBuffer)
		const estimatedCost = usd(recordValue(data.usage).credits_settled)
		return { done: true as const, filePath, receivedAt, ...(estimatedCost ? { estimatedCost } : {}) }
	}
}
