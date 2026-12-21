import type { ModelConfig } from './types'

export const MUSE_IMAGE_ID = 'muse-image-ext'
export const MUSE_IMAGE_RATIOS = ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']
export const MUSE_IMAGE_2_ID = 'muse-image-2'
export const MUSE_IMAGE_2_RATIOS = ['auto', '1:1', '16:9', '9:16', '4:3', '3:4']

export const museImage: ModelConfig = {
	id: MUSE_IMAGE_ID,
	name: 'Muse Image',
	type: 'image',
	supportedProviders: { apimart: { apiModelId: MUSE_IMAGE_ID } },
	modes: ['text-to-image'],
	params: [{
		id: 'aspectRatio',
		label: 'Ratio',
		type: 'select',
		default: 'auto',
		options: MUSE_IMAGE_RATIOS.map(value => ({ label: value === 'auto' ? 'Auto' : value, value })),
	}],
}

export const museImage2: ModelConfig = {
	id: MUSE_IMAGE_2_ID,
	name: 'Muse Image 2',
	type: 'image',
	supportedProviders: { beatapi: { apiModelId: MUSE_IMAGE_2_ID } },
	modes: ['text-to-image'],
	params: [{
		id: 'aspectRatio',
		label: 'Ratio',
		type: 'select',
		default: 'auto',
		options: MUSE_IMAGE_2_RATIOS.map(value => ({ label: value === 'auto' ? 'Auto' : value, value })),
	}],
}
