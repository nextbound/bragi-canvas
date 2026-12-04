import { MUSE_IMAGE_ID, MUSE_IMAGE_RATIOS } from '../models/muse-image'

export function buildApimartMuseImageRequest(prompt: string, params: Record<string, unknown> = {}) {
	const trimmedPrompt = prompt.trim()
	if (!trimmedPrompt) throw new Error('Muse Image requires a prompt.')
	if ([params.refVideos, params.refAudios, params.refPdfs].some(refs => Array.isArray(refs) && refs.length > 0)) {
		throw new Error('Muse Image accepts only image references. Remove any connected video, audio, or PDF files.')
	}

	const images: unknown = params.refImages === undefined ? [] : params.refImages
	if (!Array.isArray(images) || images.length > 9 || !images.every((image): image is string => typeof image === 'string' && !!image.trim())) {
		throw new Error('Muse Image accepts up to 9 valid reference images.')
	}
	const ratio = params.aspectRatio === undefined ? 'auto' : params.aspectRatio
	if (typeof ratio !== 'string' || !MUSE_IMAGE_RATIOS.includes(ratio)) {
		throw new Error('Muse Image ratio must be Auto, 1:1, 16:9, 9:16, 4:3, 3:4, 3:2, or 2:3.')
	}

	return {
		model: MUSE_IMAGE_ID,
		prompt: trimmedPrompt,
		n: 1,
		...(ratio !== 'auto' ? { aspect_ratio: ratio } : {}),
		...(images.length ? { image_urls: images.map(image => image.trim()) } : {}),
	}
}
