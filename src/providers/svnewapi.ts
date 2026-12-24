import { writeTaskResult, pollRequest, TaskPollingError, assertPendingStatus, withTimeout } from '../task-errors'
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- Obsidian Canvas internals and gateway payloads are runtime-shaped data that this plugin narrows at use sites. */
import type { App } from 'obsidian'
import type { AudioMode } from '../models/types'
import { requestUrl } from 'obsidian'
import type {
	ImageProvider, VideoProvider, AudioProvider,
	GenerateImageResult, PendingImage, ImageCheckResult, GenerateVideoResult, GenerateAudioResult, VideoGenerationContext,
} from './types'
import { uploadRef } from './upload'
import { sniffImageMime } from './image-upload-prep'
import { stringArray } from '../runtime-values'
import { resolveOpenAIImageSize } from './openai-image-size'
import { HAPPYWAN_ID, HAPPYWAN_SVROUTER_ID, HAPPYWAN_RESOLUTIONS, HAPPYWAN_RATIOS } from '../models/happywan'
import { validateDashScopeHappywanInputs } from './dashscope-happywan'
import { resolveSeedreamImageSize, seedream55Options } from './seedream'
import { buildSeedAudioRequest, saveSeedAudioOutputs, seedAudioErrorMessage } from './seed-audio'
import { decodeSeedanceDraft, type SeedanceDraftMetadata, type SeedanceFinalResolution } from '../seedance-draft'

// Fixed SVRouter gateway root (OpenAI-compatible; requests append `/v1/...`).
export const SVROUTER_BASE_URL = 'https://gateway.one-take-ai.com'

/**
 * SVRouter — our self-hosted new-api / One-API gateway. It exposes stable `sv-*`
 * virtual model names (mapped to real upstreams via the channel `model_mapping`)
 * over an OpenAI-compatible surface:
 *   - text   → POST /v1/chat/completions   (handled by OpenAITextProvider in the registry)
 *   - image  → POST /v1/images/tasks        (async APIMart tasks; fallback to /images/generations)
 *   - video  → POST /v1/videos             (async task; poll GET /v1/videos/{id})
 *   - audio  → POST /v1/audio/speech       (synchronous binary stream)
 *   - Seed Audio → POST /v1/audio/tasks    (gateway-run task; poll GET /v1/audio/tasks/{id})
 * Auth is a single bearer token. Reference media is delivered as public relay URLs.
 * Contract source: the gateway's client API reference (new-api / One-API).
 */

// Model ids that need special-casing (these are the gateway `sv-*` virtual names).
// Nano Banana Pro, 2 and 3 run on the gateway's Google channel (Pro falls back to APIMart).
// Both take an aspect-ratio `size` plus a 512/1k/2k/4k `resolution` tier.
const SV_IMAGE_BANANA_RE = /^sv-nano-banana-(?:pro|2|3)$/
const SV_IMAGE_RECOVERABLE_BANANA_RE = /^sv-nano-banana-[23]$/
// gpt-image-2 family on the APIMart channel (sv-gpt-image-2 and sv-gpt-image-2-official):
// aspect-ratio `size` + 1k/2k/4k `resolution` tier — same shape as the direct APIMart provider.
const SV_IMAGE_GPT_RE = /^sv-gpt-image-2(-official)?$/
const SV_IMAGE_GPT_OFFICIAL = 'sv-gpt-image-2-official' // GPT Image 2 channel that honors `quality`
const SV_IMAGE_GPT_25 = 'sv-gpt-image-2.5'
const SV_VIDEO_REACTOR = 'sv-fast-h3-omni'
// byteplus seedance: params go in `metadata`, not top-level.
const SV_VIDEO_SEEDANCE_RE = /^sv-seedance-2\.(?:0|5|6)(?:-|$)/
// The only gateway model that accepts metadata.draft / metadata.draft_task_id.
const SV_VIDEO_SEEDANCE_25 = 'sv-seedance-2.5'
// Seedream's Ark upstream enforces a per-tier minimum pixel count, so its `size` must come
// from the Seedream-specific map, not the smaller generic OpenAI table (kept as a fallback for
// other OpenAI-compatible image models).
const SV_IMAGE_SEEDREAM_RE = /seedream/i
// Seedream 5.5 adds UHD sizes, `background` and `output_format`, which the gateway forwards.
const SV_IMAGE_SEEDREAM_55 = 'sv-seedream-5.5'
// Only Seedream 5.0 Pro accepts the `fast` prompt-optimization mode; Flash rejects it.
const SV_IMAGE_SEEDREAM_5_PRO = 'sv-seedream-5.0-pro'
// BytePlus Seed Audio 1.5 only has a blocking upstream call (dubbing takes minutes), so the
// gateway runs it as a task: submit the BytePlus body, poll until completed or failed.
const SV_AUDIO_SEED_AUDIO = 'sv-seed-audio-1.5'
// Happywan on the Model Studio channel: mode + ordered media arrays, options in `metadata`.
const SV_VIDEO_HAPPYWAN = HAPPYWAN_SVROUTER_ID
const SEED_AUDIO_SUBMIT_TIMEOUT_MS = 90000
const SEED_AUDIO_POLL_INTERVAL_MS = 5000
// Gateway queue wait plus its 20-minute upstream timeout, with margin.
const SEED_AUDIO_MAX_WAIT_MS = 40 * 60000

const DONE_STATUSES = new Set(['SUCCESS', 'SUCCEEDED', 'COMPLETED'])
const FAILED_STATUSES = new Set(['FAILURE', 'FAILED', 'ERROR', 'CANCELLED', 'CANCELED'])
const IMAGE_TASK_FIRST_POLL_DELAY_MS = 3000
const IMAGE_TASK_POLL_INTERVAL_MS = 3000
const IMAGE_TASK_MAX_WAIT_MS = 600000 // 10 minutes

type JsonRecord = Record<string, unknown>

function asRecord(value: unknown): JsonRecord | null {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null
}

function asArray(value: unknown): unknown[] {
	return Array.isArray(value) ? value : []
}

