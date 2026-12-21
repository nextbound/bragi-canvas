import type { ModelConfig } from './types'

const GPT_IMAGE_RATIOS = [
	{ label: 'Auto', value: 'auto' },
	{ label: '1:1', value: '1:1' },
	{ label: '3:2', value: '3:2' },
	{ label: '2:3', value: '2:3' },
	{ label: '4:3', value: '4:3' },
	{ label: '3:4', value: '3:4' },
	{ label: '5:4', value: '5:4' },
	{ label: '4:5', value: '4:5' },
	{ label: '16:9', value: '16:9' },
	{ label: '9:16', value: '9:16' },
	{ label: '2:1', value: '2:1' },
	{ label: '1:2', value: '1:2' },
	{ label: '3:1', value: '3:1' },
	{ label: '1:3', value: '1:3' },
	{ label: '21:9', value: '21:9' },
	{ label: '9:21', value: '9:21' },
]

export const gptImage: ModelConfig = {
	id: 'gpt-image-2',
	name: 'GPT Image 2',
	type: 'image',
	supportedProviders: {
		openai: { apiModelId: 'gpt-image-2' },
		fal: { apiModelId: 'fal-ai/gpt-image-2' },
		tokenrouter: { apiModelId: 'openai/gpt-5.4-image-2', refDelivery: { image: 'inline' } },
		apimart: { apiModelId: 'gpt-image-2-official' },
		svnewapi: { apiModelId: 'sv-gpt-image-2' },
		beatapi: { apiModelId: 'gpt-image-2' },
	},
	modes: ['text-to-image'],
	params: [
		{
			id: 'aspectRatio',
			label: 'Aspect Ratio',
			type: 'select',
			options: GPT_IMAGE_RATIOS,
			default: '1:1',
		},
		{
			id: 'imageSize',
			label: 'Size',
			type: 'select',
			options: [
				{ label: 'Auto', value: 'auto' },
				{ label: '1K', value: '1K' },
				{ label: '2K', value: '2K' },
				{ label: '4K', value: '4K' },
			],
			default: '2K',
			providerOverrides: {
				beatapi: {
					options: [
						{ label: '1K', value: '1K' },
						{ label: '2K', value: '2K' },
						{ label: '4K', value: '4K' },
					],
					default: '1K',
				},
			},
		},
		{
			id: 'quality',
			label: 'Quality',
			type: 'select',
			options: [
				{ label: 'Auto', value: 'auto' },
				{ label: 'Low', value: 'low' },
				{ label: 'Medium', value: 'medium' },
				{ label: 'High', value: 'high' },
			],
			default: 'auto',
			providerOverrides: { beatapi: { hidden: true } },
		},
	],
}

/**
 * GPT Image 2 (Official) — OpenAI's official gpt-image-2 channel via APIMart.
 * Distinct from `gpt-image-2` because the official channel honors `quality` and
 * is billed per a quality × resolution matrix on the SV gateway. Only the APIMart
 * and SV gateway routes expose it; the same `aspectRatio`/`imageSize`/`quality`
 * controls as GPT Image 2 apply.
 */
export const gptImageOfficial: ModelConfig = {
	id: 'gpt-image-2-official',
	name: 'GPT Image 2 (Official)',
	type: 'image',
	supportedProviders: {
		apimart: { apiModelId: 'gpt-image-2-official' },
		svnewapi: { apiModelId: 'sv-gpt-image-2-official' },
	},
	modes: gptImage.modes,
	params: gptImage.params.map(param => ({ ...param, providerOverrides: undefined })),
}

/**
 * GPT Image 2.5 — one model, two upstream builds selected by the `variant`
 * param: `gpt-image-2.5-flare` (faster; everyday generation and prototyping)
 * and `gpt-image-2.5-sunburst` (editing precision for production assets).
 *
 * The bare `gpt-image-2.5` id is not callable, so the APIMart entry is
 * `aggregated`: the catalog id is a display-only umbrella and
 * `resolveApimartImageModelId` in `apimart.ts` appends the selected variant.
 * Both builds share one request schema on `POST /v1/images/generations`, honor
 * `quality` (with the extra `xhigh` / `max` tiers 2.x lacks), and accept up to
 * 16 reference images through `image_urls` — so the variant is a speed/quality
 * switch, not a different set of modes or params.
 */
export const gptImage25: ModelConfig = {
	id: 'gpt-image-2.5',
	name: 'GPT Image 2.5',
	type: 'image',
	supportedProviders: {
		apimart: { apiModelId: 'gpt-image-2.5', aggregated: true },
		svnewapi: { apiModelId: 'sv-gpt-image-2.5', aggregated: true },
	},
	modes: ['text-to-image'],
	params: [
		{
			id: 'variant',
			label: 'Variant',
			type: 'select',
			options: [
				{ label: 'Flare (faster)', value: 'flare' },
				{ label: 'Sunburst (editing precision)', value: 'sunburst' },
			],
			default: 'flare',
		},
		{
			id: 'aspectRatio',
			label: 'Aspect Ratio',
			type: 'select',
			options: GPT_IMAGE_RATIOS,
			default: '1:1',
		},
		{
			id: 'imageSize',
			label: 'Size',
			type: 'select',
			// The 2.5 endpoint's `resolution` field has no auto tier.
			options: [
				{ label: '1K', value: '1K' },
				{ label: '2K', value: '2K' },
				{ label: '4K', value: '4K' },
			],
			default: '2K',
		},
		{
			id: 'quality',
			label: 'Quality',
			type: 'select',
			options: [
				{ label: 'Auto', value: 'auto' },
				{ label: 'Low', value: 'low' },
				{ label: 'Medium', value: 'medium' },
				{ label: 'High', value: 'high' },
				{ label: 'Extra high', value: 'xhigh' },
				{ label: 'Max', value: 'max' },
			],
			default: 'auto',
		},
	],
}

/** GPT Image 2.6 reuses the still-image interaction and variant controls. */
export const gptImage26: ModelConfig = {
	id: 'gpt-image-2.6',
	name: 'GPT Image 2.6',
	type: 'image',
	supportedProviders: {
		apimart: { apiModelId: 'gpt-image-2.6', aggregated: true },
		beatapi: { apiModelId: 'gpt-image-2.6', aggregated: true },
	},
	modes: gptImage25.modes,
	params: gptImage25.params.map(param => param.id === 'variant'
		? {
			...param,
			providerOverrides: {
				beatapi: {
					options: [
						{ label: 'Flare Beta', value: 'flare-beta' },
						{ label: 'Sunburst Beta', value: 'sunburst-beta' },
						{ label: 'Flare', value: 'flare' },
						{ label: 'Sunburst', value: 'sunburst' },
					],
					default: 'flare-beta',
				},
			},
		}
		: param),
}
