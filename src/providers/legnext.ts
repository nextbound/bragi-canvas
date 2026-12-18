/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- Obsidian Canvas internals and provider payloads are runtime-shaped data that this plugin narrows at use sites. */
import type { ImageProvider, GenerateImageResult } from './types'
import type { App } from 'obsidian'
import { requestUrl } from 'obsidian'
import { stringParam } from './params'
import { getMidjourneyVersionOptions, legacyMidjourneyVersion } from '../models/midjourney'

const BASE_URL = 'https://api.legnext.ai/api'

interface LegnextImageOutput {
	image_url?: unknown
	image_urls?: unknown
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasMidjourneyFlag(prompt: string, aliases: string[]): boolean {
	const names = aliases.map(escapeRegExp).join('|')
	return new RegExp(`(?:^|\\s)--(?:${names})(?=\\s|=|$)`, 'i').test(prompt)
}

function appendFlag(prompt: string, aliases: string[], value: string): string {
	return hasMidjourneyFlag(prompt, aliases) ? prompt : `${prompt} ${value}`
}

/** Build the provider prompt while preserving explicit user-authored Midjourney flags. */
export function buildLegnextPrompt(prompt: string, params: Record<string, unknown> = {}): string {
	const version = params.version ?? legacyMidjourneyVersion(stringParam(params.modelId, '')) ?? 'v8.2'
	if (!getMidjourneyVersionOptions('legnext').some(option => option.value === version)) {
		throw new Error('Legnext: Select a supported Midjourney version.')
	}
	const isNiji = version === 'niji-7'
	let mjPrompt = prompt

	if (isNiji) {
		mjPrompt = appendFlag(mjPrompt, ['niji'], '--niji 7')
	} else {
		mjPrompt = appendFlag(mjPrompt, ['v', 'version'], '--v 8.2')
	}

	const ar = stringParam(params.ar, '1:1')
	mjPrompt = appendFlag(mjPrompt, ['ar', 'aspect'], `--ar ${ar}`)

	const stylize = stringParam(params.stylize, '100')
	if (stylize !== '100') {
		mjPrompt = appendFlag(mjPrompt, ['stylize', 's'], `--stylize ${stylize}`)
	}

	if (isNiji) return mjPrompt

	const resolution = stringParam(params.resolution, 'standard').toLowerCase()
	if (resolution !== 'standard' && resolution !== 'hd') {
		throw new Error('Legnext: Resolution must be standard or hd')
	}
	if (resolution === 'hd') {
		mjPrompt = appendFlag(mjPrompt, ['hd'], '--hd')
	}

	const chaos = stringParam(params.chaos, '0')
	if (chaos !== '0') {
		mjPrompt = appendFlag(mjPrompt, ['chaos', 'c'], `--chaos ${chaos}`)
	}

	const style = stringParam(params.style, 'default').toLowerCase()
	if (style !== 'default' && style !== 'raw') {
		throw new Error('Legnext: Style must be default or raw')
	}
	if (style === 'raw' && !hasMidjourneyFlag(mjPrompt, ['style', 'raw'])) {
		mjPrompt += ' --style raw'
	}

	const stop = stringParam(params.stop, '100')
	if (stop !== '100') {
		mjPrompt = appendFlag(mjPrompt, ['stop'], `--stop ${stop}`)
	}

	const weird = stringParam(params.weird, '0')
	if (weird !== '0') {
		mjPrompt = appendFlag(mjPrompt, ['weird', 'w'], `--weird ${weird}`)
	}

	return mjPrompt
}

export function selectLegnextImageUrl(output: LegnextImageOutput | null | undefined): string | undefined {
	// Legnext returns split images in image_urls and the four-image preview grid in image_url.
	const individualUrl = Array.isArray(output?.image_urls)
		? output.image_urls.find((url): url is string => typeof url === 'string' && url.length > 0)
		: undefined
	if (individualUrl) return individualUrl

	return typeof output?.image_url === 'string' && output.image_url.length > 0
		? output.image_url
		: undefined
}

/**
 * Legnext AI provider for Midjourney image generation.
 * Async: POST /v1/diffusion → poll GET /v1/job/{id} → download image.
 * Model version and params are embedded in the prompt text (--v 8.2, --ar 16:9, etc.)
 */
export class LegnextProvider implements ImageProvider {
	name = 'Legnext'
	private apiKey: string
	private app: App
	private outputDir: string

	constructor(apiKey: string, app: App, outputDir: string) {
		this.apiKey = apiKey
		this.app = app
		this.outputDir = outputDir
	}

	async generateImage(prompt: string, params?: Record<string, unknown>): Promise<GenerateImageResult> {
		const mjPrompt = buildLegnextPrompt(prompt, params)

		// Submit task
		const submitResponse = await requestUrl({
			url: `${BASE_URL}/v1/diffusion`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-api-key': this.apiKey,
			},
			body: JSON.stringify({ text: mjPrompt }),
		})

		const submitData = submitResponse.json
		if (submitData.error?.message) {
			throw new Error(`Legnext: ${submitData.error.message}`)
		}

		const jobId = submitData.job_id
		if (!jobId) {
			throw new Error('Legnext: No job_id returned')
		}

		// Poll for completion (MJ can take 1-3 minutes)
		const imageUrl = await this.pollForResult(jobId)

		// Download image
		const imgResponse = await requestUrl({ url: imageUrl })
		const timestamp = Date.now()
		const ext = imageUrl.includes('.png') ? 'png' : imageUrl.includes('.webp') ? 'webp' : 'jpg'
		const fileName = `mj_${timestamp}.${ext}`
		const filePath = `${this.outputDir}/${fileName}`

		const adapter = this.app.vault.adapter
		if (!await adapter.exists(this.outputDir)) {
			await adapter.mkdir(this.outputDir)
		}

		await adapter.writeBinary(filePath, imgResponse.arrayBuffer)
		return { filePath, receivedAt: timestamp }
	}

	private async pollForResult(jobId: string): Promise<string> {
		const maxAttempts = 60 // 5 minutes max (5s intervals)
		for (let i = 0; i < maxAttempts; i++) {
			await new Promise(resolve => window.setTimeout(resolve, 5000))

			const response = await requestUrl({
				url: `${BASE_URL}/v1/job/${jobId}`,
				method: 'GET',
				headers: { 'x-api-key': this.apiKey },
			})

			const data = response.json
			if (data.status === 'completed') {
				const url = selectLegnextImageUrl(data.output)
				if (!url) throw new Error('Legnext: No image URL in completed job')
				return url
			}

			if (data.status === 'failed') {
				throw new Error(`Legnext: ${data.error?.message || 'Generation failed'}`)
			}

			// pending or processing — continue polling
		}

		throw new Error('Legnext: Generation timed out (5 minutes)')
	}
}

/* eslint-enable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- Resume strict linting after the runtime-shaped data boundary. */