function stringParam(value: unknown, fallback = ''): string {
	if (typeof value === 'string') return value
	if (typeof value === 'number' || typeof value === 'boolean') return String(value)
	return fallback
}

function optionalString(value: unknown): string | undefined {
	const text = stringParam(value, '').trim()
	return text || undefined
}

function numericParam(value: unknown): number | undefined {
	if (typeof value === 'number' && Number.isFinite(value)) return value
	if (typeof value !== 'string' || !value.trim()) return undefined
	const parsed = parseFloat(value)
	return Number.isFinite(parsed) ? parsed : undefined
}

function booleanParam(value: unknown): boolean | undefined {
	if (typeof value === 'boolean') return value
	if (value === 'true') return true
	if (value === 'false') return false
	return undefined
}

function isHttpUrl(value: string): boolean {
	return /^https?:\/\//i.test(value)
}

function responseJson(resp: { text?: string; json?: unknown }): unknown {
	try {
		const json = resp.json
		if (json !== undefined && json !== null) return json
	} catch {
		// Obsidian may throw here when a gateway returns a non-JSON error body.
	}
	try {
		return resp.text ? JSON.parse(resp.text) : null
	} catch {
		return null
	}
}

function parseProviderError(label: string, resp: { status: number; text?: string; json?: unknown }): string {
	const body = asRecord(responseJson(resp))
	const error = asRecord(body?.error)
	const detail = error?.message || body?.error || body?.message || body?.detail || resp.text
	const msg = stringParam(detail, `HTTP ${resp.status}`).trim() || `HTTP ${resp.status}`
	const code = stringParam(error?.code || error?.type || body?.code, '')
	return `${label}: ${code ? code + ' — ' : ''}${msg}`
}

function extensionForMime(mimeType: string): string {
	if (mimeType.includes('webp')) return 'webp'
	if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg'
	if (mimeType.includes('png')) return 'png'
	if (mimeType.includes('wav')) return 'wav'
	if (mimeType.includes('mp4') || mimeType.includes('aac')) return 'm4a'
	if (mimeType.includes('ogg') || mimeType.includes('opus')) return 'ogg'
	if (mimeType.includes('flac')) return 'flac'
	if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'mp3'
	return 'bin'
}

function dataUriToBytes(dataUri: string): { bytes: Uint8Array; ext: string; mimeType: string } | null {
	const match = dataUri.match(/^data:([^;]+);base64,(.+)$/)
	if (!match) return null
	const mime = match[1]
	return {
		bytes: Uint8Array.from(atob(match[2]), c => c.charCodeAt(0)),
		ext: extensionForMime(mime),
		mimeType: mime,
	}
}

function copyToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(bytes.byteLength)
	copy.set(bytes)
	return copy.buffer
}

async function sleep(ms: number): Promise<void> {
	return new Promise(r => window.setTimeout(r, ms))
}

function imageExtFromUrl(url: string): string {
	const clean = url.split('?')[0].toLowerCase()
	if (clean.endsWith('.webp')) return 'webp'
	if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'jpg'
	return 'png'
}

function videoExtFromUrl(url: string): string {
	const clean = url.split('?')[0].toLowerCase()
	if (clean.endsWith('.mov')) return 'mov'
	if (clean.endsWith('.webm')) return 'webm'
	return 'mp4'
}

// ── OpenAI image response: data[0].url or data[0].b64_json ──
function extractImageSource(data: unknown): string {
	const body = asRecord(data)
	const first = asRecord(asArray(body?.data)[0])
	const url = stringParam(first?.url, '').trim()
	if (url) return url
	const b64 = stringParam(first?.b64_json, '').trim()
	if (b64) return `data:image/png;base64,${b64}`
	return ''
}

// ── OpenAI video task: { id, status, metadata: { url } } ──
function unwrapData(data: unknown): JsonRecord {
	const body = asRecord(data) || {}
	return asRecord(body.data) || body
}

function extractTaskId(data: unknown): string {
	const body = asRecord(data)
	const nested = asRecord(body?.data)
	return stringParam(body?.id || body?.task_id || nested?.id || nested?.task_id, '').trim()
}

function extractStatus(data: unknown): string {
	return stringParam(unwrapData(data).status, '').trim()
}

function extractVideoUrl(data: unknown): string {
	const body = unwrapData(data)
	const metadata = asRecord(body.metadata)
	for (const value of [metadata?.url, metadata?.result_url, body.url, body.video_url, body.result_url]) {
		const url = stringParam(value, '').trim()
		if (url) return url
	}
	return ''
}

function extractFailure(data: unknown, fallback: string): string {
	const body = unwrapData(data)
	const error = asRecord(body.error)
	const code = stringParam(error?.code, '').trim()
	const errorMessage = stringParam(error?.message, '').trim()
	if ((body.model === 'sv-seedance-2.5' || body.model === 'sv-seedance-2.6') && code && errorMessage) return `${code} — ${errorMessage}`
	for (const value of [body.fail_reason, body.error_message, error?.message]) {
		const msg = stringParam(value, '').trim()
		if (msg) return msg
	}
	return fallback
}

function extractImageTaskFailure(data: unknown, fallback: string): string {
	const body = unwrapData(data)
	const errorValue = body.error
	if (typeof errorValue === 'string' && errorValue.trim()) return errorValue.trim()
	const error = asRecord(errorValue)
	for (const value of [body.fail_reason, body.error_message, error?.message, body.message]) {
		const msg = stringParam(value, '').trim()
		if (msg) return msg
	}
	return fallback
}

function shouldFallbackToSyncImage(resp: { status: number; text?: string; json?: unknown }): boolean {
	if (resp.status === 404 || resp.status === 405) return true
	if (resp.status !== 400) return false
	const body = asRecord(resp.json) || (() => {
		try { return asRecord(JSON.parse(resp.text || '')) } catch { return null }
	})()
	const message = stringParam(body?.error || body?.message || resp.text, '').toLowerCase()
	return message.includes('async image tasks are only supported for apimart channels')
		|| message.includes('only supported for apimart')
}

