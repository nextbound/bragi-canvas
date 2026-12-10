import { createHash } from 'node:crypto'
import { normalizePath, requestUrl, type App, type RequestUrlParam, type RequestUrlResponse } from 'obsidian'
import { getWandVegaModel, wandVegaMediaIssue } from '../models/wand-vega'
import type { ModelConfig } from '../models/types'
import { recordValue } from '../runtime-values'
import { classifyTaskError, pollRequest, TaskPollingError, withTimeout, writeTaskResult } from '../task-errors'
import type { GenerateVideoResult, VideoGenerationContext, VideoProvider } from './types'

const TOKENHUB_ORIGIN = 'https://tokenhub-intl.tencentcloudmaas.com'
const TASKS_URL = `${TOKENHUB_ORIGIN}/v1/wand/vega-videos/tasks`
const INPUT_KEYS = new Set(['modelId', 'genMode', 'resolution', 'ratio', 'duration', 'refImages', 'refVideos', 'refAudios', 'refPdfs'])

type WandContent =
	| { type: 'text'; text: string }
	| { type: 'image_url'; image_url: { url: string }; role: 'first_frame' | 'last_frame' | 'reference_image' }
	| { type: 'video_url'; video_url: { url: string }; role: 'reference_video' }
	| { type: 'audio_url'; audio_url: { url: string }; role: 'reference_audio' }

function publicHttpsUrl(value: unknown): string | undefined {
	if (typeof value !== 'string' || !value.startsWith('https://') || /[\s\\]/.test(value)) return
	try {
		const url = new URL(value)
		const host = url.hostname.replace(/\.$/, '')
		// Media comes from HTTPS DNS hosts. Disallow IP literals and local/special-use names.
		if (url.username || url.password || url.port || url.hash
			|| !/\.[a-z][a-z\d-]*$/i.test(host)
			|| /(?:^|\.)(?:localhost|local|internal|lan|home|onion|test|invalid|example)$/i.test(host)
			|| /(?:^|\.)home\.arpa$/i.test(host)) return
		return url.href
	} catch {
		return undefined
	}
}

function referenceInputs(params: Record<string, unknown>, key: string): string[] {
	const value = params[key]
	if (value === undefined) return []
	if (!Array.isArray(value) || !value.every((item: unknown): item is string => typeof item === 'string' && !!item.trim())) {
		throw new Error('Wand Vega reference inputs must be lists of nonempty strings.')
	}
	return value
}

function selectedOption(model: ModelConfig, key: string, input: unknown): string {
	const param = model.params.find(item => item.id === key)
	const value = input === undefined ? param?.default : input
	const option = param?.options?.find(entry => entry.value === (key === 'duration' && typeof value === 'number' ? String(value) : value))
	if (!option) throw new Error(`Unsupported Wand Vega ${key}. Choose a value offered by the selected model.`)
	return option.value
}

/** Validate connected paths before Relay uploads and validate again using the returned URLs. */
export function validateWandVegaRequest(catalogModelId: string, prompt: string, params: Record<string, unknown>) {
	const model = getWandVegaModel(catalogModelId)
	const modelId = model?.supportedProviders.tokenhub?.apiModelId
	if (!model || !modelId || params.modelId !== modelId) throw new Error('Unknown or mismatched TokenHub model.')
	if (Object.keys(params).some(key => !INPUT_KEYS.has(key))) throw new Error('An unsupported Wand Vega parameter was supplied.')
	const requestedMode = params.genMode ?? 'text-to-video'
	const mode = model.modes.find(candidate => candidate === requestedMode)
	if (!mode) throw new Error('Wand Vega does not support the selected mode.')

	const images = referenceInputs(params, 'refImages')
	const videos = referenceInputs(params, 'refVideos')
	const audios = referenceInputs(params, 'refAudios')
	const pdfs = referenceInputs(params, 'refPdfs')
	const issue = wandVegaMediaIssue(model.id, mode, {
		images: images.length, videos: videos.length, audios: audios.length, unsupported: pdfs.length,
	})
	if (issue) throw new Error(issue)
	const text = prompt.trim()
	if (mode === 'text-to-video' && !text) throw new Error('Wand Vega text-to-video requires a prompt.')
	return {
		mode, text, images, videos, audios, modelId,
		resolution: selectedOption(model, 'resolution', params.resolution),
		ratio: selectedOption(model, 'ratio', params.ratio),
		duration: Number(selectedOption(model, 'duration', params.duration)),
	}
}

