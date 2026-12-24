import { PIXVERSE_V7_DURATION, PIXVERSE_V7_ID, PIXVERSE_V7_RATIOS, PIXVERSE_V7_RESOLUTIONS } from '../models/pixverse'

function refs(value: unknown, maximum: number, name: string): string[] {
	if (value === undefined) return []
	if (!Array.isArray(value) || !value.every((entry: unknown): entry is string => typeof entry === 'string' && !!entry.trim())) {
		throw new Error('PixVerse V7 requires valid ' + name + ' references.')
	}
	if (value.length > maximum) throw new Error('PixVerse V7 accepts at most ' + maximum + ' ' + name + ' references.')
	return value
}

export function validatePixverseDurations(values: number[], kind: 'video' | 'audio'): void {
	if (values.some(value => !Number.isFinite(value) || value < 3) || values.reduce((sum, value) => sum + value, 0) > 30) {
		throw new Error('PixVerse V7 ' + kind + ' references need at least 3 seconds per clip and at most 30 seconds total.')
	}
}

export function buildApimartPixverseRequest(prompt: string, params: Record<string, unknown> = {}) {
	const images = refs(params.refImages, 30, 'image')
	const videos = refs(params.refVideos, 5, 'video')
	const audios = refs(params.refAudios, 5, 'audio')
	refs(params.refPdfs, 0, 'PDF')
	const mediaCount = images.length + videos.length + audios.length
	const mode = params.genMode ?? (videos.length || audios.length || images.length > 1 ? 'reference-to-video' : images.length ? 'first-frame' : 'text-to-video')
	const text = prompt.trim()
	if (mode !== 'text-to-video' && mode !== 'first-frame' && mode !== 'reference-to-video') throw new Error('Unsupported PixVerse V7 mode.')
	if (mode === 'text-to-video' && mediaCount) throw new Error('PixVerse V7 text-to-video does not accept references.')
	if (mode === 'first-frame' && (images.length !== 1 || mediaCount !== 1)) throw new Error('PixVerse V7 first-frame mode needs exactly one image and no other references.')
	if (mode === 'reference-to-video' && !mediaCount) throw new Error('PixVerse V7 Fusion needs at least one reference.')
	if (!text && (mode === 'text-to-video' || (mode === 'reference-to-video' && (images.length || videos.length)))) {
		throw new Error('PixVerse V7 requires a prompt for text-to-video or Fusion with images or video.')
	}
	const rawDuration = params.duration ?? PIXVERSE_V7_DURATION.default
	const duration = typeof rawDuration === 'string' && /^\d+$/.test(rawDuration.trim()) ? Number(rawDuration) : rawDuration
	if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < PIXVERSE_V7_DURATION.min || duration > PIXVERSE_V7_DURATION.max) {
		throw new Error('PixVerse V7 duration must be a whole number from 3 to 60 seconds.')
	}
	const resolution = params.resolution ?? '720p'
	if (typeof resolution !== 'string' || !PIXVERSE_V7_RESOLUTIONS.includes(resolution)) throw new Error('Unsupported PixVerse V7 resolution.')
	const aspectRatio = params.aspect_ratio ?? 'auto'
	if (mode !== 'first-frame' && (typeof aspectRatio !== 'string' || (aspectRatio !== 'auto' && !PIXVERSE_V7_RATIOS.includes(aspectRatio)))) {
		throw new Error('Unsupported PixVerse V7 aspect ratio.')
	}
	const audio = params.audio ?? false
	if (audio !== true && audio !== false && audio !== 'true' && audio !== 'false') throw new Error('PixVerse V7 audio must be on or off.')
	const named = (urls: string[], prefix: string) => urls.map((url, index) => ({ url, ref_name: prefix + (index + 1) }))
	return {
		model: PIXVERSE_V7_ID,
		...(text ? { prompt: text } : {}),
		duration,
		resolution,
		...(mode !== 'first-frame' && aspectRatio !== 'auto' ? { aspect_ratio: aspectRatio } : {}),
		audio: audio === true || audio === 'true',
		...(mode === 'first-frame' ? { image_urls: images } : {}),
		...(mode === 'reference-to-video' && images.length ? { image_references: named(images, 'Image') } : {}),
		...(mode === 'reference-to-video' && videos.length ? { video_references: named(videos, 'Video') } : {}),
		...(mode === 'reference-to-video' && audios.length ? { audio_references: named(audios, 'Audio') } : {}),
	}
}