// Reference media is delivered to the gateway as public URLs or provider asset:// ids.
// http(s) inputs and asset:// refs pass through unchanged (asset:// is produced by the
// gateway asset-registration flow, see svnewapi-asset-flow.ts); data URIs (any modality
// — image/audio/video) are uploaded to the relay.
async function uploadRefMedia(label: string, ref: string): Promise<string> {
	if (isHttpUrl(ref) || ref.startsWith('asset://')) return ref
	const decoded = dataUriToBytes(ref)
	if (!decoded) throw new Error(`${label}: unsupported reference media format`)
	return uploadRef(undefined, copyToArrayBuffer(decoded.bytes), `ref.${decoded.ext}`, decoded.mimeType)
}

function resolveSvImageModelId(modelId: string, variant: unknown): string {
	if (modelId !== SV_IMAGE_GPT_25) return modelId
	const selected = stringParam(variant).trim().toLowerCase()
	return `${SV_IMAGE_GPT_25}-${selected === 'sunburst' ? 'sunburst' : 'flare'}`
}

function isGptImage25(modelId: string): boolean {
	return modelId === `${SV_IMAGE_GPT_25}-flare` || modelId === `${SV_IMAGE_GPT_25}-sunburst`
}

/** New URL-only channels cannot consume provider-native asset ids or private URLs. */
function requirePublicMediaUrl(value: string, httpsOnly = false): string {
	let url: URL
	try { url = new URL(value) } catch { throw new Error('SVRouter: reference media needs a public HTTP(S) URL.') }
	const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
	const privateV4 = /^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
	const privateV6 = host.includes(':') && /^(?:::|fc|fd|fe[89ab])/.test(host)
	if (!(httpsOnly ? url.protocol === 'https:' : ['https:', 'http:'].includes(url.protocol)) || url.username || url.password
		|| (httpsOnly && url.port && url.port !== '443') || (!host.includes('.') && !host.includes(':'))
		|| host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || privateV4 || privateV6) {
		throw new Error(`SVRouter: reference media needs a public ${httpsOnly ? 'HTTPS' : 'HTTP(S)'} URL reachable upstream.`)
	}
	return value
}

function validateUrlReference(ref: string, httpsOnly = false, imageOnly = false): void {
	if (typeof ref !== 'string') throw new Error('SVRouter: reference media must be a URL or data URI.')
	if (ref.startsWith(imageOnly ? 'data:image/' : 'data:')) return
	requirePublicMediaUrl(ref, httpsOnly)
}

function validateGpt25Options(params: JsonRecord, refs: string[]): void {
	if (refs.length > 16) throw new Error('SVRouter GPT Image 2.5 supports up to 16 reference images.')
	const format = stringParam(params.output_format, 'png')
	if (!['png', 'jpeg', 'webp'].includes(format)) throw new Error('SVRouter: output format must be PNG, JPEG or WebP.')
	if (params.background === 'transparent' && format === 'jpeg') throw new Error('SVRouter: transparent backgrounds require PNG or WebP.')
	if (params.output_compression !== undefined && (typeof params.output_compression !== 'number' || !Number.isInteger(params.output_compression) || params.output_compression < 0 || params.output_compression > 100)) {
		throw new Error('SVRouter: output compression must be an integer from 0 to 100.')
	}
	refs.forEach(ref => validateUrlReference(ref, false, true))
	if (params.mask_url !== undefined) {
		if (!refs.length) throw new Error('SVRouter: a mask requires a reference image.')
		validateUrlReference(stringParam(params.mask_url), false, true)
	}
}

function reactorOptions(params: JsonRecord, images: string[], audios: string[], videos: string[]): JsonRecord {
	for (const key of ['resolution', 'generate_audio', 'continue_from_clip_id']) {
		if (params[key] !== undefined) throw new Error(`Reactor parameter ${key} is unsupported for independent jobs.`)
	}
	if (images.length > 9) throw new Error('Reactor supports up to 9 reference images.')
	if (audios.length > 3) throw new Error('Reactor supports up to 3 reference audio files.')
	if (videos.length) throw new Error('Reactor does not support video references or continuation between jobs.')
	if (audios.length && !images.length) throw new Error('Reactor audio references require a reference image.')
	const mode = stringParam(params.genMode, 'text-to-video')
	if (!['text-to-video', 'first-frame', 'first-last-frame', 'image-ref'].includes(mode)) throw new Error('Reactor generation mode is unsupported.')
	if (mode !== 'text-to-video' && !images.length) throw new Error('Reactor reference modes require an image.')
	if (mode === 'first-last-frame' && images.length < 2) throw new Error('Reactor first-last-frame mode requires two images.')
	const seconds = Number(params.seconds ?? params.duration ?? 14.375)
	if (![5.875, 8, 10.125, 12.25, 14.375].includes(seconds)) throw new Error('Reactor duration must be 5.875, 8, 10.125, 12.25 or 14.375 seconds.')
	const canvas = stringParam(params.canvas ?? params.aspect_ratio ?? params.aspectRatio ?? params.ratio, '16:9')
	if (!['16:9', '1:1', '9:16', '4:3'].includes(canvas)) throw new Error('Reactor canvas ratio must be 16:9, 1:1, 9:16 or 4:3.')
	images.forEach(ref => validateUrlReference(ref, true, true))
	audios.forEach(ref => validateUrlReference(ref, true))
	const metadata: JsonRecord = { seconds, canvas }
	if (params.seed !== undefined) {
		if (typeof params.seed === 'boolean' || !Number.isSafeInteger(Number(params.seed))) throw new Error('Reactor seed must be an integer.')
		metadata.seed = Number(params.seed)
	}
	return metadata
}

function reactorPrompt(prompt: string): string {
	return prompt.replace(/@Image(\d+)\b/g, '<Picture $1>').replace(/@Audio(\d+)\b/g, '<Audio $1>')
}

export class SvNewApiImageProvider implements ImageProvider {
	name = 'SVRouter'
	private apiKey: string
	private app: App
	private outputDir: string
	private baseUrl: string

	constructor(apiKey: string, app: App, outputDir: string, baseUrl: string) {
		this.apiKey = apiKey
		this.app = app
		this.outputDir = outputDir
		this.baseUrl = baseUrl.replace(/\/$/, '')
	}

