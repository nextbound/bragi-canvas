import { normalizePath, requestUrl, type App, type RequestUrlResponse } from 'obsidian'
import { pollRequest, retryAfterMs, TaskPollingError, withTimeout, writeTaskResult } from '../task-errors'
import { recordValue } from '../runtime-values'
import { sniffImageMime } from './image-upload-prep'
import { stringParam } from './params'
import type { GenerateImageResult, GenerateVideoResult, ImageProvider, VideoGenerationContext, VideoProvider } from './types'
import { MUSE_VIDEO_2_ID } from '../models/muse-video'
import { HAPPYWAN_BETA_ID, HAPPYWAN_ID } from '../models/happywan'
import { KLING_45_PREVIEW_ID } from '../models/kling'
import { MUSE_IMAGE_2_ID } from '../models/muse-image'
import { MIDJOURNEY_ID } from '../models/midjourney'

export const BEATAPI_BASE_URL = 'https://api.beatapi.io'

const SUBMIT_TIMEOUT_MS = 60000
const DEFAULT_IMAGE_WAIT_MS = 600000
const DEFAULT_POLL_SECONDS = 5
const PENDING_STATUSES = new Set(['queued', 'processing', 'editing', 'composing'])
const TERMINAL_STATUSES = new Set(['failed', 'canceled', 'cancelled'])

const GPT_IMAGE_RATIOS = new Set([
	'auto', '1:1', '3:2', '2:3', '4:3', '3:4', '5:4', '4:5',
	'16:9', '9:16', '2:1', '1:2', '3:1', '1:3', '21:9', '9:21',
])
const GPT_IMAGE_RESOLUTIONS = new Set(['1K', '2K', '4K'])
const GPT_IMAGE_26_VARIANTS = new Map<string, { apiModelId: string; supportsQuality: boolean }>([
	['flare-beta', { apiModelId: 'gpt-image-2.6-flare-beta', supportsQuality: false }],
	['sunburst-beta', { apiModelId: 'gpt-image-2.6-sunburst-beta', supportsQuality: false }],
	['flare', { apiModelId: 'gpt-image-2.6-flare', supportsQuality: true }],
	['sunburst', { apiModelId: 'gpt-image-2.6-sunburst', supportsQuality: true }],
])
const GPT_IMAGE_26_QUALITIES = new Set(['low', 'medium', 'high', 'xhigh', 'max'])

const MUSE_IMAGE_2_RATIOS = new Set(['auto', '1:1', '16:9', '9:16', '4:3', '3:4'])
const SEEDREAM_55_RATIOS = new Set(['auto', '1:1', '4:3', '3:4', '16:9', '9:16', '2:3', '3:2', '21:9'])
const SEEDREAM_55_RESOLUTIONS = new Set(['1K', '1.5K', '2K'])
const NANO_BANANA_3_RATIOS = new Set([
	'auto', '1:1', '1:4', '1:8', '2:3', '3:2', '3:4', '4:1', '4:3',
	'4:5', '5:4', '8:1', '9:16', '16:9', '21:9',
])
const NANO_BANANA_3_RESOLUTIONS = new Set(['1K', '2K', '4K', '8K'])
const NANO_BANANA_3_BACKGROUNDS = new Set(['auto', 'opaque', 'transparent'])

const MJ_RATIOS = new Set([
	'1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16', '21:9', '9:21', '5:4', '4:5', '2:1', '1:2',
])
const MJ_FORBIDDEN_FLAGS = /(?:^|\s)--(?:v|version|niji|fast|relax|turbo|hd|draft|q|quality|stop|repeat|r)(?=\s|=|$)/i

