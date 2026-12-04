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

type SeedAudioOptions = Parameters<AudioProvider['generateAudio']>[1]

/** Build the BytePlus `contents/generations` body. SVRouter sends the same body with its `sv-*` model. */
export function buildSeedAudioRequest(prompt: string, options: SeedAudioOptions) {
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
	if (mode === 'tts' && [...text.matchAll(/@audio\s*(\d+)/gi)].some(match => Number(match[1]) < 1 || Number(match[1]) > audios.length)) {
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
			if (videos.length && param === 'speech_rate') continue
			const value = Number(options[param] ?? 0)
			if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Seed Audio 1.5: ${param} must be a whole number from ${min} to ${max}.`)
			audioConfig[param] = value
		}
	}
	const body: Record<string, unknown> = { model: modelId, content, output_format: format, audio_config: audioConfig }
	if (videos.length) body.include = ['video_url']
	if (mode === 'video-dubbing') {
		const language = options.target_language ?? 'en'
		if (!SEED_AUDIO_TARGET_LANGUAGES.some(([value]) => value === language)) throw new Error('Seed Audio 1.5: Select a supported target language.')
		body.dubbing_config = {
			target_language: language,
			...(options.subtitleUrl ? { custom_subtitle: { format: 'srt', url: options.subtitleUrl } } : {}),
		}
	}
	return { body, format }
}

/**
 * Format a Seed Audio error (`{ code, message }` from BytePlus or an SVRouter audio task) as
 * `Seed Audio 1.5: code — message`, with the API key and media URLs removed.
 */
export function seedAudioErrorMessage(
	error: Record<string, unknown>,
	fallback: string,
	{ secret, requestId }: { secret?: string; requestId?: string } = {},
): string {
	const detail = [error.code, error.message].filter(value => typeof value === 'string' && value).join(' — ')
	const safeDetail = secret ? detail.split(secret).join('[redacted]') : detail
	const message = safeDetail.replace(/(?:https?:\/\/|data:|tos:\/\/)\S+/g, '[media reference]')
	const requestSuffix = requestId && !message.includes(requestId) ? ` (request ${requestId})` : ''
	return `Seed Audio 1.5: ${message || fallback}${requestSuffix}`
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
			throw new Error(seedAudioErrorMessage(error, `HTTP ${response.status}`, { secret: this.apiKey, requestId }))
		}
		return saveSeedAudioOutputs(this.app, this.outputDir, data, body, options, format)
	}
}

/**
 * Download the files of a finished Seed Audio generation (the BytePlus response body, or the
 * `result` of an SVRouter audio task) into the vault: the dubbed video first when the request
 * asked for it, then each returned audio track.
 */
export async function saveSeedAudioOutputs(
	app: App,
	outputDir: string,
	data: Record<string, unknown>,
	body: Record<string, unknown>,
	options: SeedAudioOptions,
	format: string,
): Promise<GenerateAudioResult> {
	const { audios, video_url: videoUrl } = recordValue(data.content)
	const generation = typeof data.id === 'string' ? ` (generation ${data.id})` : ''
	const artifacts: { url: unknown; name: string; ext: string }[] = []
	const needsVideo = Boolean(body.include)
	if (needsVideo) {
		const [source] = stringArray(options.refVideos)
		const ext = /\.mov(?:[?#]|$)/i.test(source) ? 'mov' : 'mp4'
		artifacts.push({ url: videoUrl, name: 'dubbed', ext })
	}
	const names = new Map([['speaker', 'voices'], ['bgm', 'music'], ['sfx', 'effects'], ['composite', 'combined']])
	const trackTypes = new Set<string>()
	for (const [index, entry] of (Array.isArray(audios) ? audios : []).entries()) {
		const { url, type } = recordValue(entry)
		const label = typeof type === 'string' ? names.get(type) : undefined
		if (typeof type === 'string') trackTypes.add(type)
		artifacts.push({ url, name: `${label || 'audio'}_${index + 1}`, ext: format })
	}
	if (!artifacts.length) throw new Error(`Seed Audio 1.5 returned no audio tracks${generation}.`)
	const adapter = app.vault.adapter
	if (!await adapter.exists(outputDir)) await adapter.mkdir(outputDir)
	const batchId = crypto.randomUUID()
	const filePaths: string[] = []
	const missing: string[] = []
	for (const { url, name, ext } of artifacts) {
		if (typeof url === 'string' && url.startsWith('https://')) {
			try {
				const output = await requestUrl({ url })
				if (!output.arrayBuffer.byteLength) throw new Error('Empty download.')
				const filePath = `${outputDir}/${name}_${batchId}.${ext}`
				await adapter.writeBinary(filePath, output.arrayBuffer)
				filePaths.push(filePath)
				continue
			} catch { /* Report each missing artifact after saving the rest. */ }
		}
		missing.push(name)
	}
	if (!filePaths.length) throw new Error(`Seed Audio 1.5 could not save any returned files${generation}.`)
	const warnings: string[] = []
	if (missing.length) warnings.push(`Saved ${filePaths.length} of ${artifacts.length} files. Missing: ${missing.join(', ')}.`)
	if (options.threeStems) {
		const absent = ['speaker', 'bgm', 'sfx'].filter(type => !trackTypes.has(type))
		if (absent.length) warnings.push(`BytePlus did not identify these tracks: ${absent.map(type => names.get(type)).join(', ')}.`)
	}
	const warning = warnings.length ? warnings.join(' ') + generation : undefined
	return { filePaths, warning }
}