	async generateImage(prompt: string, params?: Record<string, unknown>, catalogModelId?: string): Promise<GenerateImageResult | PendingImage> {
		const modelId = resolveSvImageModelId(stringParam(params?.modelId), params?.variant)
		if (!modelId) throw new Error('SV NewAPI image: modelId required')
		const gpt25 = isGptImage25(modelId)

		const refImages: string[] = Array.isArray(params?.refImages) ? params.refImages as string[] : []
		if (gpt25) validateGpt25Options(params || {}, refImages)
		if (SV_IMAGE_RECOVERABLE_BANANA_RE.test(modelId)) {
			if (!prompt.trim()) throw new Error('Nano Banana requires a prompt.')
			if (refImages.length > 14) throw new Error('Nano Banana accepts up to 14 reference images.')
			if (params?.background === 'transparent') throw new Error('Transparent background is only supported by the Gemini provider for Nano Banana 3.')
		}
		const body: JsonRecord = { model: modelId, prompt, n: 1 }
		// Nano Banana (Pro, 2, 3) expects the gateway's Google/APIMart shape:
		// aspect-ratio `size` plus a 512/1k/2k/4k `resolution` tier. Seedream needs
		// its own larger size map (the Ark upstream rejects the smaller generic
		// sizes). Everything else takes an OpenAI pixel `size`.
		if (SV_IMAGE_BANANA_RE.test(modelId)) {
			body.size = stringParam(params?.aspectRatio, '1:1')
			const tier = stringParam(params?.imageSize ?? params?.resolution, '1K').toLowerCase()
			body.resolution = tier === 'auto' ? '1k' : tier
		} else if (SV_IMAGE_GPT_RE.test(modelId)) {
			// Both sv-gpt-image-2 and sv-gpt-image-2-official route to the APIMart channel,
			// which takes an aspect-ratio `size` plus a 1k/2k/4k `resolution` clarity tier
			// (same shape as the direct APIMart provider) and bills per quality × resolution —
			// so send the tier explicitly rather than a derived pixel size.
			body.size = stringParam(params?.aspectRatio, '1:1')
			const tier = stringParam(params?.imageSize ?? params?.resolution, '2K').toLowerCase()
			body.resolution = tier === 'auto' ? '2k' : tier
		} else if (gpt25) {
			body.size = stringParam(params?.size ?? params?.aspectRatio, '1:1')
			body.resolution = stringParam(params?.resolution ?? params?.imageSize, '2k').toLowerCase()
		} else if (catalogModelId === 'seedream-5.5' || modelId === SV_IMAGE_SEEDREAM_55) {
			Object.assign(body, seedream55Options(params, refImages.length))
		} else if (SV_IMAGE_SEEDREAM_RE.test(modelId)) {
			body.size = resolveSeedreamImageSize(
				stringParam(params?.resolution ?? params?.imageSize, '2K'),
				stringParam(params?.aspectRatio, '1:1'),
			)
			// `standard` is the upstream default, so only `fast` is sent, as on the direct route.
			if (modelId === SV_IMAGE_SEEDREAM_5_PRO && params?.optimizeMode === 'fast') {
				body.optimize_prompt_options = { mode: 'fast' }
			}
		} else {
			body.size = resolveOpenAIImageSize({
				...params,
				imageSize: params?.imageSize ?? params?.resolution,
			})
		}
		// Within GPT Image 2, only the official route honors `quality`; GPT Image 2.5
		// forwards its additional quality tiers in the separate branch below.
		// Plain sv-gpt-image-2's upstream rejects the model UI's OpenAI-style enum
		// ("invalid quality: medium, allowed: standard/hd/4k/ultra/high"), so omit it there
		// and let that upstream default the quality.
		if (modelId === SV_IMAGE_GPT_OFFICIAL) {
			const quality = optionalString(params?.quality)
			if (quality) body.quality = quality
		}
		if (gpt25) {
			for (const key of ['quality', 'background', 'moderation', 'output_format', 'output_compression']) {
				if (params?.[key] !== undefined) body[key] = params[key]
			}
		}
		if (refImages.length > 0) {
			const imageUrls = await Promise.all(refImages.map(ref => uploadRefMedia('SV NewAPI image', ref)))
			if (!gpt25) body.image = imageUrls
			if (gpt25) imageUrls.forEach(url => requirePublicMediaUrl(url))
			body.image_urls = imageUrls
		}

		if (gpt25 && params?.mask_url !== undefined) body.mask_url = requirePublicMediaUrl(await uploadRefMedia('SVRouter image mask', stringParam(params.mask_url)))

		return this.generateImageAsync(body, SV_IMAGE_RECOVERABLE_BANANA_RE.test(modelId))
	}

