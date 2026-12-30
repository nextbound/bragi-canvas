import { usd } from '../estimated-cost'
import { errorMessage } from '../task-errors'
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- BFL responses are runtime-shaped API payloads. */
import type { App } from 'obsidian'
import { requestUrl } from 'obsidian'
import type { GenerateImageResult, ImageProvider } from './types'
import { stringParam } from './params'

const BFL_BASE_URL = 'https://api.bfl.ai/v1'
const DEFAULT_TARGET_LONG_EDGE = 2048
const DEFAULT_SAFETY_TOLERANCE = 5
const DEFAULT_OUTPUT_FORMAT = 'png'

interface BflSubmitResponse {
	id?: string
	polling_url?: string
	detail?: string
	message?: string
	error?: unknown
}

interface BflResultResponse {
	cost?: number
	status?: string
	result?: {
		sample?: string
		seed?: number
		prompt?: string
	}
	detail?: string
	message?: string
	error?: unknown
}

export interface PreparedReferenceImage {
	base64: string
	width: number
	height: number
	dataUri: string
}

interface ImagePixels {
	width: number
	height: number
	data: Uint8ClampedArray
}

export class BflImageProvider implements ImageProvider {
	name = 'BFL'
	private apiKey: string
	private app: App
	private outputDir: string

	constructor(apiKey: string, app: App, outputDir: string) {
		this.apiKey = apiKey
		this.app = app
		this.outputDir = outputDir
	}

	async generateImage(prompt: string, params?: Record<string, unknown>): Promise<GenerateImageResult> {
		const modelId = stringParam(params?.modelId, 'flux-2-klein-9b')
		const refImages = Array.isArray(params?.refImages)
			? params.refImages.filter((ref): ref is string => typeof ref === 'string')
			: []
		const targetLongEdge = positiveIntParam(params?.targetLongEdge, DEFAULT_TARGET_LONG_EDGE)
		const outputFormat = DEFAULT_OUTPUT_FORMAT
		const seed = randomSeed()

		const payload: Record<string, unknown> = {
			prompt,
			seed,
			safety_tolerance: DEFAULT_SAFETY_TOLERANCE,
			output_format: outputFormat,
		}

		if (refImages.length > 0) {
			const prepared = await prepareReferenceImage(refImages[0], targetLongEdge)
			payload.input_image = prepared.base64
			payload.width = prepared.width
			payload.height = prepared.height
		} else {
			const { width, height } = dimensionsFromParams(params, targetLongEdge)
			payload.width = width
			payload.height = height
		}

		const submitted = await this.submit(modelId, payload)
		const result = await this.poll(submitted)
		const sampleUrl = result.result?.sample
		if (!sampleUrl) {
			throw new Error(`BFL: completed task has no sample URL — ${JSON.stringify(result).substring(0, 240)}`)
		}

		const imageResponse = await requestUrl({ url: sampleUrl })
		const outputBytes = imageResponse.arrayBuffer

		const timestamp = Date.now()
		const fileName = `bfl_flux2_klein9b_${timestamp}.${DEFAULT_OUTPUT_FORMAT}`
		const filePath = `${this.outputDir}/${fileName}`
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(this.outputDir)) {
			await adapter.mkdir(this.outputDir)
		}
		await adapter.writeBinary(filePath, outputBytes)
		const estimatedCost = typeof result.cost === 'number' ? usd(result.cost * 0.01) : undefined
		return { filePath, receivedAt: timestamp, ...(estimatedCost ? { estimatedCost } : {}) }
	}

	private async submit(modelId: string, payload: Record<string, unknown>): Promise<BflSubmitResponse> {
		const response = await requestUrl({
			url: `${BFL_BASE_URL}/${modelId}`,
			method: 'POST',
			headers: {
				'accept': 'application/json',
				'content-type': 'application/json',
				'x-key': this.apiKey,
			},
			body: JSON.stringify(payload),
			throw: false,
		})
		const data = response.json as BflSubmitResponse
		if (response.status >= 400 || !data?.id || !data?.polling_url) {
			throw new Error(`BFL: ${providerErrorMessage(response.status, data)}`)
		}
		return data
	}

	private async poll(submitted: BflSubmitResponse): Promise<BflResultResponse> {
		const pollingUrl = submitted.polling_url
		if (!pollingUrl) throw new Error('BFL: missing polling URL')
		for (let attempt = 0; attempt < 180; attempt++) {
			await sleep(1000)
			const response = await requestUrl({
				url: pollingUrl,
				method: 'GET',
				headers: {
					'accept': 'application/json',
					'x-key': this.apiKey,
				},
				throw: false,
			})
			const data = response.json as BflResultResponse
			if (response.status >= 400) {
				throw new Error(`BFL status: ${providerErrorMessage(response.status, data)}`)
			}
			if (data.status === 'Ready') return data
			if (data.status && ['Error', 'Failed', 'Request Moderated', 'Content Moderated'].includes(data.status)) {
				throw new Error(`BFL task failed: ${providerErrorMessage(response.status, data)}`)
			}
		}
		throw new Error('BFL: timed out waiting for image')
	}
}

