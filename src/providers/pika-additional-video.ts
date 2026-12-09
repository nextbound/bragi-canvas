import type { App } from 'obsidian'
import { HAPPYWAN_PIKA_ID, HAPPYWAN_RATIOS, HAPPYWAN_RESOLUTIONS } from '../models/happywan'
import { MAGI_2_DURATION, MAGI_2_MAX_SEED, MAGI_2_PIKA_ID, MAGI_2_RATIOS, MAGI_2_RESOLUTION } from '../models/magi-2'
import { validateMagi2Inputs, type Magi2References } from './higgsfield'
import type { PikaVideoRequest } from './pika'

function bool(value: unknown, fallback: boolean, name: string): boolean {
	if (value === undefined) return fallback
	if (value === true || value === 'true') return true
	if (value === false || value === 'false') return false
	throw new Error(`Pika ${name} must be on or off.`)
}

function integer(value: unknown, fallback: number, min: number, max: number, name: string): number {
	const n = value === undefined ? fallback : typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value
	if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
		throw new Error(`Pika ${name} must be a whole number from ${min} to ${max}.`)
	}
	return n
}

function choice(value: unknown, fallback: string, options: string[], name: string): string {
	const selected = value === undefined ? fallback : value
	if (typeof selected !== 'string' || !options.includes(selected)) {
		throw new Error(`Pika ${name} must be one of: ${options.join(', ')}.`)
	}
	return selected
}

function urls(value: unknown): string[] {
	if (value === undefined) return []
	if (!Array.isArray(value) || !value.every((item: unknown): item is string =>
		typeof item === 'string' && item.length <= 8192 && /^https:\/\/[^/\s?#]+(?:[/?#]\S*)?$/.test(item))) {
		throw new Error('Pika video references must use HTTPS URLs.')
	}
	return value
}

function getReferences(params: Record<string, unknown>): Magi2References {
	return { images: urls(params.refImages), videos: urls(params.refVideos), audios: urls(params.refAudios), pdfs: urls(params.refPdfs) }
}

export function validateHappywanInputs(prompt: string, mode: unknown, { images, videos, audios, pdfs }: Magi2References): void {
	if (mode !== 'reference-to-video') throw new Error('Happywan only supports reference-to-video.')
	if (!prompt.trim() || Array.from(prompt).length > 20000) throw new Error('Happywan requires a prompt of 1 to 20000 characters.')
	if (pdfs.length) throw new Error('Happywan does not support PDF references.')
	if (!images.length && !videos.length && !audios.length) throw new Error('Happywan requires an image, video, or audio reference.')
	if (images.length > 50 || videos.length > 10 || audios.length > 10) {
		throw new Error('Happywan supports up to 50 images, 10 videos, and 10 audio clips.')
	}
}

export function validatePikaReferenceDurations(limit: 30 | 45, videos: number[], audios: number[]): void {
	for (const [label, values] of [['video', videos], ['audio', audios]] as const) {
		if (values.some(seconds => !Number.isFinite(seconds) || seconds < 1.999 || seconds > limit + 0.001)) {
			throw new Error(`Pika reference ${label} clips must be 2 to ${limit} seconds each.`)
		}
		if (values.reduce((total, seconds) => total + seconds, 0) > limit + 0.001) {
			throw new Error(`Pika reference ${label} clips must total at most ${limit} seconds.`)
		}
	}
}

export async function validateHappywanMedia(app: App, { images, videos, audios }: Magi2References, videoLimitMb = 100): Promise<void> {
	if (videos.some(path => !/\.(mp4|mov)$/i.test(path)) || audios.some(path => !/\.(wav|mp3)$/i.test(path))) {
		throw new Error('Happywan references must use MP4 or MOV for video and WAV or MP3 for audio.')
	}
	for (const [paths, maxBytes, label] of [
		[images, 30_000_000, 'images up to 30 MB'],
		[videos, videoLimitMb * 1_000_000, `videos up to ${videoLimitMb} MB`],
		[audios, 15_000_000, 'audio clips up to 15 MB'],
	] as const) {
		for (const path of paths) {
			const stat = await app.vault.adapter.stat(path)
			if (!stat || stat.type !== 'file' || !stat.size) throw new Error('A Happywan reference is missing or empty.')
			if (stat.size > maxBytes) throw new Error(`Happywan accepts ${label}.`)
		}
	}
}

export function buildHappywanPikaRequest(prompt: string, params: Record<string, unknown>): PikaVideoRequest {
	const refs = getReferences(params)
	validateHappywanInputs(prompt, params.genMode ?? 'reference-to-video', refs)
	return {
		path: `/v1/media/${HAPPYWAN_PIKA_ID}`,
		body: {
			prompt,
			duration: params.duration === 'auto' ? 'auto' : integer(params.duration, 5, 2, 45, 'Happywan duration'),
			resolution: choice(params.resolution, '1080p', HAPPYWAN_RESOLUTIONS, 'Happywan resolution'),
			ratio: choice(params.aspect_ratio, 'adaptive', HAPPYWAN_RATIOS, 'Happywan ratio'),
			audio: bool(params.generate_audio, true, 'Happywan audio'),
			watermark: bool(params.watermark, false, 'Happywan watermark'),
			...(refs.images.length ? { reference_image_urls: refs.images } : {}),
			...(refs.videos.length ? { reference_video_urls: refs.videos } : {}),
			...(refs.audios.length ? { reference_audio_urls: refs.audios } : {}),
		},
	}
}

export function buildMagi2PikaRequest(prompt: string, params: Record<string, unknown>): PikaVideoRequest {
	const mode = params.genMode ?? 'text-to-video'
	const refs = getReferences(params)
	validateMagi2Inputs(prompt, mode, refs)
	const seed = integer(params.seed, -1, -1, MAGI_2_MAX_SEED, 'MAGI-2 seed')
	const body = {
		...(prompt.trim() ? { prompt } : {}),
		duration: integer(params.duration, MAGI_2_DURATION.default, MAGI_2_DURATION.min, MAGI_2_DURATION.max, 'MAGI-2 duration'),
		resolution: choice(params.resolution, MAGI_2_RESOLUTION, [MAGI_2_RESOLUTION], 'MAGI-2 resolution'),
		ratio: choice(params.aspect_ratio, '16:9', MAGI_2_RATIOS, 'MAGI-2 ratio'),
		generate_audio: bool(params.generate_audio, true, 'MAGI-2 audio'),
		...(seed === -1 ? {} : { seed }),
	}
	const base = `/v1/media/${MAGI_2_PIKA_ID}`
	if (mode === 'first-frame' || mode === 'first-last-frame') {
		return { path: `${base}/image-to-video`,
			body: { ...body, image_url: refs.images[0], ...(mode === 'first-last-frame' ? { end_image_url: refs.images[1] } : {}) } }
	}
	if (mode === 'reference-to-video') {
		return { path: `${base}/reference-to-video`, body: {
			...body,
			...(refs.images.length ? { image_urls: refs.images } : {}),
			...(refs.videos.length ? { video_urls: refs.videos } : {}),
			...(refs.audios.length ? { audio_urls: refs.audios } : {}),
		} }
	}
	return { path: `${base}/text-to-video`, body }
}
