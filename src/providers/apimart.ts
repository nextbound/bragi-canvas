import { buildApimartViduRequest, VIDU_Q4_API_MODEL } from './apimart-vidu-payload'
import { classifyTaskError, writeTaskResult, pollRequest, TaskPollingError, assertPendingStatus, errorMessage } from '../task-errors'
/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- Obsidian Canvas internals and provider payloads are runtime-shaped data that this plugin narrows at use sites. */
import type { ImageProvider, GenerateImageResult, PendingImage, ImageCheckResult, GenerateVideoResult, VideoGenerationContext, VideoProvider } from './types'
import type { App } from 'obsidian'
import { requestUrl } from 'obsidian'
import { stringParam } from './params'
import { BUILTIN_BRAGI_RELAY } from './bragi-relay'
import { uploadRef } from './upload'
import { buildApimartKlingOmniRequest, KLING_OMNI_MODEL_ID } from './kling-omni-payload'
import { buildApimartKling4Request, KLING4_MODEL_ID } from './apimart-kling4-payload'
import { buildApimartKling45Request } from './apimart-kling45-payload'
import { KLING_45_APIMART_ID, KLING_45_PREVIEW_ID } from '../models/kling'
import { buildApimartMinimaxH3Request, MINIMAX_H3_MODEL_ID } from './apimart-minimax-h3-payload'
import { buildApimartSeedanceRequest, getApimartSeedanceModel } from './apimart-seedance-payload'
import { PIXVERSE_V7_ID } from '../models/pixverse'
import { buildApimartPixverseRequest } from './apimart-pixverse-payload'
import { buildApimartMuseVideoRequest, buildApimartMuseVideo2Request } from './apimart-muse-video-payload'
import { buildApimartMuseImageRequest } from './apimart-muse-image-payload'
import { MUSE_IMAGE_ID } from '../models/muse-image'
import { MUSE_VIDEO_ID, MUSE_VIDEO_2_ID } from '../models/muse-video'
import { buildApimartMidjourneyRequest, readApimartMidjourneyDetail, readApimartMidjourneyTaskImages } from './apimart-midjourney'
import { sniffImageMime } from './image-upload-prep'
import { recordValue } from '../runtime-values'
import { KLING_LONG_IMAGE_ID } from '../models/kling-long-image'
import { buildApimartKlingLongImageRequest } from './apimart-kling-long-image-payload'

/**
 * APIMart provider.
 *
 * APIMart image models share the same async flow:
 *   1. POST /v1/images/generations → { data: [{ task_id, status }] }
 *   2. GET  /v1/tasks/{task_id}    → polls; on "completed" returns result.images[0].url[0]
 *   3. Download that URL and write to the vault.
 *
 * Video models use the same task endpoint. Omni-Flash-Ext and MiniMax-H3
 * results are returned at result.videos[0].url (string or string array).
 */
const DEFAULT_MODEL = 'gpt-image-2'
const GPT_IMAGE_25_UMBRELLA = 'gpt-image-2.5'
const GPT_IMAGE_26_UMBRELLA = 'gpt-image-2.6'
const GPT_IMAGE_VARIANTS = new Set(['flare', 'sunburst'])
const GPT_IMAGE_26_MODELS = new Set(['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'])
const DEFAULT_VIDEO_MODEL = 'Omni-Flash-Ext'

const API_BASE = 'https://api.apimart.ai/v1'
const POLL_INTERVAL_MS = 3000
const FIRST_POLL_DELAY_MS = 10000
const MAX_WAIT_MS = 300000
const VIDEO_DURATIONS = new Set([4, 6, 8, 10])
const BRAGI_RELAY_BASE = BUILTIN_BRAGI_RELAY.endpoint.replace(/\/+$/, '')
const BRAGI_RELAY_PUBLIC_ORIGIN = 'https://cdn.bragi.now'
type RelayAssetKind = 'image' | 'video' | 'audio'

async function sleep(ms: number): Promise<void> {
	return new Promise(r => window.setTimeout(r, ms))
}

function stringifyDetail(value: unknown): string {
	if (typeof value === 'string') return value
	if (value == null) return ''
	try {
		return JSON.stringify(value)
	} catch {
		return 'unserializable error detail'
	}
}

function arrayParam(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : []
}

function parseApimartError(resp: { status: number; text?: string; json?: unknown }): string {
	const body = resp.json || (() => { try { return JSON.parse(resp.text || '') } catch { return null } })()
	const detail = body?.error?.message || body?.message || body?.error || resp.text || `HTTP ${resp.status}`
	const code = body?.error?.code || body?.code || body?.type || ''
	const msg = stringifyDetail(detail)
	return `${code ? code + ' — ' : ''}${msg}`
}

function firstUrl(value: unknown): string {
	if (typeof value === 'string') return value
	if (!Array.isArray(value)) return ''
	return value.find((item): item is string => typeof item === 'string' && item.length > 0) || ''
}