const MUSE_VIDEO_2_RATIOS = new Set(['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
const SEEDANCE_RATIOS = new Set(['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
const KLING_45_RATIOS = new Set(['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'])
const HAPPYWAN_RATIOS = new Set(['adaptive', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'])
const HAPPYWAN_BETA_RATIOS = new Set(['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'])
const HAPPYWAN_RESOLUTIONS = new Set(['480p', '720p', '1080p'])

interface SeedanceBeatApiSpec {
	apiModelId: string
	resolutions: Set<string>
	maxImages: number
	maxVideos: number
	maxAudios: number
	maxTotalRefs: number
	allowsAudioOnly: boolean
	supportsTaskType: boolean
	supportsOutputFormat: boolean
}

const SEEDANCE_SPECS = new Map<string, SeedanceBeatApiSpec>([
	['seedance-2.6', {
		apiModelId: 'seedance-2.6',
		resolutions: new Set(['720p', '1080p', '4K']),
		maxImages: 30, maxVideos: 10, maxAudios: 10, maxTotalRefs: 50,
		allowsAudioOnly: true, supportsTaskType: true, supportsOutputFormat: false,
	}],
	['seedance-2.6-flash', {
		apiModelId: 'seedance-2.6-flash',
		resolutions: new Set(['720p', '1080p']),
		maxImages: 10, maxVideos: 5, maxAudios: 5, maxTotalRefs: 20,
		allowsAudioOnly: false, supportsTaskType: true, supportsOutputFormat: false,
	}],
	['seedance-2.5', {
		apiModelId: 'seedance-2.5',
		resolutions: new Set(['480p', '720p', '1080p', '4K']),
		maxImages: 30, maxVideos: 10, maxAudios: 10, maxTotalRefs: 50,
		allowsAudioOnly: true, supportsTaskType: true, supportsOutputFormat: true,
	}],
	['seedance-2.5-flash', {
		apiModelId: 'seedance-2.5-flash',
		resolutions: new Set(['480p', '720p']),
		maxImages: 10, maxVideos: 5, maxAudios: 5, maxTotalRefs: 20,
		allowsAudioOnly: false, supportsTaskType: false, supportsOutputFormat: true,
	}],
])

export interface BeatApiMediaRefs {
	images: string[]
	videos: string[]
	audios: string[]
	pdfs: string[]
}

function isHttpsUrl(value: unknown): value is string {
	if (typeof value !== 'string' || value.length > 8192 || !value.startsWith('https://')) return false
	try {
		const url = new URL(value)
		return Boolean(url.hostname && !url.username && !url.password && !url.hash)
	} catch {
		return false
	}
}

function readHttpsList(value: unknown, label: string): string[] {
	if (value === undefined) return []
	if (!Array.isArray(value) || !value.every(isHttpsUrl)) {
		throw new Error(`BeatAPI ${label} must be public HTTPS URLs.`)
	}
	return value
}

function readRefs(params: Record<string, unknown>): BeatApiMediaRefs {
	return {
		images: readHttpsList(params.refImages, 'image references'),
		videos: readHttpsList(params.refVideos, 'video references'),
		audios: readHttpsList(params.refAudios, 'audio references'),
		pdfs: readHttpsList(params.refPdfs, 'PDF references'),
	}
}

function requirePrompt(prompt: string, maxLength: number, label: string): string {
	const trimmed = prompt.trim()
	if (!trimmed) throw new Error(`${label} requires a prompt.`)
	if (Array.from(trimmed).length > maxLength) {
		throw new Error(`${label} prompt must be at most ${maxLength} characters.`)
	}
	return trimmed
}

function parseWholeNumber(value: unknown, fallback: number): number {
	if (value === undefined || value === null || value === '') return fallback
	if (typeof value === 'number') return Number.isInteger(value) ? value : NaN
	if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim())
	return NaN
}

function parseBooleanFlag(value: unknown, fallback: boolean, label: string): boolean {
	if (value === undefined || value === null || value === '') return fallback
	if (value === true || value === 'true') return true
	if (value === false || value === 'false') return false
	throw new Error(`${label} must be on or off.`)
}

function hasMidjourneyFlag(prompt: string, names: string[]): boolean {
	const escaped = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
	return new RegExp(`(?:^|\\s)--(?:${escaped})(?=\\s|=|$)`, 'i').test(prompt)
}

function normalizeResolutionCase(value: unknown, fallback: string): string {
	const raw = stringParam(value, fallback).trim()
	if (!raw) return fallback
	const lower = raw.toLowerCase()
	if (lower === '4k') return '4K'
	if (lower === '8k') return '8K'
	if (lower === '2k') return '2K'
	if (lower === '1.5k') return '1.5K'
	if (lower === '1k') return '1K'
	return lower
}

function safeTaskFileSegment(taskId: string): string {
	return taskId.replace(/[^a-zA-Z0-9_-]/g, '_')
}

function isValidTaskId(taskId: unknown): taskId is string {
	return typeof taskId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(taskId)
}

function extensionFromImageMime(mime: string): string {
	const lower = mime.split(';')[0].trim().toLowerCase()
	if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg'
	if (lower.includes('webp')) return 'webp'
	if (lower.includes('gif')) return 'gif'
	return 'png'
}

function extensionFromVideo(url: string, mimeType?: string): string {
	const mime = (mimeType || '').split(';')[0].trim().toLowerCase()
	if (mime.includes('quicktime')) return 'mov'
	if (mime.includes('webm')) return 'webm'
	const clean = url.split(/[?#]/)[0].toLowerCase()
	if (clean.endsWith('.mov')) return 'mov'
	if (clean.endsWith('.webm')) return 'webm'
	return 'mp4'
}

function parseJsonBody(resp: Pick<RequestUrlResponse, 'json' | 'text'>): Record<string, unknown> {
	try {
		const raw = resp.json as unknown
		if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
	} catch {
		// Fall back to parsing text below.
	}
	if (resp.text) {
		try {
			return recordValue(JSON.parse(resp.text))
		} catch {
			return {}
		}
	}
	return {}
}

function parseBeatApiError(resp: { status: number; json?: unknown; text?: string }): string {
	const body = parseJsonBody(resp as Pick<RequestUrlResponse, 'json' | 'text'>)
	const errObj = recordValue(body.error)
	const dataObj = recordValue(body.data)
	const dataErr = recordValue(dataObj.error)
	const code = stringParam(errObj.code ?? dataErr.code ?? dataObj.error_code ?? body.code, '').trim()
	const msg = stringParam(
		errObj.message ?? dataErr.message ?? dataObj.error_message ?? body.message,
		'',
	).trim()
	if (code && msg) return `${code} — ${msg}`
	if (msg) return msg
	if (code) return code
	const fallback = (resp.text || '').trim().slice(0, 200)
	return fallback || `HTTP ${resp.status}`
}

function formatTaskFailure(taskData: Record<string, unknown>): string {
	const errObj = recordValue(taskData.error)
	const code = stringParam(errObj.code ?? taskData.error_code, '').trim()
	const msg = stringParam(errObj.message ?? taskData.error_message, '').trim()
	if (code && msg) return `${code} — ${msg}`
	if (msg) return msg
	if (code) return code
	return 'Generation failed.'
}

function extractMedia(taskData: Record<string, unknown>, kind: 'image' | 'video'): Array<{ url: string; mimeType?: string }> {
	const output = recordValue(taskData.output)
	const items: Array<{ url: string; mimeType?: string }> = []
	const seen = new Set<string>()
	if (Array.isArray(output.media)) {
		for (const entry of output.media) {
			const item = recordValue(entry)
			if (item.type !== kind || !isHttpsUrl(item.url) || seen.has(item.url)) continue
			seen.add(item.url)
			items.push({ url: item.url, mimeType: typeof item.mime_type === 'string' ? item.mime_type : undefined })
		}
	}
	if (!items.length && isHttpsUrl(output.url)) {
		items.push({ url: output.url })
	}
	return items
}

async function sleep(ms: number): Promise<void> {
	return new Promise(resolve => { window.setTimeout(resolve, ms) })
}

export function validateBeatApiHappywanInputs(
	prompt: string,
	mode: unknown,
	refs: BeatApiMediaRefs,
	isBeta = false,
): void {
	const label = isBeta ? 'BeatAPI Happywan Beta' : 'BeatAPI Happywan'
	requirePrompt(prompt, 20000, label)
	if (refs.pdfs.length) throw new Error(`${label} does not accept PDF references.`)
	const genMode = typeof mode === 'string' && mode ? mode : 'text-to-video'
	if (genMode === 'text-to-video') {
		if (refs.images.length || refs.videos.length || refs.audios.length) {
			throw new Error(`${label} text-to-video does not accept media references.`)
		}
		return
	}
	if (!isBeta && (genMode === 'first-frame' || genMode === 'first-last-frame')) {
		const expected = genMode === 'first-frame' ? 1 : 2
		if (refs.videos.length || refs.audios.length) {
			throw new Error(`${label} ${genMode} accepts only image frames.`)
		}
		if (refs.images.length !== expected) {
			throw new Error(`${label} ${genMode} requires exactly ${expected} image${expected === 1 ? '' : 's'}.`)
		}
		return
	}
	if (genMode === 'reference-to-video') {
		if (refs.images.length > 50) throw new Error(`${label} accepts at most 50 reference images.`)
		if (refs.videos.length > 10) throw new Error(`${label} accepts at most 10 reference videos.`)
		if (refs.audios.length > 10) throw new Error(`${label} accepts at most 10 reference audios.`)
		if (!refs.images.length && !refs.videos.length && !refs.audios.length) {
			throw new Error(`${label} reference-to-video requires at least one reference file.`)
		}
		if (refs.audios.length > 0 && !refs.images.length && !refs.videos.length) {
			throw new Error(`${label} audio references require at least one reference image or video.`)
		}
		return
	}
	throw new Error(`${label} does not support mode "${genMode}".`)
}

export function buildBeatApiImageRequest(
	prompt: string,
	params: Record<string, unknown> = {},
	catalogModelId?: string,
): Record<string, unknown> {
	const refs = readRefs(params)
	if (refs.videos.length || refs.audios.length || refs.pdfs.length) {
		throw new Error('BeatAPI image models accept only image references.')
	}
	const rawModelId = stringParam(params.modelId, '').trim()
	const key = catalogModelId || rawModelId

	if (key === MUSE_IMAGE_2_ID || rawModelId === MUSE_IMAGE_2_ID) {
		const text = requirePrompt(prompt, 5000, 'BeatAPI Muse Image 2')
		if (refs.images.length > 10) throw new Error('BeatAPI Muse Image 2 accepts up to 10 reference images.')
		const aspectRatio = stringParam(params.aspectRatio, 'auto').trim()
		if (!MUSE_IMAGE_2_RATIOS.has(aspectRatio)) {
			throw new Error('BeatAPI Muse Image 2 ratio must be auto, 1:1, 16:9, 9:16, 4:3, or 3:4.')
		}
		return {
			model: 'muse-image-2',
			prompt: text,
			aspect_ratio: aspectRatio,
			...(refs.images.length ? { images: refs.images } : {}),
		}
	}

	if (key === MIDJOURNEY_ID || rawModelId === 'mj-v9' || rawModelId === 'mj-v8.2') {
		return buildBeatApiMidjourneyRequest(prompt, params, refs.images)
	}

	if (key === 'gpt-image-2' || rawModelId === 'gpt-image-2') {
		const text = requirePrompt(prompt, 5000, 'BeatAPI GPT Image 2')
		if (refs.images.length > 16) throw new Error('BeatAPI GPT Image 2 accepts up to 16 reference images.')
		const aspectRatio = stringParam(params.aspectRatio, '1:1').trim()
		if (!GPT_IMAGE_RATIOS.has(aspectRatio)) throw new Error('Choose a supported GPT Image 2 aspect ratio.')
		const body: Record<string, unknown> = {
			model: 'gpt-image-2',
			prompt: text,
			aspect_ratio: aspectRatio,
		}
		const sizeParam = stringParam(params.imageSize, '1K').trim()
		if (sizeParam && sizeParam.toLowerCase() !== 'auto') {
			const resolution = normalizeResolutionCase(sizeParam, '1K')
			if (!GPT_IMAGE_RESOLUTIONS.has(resolution)) throw new Error('BeatAPI GPT Image 2 size must be 1K, 2K, or 4K.')
			body.resolution = resolution
		}
		if (refs.images.length) body.images = refs.images
		return body
	}

	if (key === 'gpt-image-2.6' || rawModelId.startsWith('gpt-image-2.6')) {
		const text = requirePrompt(prompt, 5000, 'BeatAPI GPT Image 2.6')
		if (refs.images.length > 16) throw new Error('BeatAPI GPT Image 2.6 accepts up to 16 reference images.')
		const variantKey = stringParam(params.variant, 'flare-beta').trim().toLowerCase()
		const variantSpec = GPT_IMAGE_26_VARIANTS.get(variantKey)
		if (!variantSpec) throw new Error('BeatAPI GPT Image 2.6 variant must be flare-beta, sunburst-beta, flare, or sunburst.')
		const aspectRatio = stringParam(params.aspectRatio, '1:1').trim()
		if (!GPT_IMAGE_RATIOS.has(aspectRatio)) throw new Error('Choose a supported GPT Image 2.6 aspect ratio.')
		const resolution = normalizeResolutionCase(params.imageSize, '2K')
		if (!GPT_IMAGE_RESOLUTIONS.has(resolution)) throw new Error('BeatAPI GPT Image 2.6 size must be 1K, 2K, or 4K.')
		const body: Record<string, unknown> = {
			model: variantSpec.apiModelId,
			prompt: text,
			aspect_ratio: aspectRatio,
			resolution,
		}
		if (variantSpec.supportsQuality) {
			const quality = stringParam(params.quality, 'auto').trim().toLowerCase()
			if (quality && quality !== 'auto') {
				if (!GPT_IMAGE_26_QUALITIES.has(quality)) {
					throw new Error('BeatAPI GPT Image 2.6 quality must be auto, low, medium, high, xhigh, or max.')
				}
				body.quality = quality
			}
		}
		if (refs.images.length) body.images = refs.images
		return body
	}

	if (key === 'seedream-5.5' || rawModelId === 'seedream-5.5') {
		const text = requirePrompt(prompt, 5000, 'BeatAPI Seedream 5.5')
		if (refs.images.length > 10) throw new Error('BeatAPI Seedream 5.5 accepts up to 10 reference images.')
		const aspectRatio = stringParam(params.aspectRatio, '1:1').trim()
		if (!SEEDREAM_55_RATIOS.has(aspectRatio)) throw new Error('Choose a supported Seedream 5.5 aspect ratio.')
		const resolution = normalizeResolutionCase(params.resolution, '2K')
		if (!SEEDREAM_55_RESOLUTIONS.has(resolution)) throw new Error('BeatAPI Seedream 5.5 resolution must be 1K, 1.5K, or 2K.')
		return {
			model: 'seedream-5.5',
			prompt: text,
			aspect_ratio: aspectRatio,
			resolution,
			...(refs.images.length ? { images: refs.images } : {}),
		}
	}

	if (key === 'nano-banana-3' || rawModelId === 'nano-banana-3') {
		const text = requirePrompt(prompt, 5000, 'BeatAPI Nano Banana 3')
		if (refs.images.length > 14) throw new Error('BeatAPI Nano Banana 3 accepts up to 14 reference images.')
		const aspectRatio = stringParam(params.aspectRatio, '1:1').trim()
		if (!NANO_BANANA_3_RATIOS.has(aspectRatio)) throw new Error('Choose a supported Nano Banana 3 aspect ratio.')
		const resolution = normalizeResolutionCase(params.imageSize, '1K')
		if (!NANO_BANANA_3_RESOLUTIONS.has(resolution)) throw new Error('BeatAPI Nano Banana 3 size must be 1K, 2K, 4K, or 8K.')
		const background = stringParam(params.background, 'auto').trim().toLowerCase()
		if (!NANO_BANANA_3_BACKGROUNDS.has(background)) throw new Error('BeatAPI Nano Banana 3 background must be auto, opaque, or transparent.')
		const body: Record<string, unknown> = {
			model: 'nano-banana-3',
			prompt: text,
			aspect_ratio: aspectRatio,
			resolution,
			background,
		}
		// At 8K BeatAPI defaults output_format to jpeg, which cannot be combined with transparent background.
		if (background === 'transparent') body.output_format = 'png'
		if (refs.images.length) body.images = refs.images
		return body
	}

	throw new Error(`Unsupported BeatAPI image model: ${key || 'unknown'}.`)
}

function buildBeatApiMidjourneyRequest(
	prompt: string,
	params: Record<string, unknown>,
	refImages: string[],
): Record<string, unknown> {
	const version = stringParam(params.version, 'v9').trim().toLowerCase()
	if (version !== 'v9' && version !== 'v8.2') {
		throw new Error('BeatAPI Midjourney supports version v9 or v8.2.')
	}
	const isV9 = version === 'v9'
	const model = isV9 ? 'mj-v9' : 'mj-v8.2'
	const rawPrompt = requirePrompt(prompt, 2048, `BeatAPI Midjourney ${version.toUpperCase()}`)
	if (MJ_FORBIDDEN_FLAGS.test(rawPrompt)) {
		throw new Error('BeatAPI Midjourney rejects version, speed, quality, stop, and repeat flags in the prompt. Use the panel controls instead.')
	}

	const quality = stringParam(params.resolution, 'standard').trim().toLowerCase()
	if (isV9) {
		if (!['standard', 'hd', '4k'].includes(quality)) {
			throw new Error('BeatAPI Midjourney V9 resolution must be standard, hd, or 4k.')
		}
	} else if (!['standard', 'hd'].includes(quality)) {
		throw new Error('BeatAPI Midjourney V8.2 resolution must be standard or hd.')
	}

	const referenceKind = stringParam(params.reference_kind, 'image').trim().toLowerCase()
	if (referenceKind !== 'image' && referenceKind !== 'style') {
		throw new Error('BeatAPI Midjourney reference type must be image or style.')
	}

	if (referenceKind === 'image' && refImages.length) {
		if (isV9 && quality === '4k') {
			throw new Error('BeatAPI Midjourney V9 does not allow image prompts at 4K quality.')
		}
		const maxImages = isV9 ? 1 : 5
		if (refImages.length > maxImages) {
			throw new Error(`BeatAPI Midjourney ${version.toUpperCase()} accepts at most ${maxImages} image prompt${maxImages === 1 ? '' : 's'}.`)
		}
	}

	const suffix: string[] = []
	if (params.stylize !== undefined) {
		const stylize = parseWholeNumber(params.stylize, 100)
		if (!Number.isInteger(stylize) || stylize < 0 || stylize > 1000) {
			throw new Error('BeatAPI Midjourney stylize must be an integer from 0 to 1000.')
		}
		if (stylize !== 100 && !hasMidjourneyFlag(rawPrompt, ['s', 'stylize'])) suffix.push(`--s ${stylize}`)
	}
	if (params.chaos !== undefined) {
		const chaos = parseWholeNumber(params.chaos, 0)
		if (!Number.isInteger(chaos) || chaos < 0 || chaos > 100) {
			throw new Error('BeatAPI Midjourney chaos must be an integer from 0 to 100.')
		}
		if (chaos > 0 && !hasMidjourneyFlag(rawPrompt, ['c', 'chaos'])) suffix.push(`--c ${chaos}`)
	}
	if (params.weird !== undefined) {
		const weird = parseWholeNumber(params.weird, 0)
		if (!Number.isInteger(weird) || weird < 0 || weird > 3000) {
			throw new Error('BeatAPI Midjourney weird must be an integer from 0 to 3000.')
		}
		if (weird > 0 && !hasMidjourneyFlag(rawPrompt, ['w', 'weird'])) suffix.push(`--weird ${weird}`)
	}
	if (params.style === 'raw' && !hasMidjourneyFlag(rawPrompt, ['raw', 'style'])) {
		suffix.push('--raw')
	}
	if (referenceKind === 'style' && refImages.length && !hasMidjourneyFlag(rawPrompt, ['sref'])) {
		suffix.push(`--sref ${refImages.join(' ')}`)
	}

	const finalPrompt = suffix.length ? `${rawPrompt} ${suffix.join(' ')}` : rawPrompt
	if (Array.from(finalPrompt).length > 2048) {
		throw new Error('BeatAPI Midjourney prompt with parameters exceeds 2048 characters.')
	}

	const body: Record<string, unknown> = {
		model,
		action: 'generate',
		prompt: finalPrompt,
		quality,
	}

	const ar = stringParam(params.ar, '1:1').trim()
	if (!hasMidjourneyFlag(rawPrompt, ['ar', 'aspect'])) {
		if (!MJ_RATIOS.has(ar)) throw new Error('Choose a supported BeatAPI Midjourney aspect ratio.')
		body.aspect_ratio = ar
	}

	if (!isV9 && params.speed !== undefined) {
		const speed = stringParam(params.speed, 'fast').trim().toLowerCase()
		if (speed !== 'fast' && speed !== 'relax') {
			throw new Error('BeatAPI Midjourney V8.2 speed must be fast or relax.')
		}
		body.speed = speed
	}

	if (referenceKind === 'image' && refImages.length) {
		body.images = refImages
	}

	return body
}

export function buildBeatApiVideoRequest(
	prompt: string,
	params: Record<string, unknown> = {},
	context?: VideoGenerationContext,
): Record<string, unknown> {
	const refs = readRefs(params)
	if (refs.pdfs.length) throw new Error('BeatAPI video models do not accept PDF references.')

	const rawModelId = stringParam(params.modelId, '').trim()
	const key = context?.catalogModelId || rawModelId

	if (key === MUSE_VIDEO_2_ID || rawModelId === 'muse-video-2') {
		return buildBeatApiMuseVideo2Request(prompt, params, refs)
	}
	if (key === KLING_45_PREVIEW_ID || rawModelId === 'kling-v4.5-preview') {
		return buildBeatApiKling45Request(prompt, params, refs)
	}
	if (key === HAPPYWAN_ID || rawModelId === 'happywan') {
		return buildBeatApiHappywanRequest(prompt, params, refs, false)
	}
	if (key === HAPPYWAN_BETA_ID || rawModelId === 'happywan-beta') {
		return buildBeatApiHappywanRequest(prompt, params, refs, true)
	}
	const seedanceSpec = SEEDANCE_SPECS.get(key) ?? SEEDANCE_SPECS.get(rawModelId)
	if (seedanceSpec) {
		return buildBeatApiSeedanceRequest(seedanceSpec, prompt, params, refs)
	}

	throw new Error(`Unsupported BeatAPI video model: ${key || 'unknown'}.`)
}

function buildBeatApiMuseVideo2Request(
	prompt: string,
	params: Record<string, unknown>,
	refs: BeatApiMediaRefs,
): Record<string, unknown> {
	const text = requirePrompt(prompt, 5000, 'BeatAPI Muse Video 2')
	const genMode = stringParam(params.genMode, refs.videos.length || refs.images.length || refs.audios.length ? 'image-ref' : 'text-to-video')
	const supportedModes = new Set(['text-to-video', 'image-ref', 'video-ref', 'video-edit', 'video-extend'])
	if (!supportedModes.has(genMode)) {
		throw new Error(`BeatAPI Muse Video 2 does not support mode "${genMode}".`)
	}
	const totalRefs = refs.images.length + refs.videos.length + refs.audios.length
	if (genMode === 'text-to-video') {
		if (totalRefs > 0) throw new Error('BeatAPI Muse Video 2 text-to-video accepts no media references.')
	} else {
		if (refs.images.length > 20) throw new Error('BeatAPI Muse Video 2 accepts up to 20 reference images.')
		if (refs.videos.length > 5) throw new Error('BeatAPI Muse Video 2 accepts up to 5 reference videos.')
		if (refs.audios.length > 5) throw new Error('BeatAPI Muse Video 2 accepts up to 5 reference audios.')
		if (totalRefs > 20) throw new Error('BeatAPI Muse Video 2 accepts at most 20 combined reference files.')
		if (totalRefs === 0) throw new Error(`BeatAPI Muse Video 2 ${genMode} requires at least one reference file.`)
		if (refs.audios.length > 0 && !refs.images.length && !refs.videos.length) {
			throw new Error('BeatAPI Muse Video 2 audio references require at least one image or video reference.')
		}
		if ((genMode === 'video-edit' || genMode === 'video-extend') && !refs.videos.length) {
			throw new Error(`BeatAPI Muse Video 2 ${genMode} requires at least one reference video.`)
		}
	}

	const duration = parseWholeNumber(params.duration, 10)
	if (!Number.isInteger(duration) || duration < 4 || duration > 30) {
		throw new Error('BeatAPI Muse Video 2 duration must be a whole number from 4 to 30 seconds.')
	}
	const resolution = stringParam(params.resolution, '720p').trim().toLowerCase()
	if (resolution !== '720p') throw new Error('BeatAPI Muse Video 2 only supports 720p resolution.')
	const rawRatio = stringParam(params.aspect_ratio, '16:9').trim()
	const aspectRatio = rawRatio === 'auto' ? '16:9' : rawRatio
	if (!MUSE_VIDEO_2_RATIOS.has(aspectRatio)) {
		throw new Error('BeatAPI Muse Video 2 ratio must be 21:9, 16:9, 4:3, 1:1, 3:4, or 9:16.')
	}
	const generateAudio = parseBooleanFlag(params.generate_audio, true, 'BeatAPI Muse Video 2 audio')

	const body: Record<string, unknown> = {
		model: 'muse-video-2',
		prompt: text,
		duration,
		resolution: '720p',
		aspect_ratio: aspectRatio,
		generate_audio: generateAudio,
	}
	if (refs.images.length) body.reference_images = refs.images
	if (refs.videos.length) body.reference_videos = refs.videos
	if (refs.audios.length) body.reference_audios = refs.audios
	if (genMode === 'video-edit') body.task_type = 'edit'
	else if (genMode === 'video-extend') body.task_type = 'extend'
	else if (genMode === 'image-ref' || genMode === 'video-ref') body.task_type = 'reference'
	return body
}

function buildBeatApiSeedanceRequest(
	spec: SeedanceBeatApiSpec,
	prompt: string,
	params: Record<string, unknown>,
	refs: BeatApiMediaRefs,
): Record<string, unknown> {
	const label = `BeatAPI ${spec.apiModelId}`
	const text = requirePrompt(prompt, 5000, label)
	const genMode = stringParam(params.genMode, 'text-to-video')
	const allowedModes = spec.supportsTaskType
		? new Set(['text-to-video', 'first-frame', 'first-last-frame', 'image-ref', 'video-ref', 'video-edit', 'video-extend'])
		: new Set(['text-to-video', 'first-frame', 'first-last-frame', 'image-ref', 'video-ref'])
	if (!allowedModes.has(genMode)) {
		throw new Error(`${label} does not support mode "${genMode}".`)
	}

	const resolution = normalizeResolutionCase(params.resolution, '720p')
	if (!spec.resolutions.has(resolution)) {
		throw new Error(`${label} resolution must be one of: ${[...spec.resolutions].join(', ')}.`)
	}

	const generateAudio = parseBooleanFlag(params.generate_audio, true, `${label} audio`)
	const ratio = stringParam(params.ratio ?? params.aspect_ratio, 'adaptive').trim()
	if (!SEEDANCE_RATIOS.has(ratio)) {
		throw new Error(`Choose a supported ${label} aspect ratio.`)
	}

	const body: Record<string, unknown> = {
		model: spec.apiModelId,
		prompt: text,
		resolution,
		generate_audio: generateAudio,
	}

	if (genMode === 'text-to-video') {
		if (refs.images.length || refs.videos.length || refs.audios.length) {
			throw new Error(`${label} text-to-video accepts no media references.`)
		}
		body.aspect_ratio = ratio
	} else if (genMode === 'first-frame' || genMode === 'first-last-frame') {
		const expected = genMode === 'first-frame' ? 1 : 2
		if (refs.videos.length || refs.audios.length) {
			throw new Error(`${label} ${genMode} accepts only image frames.`)
		}
		if (refs.images.length !== expected) {
			throw new Error(`${label} ${genMode} requires exactly ${expected} image${expected === 1 ? '' : 's'}.`)
		}
		body.images = refs.images
		body.aspect_ratio = 'adaptive'
	} else {
		if (refs.images.length > spec.maxImages) throw new Error(`${label} accepts up to ${spec.maxImages} reference images.`)
		if (refs.videos.length > spec.maxVideos) throw new Error(`${label} accepts up to ${spec.maxVideos} reference videos.`)
		if (refs.audios.length > spec.maxAudios) throw new Error(`${label} accepts up to ${spec.maxAudios} reference audios.`)
		const total = refs.images.length + refs.videos.length + refs.audios.length
		if (total > spec.maxTotalRefs) throw new Error(`${label} accepts at most ${spec.maxTotalRefs} combined references.`)
		if (total === 0) throw new Error(`${label} ${genMode} requires at least one reference file.`)
		if (!spec.allowsAudioOnly && refs.audios.length > 0 && !refs.images.length && !refs.videos.length) {
			throw new Error(`${label} audio references require at least one reference image or video.`)
		}
		if ((genMode === 'video-edit' || genMode === 'video-extend') && !refs.videos.length) {
			throw new Error(`${label} ${genMode} requires at least one reference video.`)
		}
		if (refs.images.length) body.reference_images = refs.images
		if (refs.videos.length) body.reference_videos = refs.videos
		if (refs.audios.length) body.reference_audios = refs.audios
		if (genMode === 'video-edit') {
			body.task_type = 'edit'
		} else if (genMode === 'video-extend') {
			body.task_type = 'extend'
			body.aspect_ratio = 'adaptive'
		} else {
			if (spec.supportsTaskType && refs.videos.length) body.task_type = 'reference'
			body.aspect_ratio = ratio
		}
	}

	if (genMode !== 'video-edit') {
		const rawDuration = params.duration
		const duration = rawDuration === '-1' || rawDuration === -1 ? 5 : parseWholeNumber(rawDuration, 5)
		if (!Number.isInteger(duration) || duration < 4 || duration > 30) {
			throw new Error(`${label} duration must be a whole number from 4 to 30 seconds.`)
		}
		body.duration = duration
	}

	if (spec.supportsOutputFormat && params.output_format !== undefined) {
		const format = stringParam(params.output_format, 'mp4').trim().toLowerCase()
		if (format !== 'mp4' && format !== 'mov') throw new Error(`${label} format must be mp4 or mov.`)
		body.output_format = format
	}

	return body
}

function buildBeatApiKling45Request(
	prompt: string,
	params: Record<string, unknown>,
	refs: BeatApiMediaRefs,
): Record<string, unknown> {
	const label = 'BeatAPI Kling 4.5 Preview'
	const text = requirePrompt(prompt, 5000, label)
	if (refs.videos.length || refs.audios.length) {
		throw new Error(`${label} accepts only frame images, not video or audio references.`)
	}
	const genMode = stringParam(params.genMode, refs.images.length === 2 ? 'first-last-frame' : refs.images.length === 1 ? 'first-frame' : 'text-to-video')
	if (genMode === 'text-to-video') {
		if (refs.images.length) throw new Error(`${label} text-to-video accepts no images.`)
	} else if (genMode === 'first-frame' || genMode === 'first-last-frame') {
		const expected = genMode === 'first-frame' ? 1 : 2
		if (refs.images.length !== expected) {
			throw new Error(`${label} ${genMode} requires exactly ${expected} image${expected === 1 ? '' : 's'}.`)
		}
	} else {
		throw new Error(`${label} does not support mode "${genMode}".`)
	}

	const duration = parseWholeNumber(params.duration, 5)
	if (!Number.isInteger(duration) || duration < 4 || duration > 45) {
		throw new Error(`${label} duration must be a whole number from 4 to 45 seconds.`)
	}
	const aspectRatio = stringParam(params.aspect_ratio, '16:9').trim()
	if (!KLING_45_RATIOS.has(aspectRatio)) {
		throw new Error(`${label} ratio must be 16:9, 9:16, 1:1, 4:3, 3:4, or 21:9.`)
	}
	const resolution = stringParam(params.resolution, '1080p').trim().toLowerCase()
	if (resolution !== '1080p') {
		throw new Error(`${label} requires 1080p resolution.`)
	}
	const generateAudio = parseBooleanFlag(params.generate_audio, true, `${label} audio`)

	return {
		model: 'kling-v4.5-preview',
		prompt: text,
		duration,
		aspect_ratio: aspectRatio,
		resolution: '1080p',
		generate_audio: generateAudio,
		...(refs.images.length ? { images: refs.images } : {}),
	}
}

function buildBeatApiHappywanRequest(
	prompt: string,
	params: Record<string, unknown>,
	refs: BeatApiMediaRefs,
	isBeta: boolean,
): Record<string, unknown> {
	const label = isBeta ? 'BeatAPI Happywan Beta' : 'BeatAPI Happywan'
	const genMode = stringParam(
		params.genMode,
		refs.videos.length || refs.audios.length || refs.images.length > 2
			? 'reference-to-video'
			: !isBeta && refs.images.length === 2
				? 'first-last-frame'
				: !isBeta && refs.images.length === 1
					? 'first-frame'
					: refs.images.length > 0
						? 'reference-to-video'
						: 'text-to-video',
	)
	validateBeatApiHappywanInputs(prompt, genMode, refs, isBeta)

	const duration = parseWholeNumber(params.duration, 5)
	if (!Number.isInteger(duration) || duration < 4 || duration > 45) {
		throw new Error(`${label} duration must be a whole number from 4 to 45 seconds.`)
	}
	const resolution = stringParam(params.resolution, isBeta ? '720p' : '1080p').trim().toLowerCase()
	if (!HAPPYWAN_RESOLUTIONS.has(resolution)) {
		throw new Error(`${label} resolution must be 480p, 720p, or 1080p.`)
	}
	const generateAudio = parseBooleanFlag(params.generate_audio, true, `${label} audio`)
	if (isBeta && !generateAudio) {
		throw new Error('BeatAPI Happywan Beta always generates synchronized audio.')
	}

	const body: Record<string, unknown> = {
		model: isBeta ? 'happywan-beta' : 'happywan',
		prompt: prompt.trim(),
		duration,
		resolution,
		generate_audio: isBeta ? true : generateAudio,
	}

	const aspectRatio = stringParam(params.aspect_ratio, isBeta ? '16:9' : 'adaptive').trim()
	if (isBeta) {
		if (!HAPPYWAN_BETA_RATIOS.has(aspectRatio)) {
			throw new Error('BeatAPI Happywan Beta ratio must be 16:9, 9:16, 1:1, 4:3, 3:4, or 21:9.')
		}
		body.aspect_ratio = aspectRatio
	} else {
		if (!HAPPYWAN_RATIOS.has(aspectRatio)) {
			throw new Error('Choose a supported BeatAPI Happywan aspect ratio.')
		}
		// BeatAPI accepts `adaptive` on HappyWan only when reference_videos are present;
		// omitting aspect_ratio lets BeatAPI derive the ratio from frames or default to 16:9.
		if (genMode !== 'first-frame' && genMode !== 'first-last-frame') {
			if (aspectRatio !== 'adaptive') body.aspect_ratio = aspectRatio
			else if (refs.videos.length > 0) body.aspect_ratio = 'adaptive'
		}
	}

	if (!isBeta && (genMode === 'first-frame' || genMode === 'first-last-frame')) {
		body.images = refs.images
	} else if (genMode === 'reference-to-video') {
		if (refs.images.length) body.reference_images = refs.images
		if (refs.videos.length) body.reference_videos = refs.videos
		if (refs.audios.length) body.reference_audios = refs.audios
		if (!isBeta && refs.videos.length) body.task_type = 'reference'
	}

	return body
}

export class BeatApiProvider implements ImageProvider, VideoProvider {
	name = 'BeatAPI'

	constructor(private apiKey: string, private app: App, private outputDir: string) {}

	private authHeaders(): Record<string, string> {
		return { Authorization: `Bearer ${this.apiKey.trim()}` }
	}

	private async submitTask(endpoint: '/v1/images/tasks' | '/v1/videos/tasks', body: Record<string, unknown>): Promise<string> {
		let response: RequestUrlResponse
		try {
			response = await withTimeout(requestUrl({
				url: `${BEATAPI_BASE_URL}${endpoint}`,
				method: 'POST',
				headers: { ...this.authHeaders(), 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
				throw: false,
			}), SUBMIT_TIMEOUT_MS, new Error('BeatAPI submission timed out. Check your BeatAPI task history before trying again.'))
		} catch (error) {
			if (error instanceof Error && error.message.includes('BeatAPI submission timed out')) throw error
			throw new Error('BeatAPI submission could not be confirmed. Check your BeatAPI task history before trying again.')
		}

		const parsed = parseJsonBody(response)
		const data = recordValue(parsed.data)
		if ((response.status === 200 || response.status === 201 || response.status === 202) && isValidTaskId(data.id)) {
			return data.id
		}
		if (response.status >= 500 || response.status === 200 || response.status === 201 || response.status === 202) {
			throw new Error(`BeatAPI did not confirm a task ID (HTTP ${response.status}). Check your BeatAPI task history before trying again.`)
		}
		throw new Error(`BeatAPI: ${parseBeatApiError(response)}`)
	}

	private async pollImageTask(taskId: string): Promise<Record<string, unknown>> {
		const deadline = Date.now() + DEFAULT_IMAGE_WAIT_MS
		const pollUrl = `${BEATAPI_BASE_URL}/v1/tasks/${encodeURIComponent(taskId)}`

		while (Date.now() < deadline) {
			let response: RequestUrlResponse
			try {
				response = await pollRequest({ url: pollUrl, headers: this.authHeaders(), throw: false })
			} catch (error) {
				if (error instanceof TaskPollingError && error.kind === 'retryable') {
					await sleep(Math.min(error.retryAfterMs ?? DEFAULT_POLL_SECONDS * 1000, 30000))
					continue
				}
				throw error
			}

			if (response.status === 408 || response.status === 429 || response.status >= 500) {
				const retryHeader = Object.entries(response.headers || {}).find(([k]) => k.toLowerCase() === 'retry-after')?.[1]
				await sleep(Math.min(retryAfterMs(retryHeader) ?? DEFAULT_POLL_SECONDS * 1000, 30000))
				continue
			}
			if (response.status !== 200) {
				throw new Error(`BeatAPI task ${taskId}: ${parseBeatApiError(response)}`)
			}

			const taskData = recordValue(parseJsonBody(response).data)
			const status = stringParam(taskData.status, '').toLowerCase()
			if (status === 'succeeded') return taskData
			if (TERMINAL_STATUSES.has(status)) {
				throw new Error(`BeatAPI task ${taskId}: ${formatTaskFailure(taskData)}`)
			}
			if (!PENDING_STATUSES.has(status)) {
				throw new Error(`BeatAPI task ${taskId}: unrecognized status "${status || 'unknown'}".`)
			}

			const pollAfter = typeof taskData.poll_after_seconds === 'number' && Number.isFinite(taskData.poll_after_seconds)
				? Math.min(Math.max(taskData.poll_after_seconds, 1), 30)
				: DEFAULT_POLL_SECONDS
			await sleep(pollAfter * 1000)
		}

		throw new Error(`BeatAPI task ${taskId} timed out after 10 minutes.`)
	}

	async generateImage(
		prompt: string,
		params: Record<string, unknown> = {},
		catalogModelId?: string,
	): Promise<GenerateImageResult> {
		const body = buildBeatApiImageRequest(prompt, params, catalogModelId)
		const taskId = await this.submitTask('/v1/images/tasks', body)
		const taskData = await this.pollImageTask(taskId)
		const media = extractMedia(taskData, 'image')
		if (!media.length) {
			throw new Error(`BeatAPI task ${taskId}: completed task returned no image URLs.`)
		}

		const directory = normalizePath(this.outputDir)
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(directory)) await adapter.mkdir(directory)
		const safeId = safeTaskFileSegment(taskId)

		const settled = await Promise.allSettled(media.map(async (item, index) => {
			// Download hosted output without sending BeatAPI credentials.
			const download = await pollRequest({ url: item.url })
			const receivedAt = Date.now()
			const detectedMime = sniffImageMime(download.arrayBuffer) ?? item.mimeType ?? ''
			if (!detectedMime || !download.arrayBuffer.byteLength) {
				throw new Error('BeatAPI returned an invalid image.')
			}
			const ext = extensionFromImageMime(detectedMime)
			const suffix = media.length > 1 ? `_${index + 1}` : ''
			const filePath = normalizePath(`${directory}/beatapi_${safeId}${suffix}.${ext}`)
			await writeTaskResult(adapter, filePath, download.arrayBuffer)
			return { filePath, receivedAt }
		}))

		const saved = settled.flatMap(outcome => outcome.status === 'fulfilled' ? [outcome.value] : [])
		if (!saved.length) {
			throw new Error(`BeatAPI task ${taskId}: could not download result image.`)
		}
		const [first, ...additionalImages] = saved
		const warning = saved.length === media.length
			? undefined
			: `Saved ${saved.length} of ${media.length} BeatAPI images (task ${taskId}).`
		return {
			...first,
			...(additionalImages.length ? { additionalImages } : {}),
			...(warning ? { warning } : {}),
		}
	}

	async generateVideo(
		prompt: string,
		params: Record<string, unknown> = {},
		context?: VideoGenerationContext,
	): Promise<GenerateVideoResult> {
		const body = buildBeatApiVideoRequest(prompt, params, context)
		const taskId = await this.submitTask('/v1/videos/tasks', body)
		return { done: false, taskId }
	}

	async checkStatus(taskId: string, onProgress?: (phase: 'downloading') => void): Promise<GenerateVideoResult> {
		if (!isValidTaskId(taskId)) {
			throw new TaskPollingError('Invalid BeatAPI task ID.', 'attention')
		}
		const response = await pollRequest({
			url: `${BEATAPI_BASE_URL}/v1/tasks/${encodeURIComponent(taskId)}`,
			headers: this.authHeaders(),
			throw: false,
		})
		if (response.status === 408 || response.status === 429 || response.status >= 500) {
			const retryHeader = Object.entries(response.headers || {}).find(([k]) => k.toLowerCase() === 'retry-after')?.[1]
			throw new TaskPollingError(`BeatAPI task check returned HTTP ${response.status}.`, 'retryable', retryAfterMs(retryHeader))
		}
		if (response.status !== 200) {
			throw new TaskPollingError(`BeatAPI task check failed: ${parseBeatApiError(response)}`, 'attention')
		}

		const taskData = recordValue(parseJsonBody(response).data)
		const status = stringParam(taskData.status, '').toLowerCase()
		if (PENDING_STATUSES.has(status)) return { done: false, taskId }
		if (TERMINAL_STATUSES.has(status)) {
			throw new TaskPollingError(`BeatAPI: ${formatTaskFailure(taskData)}`, 'terminal')
		}
		if (status !== 'succeeded') {
			throw new TaskPollingError(`BeatAPI returned an unrecognized status: ${status || 'unknown'}.`, 'attention')
		}

		const media = extractMedia(taskData, 'video')
		if (!media.length) {
			throw new TaskPollingError('BeatAPI completed without an HTTPS video URL.', 'attention')
		}

		onProgress?.('downloading')
		const download = await pollRequest(media[0].url, 180000)
		if (!download.arrayBuffer.byteLength) {
			throw new TaskPollingError('BeatAPI returned an empty video.', 'attention')
		}

		const directory = normalizePath(this.outputDir)
		const ext = extensionFromVideo(media[0].url, media[0].mimeType)
		const filePath = normalizePath(`${directory}/beatapi_video_${safeTaskFileSegment(taskId)}.${ext}`)
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(directory)) await adapter.mkdir(directory)
		await writeTaskResult(adapter, filePath, download.arrayBuffer)
		return { done: true, filePath }
	}
}