function referenceUrl(input: string): string {
	const url = publicHttpsUrl(input)
	if (!url) throw new Error('Wand Vega references require public HTTPS media URLs.')
	return url
}

export function buildWandVegaRequest(catalogModelId: string, prompt: string, params: Record<string, unknown>) {
	const { mode, text, images, videos, audios, modelId, resolution, ratio, duration } = validateWandVegaRequest(catalogModelId, prompt, params)
	const content: WandContent[] = []
	if (text) content.push({ type: 'text', text })
	images.forEach((image, index) => content.push({
		type: 'image_url',
		image_url: { url: referenceUrl(image) },
		role: mode === 'reference-to-video' ? 'reference_image' : index === 0 ? 'first_frame' : 'last_frame',
	}))
	for (const video of videos) content.push({ type: 'video_url', video_url: { url: referenceUrl(video) }, role: 'reference_video' })
	for (const audio of audios) content.push({ type: 'audio_url', audio_url: { url: referenceUrl(audio) }, role: 'reference_audio' })
	return { model: modelId, content, resolution, ratio, duration }
}

function responseData(response: RequestUrlResponse): Record<string, unknown> {
	try { return recordValue(response.json) }
	catch { return {} }
}

function taskIdSegment(value: unknown): string | undefined {
	if (typeof value !== 'string' || !value || value.length > 256 || value.trim() !== value
		|| value === '.' || value === '..' || /\p{C}/u.test(value)) return
	try { return encodeURIComponent(value) }
	catch { return undefined }
}

