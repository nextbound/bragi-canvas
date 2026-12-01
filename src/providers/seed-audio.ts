import { requestUrl, type App } from 'obsidian'
import { SEED_AUDIO_SAMPLE_RATES, SEED_AUDIO_TARGET_LANGUAGES } from '../models/seed-audio'
import type { Mode } from '../models/types'
import { recordValue, stringArray } from '../runtime-values'
import type { AudioProvider, GenerateAudioResult } from './types'

type AudioReferences = { images: string[]; videos: string[]; audios: string[]; pdfs?: string[] }

export function validateSeedAudioReferences(mode: Mode | null, refs: AudioReferences): void {
	const { images, videos, audios, pdfs } = refs
	if (pdfs?.length) throw new Error('Seed Audio 1.5 does not accept PDF references.')
	if (mode === 'video-dubbing') {
		if (videos.length !== 1 || images.length || audios.length) throw new Error('Seed Audio 1.5 dubbing requires exactly one video.')
	} else if (mode === 'stem-separation') {
		if (audios.length !== 1 || images.length || videos.length) throw new Error('Seed Audio 1.5 stem separation requires exactly one audio file.')
	} else if (mode === 'tts') {
		if (images.length > 1 || videos.length > 1 || audios.length > 6) throw new Error('Seed Audio 1.5 accepts up to one image, one video, or six voice references. Video can be combined with voice references.')
		if (images.length && (videos.length || audios.length)) throw new Error('Seed Audio 1.5 image references cannot be combined with audio or video.')
	} else {
		throw new Error('Select a Seed Audio 1.5 mode.')
	}
}

function buildSeedAudioRequest(prompt: string, options: Parameters<AudioProvider['generateAudio']>[1]) {
	const { mode, modelId } = options
	if (!modelId) throw new Error('Seed Audio 1.5: Missing model ID.')
	const images = stringArray(options.refImages)
	const videos = stringArray(options.refVideos)
	const audios = stringArray(options.refAudios)
	validateSeedAudioReferences(mode, { images, videos, audios })
	const text = prompt.trim()
	if (mode === 'video-dubbing' ? text : !text) {
		throw new Error(mode === 'video-dubbing' ? 'Leave the dubbing prompt empty.' : 'Enter a prompt for Seed Audio 1.5.')
	}
	if (mode === 'tts' && [...text.matchAll(/@audio(\d+)/gi)].some(match => Number(match[1]) < 1 || Number(match[1]) > audios.length)) {
		throw new Error('Each @audioN marker must match an ordered upstream audio reference.')
	}
	const format = options.output_format ?? 'wav'
	if (format !== 'wav' && format !== 'mp3') throw new Error('Seed Audio 1.5: Select WAV or MP3.')
	const selectedRate = options.sample_rate ?? '44100'
	const sampleRate = typeof selectedRate === 'string' || typeof selectedRate === 'number' ? String(selectedRate) : ''
	if (!SEED_AUDIO_SAMPLE_RATES.includes(sampleRate)) throw new Error('Seed Audio 1.5: Select a supported sample rate.')
	const content: Record<string, unknown>[] = []
	if (text) content.push({ type: 'text', text })
	for (const url of audios) content.push({ type: 'audio_url', audio_url: { url }, role: mode === 'stem-separation' ? 'separate_audio' : 'reference_audio' })
	for (const url of images) content.push({ type: 'image_url', image_url: { url }, role: 'reference_image' })
	for (const url of videos) content.push({ type: 'video_url', video_url: { url }, role: mode === 'video-dubbing' ? 'dubbing_video' : 'reference_video' })

	const audioConfig: Record<string, number> = { sample_rate: Number(sampleRate) }
	if (mode === 'tts') {
		for (const [param, min, max] of [['speech_rate', -50, 100], ['loudness_rate', -50, 100], ['pitch_rate', -12, 12]] as const) {
			const value = Number(options[param] ?? 0)
			if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Seed Audio 1.5: ${param} must be a whole number from ${min} to ${max}.`)
			audioConfig[param] = value
		}
	}
	const body: Record<string, unknown> = { model: modelId, content, output_format: format, audio_config: audioConfig }
	if (mode === 'video-dubbing') {
		const language = options.target_language ?? 'en'
		if (!SEED_AUDIO_TARGET_LANGUAGES.some(([value]) => value === language)) throw new Error('Seed Audio 1.5: Select a supported target language.')
		body.dubbing_config = { target_language: language }
	}
	return { body, format }
}

export class SeedAudioProvider implements AudioProvider {
	name = 'Seed Audio 1.5'

	constructor(private apiKey: string, private app: App, private outputDir: string) {}

	async generateAudio(prompt: string, options: Parameters<AudioProvider['generateAudio']>[1]): Promise<GenerateAudioResult> {
		const { body, format } = buildSeedAudioRequest(prompt, options)
		const response = await requestUrl({
			url: 'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations',
			method: 'POST', contentType: 'application/json', headers: { Authorization: `Bearer ${this.apiKey}` },
			body: JSON.stringify(body), throw: false,
		})
		let data: Record<string, unknown> = {}
		try { data = recordValue(response.json) } catch { /* Treat an empty or non-JSON body as a failed response. */ }
		const error = recordValue(data.error)
		const requestId = response.headers['x-request-id'] || response.headers['x-tt-logid']
		if (response.status >= 400 || data.error) {
			const detail = [error.code, error.message].filter(value => typeof value === 'string').join(' — ')
			const safeDetail = this.apiKey ? detail.split(this.apiKey).join('[redacted]') : detail
			const message = safeDetail.replace(/(?:https?:\/\/|data:|tos:\/\/)\S+/g, '[media reference]')
			const requestSuffix = requestId && !message.includes(requestId) ? ` (request ${requestId})` : ''
			throw new Error(`Seed Audio 1.5: ${message || `HTTP ${response.status}`}${requestSuffix}`)
		}
		const { audios } = recordValue(data.content)
		const generation = typeof data.id === 'string' ? ` (generation ${data.id})` : ''
		if (!Array.isArray(audios) || audios.length === 0) throw new Error(`Seed Audio 1.5 returned no audio tracks${generation}.`)

		const adapter = this.app.vault.adapter
		if (!await adapter.exists(this.outputDir)) await adapter.mkdir(this.outputDir)
		const batchId = crypto.randomUUID()
		const filePaths: string[] = []
		for (const [index, track] of audios.entries()) {
			const { url } = recordValue(track)
			if (typeof url !== 'string' || !url.startsWith('https://')) continue
			try {
				const output = await requestUrl({ url })
				if (!output.arrayBuffer.byteLength) continue
				const filePath = `${this.outputDir}/audio_${batchId}_${index + 1}.${format}`
				await adapter.writeBinary(filePath, output.arrayBuffer)
				filePaths.push(filePath)
			} catch { /* Keep any other tracks that were saved successfully. */ }
		}
		if (!filePaths.length) throw new Error(`Seed Audio 1.5 could not save any returned audio tracks${generation}.`)
		const warning = filePaths.length === audios.length ? undefined : `Saved ${filePaths.length} of ${audios.length} Seed Audio tracks${generation}.`
		return { filePaths, warning }
	}
}