function videoExtension(url: string): string {
	const clean = url.split(/[?#]/)[0].toLowerCase()
	if (clean.endsWith('.mov')) return 'mov'
	if (clean.endsWith('.webm')) return 'webm'
	return 'mp4'
}

function isBragiRelayUrl(url: string): boolean {
	return url === BRAGI_RELAY_BASE || url.startsWith(`${BRAGI_RELAY_BASE}/`)
}

function isBragiRelayAssetUrl(ref: string): boolean {
	try {
		const url = new URL(ref)
		if (url.pathname === '/' || /^\/upload(?:\/|$)/i.test(url.pathname)) return false
		return ref.startsWith(`${BRAGI_RELAY_PUBLIC_ORIGIN}/`) || isBragiRelayUrl(ref)
	} catch {
		return false
	}
}

function extensionFromMime(mimeType: string, kind: RelayAssetKind): string {
	const mime = mimeType.split(';')[0].trim().toLowerCase()
	if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg'
	if (mime.includes('png')) return 'png'
	if (mime.includes('webp')) return 'webp'
	if (mime.includes('gif')) return 'gif'
	if (mime.includes('avif')) return 'avif'
	if (mime.includes('heic')) return 'heic'
	if (mime.includes('quicktime')) return 'mov'
	if (mime.includes('webm')) return 'webm'
	if (mime.includes('mp4')) return 'mp4'
	if (mime.includes('wav')) return 'wav'
	if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3'
	return kind === 'image' ? 'jpg' : kind === 'video' ? 'mp4' : 'mp3'
}

function extensionFromUrl(url: string, kind: RelayAssetKind): string {
	const clean = url.split(/[?#]/)[0].toLowerCase()
	const match = clean.match(/\.([a-z0-9]+)$/)
	if (match?.[1]) return match[1]
	return kind === 'image' ? 'jpg' : kind === 'video' ? 'mp4' : 'mp3'
}

function headerValue(headers: Record<string, string>, name: string): string {
	const target = name.toLowerCase()
	const key = Object.keys(headers).find(k => k.toLowerCase() === target)
	return key ? headers[key] : ''
}

function isGenericContentType(contentType: string): boolean {
	const mime = contentType.split(';')[0].trim().toLowerCase()
	return !mime || mime === 'application/octet-stream' || mime === 'binary/octet-stream'
}

/**
 * Only some APIMart image channels honor `quality`: the official GPT Image 2
 * channel and both builds of GPT Image 2.5 and 2.6.
 */
function honorsQuality(modelId: string): boolean {
	return modelId === 'gpt-image-2-official' || modelId.startsWith(GPT_IMAGE_25_UMBRELLA)
		|| GPT_IMAGE_26_MODELS.has(modelId)
}

/**
 * Each GPT Image 2.5 and 2.6 model ships as two upstream builds. The catalog carries
 * the umbrella id (which is not callable on its own) and the `variant` param
 * picks the build; anything unrecognized falls back to the faster one.
 */
function resolveApimartImageModelId(modelId: string, variant: unknown): string {
	if (modelId !== GPT_IMAGE_25_UMBRELLA && modelId !== GPT_IMAGE_26_UMBRELLA) return modelId
	const picked = stringParam(variant, '').trim().toLowerCase()
	return modelId + '-' + (GPT_IMAGE_VARIANTS.has(picked) ? picked : 'flare')
}

function fallbackMime(kind: RelayAssetKind, ext: string): string {
	if (kind === 'image') return ext === 'jpg' ? 'image/jpeg' : `image/${ext}`
	if (kind === 'video') return ext === 'mov' ? 'video/quicktime' : `video/${ext}`
	return ext === 'mp3' ? 'audio/mpeg' : `audio/${ext}`
}

export class APIMartProvider implements ImageProvider, VideoProvider {
	name = 'APIMart'
	private apiKey: string
	private app: App
	private outputDir: string

	constructor(apiKey: string, app: App, outputDir: string) {
		this.apiKey = apiKey
		this.app = app
		this.outputDir = outputDir
	}

	async generateImage(prompt: string, params?: Record<string, unknown>): Promise<GenerateImageResult | PendingImage> {
		const modelId = resolveApimartImageModelId(stringParam(params?.modelId, DEFAULT_MODEL), params?.variant)
		if (modelId === KLING_LONG_IMAGE_ID) {
			const body = buildApimartKlingLongImageRequest(prompt, params)
			body.image_urls = await Promise.all(body.image_urls.map(ref => this.ensureRelayUrl(ref, 'image')))
			return this.submitImage(body)
		}
		if (modelId === MUSE_IMAGE_ID) {
			const body = buildApimartMuseImageRequest(prompt, params)
			if (body.image_urls?.some(url => !isBragiRelayAssetUrl(url))) {
				throw new Error('Muse Image references must use Bragi Relay asset URLs.')
			}
			return this.submitImage(body)
		}
		const refImages = arrayParam(params?.refImages)
		if (modelId === 'midjourney') return this.generateMidjourney(prompt, params ?? {}, refImages)
		if (GPT_IMAGE_26_MODELS.has(modelId) && refImages.length > 16) {
			throw new Error('APIMart GPT Image 2.6 accepts up to 16 reference images.')
		}

		const size = stringParam(params?.aspectRatio, '1:1')
		const tier = stringParam(params?.imageSize, '2K')
		const resolution = tier === 'auto' ? '2k' : tier.toLowerCase()

		const body: Record<string, unknown> = {
			model: modelId,
			prompt,
			size,
			resolution,
			n: 1,
		}
		if (honorsQuality(modelId) && params?.quality) {
			body.quality = params.quality
		}
		if (refImages.length > 0) {
			body.image_urls = await Promise.all(refImages.slice(0, 16).map(ref => this.ensureRelayUrl(ref, 'image')))
		}
		return this.submitImage(body)
	}

	private async submitImage(body: Record<string, unknown>): Promise<GenerateImageResult> {
		const isMuseImage = body.model === MUSE_IMAGE_ID
		const submitResp = await requestUrl({
			url: `${API_BASE}/images/generations`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${this.apiKey}`,
			},
			body: JSON.stringify(body),
			...(isMuseImage ? { throw: false } : {}),
		})
		const submitData = submitResp.json
		if (isMuseImage) {
			if (submitResp.status >= 400) throw new Error(`APIMart Muse Image: ${parseApimartError(submitResp)}`)
			const { data } = recordValue(submitData)
			const taskId = Array.isArray(data) ? recordValue(data[0]).task_id : undefined
			if (typeof taskId !== 'string' || !taskId.trim()) throw new Error('APIMart Muse Image: no task_id in submit response.')
			return this.finishMuseImageTask(taskId)
		}
		const first = submitData?.data?.[0]
		if (!first) {
			throw new Error(`APIMart: unexpected submit response — ${JSON.stringify(submitData).substring(0, 200)}`)
		}

		// Some accounts may return the image synchronously (unlikely but supported)
		if (first.b64_json) {
			return this.writeB64(first.b64_json)
		}
		if (first.url) {
			return this.downloadAndWrite(first.url)
		}
		if (!first.task_id) {
			throw new Error(`APIMart: no task_id/url/b64_json in submit response`)
		}

		return this.downloadAndWrite(await this.readImageTaskUrl(first.task_id))
	}

	private async readImageTaskUrl(taskId: string, retryTransientErrors = false): Promise<string> {
		const result = await this.pollImageTask(taskId, MAX_WAIT_MS, retryTransientErrors)
		const imageUrl = firstUrl(result?.images?.[0]?.url)
		if (!imageUrl) throw new Error('APIMart: completed task has no image URL')
		return imageUrl
	}

	private async finishMuseImageTask(taskId: string): Promise<GenerateImageResult> {
		try {
			const url = await this.readImageTaskUrl(taskId, true)
			const { arrayBuffer } = await pollRequest({ url })
			const mime = sniffImageMime(arrayBuffer)
			if (!mime) throw new Error('The result could not be recognized as an image.')
			const fileName = `apimart_muse_${encodeURIComponent(taskId)}.${extensionFromMime(mime, 'image')}`
			return await this.writeBytes(new Uint8Array(arrayBuffer), Date.now(), fileName)
		} catch (error) {
			throw new Error(`APIMart Muse Image task ${taskId}: ${errorMessage(error)}`)
		}
	}

	private async generateMidjourney(prompt: string, params: Record<string, unknown>, refImages: string[]): Promise<PendingImage> {
		const body = buildApimartMidjourneyRequest(prompt, params, refImages)
		if (refImages.length) {
			const key = params.reference_kind === 'style' ? 'sref' : 'image_urls'
			body[key] = await Promise.all(refImages.map(ref => this.ensureRelayUrl(ref, 'image')))
		}
		const headers = { Authorization: `Bearer ${this.apiKey}` }
		const submit = await requestUrl({
			url: `${API_BASE}/midjourney/generations`, method: 'POST', contentType: 'application/json', headers,
			body: JSON.stringify(body), throw: false,
		})
		let submission: Record<string, unknown>
		try { submission = recordValue(submit.json) }
		catch { throw new Error(`APIMart Midjourney: Unexpected submit response (HTTP ${submit.status}).`) }
		if (submit.status >= 400 || submission.error) throw new Error(`APIMart Midjourney: ${parseApimartError({ status: submit.status, json: submission })}`)
		const { data } = submission
		const { task_id: taskId } = recordValue(Array.isArray(data) ? data[0] : data)
		if (typeof taskId !== 'string' || !taskId) throw new Error('APIMart Midjourney returned no task ID.')

		return { done: false, taskId }
	}

	async checkImageStatus(taskId: string, onProgress?: (phase: 'downloading') => void): Promise<ImageCheckResult> {
		const headers = { Authorization: `Bearer ${this.apiKey}` }
		try {
			const data = await this.readTask(taskId)
			if (data.status !== 'completed') return { done: false, taskId }
			onProgress?.('downloading')
			const unifiedUrls = readApimartMidjourneyTaskImages(data.result)
			let urls = unifiedUrls
			try {
				const detail = await pollRequest({ url: `${API_BASE}/midjourney/${encodeURIComponent(taskId)}`, headers })
				urls = readApimartMidjourneyDetail(detail.json, unifiedUrls)
			} catch (error) {
				if (!unifiedUrls.length) throw error
			}
			if (!urls.length) throw new Error('Completed task has no image URLs.')

			const adapter = this.app.vault.adapter
			if (!await adapter.exists(this.outputDir)) await adapter.mkdir(this.outputDir)
			const outputId = taskId.replace(/[^a-z\d_-]/gi, '_')
			const settled = await Promise.allSettled(urls.map(async (url, index) => {
				const response = await pollRequest({ url })
				const receivedAt = Date.now()
				const mime = sniffImageMime(response.arrayBuffer)
				if (!mime) throw new Error('Midjourney returned an invalid image.')
				const filePath = `${this.outputDir}/mj_${outputId}_${index + 1}.${extensionFromMime(mime, 'image')}`
				await writeTaskResult(adapter, filePath, response.arrayBuffer)
				return { filePath, receivedAt }
			}))
			const files = settled.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
			if (!files.length) throw new Error('Could not download any result images.')
			const [first, ...additionalImages] = files
			const warning = files.length === urls.length ? undefined : `Saved ${files.length} of ${urls.length} Midjourney images (task ${taskId}).`
			return { done: true, ...first, additionalImages, warning }
		} catch (error) {
			const cause = classifyTaskError(error)
			throw new TaskPollingError(`APIMart Midjourney task ${taskId}: ${cause.message}`, cause.kind, cause.retryAfterMs)
		}
	}

	async generateVideo(prompt: string, params?: Record<string, unknown>, context?: VideoGenerationContext): Promise<GenerateVideoResult> {
		const modelId = stringParam(params?.modelId, DEFAULT_VIDEO_MODEL)
		const seedanceModel = getApimartSeedanceModel(modelId)
		if (modelId.startsWith('seedance-') || context?.catalogModelId.startsWith('seedance-')) {
			if (!seedanceModel || (context && seedanceModel.id !== context.catalogModelId)) {
				throw new Error('APIMart Seedance requires the API model ID for the selected catalog model.')
			}
			return this.generateSeedance(buildApimartSeedanceRequest(seedanceModel, prompt, params ?? {}))
		}

		const genMode = stringParam(params?.genMode, '')
		if (modelId === PIXVERSE_V7_ID) return this.generatePixverse(prompt, params)
		if (modelId === MUSE_VIDEO_ID || modelId === MUSE_VIDEO_2_ID) return this.generateMuseVideo(modelId, prompt, params)
		if (modelId === VIDU_Q4_API_MODEL) return this.generateVidu(prompt, params)
		if (modelId === KLING_45_APIMART_ID || context?.catalogModelId === KLING_45_PREVIEW_ID) {
			if (modelId !== KLING_45_APIMART_ID || (context && context.catalogModelId !== KLING_45_PREVIEW_ID)) {
				throw new Error('APIMart Kling 4.5 Preview requires its matching catalog and API model IDs.')
			}
			return this.generateKling45(prompt, params)
		}
		if (modelId === KLING4_MODEL_ID) return this.generateKling4(prompt, params)
		if (modelId === MINIMAX_H3_MODEL_ID) {
			return this.generateMinimaxH3(prompt, params)
		}
		if (genMode === 'motion-control' || modelId.includes('motion-control')) {
			return this.generateMotionControl(prompt, modelId, params)
		}
		if (modelId === KLING_OMNI_MODEL_ID) {
			return this.generateKlingOmni(prompt, params)
		}

		const resolution = stringParam(params?.resolution, '720p').toLowerCase()
		const aspectRatio = stringParam(params?.aspect_ratio || params?.aspectRatio || params?.ratio, '16:9')
		const refImages = arrayParam(params?.refImages)
		const refVideos = arrayParam(params?.refVideos)

		if (refImages.length !== 0 && refImages.length !== 1 && refImages.length !== 3) {
			throw new Error('APIMart Omni-Flash-Ext supports 0, 1, or 3 reference images.')
		}
		if (refVideos.length > 1) {
			throw new Error('APIMart Omni-Flash-Ext supports at most 1 reference video.')
		}

		const body: Record<string, unknown> = {
			model: modelId,
			prompt,
			resolution,
			aspect_ratio: aspectRatio,
		}

		if (refVideos.length === 0) {
			const duration = Number.parseInt(stringParam(params?.duration || params?.durationSeconds, '6'), 10)
			if (!VIDEO_DURATIONS.has(duration)) {
				throw new Error('APIMart Omni-Flash-Ext duration must be one of 4, 6, 8, or 10 seconds.')
			}
			body.duration = duration
		}
		if (refImages.length > 0) {
			body.image_urls = await Promise.all(refImages.map(ref => this.ensureRelayUrl(ref, 'image')))
		}
		if (refVideos.length > 0) {
			body.video_urls = await Promise.all(refVideos.map(ref => this.ensureRelayUrl(ref, 'video')))
		}

		const resp = await requestUrl({
			url: `${API_BASE}/videos/generations`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${this.apiKey}`,
			},
			body: JSON.stringify(body),
			throw: false,
		})

		if (resp.status === 401 || resp.status === 403) throw new Error('APIMart: invalid API key')
		if (resp.status >= 400) throw new Error(`APIMart: ${parseApimartError(resp)}`)

		const submitData = resp.json
		const first = submitData?.data?.[0]
		const taskId = first?.task_id || first?.id
		if (!taskId) {
			throw new Error(`APIMart: no task_id in video submit response — ${JSON.stringify(submitData).substring(0, 200)}`)
		}
		return { done: false, taskId }
	}

	private async generateSeedance(body: ReturnType<typeof buildApimartSeedanceRequest>): Promise<GenerateVideoResult> {
		const references = [
			...(body.image_with_roles?.map(image => image.url) ?? []),
			...(body.image_urls ?? []),
			...(body.video_urls ?? []),
			...(body.audio_urls ?? []),
		]
		if (references.some(url => !isBragiRelayAssetUrl(url) || /\.pdf(?:[?#]|$)/i.test(url))) {
			throw new Error('APIMart Seedance references must use Bragi Relay media asset URLs.')
		}
		const response = await requestUrl({
			url: `${API_BASE}/videos/generations`,
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.apiKey}` },
			body: JSON.stringify(body),
			throw: false,
		})
		if (response.status === 401 || response.status === 403) throw new Error('APIMart: invalid API key')
		if (response.status >= 400) throw new Error(`APIMart Seedance: ${parseApimartError(response)}`)
		const data = recordValue(response.json).data
		const taskId = Array.isArray(data) ? recordValue(data[0]).task_id : undefined
		if (typeof taskId !== 'string' || !taskId.trim()) throw new Error('APIMart Seedance: no task_id in submit response.')
		return { done: false, taskId }
	}

	private async generatePixverse(prompt: string, params?: Record<string, unknown>): Promise<GenerateVideoResult> {
		const body = buildApimartPixverseRequest(prompt, params)
		const urls = [
			...(body.image_urls ?? []),
			...[...(body.image_references ?? []), ...(body.video_references ?? []), ...(body.audio_references ?? [])].map(item => item.url),
		]
		if (!urls.every(isBragiRelayAssetUrl)) throw new Error('PixVerse V7 references must use Bragi Relay asset URLs.')
		const response = await requestUrl({
			url: API_BASE + '/videos/generations', method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + this.apiKey },
			body: JSON.stringify(body), throw: false,
		})
		if (response.status === 401 || response.status === 403) throw new Error('APIMart denied access to PixVerse V7. Check your API key and model access.')
		if (response.status >= 400) throw new Error('APIMart PixVerse V7: ' + parseApimartError(response))
		const data = recordValue(response.json).data
		const taskId = Array.isArray(data) ? recordValue(data[0]).task_id : undefined
		if (typeof taskId !== 'string' || !taskId.trim()) throw new Error('APIMart PixVerse V7: no task_id in submit response.')
		return { done: false, taskId }
	}

	private async generateMuseVideo(modelId: string, prompt: string, params?: Record<string, unknown>): Promise<GenerateVideoResult> {
		const isVersion2 = modelId === MUSE_VIDEO_2_ID
		const body = isVersion2 ? buildApimartMuseVideo2Request(prompt, params) : buildApimartMuseVideoRequest(prompt, params)
		// Relay uploads and public downloads use distinct, trusted origins.
		if (body.image_urls?.some(url => !isBragiRelayUrl(url) && !url.startsWith(`${BRAGI_RELAY_PUBLIC_ORIGIN}/`))) {
			throw new Error('Muse Video references must use Bragi Relay URLs.')
		}
		const resp = await requestUrl({
			url: `${API_BASE}/videos/generations`, method: 'POST',
			headers: {
				'Content-Type': 'application/json', 'Authorization': `Bearer ${this.apiKey}`,
				...(isVersion2 ? { 'Idempotency-Key': crypto.randomUUID() } : {}),
			},
			body: JSON.stringify(body), throw: false,
		})
		if (resp.status === 401 || resp.status === 403) throw new Error('APIMart: invalid API key')
		if (resp.status >= 400) throw new Error(`APIMart Muse Video: ${parseApimartError(resp)}`)
		const data = recordValue(resp.json).data
		const taskId = Array.isArray(data) ? recordValue(data[0]).task_id : undefined
		if (typeof taskId !== 'string' || !taskId.trim()) throw new Error('APIMart Muse Video: no task_id in submit response.')
		return { done: false, taskId }
	}

	private async generateVidu(prompt: string, params: Record<string, unknown> = {}): Promise<GenerateVideoResult> {
		// Validate before uploading any inputs or creating a billable task.
		buildApimartViduRequest(prompt, params)
		const refImages = await Promise.all(arrayParam(params.refImages).map(ref => this.ensureRelayUrl(ref, 'image')))
		const refAudios = await Promise.all(arrayParam(params.refAudios).map(ref => this.ensureRelayUrl(ref, 'audio')))
		const body = buildApimartViduRequest(prompt, { ...params, refImages, refAudios })
		const resp = await requestUrl({
			url: `${API_BASE}/videos/generations`, method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.apiKey}` },
			body: JSON.stringify(body), throw: false,
		})
		if (resp.status === 401 || resp.status === 403) throw new Error('APIMart: invalid API key')
		if (resp.status >= 400) throw new Error(`APIMart Vidu Q4 Preview: ${parseApimartError(resp)}`)
		const first = resp.json?.data?.[0]
		const taskId = first?.task_id || first?.id
		if (!taskId) throw new Error('APIMart Vidu Q4 Preview: no task_id in submit response.')
		return { done: false, taskId }
	}

	private async generateKling45(prompt: string, params: Record<string, unknown> = {}): Promise<GenerateVideoResult> {
		const body = buildApimartKling45Request(prompt, params)
		if (body.image_urls) {
			body.image_urls = await Promise.all(body.image_urls.map(ref => this.ensureRelayUrl(ref, 'image')))
		}
		const response = await requestUrl({
			url: `${API_BASE}/videos/generations`, method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.apiKey}` },
			body: JSON.stringify(body), throw: false,
		})
		if (response.status === 401 || response.status === 403) throw new Error('APIMart: invalid API key or model access denied')
		if (response.status >= 400) throw new Error(`APIMart Kling 4.5 Preview: ${parseApimartError(response)}`)
		const data = recordValue(response.json).data
		const taskId = Array.isArray(data) ? recordValue(data[0]).task_id : undefined
		if (typeof taskId !== 'string' || !taskId.trim()) throw new Error('APIMart Kling 4.5 Preview: no task ID in submit response.')
		return { done: false, taskId }
	}

	private async generateKling4(prompt: string, params: Record<string, unknown> = {}): Promise<GenerateVideoResult> {
		// Reject invalid input before relay uploads or a billable submission.
		buildApimartKling4Request(prompt, params)
		const refImages = await Promise.all(arrayParam(params.refImages).map(ref => this.ensureRelayUrl(ref, 'image')))
		const refVideos = await Promise.all(arrayParam(params.refVideos).map(ref => this.ensureRelayUrl(ref, 'video')))
		const refAudios = await Promise.all(arrayParam(params.refAudios).map(ref => this.ensureRelayUrl(ref, 'audio')))
		const body = buildApimartKling4Request(prompt, { ...params, refImages, refVideos, refAudios })
		const resp = await requestUrl({
			url: `${API_BASE}/videos/generations`, method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.apiKey}` },
			body: JSON.stringify(body), throw: false,
		})
		if (resp.status === 401 || resp.status === 403) throw new Error('APIMart: invalid API key')
		if (resp.status >= 400) throw new Error(`APIMart Kling 4.0: ${parseApimartError(resp)}`)
		const taskId = resp.json?.data?.[0]?.task_id || resp.json?.data?.[0]?.id
		if (!taskId) throw new Error('APIMart Kling 4.0: no task_id in submit response.')
		return { done: false, taskId }
	}

	private async generateMinimaxH3(prompt: string, params?: Record<string, unknown>): Promise<GenerateVideoResult> {
		const refImages = await Promise.all(arrayParam(params?.refImages).map(ref => this.ensureRelayUrl(ref, 'image')))
		const refVideos = await Promise.all(arrayParam(params?.refVideos).map(ref => this.ensureRelayUrl(ref, 'video')))
		const refAudios = await Promise.all(arrayParam(params?.refAudios).map(ref => this.ensureRelayUrl(ref, 'audio')))
		const body = buildApimartMinimaxH3Request(prompt, { ...(params || {}), refImages, refVideos, refAudios })

		const resp = await requestUrl({
			url: `${API_BASE}/videos/generations`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${this.apiKey}`,
			},
			body: JSON.stringify(body),
			throw: false,
		})

		if (resp.status === 401 || resp.status === 403) throw new Error('APIMart: invalid API key')
		if (resp.status >= 400) throw new Error(`APIMart MiniMax-H3: ${parseApimartError(resp)}`)

		const submitData = resp.json
		const first = submitData?.data?.[0]
		const taskId = first?.task_id || first?.id
		if (!taskId) {
			throw new Error(`APIMart MiniMax-H3: no task_id in submit response — ${JSON.stringify(submitData).substring(0, 200)}`)
		}
		return { done: false, taskId }
	}

	private async generateKlingOmni(prompt: string, params?: Record<string, unknown>): Promise<GenerateVideoResult> {
		const refImages = await Promise.all(arrayParam(params?.refImages).map(ref => this.ensureRelayUrl(ref, 'image')))
		const refVideos = await Promise.all(arrayParam(params?.refVideos).map(ref => this.ensureRelayUrl(ref, 'video')))
		const body = buildApimartKlingOmniRequest(prompt, { ...(params || {}), refImages, refVideos })

		const resp = await requestUrl({
			url: `${API_BASE}/videos/generations`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${this.apiKey}`,
			},
			body: JSON.stringify(body),
			throw: false,
		})

		if (resp.status === 401 || resp.status === 403) throw new Error('APIMart: invalid API key')
		if (resp.status >= 400) throw new Error(`APIMart Kling Omni: ${parseApimartError(resp)}`)

		const submitData = resp.json
		const first = submitData?.data?.[0]
		const taskId = first?.task_id || first?.id
		if (!taskId) {
			throw new Error(`APIMart Kling Omni: no task_id in submit response — ${JSON.stringify(submitData).substring(0, 200)}`)
		}
		return { done: false, taskId }
	}

	/**
	 * Kling Motion Control (kling-v3-motion-control / kling-v2-6-motion-control):
	 * one character image + one reference motion video. Same async submit/poll flow
	 * as Omni-Flash-Ext, but a different request schema (singular image_url/video_url).
	 */
	private async generateMotionControl(prompt: string, modelId: string, params?: Record<string, unknown>): Promise<GenerateVideoResult> {
		const refImages = arrayParam(params?.refImages)
		const refVideos = arrayParam(params?.refVideos)
		if (refImages.length < 1 || refVideos.length < 1) {
			throw new Error('APIMart Kling Motion Control needs one reference image and one reference video.')
		}

		const body: Record<string, unknown> = {
			model: modelId,
			prompt,
			image_url: await this.ensureRelayUrl(refImages[0], 'image'),
			video_url: await this.ensureRelayUrl(refVideos[0], 'video'),
			character_orientation: stringParam(params?.character_orientation, 'video'),
			keep_original_sound: stringParam(params?.keep_original_sound, 'yes'),
			mode: stringParam(params?.mode, 'std'),
			watermark_info: { enabled: false },
		}

		const resp = await requestUrl({
			url: `${API_BASE}/videos/generations`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${this.apiKey}`,
			},
			body: JSON.stringify(body),
			throw: false,
		})

		if (resp.status === 401 || resp.status === 403) throw new Error('APIMart: invalid API key')
		if (resp.status >= 400) throw new Error(`APIMart: ${parseApimartError(resp)}`)

		const submitData = resp.json
		const first = submitData?.data?.[0]
		const taskId = first?.task_id || first?.id
		if (!taskId) {
			throw new Error(`APIMart: no task_id in motion control submit response — ${JSON.stringify(submitData).substring(0, 200)}`)
		}
		return { done: false, taskId }
	}

	private async readTask(taskId: string): Promise<Record<string, unknown>> {
		const resp = await pollRequest({
			url: `${API_BASE}/tasks/${encodeURIComponent(taskId)}`,
			method: 'GET',
			headers: { 'Authorization': `Bearer ${this.apiKey}` },
			throw: false,
		})

		if (resp.status === 401 || resp.status === 403) throw new Error('APIMart: invalid API key')
		if (resp.status >= 400) throw new Error(`APIMart: ${parseApimartError(resp)}`)

		const data = resp.json?.data
		if (!data) {
			throw new Error(`APIMart: malformed task response — ${JSON.stringify(resp.json).substring(0, 200)}`)
		}
		const status = data.status as string
		if (status === 'failed') {
			const detail = stringifyDetail(data.error) || stringifyDetail(data.message) || 'no reason provided'
			throw new TaskPollingError(`APIMart: task failed — ${detail}`, 'terminal')
		}
		if (status !== 'completed') assertPendingStatus(status)
		return data
	}

	async checkStatus(taskId: string): Promise<GenerateVideoResult> {
		const data = await this.readTask(taskId)
		if (data.status !== 'completed') return { done: false, taskId }
		const videos = recordValue(data.result).videos
		const videoUrl = firstUrl(recordValue(Array.isArray(videos) ? videos[0] : undefined).url)
		if (!videoUrl) throw new Error('APIMart: completed task has no video URL')
		const filePath = await this.downloadVideo(videoUrl)
		return { done: true, filePath }
	}

	private async pollImageTask(taskId: string, timeout = MAX_WAIT_MS, retryTransientErrors = false): Promise<{ images?: Array<{ url?: unknown }> } | undefined> {
		await sleep(FIRST_POLL_DELAY_MS)
		const deadline = Date.now() + timeout - FIRST_POLL_DELAY_MS

		while (Date.now() < deadline) {
			const request = {
				url: `${API_BASE}/tasks/${encodeURIComponent(taskId)}`,
				method: 'GET',
				headers: { 'Authorization': `Bearer ${this.apiKey}` },
			}
			const resp = retryTransientErrors ? await pollRequest(request).catch(async (error: unknown) => {
				if (!(error instanceof TaskPollingError) || error.kind !== 'retryable') throw error
				const delay = Math.max(POLL_INTERVAL_MS, error.retryAfterMs ?? 0)
				await sleep(Math.min(delay, Math.max(0, deadline - Date.now())))
				return null
			}) : await requestUrl(request)
			if (!resp) continue
			const data = resp.json?.data
			if (!data) {
				throw new Error(`APIMart: malformed task response — ${JSON.stringify(resp.json).substring(0, 200)}`)
			}
			const status = data.status as string
			if (status === 'completed') {
				return data.result
			}
			if (status === 'failed') {
				const detail = stringifyDetail(data.error) || stringifyDetail(data.message) || 'no reason provided'
				throw new Error(`APIMart: task failed — ${detail}`)
			}
			if (retryTransientErrors) assertPendingStatus(status)
			// pending / in_progress / submitted — keep polling
			await sleep(POLL_INTERVAL_MS)
		}
		throw new Error(`APIMart: timed out after ${timeout / 1000}s`)
	}

	private async downloadAndWrite(url: string): Promise<GenerateImageResult> {
		const resp = await requestUrl({ url })
		const bytes = new Uint8Array(resp.arrayBuffer)
		return this.writeBytes(bytes)
	}

	private async writeB64(b64: string): Promise<GenerateImageResult> {
		const receivedAt = Date.now()
		const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
		return this.writeBytes(bytes, receivedAt)
	}

	private async writeBytes(bytes: Uint8Array, receivedAt = Date.now(), fileName = `img_${receivedAt}.png`): Promise<GenerateImageResult> {
		const filePath = `${this.outputDir}/${fileName}`
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(this.outputDir)) {
			await adapter.mkdir(this.outputDir)
		}
		await adapter.writeBinary(filePath, new Uint8Array(bytes).buffer)
		return { filePath, receivedAt }
	}

	private async downloadVideo(url: string): Promise<string> {
		const resp = await pollRequest({ url })
		const fileName = `apimart_video_${Date.now()}.${videoExtension(url)}`
		const filePath = `${this.outputDir}/${fileName}`
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(this.outputDir)) {
			await adapter.mkdir(this.outputDir)
		}
		await writeTaskResult(adapter, filePath, resp.arrayBuffer)
		return filePath
	}

	private async ensureRelayUrl(ref: string, kind: RelayAssetKind): Promise<string> {
		if (isBragiRelayUrl(ref)) return ref

		const dataUri = ref.match(/^data:([^;]+);base64,(.+)$/)
		if (dataUri) {
			const mime = dataUri[1]
			const bytes = Uint8Array.from(atob(dataUri[2]), c => c.charCodeAt(0))
			const ext = extensionFromMime(mime, kind)
			return uploadRef(undefined, bytes.buffer, `apimart-ref.${ext}`, mime)
		}

		if (/^https?:\/\//i.test(ref)) {
			const resp = await requestUrl({ url: ref, throw: false })
			if (resp.status >= 400) {
				throw new Error(`APIMart: failed to fetch reference ${kind} for relay upload — HTTP ${resp.status}`)
			}
			const contentType = headerValue(resp.headers, 'content-type')
			const useContentType = contentType && !isGenericContentType(contentType)
			const ext = useContentType ? extensionFromMime(contentType, kind) : extensionFromUrl(ref, kind)
			const mime = useContentType ? contentType : fallbackMime(kind, ext)
			return uploadRef(undefined, resp.arrayBuffer, `apimart-ref.${ext}`, mime)
		}

		throw new Error(`APIMart: unsupported reference ${kind} format; expected a data URI or http(s) URL.`)
	}
}

/* eslint-enable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- Resume strict linting after the runtime-shaped data boundary. */