function safeErrorDetail(value: unknown, apiKey: string): string {
	if (typeof value !== 'string') return ''
	const redacted = apiKey ? value.split(apiKey).join('[redacted]') : value
	return redacted
		.replace(/https?:\/\/[^\s"'<>]+/gi, '[URL]')
		.replace(/\bBearer\s+[^\s,;"']+/gi, 'Bearer [redacted]')
		.replace(/\b(api[-_ ]?key|token|secret|authorization)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[redacted]')
		.replace(/[\p{C}<>]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim().slice(0, 200)
}

function isMp4(bytes: ArrayBuffer): boolean {
	if (bytes.byteLength < 24) return false
	const header = new DataView(bytes)
	const boxSize = header.getUint32(0)
	return header.getUint32(4) === 0x66747970 && boxSize >= 16 && boxSize <= bytes.byteLength - 8
}

async function checkRequest(options: RequestUrlParam, problem: string, timeoutMs?: number): Promise<RequestUrlResponse> {
	try {
		return await pollRequest({ ...options, throw: false }, timeoutMs)
	} catch (error) {
		const { kind, retryAfterMs } = classifyTaskError(error)
		throw new TaskPollingError(problem, kind, retryAfterMs)
	}
}

export class TokenHubVideoProvider implements VideoProvider {
	name = 'TokenHub'

	constructor(private apiKey: string, private app: App, private outputDir: string) {}

	async generateVideo(prompt: string, params: Record<string, unknown> = {}, context: VideoGenerationContext): Promise<GenerateVideoResult> {
		if (!this.apiKey) throw new Error('Configure a TokenHub API key before generating.')
		const body = buildWandVegaRequest(context.catalogModelId, prompt, params)
		const ambiguous = 'TokenHub submission could not be confirmed. Check TokenHub before submitting again.'
		let response: RequestUrlResponse
		try {
			response = await withTimeout(requestUrl({
				url: TASKS_URL,
				method: 'POST',
				headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
				throw: false,
			}), 90000, new Error(ambiguous))
		} catch {
			throw new Error(ambiguous)
		}
		if (response.status === 401 || response.status === 403) throw new Error('TokenHub rejected the API key or model access.')
		if (response.status === 400 || response.status === 422) throw new Error(`TokenHub rejected the video request (HTTP ${response.status}).`)
		if (response.status !== 201) throw new Error(ambiguous)
		const id = responseData(response).id
		if (typeof id !== 'string' || !taskIdSegment(id)) throw new Error(ambiguous)
		// A valid submission ID is enough to recover the task through status checks.
		return { done: false, taskId: id }
	}

	async checkStatus(taskId: string, onProgress?: (phase: 'downloading') => void): Promise<GenerateVideoResult> {
		if (!this.apiKey) throw new TaskPollingError('Restore the TokenHub API key to check this task.', 'attention')
		const segment = taskIdSegment(taskId)
		if (!segment) throw new TaskPollingError('Invalid TokenHub task ID.', 'attention')
		const response = await checkRequest({
			url: `${TASKS_URL}/${segment}`,
			method: 'GET',
			headers: { Authorization: `Bearer ${this.apiKey}` },
		}, 'Could not check the TokenHub task.')
		if (response.status === 401 || response.status === 403) {
			throw new TaskPollingError('TokenHub rejected the API key or task access.', 'attention')
		}
		if (response.status !== 200) throw new TaskPollingError(`TokenHub task check returned HTTP ${response.status}.`, 'attention')

		const data = responseData(response)
		if (data.id !== undefined && data.id !== taskId) throw new TaskPollingError('TokenHub returned a different task ID.', 'attention')
		if (data.status === 'queued' || data.status === 'running') return { done: false, taskId }
		if (data.status === 'failed') {
			const failure = recordValue(data.error)
			const detail = [failure.code, failure.message].map(value => safeErrorDetail(value, this.apiKey)).filter(Boolean).join(' — ')
			throw new TaskPollingError(detail ? `TokenHub task failed — ${detail}` : 'TokenHub task failed.', 'terminal')
		}
		if (data.status !== 'succeeded') throw new TaskPollingError('TokenHub returned an unrecognized task state.', 'attention')
		const url = publicHttpsUrl(recordValue(data.content).video_url)
		if (!url) throw new TaskPollingError('TokenHub completed the task without a usable HTTPS video URL.', 'attention')

		onProgress?.('downloading')
		const download = await checkRequest({ url, method: 'GET' }, 'Could not download the TokenHub video.', 180000)
		if (download.status !== 200) throw new TaskPollingError(`TokenHub video download returned HTTP ${download.status}.`, 'attention')
		if (!isMp4(download.arrayBuffer)) throw new TaskPollingError('TokenHub returned an invalid or empty MP4 file.', 'attention')
		const directory = normalizePath(this.outputDir)
		const filename = `tokenhub_video_${createHash('sha256').update(taskId).digest('hex')}.mp4`
		const filePath = normalizePath(`${directory}/${filename}`)
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(directory)) await adapter.mkdir(directory)
		await writeTaskResult(adapter, filePath, download.arrayBuffer)
		return { done: true, filePath }
	}
}

export async function testTokenHubConnection(apiKey: string): Promise<{ ok: boolean; message: string }> {
	if (!apiKey.trim()) return { ok: false, message: 'Enter a TokenHub API key.' }
	try {
		const response = await requestUrl({
			url: `${TOKENHUB_ORIGIN}/v1/models`,
			method: 'GET',
			headers: { Authorization: `Bearer ${apiKey}` },
			throw: false,
		})
		if (response.status === 200 && Array.isArray(responseData(response).data)) {
			return { ok: true, message: 'Connected. The regional catalog does not confirm generation access.' }
		}
		if (response.status === 401 || response.status === 403) return { ok: false, message: 'TokenHub rejected the API key.' }
		return { ok: false, message: `Unexpected response from the TokenHub model catalog (HTTP ${response.status}).` }
	} catch {
		return { ok: false, message: 'Could not reach the TokenHub model catalog.' }
	}
}
