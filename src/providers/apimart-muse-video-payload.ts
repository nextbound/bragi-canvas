import { MUSE_VIDEO_DURATION, MUSE_VIDEO_ID, MUSE_VIDEO_2_DURATION, MUSE_VIDEO_2_ID, MUSE_VIDEO_2_RATIOS, MUSE_VIDEO_RATIOS, MUSE_VIDEO_RESOLUTION } from '../models/muse-video'

const MAX_REFERENCE_IMAGES = 9

export function buildApimartMuseVideoRequest(prompt: string, params: Record<string, unknown> = {}) {
	const trimmedPrompt = prompt.trim()
	if (!trimmedPrompt) throw new Error('Muse Video requires a prompt.')
	if ([params.refVideos, params.refAudios, params.refPdfs].some(refs => refs !== undefined && (!Array.isArray(refs) || refs.length > 0))) {
		throw new Error('Muse Video accepts only image references. Remove any connected video, audio, or PDF files.')
	}
	const images = params.refImages ?? []
	if (!Array.isArray(images) || !images.every((image: unknown): image is string => typeof image === 'string' && image.trim().length > 0)) {
		throw new Error('Muse Video requires valid image references.')
	}
	const mode = params.genMode ?? (images.length ? 'image-ref' : 'text-to-video')
	if (mode !== 'text-to-video' && mode !== 'image-ref') throw new Error('Muse Video supports only text-to-video and image-ref modes.')
	if (mode === 'text-to-video' && images.length) throw new Error('Muse Video text-to-video mode requires zero reference images.')
	if (mode === 'image-ref' && (images.length < 1 || images.length > MAX_REFERENCE_IMAGES)) {
		throw new Error('Muse Video image-ref mode requires 1 to 9 reference images.')
	}

	const rawDuration = params.duration ?? MUSE_VIDEO_DURATION.default
	const duration = typeof rawDuration === 'string' && /^\d+$/.test(rawDuration.trim()) ? Number(rawDuration) : rawDuration
	if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < MUSE_VIDEO_DURATION.min || duration > MUSE_VIDEO_DURATION.max) {
		throw new Error('Muse Video duration must be a whole number from 2 to 10 seconds.')
	}
	if ((params.resolution ?? MUSE_VIDEO_RESOLUTION) !== MUSE_VIDEO_RESOLUTION) throw new Error('Muse Video resolution must be 720p.')
	const ratio = params.aspect_ratio ?? 'auto'
	if (typeof ratio !== 'string' || (ratio !== 'auto' && !MUSE_VIDEO_RATIOS.includes(ratio))) {
		throw new Error('Muse Video ratio must be Auto, 1:1, 16:9, 9:16, 4:3, 3:4, 3:2, or 2:3.')
	}
	return {
		model: MUSE_VIDEO_ID,
		prompt: trimmedPrompt,
		duration,
		resolution: MUSE_VIDEO_RESOLUTION,
		...(ratio !== 'auto' ? { aspect_ratio: ratio } : {}),
		...(images.length ? { image_urls: images } : {}),
	}
}

const MUSE_VIDEO_2_MODES = {
	'text-to-video': { type: 'text_to_video', min: 0, max: 0 },
	'first-frame': { type: 'first_frame', min: 1, max: 1 },
	'first-last-frame': { type: 'first_last', min: 2, max: 2 },
	'image-ref': { type: 'reference', min: 1, max: 10 },
} as const

function isMuseVideo2Mode(value: unknown): value is keyof typeof MUSE_VIDEO_2_MODES {
	return typeof value === 'string' && Object.prototype.hasOwnProperty.call(MUSE_VIDEO_2_MODES, value)
}

export function buildApimartMuseVideo2Request(prompt: string, params: Record<string, unknown> = {}) {
	const trimmedPrompt = prompt.trim()
	if (!trimmedPrompt) throw new Error('Muse Video 2.0 requires a prompt.')
	if ([params.refVideos, params.refAudios, params.refPdfs].some(refs => refs !== undefined && (!Array.isArray(refs) || refs.length > 0))) {
		throw new Error('Bragi supports only image inputs for Muse Video 2.0. Remove connected video, audio, or PDF files.')
	}
	const images = params.refImages ?? []
	if (!Array.isArray(images) || !images.every((image: unknown): image is string => typeof image === 'string' && image.trim().length > 0)) {
		throw new Error('Muse Video 2.0 requires valid image inputs.')
	}
	const mode = params.genMode ?? (images.length ? 'image-ref' : 'text-to-video')
	if (!isMuseVideo2Mode(mode)) throw new Error('Unsupported Muse Video 2.0 mode.')
	const { type, min, max } = MUSE_VIDEO_2_MODES[mode]
	if (images.length < min || images.length > max) {
		throw new Error('Muse Video 2.0 ' + mode + ' requires ' + (min === max ? String(min) : min + ' to ' + max) + ' connected images.')
	}

	const rawDuration = params.duration ?? MUSE_VIDEO_2_DURATION.default
	const duration = typeof rawDuration === 'string' && /^\d+$/.test(rawDuration.trim()) ? Number(rawDuration) : rawDuration
	if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < MUSE_VIDEO_2_DURATION.min || duration > MUSE_VIDEO_2_DURATION.max) {
		throw new Error('Muse Video 2.0 duration must be a whole number from 4 to 30 seconds.')
	}
	if ((params.resolution ?? MUSE_VIDEO_RESOLUTION) !== MUSE_VIDEO_RESOLUTION) throw new Error('Muse Video 2.0 resolution must be 720p.')
	const ratio = params.aspect_ratio ?? 'auto'
	if (typeof ratio !== 'string' || (ratio !== 'auto' && !MUSE_VIDEO_2_RATIOS.includes(ratio))) throw new Error('Unsupported Muse Video 2.0 ratio.')
	const audio = params.generate_audio ?? 'true'
	if (audio !== 'true' && audio !== 'false' && typeof audio !== 'boolean') throw new Error('Muse Video 2.0 audio must be on or off.')

	return {
		model: MUSE_VIDEO_2_ID,
		prompt: trimmedPrompt,
		duration,
		resolution: MUSE_VIDEO_RESOLUTION,
		generation_type: type,
		generate_audio: audio === 'true' || audio === true,
		...(ratio !== 'auto' ? { aspect_ratio: ratio } : {}),
		...(images.length ? { image_urls: images } : {}),
	}
}