	private async generateImageAsync(body: JsonRecord, recoverable: boolean): Promise<GenerateImageResult | PendingImage> {
		const resp = await requestUrl({
			url: `${this.baseUrl}/v1/images/tasks`,
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.apiKey}` },
			throw: false,
			body: JSON.stringify(body),
		})

		if (!recoverable && shouldFallbackToSyncImage(resp)) return this.generateImageSync(body)
		if (resp.status >= 400) throw new Error(parseProviderError('SV NewAPI image task', resp))

		const taskId = extractTaskId(resp.json)
		if (recoverable && taskId) return { done: false, taskId }
		const immediateSource = extractImageSource(resp.json)
		if (immediateSource) return this.saveImage(immediateSource)
		if (!taskId) throw new Error('SV NewAPI image task: task id was not returned')
		return this.pollImageTask(taskId)
	}

	async checkImageStatus(apiModelId: string, taskId: string, onProgress?: (phase: 'downloading') => void): Promise<ImageCheckResult> {
		if (!SV_IMAGE_RECOVERABLE_BANANA_RE.test(apiModelId)) throw new TaskPollingError('This gateway image route does not support recovery.', 'attention')
		const resp = await pollRequest({
			url: `${this.baseUrl}/v1/images/tasks/${encodeURIComponent(taskId)}`,
			method: 'GET',
			headers: { Authorization: `Bearer ${this.apiKey}` },
		})
		const status = extractStatus(resp.json).toUpperCase()
		if (FAILED_STATUSES.has(status)) throw new TaskPollingError(`SVRouter image task: ${extractImageTaskFailure(resp.json, 'task failed')}`, 'terminal')
		if (!DONE_STATUSES.has(status)) {
			assertPendingStatus(status)
			return { done: false, taskId }
		}
		const source = extractImageSource(resp.json)
		if (!source.startsWith('https://')) throw new TaskPollingError('Completed task has no valid image URL.', 'attention')
		onProgress?.('downloading')
		const { arrayBuffer } = await pollRequest({ url: source })
		const receivedAt = Date.now()
		const mime = sniffImageMime(arrayBuffer)
		if (!mime) throw new TaskPollingError('The result could not be recognized as an image.', 'attention')
		const filePath = `${this.outputDir}/svnewapi_${encodeURIComponent(taskId)}.${extensionForMime(mime)}`
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(this.outputDir)) await adapter.mkdir(this.outputDir)
		await writeTaskResult(adapter, filePath, arrayBuffer)
		return { done: true, filePath, receivedAt }
	}

	private async generateImageSync(body: JsonRecord): Promise<GenerateImageResult> {
		const resp = await requestUrl({
			url: `${this.baseUrl}/v1/images/generations`,
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.apiKey}` },
			throw: false,
			body: JSON.stringify(body),
		})
		if (resp.status >= 400) throw new Error(parseProviderError('SV NewAPI image', resp))

		const source = extractImageSource(resp.json)
		if (!source) throw new Error('SV NewAPI image: no image in response')
		return this.saveImage(source)
	}

	private async pollImageTask(taskId: string): Promise<GenerateImageResult> {
		await sleep(IMAGE_TASK_FIRST_POLL_DELAY_MS)
		const deadline = Date.now() + IMAGE_TASK_MAX_WAIT_MS - IMAGE_TASK_FIRST_POLL_DELAY_MS

		while (Date.now() < deadline) {
			const resp = await requestUrl({
				url: `${this.baseUrl}/v1/images/tasks/${encodeURIComponent(taskId)}`,
				method: 'GET',
				headers: { 'Authorization': `Bearer ${this.apiKey}` },
				throw: false,
			})
			if (resp.status >= 400) throw new Error(parseProviderError('SV NewAPI image task', resp))

			const status = extractStatus(resp.json).toUpperCase()
			const source = extractImageSource(resp.json)
			if (DONE_STATUSES.has(status) || source) {
				if (!source) throw new Error('SV NewAPI image task: completed task has no image URL')
				return this.saveImage(source)
			}
			if (FAILED_STATUSES.has(status)) {
				throw new Error(`SV NewAPI image task: ${extractImageTaskFailure(resp.json, 'task failed')}`)
			}

			await sleep(IMAGE_TASK_POLL_INTERVAL_MS)
		}
		throw new Error(`SV NewAPI image task: timed out after ${IMAGE_TASK_MAX_WAIT_MS / 1000}s`)
	}

	private async saveImage(source: string): Promise<GenerateImageResult> {
		const receivedAt = Date.now()
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(this.outputDir)) await adapter.mkdir(this.outputDir)

		if (/^data:image\//i.test(source)) {
			const decoded = dataUriToBytes(source)
			if (!decoded) throw new Error('SV NewAPI image: invalid data URI')
			const filePath = `${this.outputDir}/svnewapi_${Date.now()}.${decoded.ext}`
			await adapter.writeBinary(filePath, copyToArrayBuffer(decoded.bytes))
			return { filePath, receivedAt }
		}

		if (!isHttpUrl(source)) throw new Error('SV NewAPI image: unsupported image source')
		const imageResp = await requestUrl({ url: source })
		const downloadedAt = Date.now()
		const mime = stringParam(imageResp.headers?.['content-type'] || imageResp.headers?.['Content-Type']).split(';')[0].toLowerCase()
		const ext = ['image/png', 'image/jpeg', 'image/webp'].includes(mime) ? extensionForMime(mime) : imageExtFromUrl(source)
		const filePath = `${this.outputDir}/svnewapi_${Date.now()}.${ext}`
		await adapter.writeBinary(filePath, imageResp.arrayBuffer)
		return { filePath, receivedAt: downloadedAt }
	}
}

export class SvNewApiVideoProvider implements VideoProvider {
	name = 'SVRouter'
	private apiKey: string
	private app: App
	private outputDir: string
	private baseUrl: string

	constructor(apiKey: string, app: App, outputDir: string, baseUrl: string) {
		this.apiKey = apiKey
		this.app = app
		this.outputDir = outputDir
		this.baseUrl = baseUrl.replace(/\/$/, '')
	}

	async generateVideo(prompt: string, params?: Record<string, unknown>, context?: VideoGenerationContext): Promise<GenerateVideoResult> {
		const modelId = stringParam(params?.modelId)
		if (!modelId) throw new Error('SV NewAPI video: modelId required')

		const reactor = context?.catalogModelId === 'fast-h3-omni'
		if (modelId === SV_VIDEO_REACTOR && !reactor) throw new Error('Reactor requires its catalog model identity.')
		const refImages: string[] = Array.isArray(params?.refImages) ? params.refImages as string[] : []
		const refAudios: string[] = Array.isArray(params?.refAudios) ? params.refAudios as string[] : []
		const refVideos: string[] = Array.isArray(params?.refVideos) ? params.refVideos as string[] : []
		if (reactor) reactorOptions(params || {}, refImages, refAudios, refVideos)
		if (modelId === SV_VIDEO_HAPPYWAN) {
			if (context?.catalogModelId !== HAPPYWAN_ID) throw new Error('SVRouter Happywan requires its catalog model identity.')
			// Validate before uploading references or submitting.
			buildHappywanBody(modelId, prompt, params || {}, optionalString(params?.genMode || params?.gen_mode || params?.mode), refImages, refAudios, refVideos)
		}
		const prepareRef = (ref: string) => withTimeout(uploadRefMedia('SV NewAPI video', ref), 180000, new Error('Reference upload timed out after 3 minutes. Video generation has not started.'))
		const imageUrls = await Promise.all(refImages.map(prepareRef))
		const audioUrls = await Promise.all(refAudios.map(prepareRef))
		const videoUrls = await Promise.all(refVideos.map(prepareRef))
		const body = reactor
			? this.buildReactorBody(modelId, prompt, params || {}, imageUrls, audioUrls, videoUrls)
			: buildVideoBody(modelId, prompt, params || {}, imageUrls, audioUrls, videoUrls)
		return this.submitTask(body)
	}

