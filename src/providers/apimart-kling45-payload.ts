import { KLING_45_APIMART_ID, KLING_45_RATIOS } from '../models/kling'
import { stringParam } from './params'

interface Kling45Request {
	model: string
	prompt: string
	duration: number
	resolution: string
	aspect_ratio?: string
	image_urls?: string[]
}

function references(value: unknown): string[] {
	if (value === undefined) return []
	if (!Array.isArray(value) || !value.every((url): url is string => typeof url === 'string' && !!url.trim())) {
		throw new Error('Kling 4.5 Preview expects non-empty media references.')
	}
	return value
}

export function buildApimartKling45Request(prompt: string, params: Record<string, unknown> = {}): Kling45Request {
	const mode = stringParam(params.genMode, 'text-to-video')
	if (!['text-to-video', 'first-frame', 'first-last-frame'].includes(mode)) throw new Error('Kling 4.5 Preview does not support this mode.')
	if (!prompt.trim()) throw new Error('Kling 4.5 Preview requires a prompt.')
	const rawDuration = params.duration ?? 5
	const duration = typeof rawDuration === 'string' || typeof rawDuration === 'number' ? Number(rawDuration) : NaN
	if (!Number.isInteger(duration) || duration < 3 || duration > 45) throw new Error('Kling 4.5 Preview duration must be a whole number from 3 to 45 seconds.')
	const resolution = stringParam(params.resolution, '1080p').toLowerCase()
	if (resolution !== '480p' && resolution !== '1080p') throw new Error('Kling 4.5 Preview supports only 480p and 1080p.')
	const images = references(params.refImages)
	if (['refVideos', 'refAudios', 'refPdfs'].some(key => references(params[key]).length > 0)) {
		throw new Error('Kling 4.5 Preview accepts only image frames as references.')
	}
	const count = mode === 'text-to-video' ? 0 : mode === 'first-frame' ? 1 : 2
	if (images.length !== count) throw new Error(`Kling 4.5 Preview ${mode} requires exactly ${count} connected images.`)
	const body: Kling45Request = { model: KLING_45_APIMART_ID, prompt: prompt.trim(), duration, resolution }
	if (count > 0) body.image_urls = images
	else {
		const ratio = stringParam(params.aspect_ratio, '16:9')
		if (!KLING_45_RATIOS.includes(ratio)) throw new Error('Kling 4.5 Preview does not support this ratio.')
		body.aspect_ratio = ratio
	}
	return body
}
