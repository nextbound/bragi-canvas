import { recordValue, stringArray } from '../runtime-values'
import { stringParam } from './params'

const VERSIONS = new Map([
	['v9', '9'],
	['v8.2', '8.2'],
	['niji-7', '7'],
	['niji-8', '8'],
])

export function buildApimartMidjourneyRequest(prompt: string, params: Record<string, unknown>, refs: string[]): Record<string, unknown> {
	const version = VERSIONS.get(stringParam(params.version, 'v8.2'))
	if (!version) throw new Error('APIMart Midjourney: Select a supported version.')
	if (!prompt.trim()) throw new Error('APIMart Midjourney: A prompt is required.')
	if (/(?:^|\s)--(?:repeat|r)(?=\s|=|$)/i.test(prompt)) throw new Error('APIMart Midjourney: Use the Bragi count control instead of the repeat flag.')
	const speed = stringParam(params.speed, version === '9' ? 'fast' : 'relax')
	if (!['relax', 'fast', 'turbo'].includes(speed)) throw new Error('APIMart Midjourney: Select Relax, Fast, or Turbo.')
	if (version === '9' && speed === 'relax') throw new Error('APIMart Midjourney V9 only supports Fast.')
	const referenceKind = stringParam(params.reference_kind, 'image')
	if (referenceKind !== 'image' && referenceKind !== 'style') throw new Error('APIMart Midjourney: Select image prompt or style reference.')
	const body: Record<string, unknown> = {
		model: 'midjourney', prompt, version,
		size: stringParam(params.ar, '1:1'),
		speed: speed === 'turbo' && version !== '7' ? 'fast' : speed,
	}
	if (version === '7' || version === '8') body.niji = true
	if (version === '9' && params.thinking === 'on') body.thinking = true
	if (version !== '7' && params.resolution === 'hd') body.hd = true
	if (params.style === 'raw') body.raw = true
	if (refs.length) body[referenceKind === 'style' ? 'sref' : 'image_urls'] = refs
	for (const [key, max] of [['stylize', 1000], ['chaos', 100], ['weird', 3000]] as const) {
		const raw = params[key]
		if (raw === undefined) continue
		const value = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN
		if (!Number.isInteger(value) || value < 0 || value > max) throw new Error(`APIMart Midjourney: ${key} must be an integer from 0 to ${max}.`)
		body[key] = value
	}
	return body
}

export function readApimartMidjourneyDetail(payload: unknown, unifiedUrls: string[]): string[] {
	const response = recordValue(payload)
	const data = response.data ?? response
	const detail = recordValue(Array.isArray(data) ? data[0] : data)
	const images = stringArray(detail.image_urls).filter(isHttps)
	if (images.length) return [...new Set(images)]
	if (unifiedUrls.length) return unifiedUrls
	return typeof detail.grid_image_url === 'string' && isHttps(detail.grid_image_url) ? [detail.grid_image_url] : []
}

export function readApimartMidjourneyTaskImages(result: unknown): string[] {
	const { images } = recordValue(result)
	if (!Array.isArray(images)) return []
	const urls: string[] = []
	for (const image of images) {
		const { url } = recordValue(image)
		urls.push(...(typeof url === 'string' ? [url] : stringArray(url)).filter(isHttps))
	}
	return [...new Set(urls)]
}

function isHttps(url: string): boolean {
	return url.startsWith('https://')
}