	async generateVideoFromDraft(draft: SeedanceDraftMetadata, resolution: SeedanceFinalResolution = '1080p'): Promise<GenerateVideoResult> {
		if (resolution !== '1080p') throw new Error('SVRouter draft finalization supports only 1080p.')
		return this.submitTask(buildSeedanceFinalBody(draft))
	}

	private async submitTask(body: JsonRecord): Promise<GenerateVideoResult> {
		const resp = await withTimeout(requestUrl({
			url: `${this.baseUrl}/v1/videos`,
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.apiKey}` },
			throw: false,
			body: JSON.stringify(body),
		}), 90000, new Error('SVRouter did not confirm video submission within 90 seconds. The request may have been accepted; check the provider before submitting again.'))
		if (resp.status >= 400) throw new Error(parseProviderError('SV NewAPI video', resp))

		const taskId = extractTaskId(resp.json)
		if (!taskId) throw new Error('SV NewAPI video: task id was not returned')
		return { done: false, taskId }
	}

	private buildReactorBody(modelId: string, prompt: string, params: JsonRecord, images: string[], audios: string[], videos: string[]): JsonRecord {
		const metadata = reactorOptions(params, images, audios, videos)
		if (images.length) metadata.reference_images = images
		if (audios.length) metadata.reference_audios = audios
		if (params.genMode === 'first-frame' || params.genMode === 'first-last-frame') metadata.first_frame_image = images[0]
		if (params.genMode === 'first-last-frame') metadata.last_frame_image = images[1]
		return { model: modelId, prompt: reactorPrompt(prompt), metadata }
	}

	async checkStatus(taskId: string, onProgress?: (phase: 'downloading') => void): Promise<GenerateVideoResult> {
		const resp = await pollRequest({
			url: `${this.baseUrl}/v1/videos/${encodeURIComponent(taskId)}`,
			method: 'GET',
			headers: { 'Authorization': `Bearer ${this.apiKey}` },
			throw: false,
		})
		if (resp.status >= 400) throw new Error(parseProviderError('SV NewAPI video', resp))

		const normalized = extractStatus(resp.json).toUpperCase()
		const videoUrl = extractVideoUrl(resp.json)
		const model = stringParam(unwrapData(resp.json).model)
		if (model === SV_VIDEO_REACTOR || model === 'reactor/fast-h3-omni') {
			if (FAILED_STATUSES.has(normalized)) throw new TaskPollingError(`SVRouter Reactor: ${extractFailure(resp.json, 'task failed')}`, 'terminal')
			if (DONE_STATUSES.has(normalized)) {
				onProgress?.('downloading')
				const contentUrl = `${this.baseUrl}/v1/videos/${encodeURIComponent(taskId)}/content`
				return { done: true, filePath: await this.downloadVideo(contentUrl, true) }
			}
			assertPendingStatus(normalized)
			return { done: false, taskId }
		}
		if (DONE_STATUSES.has(normalized) || videoUrl) {
			if (!videoUrl) throw new Error('SV NewAPI video: completed task has no video URL')
			onProgress?.('downloading')
			return { done: true, filePath: await this.downloadVideo(videoUrl) }
		}
		if (FAILED_STATUSES.has(normalized)) {
			throw new TaskPollingError(`SV NewAPI video: ${extractFailure(resp.json, 'task failed')}`, 'terminal')
		}
		assertPendingStatus(normalized)
		return { done: false, taskId }
	}

	private async downloadVideo(url: string, authenticated = false): Promise<string> {
		const resp = await pollRequest({ url, ...(authenticated ? { headers: { Authorization: `Bearer ${this.apiKey}` } } : {}) }, 180000)
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(this.outputDir)) await adapter.mkdir(this.outputDir)
		const filePath = `${this.outputDir}/svnewapi_video_${Date.now()}.${videoExtFromUrl(url)}`
		await writeTaskResult(adapter, filePath, resp.arrayBuffer)
		return filePath
	}
}

/**
 * The gateway forwards to different upstreams that disagree on where params live:
 * Seedance (byteplus, Ark) reads ratio/duration/watermark from a `metadata` object and
 * builds an Ark `content[]` from the top-level `images`/`audios`/`videos` arrays (each
 * tagged with a reference role). The fal-routed models (kling/grok/veo/sora) take the
 * top-level `images` array plus top-level params; the gateway picks the fal sub-endpoint
 * by input shape (e.g. grok: 2+ images -> reference-to-video, a video -> extend-video).
 */
function buildVideoBody(
	modelId: string,
	prompt: string,
	params: Record<string, unknown>,
	imageUrls: string[],
	audioUrls: string[],
	videoUrls: string[],
): JsonRecord {
	const body: JsonRecord = { model: modelId, prompt }
	const ratio = optionalString(params.ratio || params.aspect_ratio || params.aspectRatio)
	const duration = optionalString(params.duration || params.durationSeconds)
	const resolution = optionalString(params.resolution)
	const genMode = optionalString(params.genMode || params.gen_mode || params.mode)
	const outputFormat = optionalString(params.output_format || params.outputFormat)

	if (modelId === SV_VIDEO_HAPPYWAN) return buildHappywanBody(modelId, prompt, params, genMode, imageUrls, audioUrls, videoUrls)
	if (SV_VIDEO_SEEDANCE_RE.test(modelId)) {
		const metadata: JsonRecord = { watermark: false }
		if (genMode) {
			body.mode = genMode
			metadata.genMode = genMode
		}
		if (ratio) metadata.ratio = ratio
		if (duration) metadata.duration = duration === '-1' ? -1 : parseInt(duration, 10)
		if (resolution === 'draft') {
			if (modelId !== SV_VIDEO_SEEDANCE_25) throw new Error('Draft resolution is only supported by Seedance 2.5.')
			// The gateway marks the task as a draft so a later request can finalize it by task id.
			metadata.draft = true
			metadata.resolution = '480p'
		} else if (resolution) {
			metadata.resolution = resolution
		}
		if (params.generate_audio !== undefined) metadata.generate_audio = params.generate_audio !== false && params.generate_audio !== 'false'
		if (outputFormat) metadata.output_format = outputFormat
		body.metadata = metadata
		// The gateway converts each entry to an Ark content[] reference part
		// (image_url/reference_image, audio_url/reference_audio, video_url/reference_video).
		// Without these, refs are dropped and seedance runs as pure text-to-video.
		if (imageUrls.length) body.images = imageUrls
		if (audioUrls.length) body.audios = audioUrls
		if (videoUrls.length) body.videos = videoUrls
	} else {
		if (resolution === 'draft') throw new Error('Draft resolution is only supported by Seedance 2.5.')
		// Send the full ordered images array (plural) so the gateway can do first-frame,
		// first-last-frame, or multi-image reference modes; `videos` enables video-extend.
		if (imageUrls.length) body.images = imageUrls
		if (videoUrls.length) body.videos = videoUrls
		if (ratio) body.aspect_ratio = ratio
		if (duration && duration !== '-1') body.duration = duration
		if (resolution) body.resolution = resolution
	}
	return body
}

/**
 * Happywan through the gateway's Model Studio channel. The gateway maps `mode` and the
 * ordered `images`/`videos`/`audios` to first_frame/last_frame or reference_* media, so
 * the canvas mode must be explicit. Frame modes always use the adaptive ratio, and the
 * prompt may be empty when media are connected.
 */
function buildHappywanBody(
	modelId: string,
	prompt: string,
	params: Record<string, unknown>,
	genMode: string | undefined,
	imageUrls: string[],
	audioUrls: string[],
	videoUrls: string[],
): JsonRecord {
	const mode = genMode || (imageUrls.length + audioUrls.length + videoUrls.length ? 'reference-to-video' : 'text-to-video')
	const frames = mode === 'first-frame' || mode === 'first-last-frame'
	validateDashScopeHappywanInputs(prompt, mode, { images: imageUrls, audios: audioUrls, videos: videoUrls, pdfs: stringArray(params.refPdfs) })
	const version = optionalString(params.version) || 'standard'
	if (version !== 'standard') throw new Error('SVRouter Happywan supports Standard only. Select direct Model Studio for Prime.')
	const resolution = (optionalString(params.resolution) || '1080p').toLowerCase()
	if (!HAPPYWAN_RESOLUTIONS.includes(resolution)) throw new Error('SVRouter Happywan supports only 480p, 720p and 1080p.')
	const rawDuration = optionalString(params.duration ?? params.durationSeconds) || '5'
	const duration = rawDuration === 'auto' || rawDuration === '-1' ? -1 : Number(rawDuration)
	if (duration !== -1 && (!Number.isInteger(duration) || duration < 2 || duration > 45)) {
		throw new Error('SVRouter Happywan duration must be Auto or a whole number from 2 to 45 seconds.')
	}
	const ratio = optionalString(params.aspect_ratio || params.aspectRatio || params.ratio) || 'adaptive'
	if (!frames && !HAPPYWAN_RATIOS.includes(ratio)) throw new Error('SVRouter Happywan aspect ratio is not supported.')
	const metadata: JsonRecord = {
		resolution,
		ratio: frames ? 'adaptive' : ratio,
		audio: params.generate_audio !== false && params.generate_audio !== 'false',
		watermark: params.watermark === true || params.watermark === 'true',
	}
	const body: JsonRecord = { model: modelId, mode, duration, metadata }
	if (prompt.trim()) body.prompt = prompt
	if (imageUrls.length) body.images = imageUrls
	if (videoUrls.length) body.videos = videoUrls
	if (audioUrls.length) body.audios = audioUrls
	return body
}

/**
 * Seedance 2.5 final video from an SVRouter draft. The gateway resolves the public
 * draft task id to the upstream draft and rejects anything the draft already fixed
 * (prompt, references, duration, ratio, seed, audio), so send only output settings.
 */
export function buildSeedanceFinalBody(draft: SeedanceDraftMetadata): JsonRecord {
	const source = decodeSeedanceDraft(draft)
	if (!source || source.providerId !== 'svnewapi') throw new Error('SVRouter: invalid Seedance draft metadata.')
	return {
		model: source.apiModelId,
		metadata: { draft_task_id: source.taskId, resolution: '1080p', output_format: source.outputFormat, watermark: false },
	}
}

export class SvNewApiAudioProvider implements AudioProvider {
	name = 'SVRouter'
	private apiKey: string
	private app: App
	private outputDir: string
	private baseUrl: string

	constructor(apiKey: string, app: App, outputDir: string, baseUrl: string) {
		this.apiKey = apiKey
		this.app = app
		this.outputDir = outputDir
		this.baseUrl = baseUrl.replace(/\/$/, '')
	}

	async generateAudio(prompt: string, options: { mode: AudioMode, modelId?: string, [k: string]: unknown }): Promise<GenerateAudioResult> {
		const modelId = options.modelId
		if (!modelId) throw new Error('SV NewAPI audio: modelId required')
		if (modelId === SV_AUDIO_SEED_AUDIO) return this.generateSeedAudio(prompt, options)

		const body: JsonRecord = { model: modelId, input: prompt }
		const metadata: JsonRecord = {}
		// Sound-effect models take no voice; TTS forwards the selected voice id/name.
		if (options.mode !== 'sound-effect') {
			const voice = optionalString(options.voice)
			if (voice) body.voice = voice
		}
		const speed = numericParam(options.speed)
		if (speed !== undefined) body.speed = speed

		if (options.mode === 'sound-effect') {
			const duration = numericParam(options.duration)
			if (duration !== undefined) metadata.duration_seconds = duration
		}

		const voiceSettings: JsonRecord = {}
		const stability = numericParam(options.stability)
		const similarityBoost = numericParam(options.similarity_boost)
		const style = numericParam(options.style)
		const useSpeakerBoost = booleanParam(options.use_speaker_boost)
		if (stability !== undefined) voiceSettings.stability = stability
		if (similarityBoost !== undefined) voiceSettings.similarity_boost = similarityBoost
		if (style !== undefined) voiceSettings.style = style
		if (useSpeakerBoost !== undefined) voiceSettings.use_speaker_boost = useSpeakerBoost
		if (Object.keys(voiceSettings).length > 0) metadata.voice_settings = voiceSettings
		if (Object.keys(metadata).length > 0) body.metadata = metadata

		const resp = await requestUrl({
			url: `${this.baseUrl}/v1/audio/speech`,
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.apiKey}` },
			throw: false,
			body: JSON.stringify(body),
		})
		if (resp.status >= 400) throw new Error(parseProviderError('SV NewAPI audio', resp))

