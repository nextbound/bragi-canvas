import { geminiImageCost } from '../estimated-cost'
import type { ImageProvider, GenerateImageResult } from './types'
import type { App } from 'obsidian'
import { requestUrl } from 'obsidian'
import { stringParam } from './params'
import { throwForGoogleError } from './google-errors'
import {
	NANO_BANANA_3_API_MODEL_ID, NANO_BANANA_3_MAX_REFERENCES, nanoBanana3AspectRatio, nanoBanana3Background, nanoBanana3ImageSize,
} from '../models/nano-banana'

const GEMINI_INLINE_REQUEST_MAX_BYTES = 20_000_000
const FINAL_IMAGE_EXTENSIONS = new Map([
	['image/png', 'png'],
	['image/jpeg', 'jpg'],
	['image/webp', 'webp'],
])

interface GeminiInlineData {
	data?: string
	mimeType?: string
	mime_type?: string
}

interface GeminiImagePart {
	inlineData?: GeminiInlineData
	inline_data?: GeminiInlineData
	thought?: boolean
	preview?: boolean
}

interface GeminiImageResponse {
	usageMetadata?: unknown
	candidates?: { finishReason?: string; content?: { parts?: GeminiImagePart[] } }[]
}

export function getNanoBanana3ImageConfig(params: Record<string, unknown> | undefined, referenceCount: number) {
	if (referenceCount > NANO_BANANA_3_MAX_REFERENCES) {
		throw new Error(`Nano Banana 3 accepts up to ${NANO_BANANA_3_MAX_REFERENCES} reference images.`)
	}
	const requestedRatio = params?.aspectRatio ?? nanoBanana3AspectRatio.default
	const requestedSize = params?.imageSize ?? nanoBanana3ImageSize.default
	const aspectRatio = nanoBanana3AspectRatio.options.find(option => option.value === requestedRatio)?.value
	const imageSize = nanoBanana3ImageSize.options.find(option => option.value === requestedSize)?.value
	if (!aspectRatio) throw new Error('Select a supported aspect ratio for Nano Banana 3.')
	if (!imageSize) throw new Error('Nano Banana 3 size must be 1K, 2K, or 4K.')
	const background = params?.background ?? nanoBanana3Background.default
	if (background !== 'auto' && background !== 'transparent') throw new Error('Select Auto or Transparent for the Nano Banana 3 background.')
	return { aspectRatio, imageSize, ...(background === 'transparent' ? { background: 'TRANSPARENT' } : {}) }
}

export class GeminiProvider implements ImageProvider {
	name = 'Gemini'
	private apiKey: string
	private app: App
	private outputDir: string

	constructor(apiKey: string, app: App, outputDir: string) {
		this.apiKey = apiKey
		this.app = app
		this.outputDir = outputDir
	}

	async generateImage(prompt: string, params?: Record<string, unknown>): Promise<GenerateImageResult> {
		const modelId = stringParam(params?.modelId, 'gemini-3-pro-image-preview')
		const isNanoBanana3 = modelId === NANO_BANANA_3_API_MODEL_ID
		const refImages = Array.isArray(params?.refImages) ? params.refImages : []
		const imageConfig = isNanoBanana3
			? getNanoBanana3ImageConfig(params, refImages.length)
			: { aspectRatio: params?.aspectRatio || '1:1', imageSize: params?.imageSize || '1K' }

		const transparent = isNanoBanana3 && params?.background === 'transparent'

		const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`

		// Build parts: reference images first, then prompt text
		const parts: unknown[] = []
		for (const dataUri of refImages) {
			const match = typeof dataUri === 'string' ? dataUri.match(/^data:([^;]+);base64,(.+)$/) : null
			if (isNanoBanana3 && (!match || (match[1] !== 'image/png' && match[1] !== 'image/jpeg'))) {
				throw new Error('Nano Banana 3 requires inline PNG or JPEG reference images.')
			}
			if (match) {
				parts.push({
					inlineData: {
						mimeType: match[1],
						data: match[2],
					}
				})
			}
		}
		parts.push({ text: prompt })

		const body = JSON.stringify({
			contents: [{ parts }],
			generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig },
		})
		if (isNanoBanana3 && new TextEncoder().encode(body).byteLength > GEMINI_INLINE_REQUEST_MAX_BYTES) {
			throw new Error('The Nano Banana 3 request exceeds Gemini’s 20 MB inline limit. Use smaller or fewer references.')
		}

		const response = await requestUrl({
			url,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-goog-api-key': this.apiKey,
			},
			throw: false,
			body,
		})

		throwForGoogleError('Gemini', response)
		const data = response.json as GeminiImageResponse | undefined

		// Find the image part in the response
		const candidates = data?.candidates ?? []
		let imageBase64: string | null = null
		let extension = 'png'
		let finishReason = ''

		for (const candidate of candidates) {
			finishReason = candidate.finishReason || finishReason
			for (const part of candidate.content?.parts ?? []) {
				const inlineData = part.inlineData || part.inline_data
				if (typeof inlineData?.data !== 'string' || !inlineData.data) continue
				const mimeType = inlineData.mimeType || inlineData.mime_type
				if (isNanoBanana3) {
					if (part.thought || part.preview || !inlineData.data.trim() || typeof mimeType !== 'string') continue
					const finalExtension = FINAL_IMAGE_EXTENSIONS.get(mimeType.split(';', 1)[0].trim().toLowerCase())
					if (!finalExtension || (transparent && finalExtension !== 'png')) continue
					extension = finalExtension
				} else {
					extension = !mimeType || mimeType.includes('png') ? 'png' : 'jpg'
				}
				imageBase64 = inlineData.data
				break
			}
			if (imageBase64) break
		}

		if (!imageBase64) {
			const suffix = finishReason ? ` (finishReason: ${finishReason})` : ''
			if (transparent) throw new Error(`Gemini returned no PNG for the transparent background request${suffix}.`)
			throw new Error(`No image generated in Gemini response${suffix}`)
		}

		// Save image to vault
		const timestamp = Date.now()
		const fileName = `img_${timestamp}.${extension}`
		const filePath = `${this.outputDir}/${fileName}`

		// Ensure output directory exists
		const adapter = this.app.vault.adapter
		if (!await adapter.exists(this.outputDir)) {
			await adapter.mkdir(this.outputDir)
		}

		// Decode base64 and write
		const binary = Uint8Array.from(atob(imageBase64), c => c.charCodeAt(0))
		await adapter.writeBinary(filePath, binary.buffer)

		const estimatedCost = geminiImageCost(modelId, data?.usageMetadata)
		return { filePath, receivedAt: timestamp, ...(estimatedCost ? { estimatedCost } : {}) }
	}
}
