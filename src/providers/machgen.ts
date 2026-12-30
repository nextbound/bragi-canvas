import { normalizePath, requestUrl, type App, type RequestUrlResponse } from 'obsidian'
import { MAGI_2_MAX_SEED, MAGI_2_RATIOS } from '../models/magi-2'
import { pollRequest, TaskPollingError, withTimeout, writeTaskResult } from '../task-errors'
import type { Magi2References } from './higgsfield'
import type { GenerateVideoResult, VideoGenerationContext, VideoProvider } from './types'

export const MACHGEN_API = 'https://api.machgen.ai'

function integer(value: unknown, fallback: number): number {
	if (value === undefined) return fallback
	return typeof value === 'number' || (typeof value === 'string' && /^-?\d+$/.test(value)) ? Number(value) : NaN
}

function https(value: unknown): value is string {
	if (typeof value !== 'string' || value.length > 8192 || !value.startsWith('https://')) return false
	try {
		const url = new URL(value)
		return Boolean(url.hostname && !url.username && !url.password && !url.hash)
	} catch { return false }
}

function references(value: unknown): string[] {
	if (value === undefined) return []
	if (!Array.isArray(value) || !value.every(https)) throw new Error('MachGen references must be HTTPS media URLs.')
	return value
}

export function validateMachGenInputs(prompt: string, params: Record<string, unknown>, refs: Magi2References) {
	const model = params.modelId
	if (model !== 'Magi-2' && model !== 'Magi-2.5') throw new Error('Choose a supported MachGen MAGI model.')
	const newer = model === 'Magi-2.5'
	const mode = params.genMode ?? 'text-to-video'
	const height = params.resolution === '540p' ? 540 : params.resolution === '720p' ? 720 : 1080
	if (params.resolution !== undefined && (typeof params.resolution !== 'string' || !['540p', '720p', '1080p'].includes(params.resolution)) || newer && height !== 1080) {
		throw new Error('Choose a supported MachGen resolution.')
	}
	const { images, videos, audios, pdfs } = refs
	const count = images.length + videos.length + audios.length
	if (pdfs.length) throw new Error('MachGen accepts only images, video, and audio references.')
	const frame = mode === 'first-frame' || mode === 'first-last-frame'
	if (mode === 'text-to-video' && count === 0) {
		// Text-only.
	} else if (frame && images.length === (mode === 'first-frame' ? 1 : 2) && !videos.length && !audios.length) {
		// Source frames in their upstream order.
	} else if (mode === 'reference-to-video' && count >= 1 && images.length <= (newer ? 50 : 10)
		&& videos.length <= (newer ? 10 : 5) && audios.length <= (newer ? 10 : 5)) {
		// Named references in their per-modality upstream order.
	} else throw new Error('MachGen reference count or generation mode is not supported.')
	if ((!frame || height !== 1080) && !prompt.trim() || Array.from(prompt).length > (newer ? 20000 : 15000)) {
		throw new Error('MachGen requires a valid prompt for this mode and resolution.')
	}
	const duration = integer(params.duration, 5)
	if (!Number.isInteger(duration) || (duration !== -1 && (duration < 4 || duration > 30)) || (height !== 1080 && duration === -1)) {
		throw new Error('MachGen duration must be 4–30 seconds, or Smart at 1080p.')
	}
	const ratio = params.aspect_ratio ?? '16:9'
	if (typeof ratio !== 'string' || ![...MAGI_2_RATIOS, 'adaptive'].includes(ratio)
		|| (height !== 1080 && ratio === 'adaptive' && images.length === 0)) throw new Error('Choose a supported aspect ratio; adaptive at 540p/720p needs an image.')
	const audio = params.generate_audio ?? true
	if (audio !== true && audio !== false && audio !== 'true' && audio !== 'false') throw new Error('Choose on or off for audio.')
	const seed = integer(params.seed, -1)
	if (!Number.isInteger(seed) || seed < -1 || seed > MAGI_2_MAX_SEED) throw new Error('Invalid MachGen seed.')
	return {
		model, task_type: mode === 'text-to-video' ? 'T2V' : frame ? 'I2V' : 'R2V', prompt,
		video_config: { height, aspect_ratio: ratio, duration_secs: duration, audio: audio === true || audio === 'true', ...(height < 1080 ? { fps: 25 } : {}) },
		...(seed !== -1 ? { seed } : {}),
	}
}

export function validateMachGenDurations(model: string, videos: number[], audios: number[]): void {
	for (const durations of [videos, audios]) {
		if (durations.some(value => !Number.isFinite(value) || value < 2 || value > 30)) throw new Error('MachGen reference clips must be 2–30 seconds each.')
		if (model === 'Magi-2' && durations.reduce((sum, value) => sum + value, 0) > 30) throw new Error('MAGI-2 allows at most 30 seconds of references per media type.')
	}
}