export async function testBflConnection(apiKey: string): Promise<{ ok: boolean; message: string }> {
	if (!apiKey) return { ok: false, message: 'API key is empty.' }
	try {
		const resp = await requestUrl({
			url: `${BFL_BASE_URL}/flux-2-klein-9b`,
			method: 'POST',
			headers: {
				'accept': 'application/json',
				'content-type': 'application/json',
				'x-key': apiKey,
			},
			body: '{}',
			throw: false,
		})
		if (resp.status === 401 || resp.status === 403) return { ok: false, message: 'Invalid API key.' }
		if (resp.status === 400 || resp.status === 422) return { ok: true, message: 'Connected.' }
		if (resp.status === 200) return { ok: true, message: 'Connected.' }
		return { ok: false, message: `Unexpected status ${resp.status}.` }
	} catch (err: unknown) {
		return { ok: false, message: `Network error: ${err instanceof Error ? errorMessage(err) : String(err)}` }
	}
}

function providerErrorMessage(status: number, data: BflSubmitResponse | BflResultResponse | undefined): string {
	const detail = data?.detail || data?.message
	if (detail) return `${status} ${detail}`
	if (data?.error) return `${status} ${typeof data.error === 'string' ? data.error : JSON.stringify(data.error).substring(0, 240)}`
	return `HTTP ${status}`
}

function sleep(ms: number): Promise<void> {
	return new Promise(resolve => window.setTimeout(resolve, ms))
}

export function positiveIntParam(value: unknown, fallback: number): number {
	const parsed = typeof value === 'number'
		? value
		: typeof value === 'string'
			? Number.parseInt(value, 10)
			: NaN
	if (!Number.isFinite(parsed) || parsed <= 0) return fallback
	return Math.round(parsed)
}

export function randomSeed(): number {
	const values = new Uint32Array(1)
	crypto.getRandomValues(values)
	return (values[0] % 2147483647) + 1
}

export function dimensionsFromParams(params: Record<string, unknown> | undefined, targetLongEdge: number): { width: number; height: number } {
	const explicitWidth = positiveIntParam(params?.width, 0)
	const explicitHeight = positiveIntParam(params?.height, 0)
	if (explicitWidth > 0 && explicitHeight > 0) {
		return { width: explicitWidth, height: explicitHeight }
	}
	const aspectRatio = stringParam(params?.aspectRatio || params?.aspect_ratio || params?.ratio, '1:1')
	const match = aspectRatio.match(/^(\d+)\s*:\s*(\d+)$/)
	const wRatio = match ? Number.parseInt(match[1], 10) : 1
	const hRatio = match ? Number.parseInt(match[2], 10) : 1
	if (wRatio >= hRatio) {
		return { width: targetLongEdge, height: Math.max(64, Math.round(targetLongEdge * hRatio / wRatio)) }
	}
	return { width: Math.max(64, Math.round(targetLongEdge * wRatio / hRatio)), height: targetLongEdge }
}

export async function prepareReferenceImage(ref: string, targetLongEdge: number): Promise<PreparedReferenceImage> {
	const pixels = await loadImagePixels(ref)
	const scale = Math.min(1, targetLongEdge / Math.max(pixels.width, pixels.height))
	const width = Math.max(1, Math.round(pixels.width * scale))
	const height = Math.max(1, Math.round(pixels.height * scale))
	const canvas = createEl('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('BFL: could not create image canvas')
	const image = await loadHtmlImage(ref)
	ctx.imageSmoothingEnabled = true
	ctx.imageSmoothingQuality = 'high'
	ctx.drawImage(image, 0, 0, width, height)
	const dataUri = canvas.toDataURL('image/png')
	return {
		base64: stripDataUriPrefix(dataUri),
		width,
		height,
		dataUri,
	}
}

export function stripDataUriPrefix(value: string): string {
	const comma = value.indexOf(',')
	return comma >= 0 ? value.slice(comma + 1) : value
}

async function loadImagePixels(source: string | ArrayBuffer, mimeType = 'image/png'): Promise<ImagePixels> {
	const image = await loadHtmlImage(source, mimeType)
	const canvas = createEl('canvas')
	canvas.width = image.naturalWidth || image.width
	canvas.height = image.naturalHeight || image.height
	const ctx = canvas.getContext('2d', { willReadFrequently: true })
	if (!ctx) throw new Error('BFL: could not read image pixels')
	ctx.drawImage(image, 0, 0)
	const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
	return { width: canvas.width, height: canvas.height, data: imageData.data }
}

function loadHtmlImage(source: string | ArrayBuffer, mimeType = 'image/png'): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image()
		let urlToRevoke = ''
		let timeout: number
		const finish = (fn: () => void) => {
			window.clearTimeout(timeout)
			if (urlToRevoke) URL.revokeObjectURL(urlToRevoke)
			fn()
		}
		image.onload = () => finish(() => resolve(image))
		image.onerror = () => finish(() => reject(new Error('BFL: could not decode image')))
		timeout = window.setTimeout(() => finish(() => reject(new Error('BFL: image decode timed out'))), 15000)
		if (typeof source === 'string') {
			image.src = source
		} else {
			urlToRevoke = URL.createObjectURL(new Blob([source], { type: mimeType }))
			image.src = urlToRevoke
		}
	})
}

/* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- Resume strict linting after provider payload parsing. */
