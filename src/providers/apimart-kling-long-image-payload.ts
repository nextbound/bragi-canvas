import { KLING_LONG_IMAGE_ID, klingLongImageControls } from '../models/kling-long-image'

export function buildApimartKlingLongImageRequest(prompt: string, params: Record<string, unknown> = {}) {
	const trimmedPrompt = prompt.trim()
	if (!trimmedPrompt) throw new Error('Kling 4.0 long image requires a product prompt.')

	const images: readonly unknown[] = Array.isArray(params.refImages) ? params.refImages : []
	if (images.length < 1 || images.length > 3 || !images.every((image): image is string => typeof image === 'string' && !!image.trim())) {
		throw new Error('Kling 4.0 long image requires 1 to 3 product reference images.')
	}
	if ([params.refVideos, params.refAudios, params.refPdfs].some(refs => Array.isArray(refs) && refs.length > 0)) {
		throw new Error('Kling 4.0 long image accepts only product images as media references.')
	}

	const controls = klingLongImageControls
	const length = params.length === undefined ? controls.length.default : params.length
	if (typeof length !== 'string' || !controls.length.options.some(option => option.value === length)) {
		throw new Error('Kling 4.0 long image length must be short, medium, or long.')
	}
	const resolution = params.resolution === undefined ? controls.resolution.default : params.resolution
	if (typeof resolution !== 'string' || !controls.resolution.options.some(option => option.value === resolution)) {
		throw new Error('Kling 4.0 long image resolution must be 1K or 2K.')
	}

	return {
		model: KLING_LONG_IMAGE_ID,
		skill: 'ecommerce',
		prompt: trimmedPrompt,
		image_urls: images.map(image => image.trim()),
		length,
		resolution,
	}
}
