import type { ModelConfig, ModelParam } from './types'

export const KLING_LONG_IMAGE_ID = 'kling-v4-long-image'

export const klingLongImageControls = {
	length: {
		id: 'length',
		label: 'Length',
		type: 'select',
		options: [
			{ label: 'Short', value: 'short' },
			{ label: 'Medium', value: 'medium' },
			{ label: 'Long', value: 'long' },
		],
		default: 'medium',
	},
	resolution: {
		id: 'resolution',
		label: 'Resolution',
		type: 'select',
		options: [
			{ label: '1K', value: '1K' },
			{ label: '2K', value: '2K' },
		],
		default: '1K',
	},
} satisfies Record<string, ModelParam>

export const klingLongImage: ModelConfig = {
	id: KLING_LONG_IMAGE_ID,
	name: 'Kling 4.0 long image',
	type: 'image',
	supportedProviders: {
		apimart: { apiModelId: KLING_LONG_IMAGE_ID },
	},
	modes: ['image-ref-to-image'],
	params: Object.values(klingLongImageControls),
}