export function buildMachGenRequest(prompt: string, params: Record<string, unknown>) {
	const refs = {
		images: references(params.refImages), videos: references(params.refVideos),
		audios: references(params.refAudios), pdfs: references(params.refPdfs),
	}
	const base = validateMachGenInputs(prompt, params, refs)
	const subjectMaps: Record<string, Record<string, number[]>> = {}
	if (base.task_type === 'R2V') {
		for (const match of prompt.matchAll(/(^|[^\w@])@(Image|Video|Audio)(\d+)(?!\w)/gi)) {
			const kind = match[2].toLowerCase()
			const position = Number(match[3]) - 1
			const list = kind === 'image' ? refs.images : kind === 'video' ? refs.videos : refs.audios
			if (!Number.isSafeInteger(position) || position < 0 || position >= list.length) throw new Error('MachGen prompt refers to a missing reference.')
			const map = subjectMaps['subject_to_' + kind + '_ids'] ??= {}
			map[match[2] + match[3]] = [position]
		}
	}
	return {
		...base,
		...(refs.images.length ? { src_image_urls: refs.images } : {}),
		...(refs.videos.length ? { src_video_urls: refs.videos } : {}),
		...(refs.audios.length ? { src_audio_urls: refs.audios } : {}),
		...(base.task_type === 'I2V' ? { keyframe_indices: refs.images.length === 1 ? [0] : [0, -1] } : {}),
		...subjectMaps,
	}
}

function record(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function data(response: RequestUrlResponse): Record<string, unknown> {
	try { return record(response.json as unknown) } catch { return {} }
}

function validId(value: unknown): value is string {
	return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value)
}

function headers(key: string): Record<string, string> {
	return { Authorization: 'Bearer ' + key.trim() }
}

export class MachGenVideoProvider implements VideoProvider {
	name = 'MachGen'
	constructor(private key: string, private app: App, private outputDir: string) {}

	async generateVideo(prompt: string, params: Record<string, unknown> = {}, context?: VideoGenerationContext): Promise<GenerateVideoResult> {
		const body = buildMachGenRequest(prompt, params)
		if (context && (context.catalogModelId !== (body.model === 'Magi-2' ? 'magi-2' : 'magi-2.5') || context.providerId && context.providerId !== 'machgen')) {
			throw new Error('MachGen model selection does not match the request.')
		}
		let response: RequestUrlResponse
		try {
			response = await withTimeout(requestUrl({
				url: MACHGEN_API + '/api/v0/generate', method: 'POST',
				headers: { ...headers(this.key), 'Content-Type': 'application/json' },
				body: JSON.stringify(body), throw: false,
			}), 30000, new Error('MachGen submission timed out.'))
		} catch {
			throw new Error('MachGen submission could not be confirmed. Check provider task history before trying again.')
		}
		const info = data(response)
		if (response.status >= 200 && response.status < 300 && validId(info.task_id)) return { done: false, taskId: info.task_id }
		if ((response.status >= 200 && response.status < 300) || response.status === 408 || response.status >= 500) throw new Error('MachGen did not confirm a task ID. Check provider task history before trying again.')
		throw new Error('MachGen submission failed (HTTP ' + response.status + ').')
	}

	async checkStatus(id: string, onProgress?: (phase: 'downloading') => void): Promise<GenerateVideoResult> {
		if (!validId(id)) throw new TaskPollingError('Invalid MachGen task ID.', 'attention')
		const response = await pollRequest({ url: MACHGEN_API + '/api/v0/tasks/' + id, headers: headers(this.key) })
		if (response.status !== 200) throw new TaskPollingError('MachGen task check returned HTTP ' + response.status + '.', 'attention')
		const info = data(response)
		if (info.status === 'PENDING' || info.status === 'RUNNING') return { done: false, taskId: id }
		if (info.status === 'FAILED') throw new TaskPollingError('MachGen generation failed.', 'terminal')
		if (info.status !== 'COMPLETED' || !https(record(info.task_output).video)) throw new TaskPollingError('MachGen returned an unrecognized status or no video.', 'attention')
		// Use only the trusted canonical authenticated asset route, never an arbitrary output host.
		onProgress?.('downloading')
		const media = await pollRequest({ url: MACHGEN_API + '/api/v0/assets/' + id, headers: headers(this.key) }, 180000)
		const mime = Object.entries(media.headers || {}).find(([key]) => key.toLowerCase() === 'content-type')?.[1]
		if (media.status !== 200 || !media.arrayBuffer.byteLength || (mime && /^(text\/|application\/(?:json|xml))/i.test(mime))) throw new TaskPollingError('MachGen did not return a video asset.', 'attention')
		const directory = normalizePath(this.outputDir)
		const path = normalizePath(directory + '/machgen_magi_' + id + '.mp4')
		const adapter = this.app.vault.adapter
		try { if (!await adapter.exists(directory)) await adapter.mkdir(directory) }
		catch { throw new TaskPollingError('Could not create the MachGen output directory.', 'attention') }
		await writeTaskResult(adapter, path, media.arrayBuffer)
		return { done: true, filePath: path }
	}
}
