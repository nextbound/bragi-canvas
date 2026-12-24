import { normalizePath, requestUrl, type App, type RequestUrlResponse } from 'obsidian'
import { MAGI_2_DURATION, MAGI_2_MAX_SEED, MAGI_2_RATIOS } from '../models/magi-2'
import { pollRequest, TaskPollingError, withTimeout, writeTaskResult } from '../task-errors'
import type { Magi2References } from './higgsfield'
import type { GenerateVideoResult, VideoProvider } from './types'

export const SAND_AI_API = 'https://api.sand.ai'
export const SAND_AI_MODEL = 'magi-2'

export function validateSandAiInputs(prompt: string, mode: unknown, refs: Magi2References): void {
	if (!prompt.trim() || Array.from(prompt).length > 15000) throw new Error('Sand AI MAGI-2 needs a prompt of 1 to 15000 characters.')
	if (refs.videos.length || refs.audios.length || refs.pdfs.length) throw new Error('This Sand AI route accepts only image references.')
	if (mode === 'text-to-video' && refs.images.length === 0) return
	if (mode === 'reference-to-video' && refs.images.length >= 1 && refs.images.length <= 10) return
	throw new Error('Use text-to-video without images, or reference-to-video with one to ten images.')
}

function integer(value: unknown, fallback: number): number {
	if (value === undefined) return fallback
	if (typeof value === 'number' || (typeof value === 'string' && /^-?\d+$/.test(value))) return Number(value)
	return NaN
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
	if (!Array.isArray(value) || !value.every(https)) throw new Error('Sand AI references must be HTTPS media URLs.')
	return value
}

export function buildSandAiRequest(prompt: string, params: Record<string, unknown>) {
	const refs = {
		images: references(params.refImages), videos: references(params.refVideos),
		audios: references(params.refAudios), pdfs: references(params.refPdfs),
	}
	const mode: unknown = params.genMode ?? 'text-to-video'
	validateSandAiInputs(prompt, mode, refs)
	if (params.modelId !== undefined && params.modelId !== SAND_AI_MODEL) throw new Error('Unsupported Sand AI video model.')
	const duration = integer(params.duration, MAGI_2_DURATION.default)
	if (!Number.isInteger(duration) || duration < MAGI_2_DURATION.min || duration > MAGI_2_DURATION.max) {
		throw new Error('Sand AI MAGI-2 duration must be a whole number from 4 to 30 seconds.')
	}
	const aspectRatio = params.aspect_ratio ?? '16:9'
	if (typeof aspectRatio !== 'string' || !MAGI_2_RATIOS.includes(aspectRatio)) throw new Error('Choose a supported MAGI-2 aspect ratio.')
	if (params.resolution !== undefined && params.resolution !== '1080p') throw new Error('Sand AI MAGI-2 requires 1080p.')
	const audio = params.generate_audio ?? true
	if (audio !== true && audio !== false && audio !== 'true' && audio !== 'false') throw new Error('Choose on or off for audio.')
	const seed = integer(params.seed, -1)
	if (!Number.isInteger(seed) || seed < -1 || seed > MAGI_2_MAX_SEED) throw new Error('Invalid Sand AI MAGI-2 seed.')
	return {
		model: SAND_AI_MODEL,
		parts: [{ type: 'text', text: prompt }, ...refs.images.map(url => ({ type: 'reference_image', image: { url } }))],
		duration, aspectRatio, resolution: '1080p', generateAudio: audio === true || audio === 'true',
		...(seed === -1 ? {} : { seed }),
	}
}

function record(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function data(response: RequestUrlResponse): Record<string, unknown> {
	try { return record(response.json as unknown) } catch { return {} }
}

function taskId(value: unknown): value is string {
	return typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && (value.length < 19 || value <= '9223372036854775807')
}

function headers(key: string): Record<string, string> {
	return { Authorization: `Bearer ${key.trim()}` }
}

export class SandAiVideoProvider implements VideoProvider {
	name = 'Sand AI'

	constructor(private key: string, private app: App, private outputDir: string) {}

	async generateVideo(prompt: string, params: Record<string, unknown> = {}): Promise<GenerateVideoResult> {
		const body = buildSandAiRequest(prompt, params)
		let response: RequestUrlResponse
		try {
			response = await withTimeout(requestUrl({
				url: `${SAND_AI_API}/v2/generations`, method: 'POST',
				headers: { ...headers(this.key), 'Content-Type': 'application/json' },
				body: JSON.stringify(body), throw: false,
			}), 30000, new Error('Sand AI submission timed out.'))
		} catch {
			throw new Error('Sand AI submission could not be confirmed. Check provider task history before trying again.')
		}
		const info = data(response)
		if (response.status === 202 && taskId(info.id)) return { done: false, taskId: info.id }
		const problem = record(info.error)
		const knownId = record(problem.details ?? info.details).generation_id
		if (taskId(knownId)) return { done: false, taskId: knownId }
		if (response.status === 202 || response.status >= 500) throw new Error('Sand AI did not confirm a task ID. Check provider task history before trying again.')
		throw new Error(`Sand AI submission failed (HTTP ${response.status}).`)
	}

	async checkStatus(id: string, onProgress?: (phase: 'downloading') => void): Promise<GenerateVideoResult> {
		if (!taskId(id)) throw new TaskPollingError('Invalid Sand AI task ID.', 'attention')
		const response = await pollRequest({
			url: `${SAND_AI_API}/v2/generations/${id}`, headers: headers(this.key), throw: false,
		})
		if (response.status === 429 || response.status >= 500) throw new TaskPollingError(`Sand AI task check returned HTTP ${response.status}.`, 'retryable')
		if (response.status !== 200) throw new TaskPollingError(`Sand AI task check returned HTTP ${response.status}.`, 'attention')
		const info = data(response)
		if (info.status === 'queued' || info.status === 'processing') return { done: false, taskId: id }
		if (info.status === 'failed' || info.status === 'canceled') throw new TaskPollingError(`Sand AI generation ${info.status}.`, 'terminal')
		const url = record(info.output).videoUrl
		if (info.status !== 'succeeded' || !https(url)) throw new TaskPollingError('Sand AI returned an unrecognized status or no HTTPS video URL.', 'attention')
		onProgress?.('downloading')
		const media = await pollRequest(url, 180000)
		if (!media.arrayBuffer.byteLength) throw new TaskPollingError('Sand AI returned an empty video.', 'attention')
		const directory = normalizePath(this.outputDir)
		const filePath = normalizePath(`${directory}/sand_ai_magi_2_${id}.mp4`)
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(directory)) await adapter.mkdir(directory)
		await writeTaskResult(adapter, filePath, media.arrayBuffer)
		return { done: true, filePath }
	}
}
