import { getProviderModes } from '../models'
import { applyProviderOverride } from '../models/params'
import { apimartSeedanceModels } from '../models/seedance'
import type { ModelConfig } from '../models/types'
import { getSeedanceReferenceLimits, isSeedance25ModelId } from '../seedance-capabilities'

interface ApimartSeedanceRequest {
	model: string
	prompt: string
	resolution: string
	size: string
	duration: number
	generate_audio: boolean
	image_with_roles?: { url: string; role: 'first_frame' | 'last_frame' }[]
	image_urls?: string[]
	video_urls?: string[]
	audio_urls?: string[]
	omni_reference_task_type?: 'reference'
}

export function getApimartSeedanceModel(apiModelId: string): ModelConfig | undefined {
	return apimartSeedanceModels.find(model => model.supportedProviders.apimart.apiModelId === apiModelId)
}

function refs(value: unknown): string[] {
	if (value === undefined) return []
	if (!Array.isArray(value) || !value.every((item: unknown): item is string => typeof item === 'string' && !!item.trim())) {
		throw new Error('APIMart Seedance references must be nonempty strings.')
	}
	return value
}

export function buildApimartSeedanceRequest(
	model: ModelConfig,
	prompt: string,
	params: Record<string, unknown>,
): ApimartSeedanceRequest {
	const mode = params.genMode ?? 'text-to-video'
	const modes = getProviderModes(model, 'apimart')
	if (typeof mode !== 'string' || !modes.some(supported => supported === mode)) {
		throw new Error(`APIMart ${model.name} does not support this generation mode.`)
	}
	if (!prompt.trim()) throw new Error(`APIMart ${model.name} requires a prompt.`)
	if (refs(params.refPdfs).length) throw new Error(`APIMart ${model.name} does not accept PDF references.`)

	const selected = (id: string): string => {
		const param = model.params.find(param => param.id === id)
		if (!param) throw new Error(`Missing Seedance parameter ${id}.`)
		const effective = applyProviderOverride(param, 'apimart')
		const options = effective.optionsByMode?.[mode] ?? effective.options
		const input = params[id] ?? effective.default
		const value = typeof input === 'string' || typeof input === 'number' || typeof input === 'boolean' ? String(input) : undefined
		const option = options?.find(option => option.value === value)
		if (!option) {
			throw new Error(`APIMart ${model.name} ${param.label.toLowerCase()} must be one of ${options?.map(option => option.value).join(', ')}.`)
		}
		return option.value
	}
	const body: ApimartSeedanceRequest = {
		model: model.supportedProviders.apimart.apiModelId,
		prompt,
		resolution: selected('resolution'),
		size: selected('ratio'),
		duration: Number(selected('duration')),
		generate_audio: selected('generate_audio') === 'true',
	}

	const images = refs(params.refImages)
	const videos = refs(params.refVideos)
	const audios = refs(params.refAudios)
	const is25 = isSeedance25ModelId(model.id)
	const limits = model.id === 'seedance-2.5-flash' ? { images: 10, videos: 5, audios: 5 } : getSeedanceReferenceLimits(model.id)
	if (images.length > limits.images) throw new Error(`APIMart ${model.name} supports up to ${limits.images} reference images.`)
	if (videos.length > limits.videos) throw new Error(`APIMart ${model.name} supports up to ${limits.videos} reference videos.`)
	if (audios.length > limits.audios) throw new Error(`APIMart ${model.name} supports up to ${limits.audios} reference audio clips.`)

	if (mode === 'text-to-video') {
		if (images.length || videos.length || audios.length) throw new Error('APIMart Seedance text-to-video does not accept reference media.')
		return body
	}
	if (mode === 'first-frame' || mode === 'first-last-frame') {
		const count = mode === 'first-frame' ? 1 : 2
		if (images.length !== count || videos.length || audios.length) {
			throw new Error(`APIMart Seedance ${mode} requires exactly ${count} image${count === 1 ? '' : 's'} and no video or audio.`)
		}
		body.image_with_roles = images.map((url, index) => ({ url, role: index === 0 ? 'first_frame' : 'last_frame' }))
		return body
	}
	if (mode === 'image-ref' && (!images.length || videos.length)) {
		throw new Error('APIMart Seedance image-ref requires at least one image and no video. Use video-ref for reference videos.')
	}
	if (mode === 'video-ref' && !videos.length && !audios.length) {
		throw new Error('APIMart Seedance video-ref requires a video or audio reference.')
	}
	if (!is25 && audios.length && !images.length && !videos.length) {
		throw new Error('APIMart Seedance 2.0 audio references require an image or video.')
	}

	if (images.length) body.image_urls = images
	if (videos.length) body.video_urls = videos
	if (audios.length) body.audio_urls = audios
	if (is25) body.omni_reference_task_type = 'reference'
	return body
}