		const adapter = this.app.vault.adapter
		if (!await adapter.exists(this.outputDir)) await adapter.mkdir(this.outputDir)

		// The gateway 302-redirects /v1/audio/speech to the upstream media URL (e.g. fal.media),
		// and Obsidian's requestUrl does not reliably auto-follow. It may also (rarely) return a
		// JSON envelope wrapping the URL. Resolve both to the final binary audio response.
		const audioResp = await this.resolveAudioResponse(resp)
		const ext = extensionForMime(stringParam(audioResp.headers?.['content-type'] || audioResp.headers?.['Content-Type'], 'audio/mpeg'))
		const filePath = `${this.outputDir}/svnewapi_audio_${Date.now()}.${ext === 'bin' ? 'mp3' : ext}`
		await adapter.writeBinary(filePath, audioResp.arrayBuffer)
		return { filePath }
	}

	/**
	 * Seed Audio 1.5 through the gateway: the request body is the BytePlus body with the `sv-*`
	 * model, and a completed task's `result` is the BytePlus response, so both ends reuse the
	 * direct provider's builder and saver. Polling stays inside this call because a result can
	 * be several files (tracks, dubbed video), which the task queue cannot apply.
	 */
	private async generateSeedAudio(prompt: string, options: { mode: AudioMode, modelId?: string, [k: string]: unknown }): Promise<GenerateAudioResult> {
		const [refImages, refAudios, refVideos] = await Promise.all(['refImages', 'refAudios', 'refVideos'].map(key =>
			Promise.all(stringArray(options[key]).map(ref => uploadRefMedia('SVRouter Seed Audio', ref)))))
		const requestOptions = { ...options, refImages, refAudios, refVideos }
		const { body, format } = buildSeedAudioRequest(prompt, requestOptions)
		for (const url of [...refImages, ...refAudios, ...refVideos]) requirePublicMediaUrl(url)

		const resp = await withTimeout(requestUrl({
			url: `${this.baseUrl}/v1/audio/tasks`,
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.apiKey}` },
			throw: false,
			body: JSON.stringify(body),
		}), SEED_AUDIO_SUBMIT_TIMEOUT_MS, new Error('Seed Audio 1.5: The gateway did not accept the task within 90 seconds.'))
		if (resp.status >= 400) throw new Error(parseProviderError('SVRouter Seed Audio', resp))
		const taskId = extractTaskId(resp.json)
		if (!taskId) throw new Error('Seed Audio 1.5: The gateway did not return a task ID.')

		const deadline = Date.now() + SEED_AUDIO_MAX_WAIT_MS
		while (Date.now() < deadline) {
			await sleep(SEED_AUDIO_POLL_INTERVAL_MS)
			let poll
			try {
				poll = await pollRequest({
					url: `${this.baseUrl}/v1/audio/tasks/${encodeURIComponent(taskId)}`,
					headers: { 'Authorization': `Bearer ${this.apiKey}` },
					throw: false,
				}, 60000)
			} catch (error) {
				// Network blips and 5xx: keep checking the same task, never resubmit.
				if (error instanceof TaskPollingError && error.kind === 'retryable') continue
				throw error
			}
			if (poll.status >= 400) throw new Error(parseProviderError('SVRouter Seed Audio task', poll))
			const task = asRecord(poll.json) ?? {}
			const status = stringParam(task.status).toUpperCase()
			if (DONE_STATUSES.has(status)) {
				const result = asRecord(task.result)
				if (!result) throw new Error(`Seed Audio 1.5: Task ${taskId} completed without a result.`)
				return saveSeedAudioOutputs(this.app, this.outputDir, result, body, requestOptions, format)
			}
			if (FAILED_STATUSES.has(status)) {
				throw new Error(seedAudioErrorMessage(asRecord(task.error) ?? {}, `Task ${taskId} failed.`, { secret: this.apiKey }))
			}
		}
		throw new Error(`Seed Audio 1.5: Task ${taskId} did not finish within ${SEED_AUDIO_MAX_WAIT_MS / 60000} minutes.`)
	}

	private async resolveAudioResponse(resp: { status: number; headers?: Record<string, string>; json?: unknown; arrayBuffer: ArrayBuffer }): Promise<{ headers?: Record<string, string>; arrayBuffer: ArrayBuffer }> {
		if (resp.status >= 300 && resp.status < 400) {
			const location = stringParam(resp.headers?.['location'] || resp.headers?.['Location']).trim()
			if (!location) throw new Error('SV NewAPI audio: redirect without Location header')
			return requestUrl({ url: location })
		}
		const contentType = stringParam(resp.headers?.['content-type'] || resp.headers?.['Content-Type'])
		if (contentType.includes('application/json')) {
			const body = asRecord(resp.json)
			const url = stringParam(body?.url || asRecord(body?.data)?.url || asRecord(body?.audio)?.url, '').trim()
			if (!url) throw new Error(parseProviderError('SV NewAPI audio', resp))
			return requestUrl({ url })
		}
		return resp
	}
}

/* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- Resume strict linting after the runtime-shaped data boundary. */
