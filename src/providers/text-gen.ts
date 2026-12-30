import { gptTextCost, claudeTextCost, type EstimatedCost } from '../estimated-cost'
import { recordValue } from '../runtime-values'
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return -- Obsidian Canvas internals and provider payloads are runtime-shaped data that this plugin narrows at use sites. */
import { requestUrl } from 'obsidian'
import { signRequest } from './sigv4'
import { stringParam } from './params'
import { uploadRef } from './upload'
import { throwForGoogleError } from './google-errors'

export interface TextGenResult {
	estimatedCost?: EstimatedCost
	text: string
}

const SYSTEM_PROMPT = `You are a helpful assistant on a visual canvas. Follow the user's instructions precisely.
If the user asks you to produce multiple separate items (e.g. "split into 3 chapters", "give me 5 titles", "break this into sections"), output each item separated by a line containing only ---SPLIT--- on its own. Do NOT use ---SPLIT--- for any other purpose. If the output is a single piece of content, do not use ---SPLIT--- at all.`

export interface TextGenProvider {
	name: string
	generateText(prompt: string, params?: Record<string, unknown>): Promise<TextGenResult>
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function asArray(value: unknown): unknown[] {
	return Array.isArray(value) ? value : []
}

function unwrapDataEnvelope(data: unknown): unknown {
	const record = asRecord(data)
	const inner = asRecord(record?.data)
	return inner || data
}

function parseProviderError(provider: string, resp: { status: number; text?: string; json?: unknown }): string {
	const body = asRecord(resp.json) || (() => {
		try { return asRecord(JSON.parse(resp.text || '')) } catch { return null }
	})()
	const error = asRecord(body?.error)
	const msg = stringParam(error?.message || body?.message || resp.text, `HTTP ${resp.status}`)
	const code = stringParam(error?.code || error?.type || body?.code, '')
	return `${provider}: ${code ? code + ' — ' : ''}${msg}`
}

function buildResponsesInputContent(prompt: string, refImages: string[], refPdfs: string[]): unknown[] {
	const content: unknown[] = []
	for (const dataUri of refImages) {
		content.push({ type: 'input_image', image_url: dataUri })
	}
	for (let i = 0; i < refPdfs.length; i++) {
		const pdf = refPdfs[i]
		if (/^https?:\/\//i.test(pdf)) {
			content.push({ type: 'input_file', file_url: pdf })
		} else {
			content.push({
				type: 'input_file',
				filename: `document-${i + 1}.pdf`,
				file_data: pdf,
			})
		}
	}
	content.push({ type: 'input_text', text: prompt })
	return content
}

function shouldUseOpenAIResponses(modelId: string, refImages: string[], refPdfs: string[]): boolean {
	return refImages.length > 0 || refPdfs.length > 0 || /^gpt-5/.test(modelId)
}

function videoMimeTypeFromRef(ref: string): string {
	const path = ref.split(/[?#]/)[0].toLowerCase()
	if (path.endsWith('.mov')) return 'video/quicktime'
	if (path.endsWith('.webm')) return 'video/webm'
	return 'video/mp4'
}

function imageMimeTypeFromRef(ref: string): string {
	const path = ref.split(/[?#]/)[0].toLowerCase()
	if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg'
	if (path.endsWith('.webp')) return 'image/webp'
	if (path.endsWith('.gif')) return 'image/gif'
	return 'image/png'
}

function audioMimeTypeFromRef(ref: string): string {
	const path = ref.split(/[?#]/)[0].toLowerCase()
	if (path.endsWith('.wav')) return 'audio/wav'
	if (path.endsWith('.m4a') || path.endsWith('.mp4')) return 'audio/mp4'
	if (path.endsWith('.aac')) return 'audio/aac'
	if (path.endsWith('.flac')) return 'audio/flac'
	if (path.endsWith('.ogg')) return 'audio/ogg'
	if (path.endsWith('.opus')) return 'audio/opus'
	return 'audio/mpeg'
}

function parseDataUri(dataUri: string): { mimeType: string; data: string } | null {
	const match = dataUri.match(/^data:([^;]+);base64,(.+)$/)
	if (!match) return null
	return { mimeType: match[1], data: match[2] }
}

function dataUriToBytes(dataUri: string): { mimeType: string; bytes: Uint8Array } | null {
	const parsed = parseDataUri(dataUri)
	if (!parsed) return null
	return {
		mimeType: parsed.mimeType,
		bytes: Uint8Array.from(atob(parsed.data), c => c.charCodeAt(0)),
	}
}

function copyToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const out = new Uint8Array(bytes.byteLength)
	out.set(bytes)
	return out.buffer
}

function extractOpenAIChatText(data: unknown): string {
	const choices = asArray(asRecord(unwrapDataEnvelope(data))?.choices)
	const message = asRecord(asRecord(choices[0])?.message)
	const content = message?.content
	if (typeof content === 'string') return content.trim()
	if (Array.isArray(content)) {
		return content
			.map(part => asRecord(part))
			.filter(Boolean)
			.filter(part => part?.type === 'text')
			.map(part => stringParam(part?.text, ''))
			.join('\n')
			.trim()
	}
	return ''
}

function extractOpenAIResponsesText(data: unknown): string {
	const responseData = unwrapDataEnvelope(data)
	const direct = stringParam(asRecord(responseData)?.output_text, '').trim()
	if (direct) return direct

	const chunks: string[] = []
	const visit = (value: unknown, depth = 0): void => {
		if (depth > 8 || value == null) return
		if (typeof value === 'string') return
		if (Array.isArray(value)) {
			for (const item of value) visit(item, depth + 1)
			return
		}

		const record = asRecord(value)
		if (!record) return
		const type = stringParam(record.type, '')
		const text = stringParam(record.text, '')
		if ((type === 'output_text' || type === 'text') && text) chunks.push(text)
		for (const key of ['output', 'content', 'message', 'data']) visit(record[key], depth + 1)
	}

	visit(responseData)
	return chunks.join('\n').trim()
}

/**
 * OpenAI-compatible text generation with vision support.
 */
export class OpenAITextProvider implements TextGenProvider {
	name = 'OpenAI'
	private apiKey: string
	private baseUrl: string

	constructor(apiKey: string, baseUrl: string = 'https://api.openai.com/v1') {
		this.apiKey = apiKey
		this.baseUrl = baseUrl.replace(/\/$/, '')
	}

	async generateText(prompt: string, params?: Record<string, unknown>): Promise<TextGenResult> {
		const modelId = stringParam(params?.modelId, 'gpt-5.5')
		const refImages: string[] = Array.isArray(params?.refImages) ? params.refImages.filter((r): r is string => typeof r === 'string') : []
		const refPdfs: string[] = Array.isArray(params?.refPdfs) ? params.refPdfs.filter((r): r is string => typeof r === 'string') : []

		if (shouldUseOpenAIResponses(modelId, refImages, refPdfs)) {
			return this.generateViaResponses(modelId, prompt, refImages, refPdfs)
		}

		const content: unknown[] = []
		for (const dataUri of refImages) {
			content.push({
				type: 'image_url',
				image_url: { url: dataUri },
			})
		}
		content.push({ type: 'text', text: prompt })

		const response = await requestUrl({
			url: `${this.baseUrl}/chat/completions`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${this.apiKey}`,
			},
			throw: false,
			body: JSON.stringify({
				model: modelId,
				messages: [
					{ role: 'system', content: SYSTEM_PROMPT },
					{ role: 'user', content },
				],
				max_completion_tokens: 4096,
			}),
		})

		if (response.status >= 400) throw new Error(parseProviderError('OpenAI text', response))
		const text = extractOpenAIChatText(response.json)
		if (!text) throw new Error('GPT: No text in response')

		const estimatedCost = this.baseUrl === 'https://api.openai.com/v1' ? gptTextCost('openai', modelId, recordValue(response.json).usage) : undefined
		return { text, ...(estimatedCost ? { estimatedCost } : {}) }
	}

	private async generateViaResponses(modelId: string, prompt: string, refImages: string[], refPdfs: string[]): Promise<TextGenResult> {
		const content = buildResponsesInputContent(prompt, refImages, refPdfs)

		const response = await requestUrl({
			url: `${this.baseUrl}/responses`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${this.apiKey}`,
			},
			throw: false,
			body: JSON.stringify({
				model: modelId,
				instructions: SYSTEM_PROMPT,
				input: [{ role: 'user', content }],
				max_output_tokens: 4096,
			}),
		})

		if (response.status >= 400) throw new Error(parseProviderError('OpenAI responses', response))
		const text = extractOpenAIResponsesText(response.json)
		if (!text) throw new Error('GPT: No text in response')
		const estimatedCost = this.baseUrl === 'https://api.openai.com/v1' ? gptTextCost('openai', modelId, recordValue(response.json).usage) : undefined
		return { text, ...(estimatedCost ? { estimatedCost } : {}) }
	}
}

/**
 * APIMart general chat API for GPT text models.
 */
export class APIMartTextProvider implements TextGenProvider {
	name = 'APIMart'
	private apiKey: string
	private baseUrl: string

	constructor(apiKey: string, baseUrl: string = 'https://api.apimart.ai/v1') {
		this.apiKey = apiKey
		this.baseUrl = baseUrl.replace(/\/$/, '')
	}

	async generateText(prompt: string, params?: Record<string, unknown>): Promise<TextGenResult> {
		const modelId = stringParam(params?.modelId, 'gpt-5.5')
		const refImages: string[] = Array.isArray(params?.refImages) ? params.refImages.filter((r): r is string => typeof r === 'string') : []
		const refPdfs: string[] = Array.isArray(params?.refPdfs) ? params.refPdfs.filter((r): r is string => typeof r === 'string') : []

		if (refImages.length > 0 || refPdfs.length > 0) {
			return this.generateViaResponses(modelId, prompt, refImages, refPdfs)
		}

		return this.generateViaChat(modelId, prompt)
	}

	private responseFailed(response: { status: number; json?: unknown }): boolean {
		if (response.status >= 400) return true
		const code = asRecord(response.json)?.code
		return typeof code === 'number' && code !== 0 && code !== 200
	}

	private async generateViaChat(modelId: string, prompt: string): Promise<TextGenResult> {
		const content: unknown[] = []
		content.push({ type: 'text', text: prompt })

		const response = await requestUrl({
			url: `${this.baseUrl}/chat/completions`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${this.apiKey}`,
			},
			throw: false,
			body: JSON.stringify({
				model: modelId,
				messages: [
					{ role: 'system', content: SYSTEM_PROMPT },
					{ role: 'user', content },
				],
				max_tokens: 4096,
				stream: false,
			}),
		})

		if (this.responseFailed(response)) throw new Error(parseProviderError('APIMart text', response))

		const text = extractOpenAIChatText(response.json)
		if (!text) throw new Error('APIMart GPT: No text in response')
		const estimatedCost = gptTextCost('apimart', modelId, recordValue(response.json).usage)
		return { text, ...(estimatedCost ? { estimatedCost } : {}) }
	}

	private async generateViaResponses(modelId: string, prompt: string, refImages: string[], refPdfs: string[]): Promise<TextGenResult> {
		const content: unknown[] = []
		content.push({ type: 'input_text', text: prompt })
		for (const dataUri of refImages) {
			content.push({ type: 'input_image', image_url: await this.ensureImageUrl(dataUri) })
		}
		for (let i = 0; i < refPdfs.length; i++) {
			const pdf = refPdfs[i]
			if (/^https?:\/\//i.test(pdf)) {
				content.push({ type: 'input_file', file_url: pdf })
			} else {
				content.push({
					type: 'input_file',
					filename: `document-${i + 1}.pdf`,
					file_data: pdf,
				})
			}
		}

		const response = await requestUrl({
			url: `${this.baseUrl}/responses`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${this.apiKey}`,
			},
			throw: false,
			body: JSON.stringify({
				model: modelId,
				instructions: SYSTEM_PROMPT,
				input: [{ role: 'user', content }],
				max_tokens: 4096,
			}),
		})

		if (this.responseFailed(response)) throw new Error(parseProviderError('APIMart responses', response))

		const text = extractOpenAIResponsesText(response.json)
		if (!text) throw new Error('APIMart GPT: No text in response')
		const estimatedCost = gptTextCost('apimart', modelId, recordValue(response.json).usage)
		return { text, ...(estimatedCost ? { estimatedCost } : {}) }
	}

	private async ensureImageUrl(ref: string): Promise<string> {
		if (/^https?:\/\//i.test(ref)) return ref

		const match = ref.match(/^data:([^;]+);base64,(.+)$/)
		if (!match) return ref

		const mime = match[1]
		const b64 = match[2]
		const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
		const ext = mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'png'
		return uploadRef(undefined, bytes.buffer, `ref.${ext}`, mime)
	}
}

/**
 * Gemini text generation with vision support.
 */
// Inline images up to this size; larger images go via the Files API to keep the
// whole generateContent request under the endpoint's ~20 MB limit.
const GEMINI_INLINE_IMAGE_MAX_BYTES = 7 * 1024 * 1024

export class GeminiTextProvider implements TextGenProvider {
	name = 'Gemini'
	private apiKey: string

	constructor(apiKey: string) {
		this.apiKey = apiKey
	}

	async generateText(prompt: string, params?: Record<string, unknown>): Promise<TextGenResult> {
		const modelId = stringParam(params?.modelId, 'gemini-2.5-flash')
		const refImages = Array.isArray(params?.refImages) ? params.refImages.filter((ref): ref is string => typeof ref === 'string') : []
		const refVideos = Array.isArray(params?.refVideos) ? params.refVideos.filter((ref): ref is string => typeof ref === 'string') : []
		const refAudios = Array.isArray(params?.refAudios) ? params.refAudios.filter((ref): ref is string => typeof ref === 'string') : []
		const refPdfs = Array.isArray(params?.refPdfs) ? params.refPdfs.filter((ref): ref is string => typeof ref === 'string') : []

		// Build parts: media first, then text
		const parts: unknown[] = []

		for (const ref of refImages) {
			const parsed = parseDataUri(ref)
			// Inline only small images; large ones go through the Files API so the
			// whole generateContent request stays under the size limit.
			if (parsed && base64ByteLength(parsed.data) <= GEMINI_INLINE_IMAGE_MAX_BYTES) {
				parts.push({
					inlineData: { mimeType: parsed.mimeType, data: parsed.data },
				})
			} else {
				const file = await this.fileDataPart(ref, imageMimeTypeFromRef(ref), 'image')
				parts.push({ fileData: file })
			}
		}
		for (const ref of refVideos) {
			const file = await this.fileDataPart(ref, videoMimeTypeFromRef(ref), 'video')
			parts.push({ fileData: file })
		}
		for (const ref of refAudios) {
			const file = await this.fileDataPart(ref, audioMimeTypeFromRef(ref), 'audio')
			parts.push({ fileData: file })
		}
		for (const ref of refPdfs) {
			const file = await this.fileDataPart(ref, 'application/pdf', 'document')
			parts.push({ fileData: file })
		}

		parts.push({ text: prompt })

		const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`

		const response = await requestUrl({
			url,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-goog-api-key': this.apiKey,
			},
			throw: false,
			body: JSON.stringify({
				systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
				contents: [{ parts }],
			}),
		})

		throwForGoogleError('Gemini text', response)
		const data = response.json
		const text = asArray(asRecord(asRecord(asArray(asRecord(data)?.candidates)[0])?.content)?.parts)
			.map(part => asRecord(part))
			.filter(Boolean)
			.filter(part => part?.text)
			.map(part => stringParam(part?.text, ''))
			?.join('\n')
			?.trim()

		if (!text) throw new Error('Gemini: No text in response')

		return { text }
	}

	private async fileDataPart(ref: string, fallbackMimeType: string, label: string): Promise<{ mimeType: string; fileUri: string }> {
		const decoded = dataUriToBytes(ref)
		if (!decoded) {
			// The API-key endpoint (generativelanguage.googleapis.com) only accepts a
			// Files API URI or a YouTube URL in fileData.fileUri — NOT an arbitrary
			// public URL (verified live: an external https URL returns HTTP 500). Pass
			// an already-valid URI through; otherwise fetch and re-host via the Files API.
			if (/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/files\//.test(ref) || /(youtube\.com|youtu\.be)\//.test(ref)) {
				return { mimeType: fallbackMimeType, fileUri: ref }
			}
			const resp = await requestUrl({ url: ref })
			const fileUri = await uploadToGeminiFiles(this.apiKey, resp.arrayBuffer, fallbackMimeType, label)
			return { mimeType: fallbackMimeType, fileUri }
		}
		const mimeType = decoded.mimeType || fallbackMimeType
		const fileUri = await uploadToGeminiFiles(this.apiKey, copyToArrayBuffer(decoded.bytes), mimeType, label)
		return { mimeType, fileUri }
	}
}

/** Approximate decoded byte size of a base64 string. */
function base64ByteLength(b64: string): number {
	const len = b64.length
	const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
	return Math.floor((len * 3) / 4) - padding
}

/** Case-insensitive header lookup for Obsidian's requestUrl response. */
function headerValue(headers: Record<string, string> | undefined, name: string): string | undefined {
	if (!headers) return undefined
	const lower = name.toLowerCase()
	for (const key of Object.keys(headers)) {
		if (key.toLowerCase() === lower) return headers[key]
	}
	return undefined
}

function readGeminiFile(data: unknown): { uri: string; name: string; state: string } | null {
	const body = asRecord(data)
	const file = asRecord(body?.file)
	const uri = stringParam(file?.uri, '').trim()
	const name = stringParam(file?.name, '').trim()
	if (!uri || !name) return null
	return { uri, name, state: stringParam(file?.state, '') }
}

function readGeminiState(data: unknown, fallback: string): string {
	const body = asRecord(data)
	const file = asRecord(body?.file)
	return stringParam(file?.state || body?.state, fallback)
}

/**
 * Upload bytes to the Gemini Files API (resumable) and return the resulting
 * `files/...` URI, waiting until the file is ACTIVE (video/audio need server-side
 * processing). This is the only way to attach large or non-image media to a
 * generateContent call on the API-key endpoint — arbitrary public URLs are rejected.
 */
async function uploadToGeminiFiles(apiKey: string, bytes: ArrayBuffer, mimeType: string, label: string): Promise<string> {
	const numBytes = bytes.byteLength
	const start = await requestUrl({
		url: `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`,
		method: 'POST',
		headers: {
			'X-Goog-Upload-Protocol': 'resumable',
			'X-Goog-Upload-Command': 'start',
			'X-Goog-Upload-Header-Content-Length': String(numBytes),
			'X-Goog-Upload-Header-Content-Type': mimeType,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({ file: { display_name: label } }),
		throw: false,
	})
	const uploadUrl = headerValue(start.headers, 'x-goog-upload-url')
	if (!uploadUrl) throw new Error(`Gemini Files API: no upload URL (HTTP ${start.status})`)

	const fin = await requestUrl({
		url: uploadUrl,
		method: 'POST',
		headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
		body: bytes,
		throw: false,
	})
	const finJson: unknown = fin.json
	const file = readGeminiFile(finJson)
	if (!file) throw new Error(`Gemini Files API: upload failed (HTTP ${fin.status})`)

	// Images are ACTIVE immediately; video/audio go through PROCESSING.
	let state: string = file.state
	const deadline = Date.now() + 120_000
	while (state === 'PROCESSING' && Date.now() < deadline) {
		await new Promise(r => window.setTimeout(r, 2000))
		const check = await requestUrl({
			url: `https://generativelanguage.googleapis.com/v1beta/${file.name}?key=${encodeURIComponent(apiKey)}`,
			method: 'GET',
			throw: false,
		})
		const checkJson: unknown = check.json
		state = readGeminiState(checkJson, state)
	}
	if (state === 'FAILED') throw new Error('Gemini Files API: file processing failed')
	return file.uri
}

/**
 * Build Anthropic Messages API content blocks from prompt + optional images.
 */
function buildAnthropicContent(prompt: string, refImages: string[], refPdfs: string[]): unknown[] {
	const content: unknown[] = []
	for (const dataUri of refPdfs) {
		const match = dataUri.match(/^data:([^;]+);base64,(.+)$/)
		if (match) {
			content.push({
				type: 'document',
				source: { type: 'base64', media_type: match[1], data: match[2] },
			})
		}
	}
	for (const dataUri of refImages) {
		const match = dataUri.match(/^data:([^;]+);base64,(.+)$/)
		if (match) {
			content.push({
				type: 'image',
				source: { type: 'base64', media_type: match[1], data: match[2] },
			})
		}
	}
	content.push({ type: 'text', text: prompt })
	return content
}

function parseAnthropicText(data: unknown): string {
	const blocks = recordValue(data).content
	if (!Array.isArray(blocks)) return ''
	return blocks.map(recordValue).filter(b => b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n').trim()
}

/**
 * Anthropic Claude text generation (direct API).
 */
export class AnthropicTextProvider implements TextGenProvider {
	name = 'Claude'
	private apiKey: string

	constructor(apiKey: string) {
		this.apiKey = apiKey
	}

	async generateText(prompt: string, params?: Record<string, unknown>): Promise<TextGenResult> {
		const modelId = params?.modelId || 'claude-sonnet-4-6'
		const refImages: string[] = Array.isArray(params?.refImages) ? params.refImages.filter((r): r is string => typeof r === 'string') : []
		const refPdfs: string[] = Array.isArray(params?.refPdfs) ? params.refPdfs.filter((r): r is string => typeof r === 'string') : []

		const response = await requestUrl({
			url: 'https://api.anthropic.com/v1/messages',
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-api-key': this.apiKey,
				'anthropic-version': '2023-06-01',
			},
			body: JSON.stringify({
				model: modelId,
				max_tokens: 4096,
				system: SYSTEM_PROMPT,
				messages: [{ role: 'user', content: buildAnthropicContent(prompt, refImages, refPdfs) }],
			}),
		})

		const text = parseAnthropicText(response.json)
		if (!text) throw new Error('Claude: No text in response')

		const estimatedCost = claudeTextCost(modelId, recordValue(response.json).usage)
		return { text, ...(estimatedCost ? { estimatedCost } : {}) }
	}
}

/**
 * Anthropic Claude text generation via AWS Bedrock (SigV4-signed).
 */
export class BedrockClaudeTextProvider implements TextGenProvider {
	name = 'Bedrock Claude'
	private accessKeyId: string
	private secretAccessKey: string
	private region: string

	constructor(accessKeyId: string, secretAccessKey: string, region: string) {
		this.accessKeyId = accessKeyId
		this.secretAccessKey = secretAccessKey
		this.region = region || 'us-east-1'
	}

	async generateText(prompt: string, params?: Record<string, unknown>): Promise<TextGenResult> {
		const bedrockModelId = params?.modelId
		if (typeof bedrockModelId !== 'string' || !bedrockModelId) throw new Error('Bedrock: missing modelId')
		const refImages: string[] = Array.isArray(params?.refImages) ? params.refImages.filter((r): r is string => typeof r === 'string') : []
		const refPdfs: string[] = Array.isArray(params?.refPdfs) ? params.refPdfs.filter((r): r is string => typeof r === 'string') : []

		const url = `https://bedrock-runtime.${this.region}.amazonaws.com/model/${encodeURIComponent(bedrockModelId)}/invoke`
		const body = JSON.stringify({
			anthropic_version: 'bedrock-2023-05-31',
			max_tokens: 4096,
			system: SYSTEM_PROMPT,
			messages: [{ role: 'user', content: buildAnthropicContent(prompt, refImages, refPdfs) }],
		})

		const headers = await signRequest({
			method: 'POST',
			url,
			region: this.region,
			service: 'bedrock',
			accessKeyId: this.accessKeyId,
			secretAccessKey: this.secretAccessKey,
			body,
			extraHeaders: {
				'content-type': 'application/json',
				accept: 'application/json',
			},
			})

		// Electron's requestUrl forbids manually setting the `host` header (ERR_INVALID_ARGUMENT).
		// It must still be in the SigV4 signature, but stripped from outgoing headers.
		const sendHeaders = { ...headers }
		delete sendHeaders.host
		const response = await requestUrl({ url, method: 'POST', headers: sendHeaders, body })
		const text = parseAnthropicText(response.json)
		if (!text) throw new Error('Bedrock Claude: No text in response')

		return { text }
	}
}

/**
 * xAI Grok text generation via Responses API (images + PDFs).
 */
export class XAITextProvider implements TextGenProvider {
	name = 'xAI'
	private apiKey: string
	private baseUrl: string

	constructor(apiKey: string, baseUrl: string = 'https://api.x.ai/v1') {
		this.apiKey = apiKey
		this.baseUrl = baseUrl.replace(/\/$/, '')
	}

	async generateText(prompt: string, params?: Record<string, unknown>): Promise<TextGenResult> {
		const modelId = stringParam(params?.modelId, 'grok-4-3')
		const refImages: string[] = Array.isArray(params?.refImages) ? params.refImages.filter((r): r is string => typeof r === 'string') : []
		const refPdfs: string[] = Array.isArray(params?.refPdfs) ? params.refPdfs.filter((r): r is string => typeof r === 'string') : []
		const content = buildResponsesInputContent(prompt, refImages, refPdfs)

		const response = await requestUrl({
			url: `${this.baseUrl}/responses`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${this.apiKey}`,
			},
			throw: false,
			body: JSON.stringify({
				model: modelId,
				instructions: SYSTEM_PROMPT,
				input: [{ role: 'user', content }],
				max_output_tokens: 4096,
			}),
		})

		if (response.status >= 400) throw new Error(parseProviderError('xAI responses', response))
		const text = extractOpenAIResponsesText(response.json)
		if (!text) throw new Error('Grok: No text in response')
		return { text }
	}
}

/* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return -- Resume strict linting after the runtime-shaped data boundary. */
