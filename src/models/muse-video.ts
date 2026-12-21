import type { ModelConfig } from './types'

export const MUSE_VIDEO_ID = 'muse-video-ext'
export const MUSE_VIDEO_DURATION = { min: 2, max: 10, default: 10 }
export const MUSE_VIDEO_RESOLUTION = '720p'
export const MUSE_VIDEO_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']

export const museVideo: ModelConfig = {
	id: MUSE_VIDEO_ID,
	name: 'Muse Video',
	type: 'video',
	supportedProviders: { apimart: { apiModelId: MUSE_VIDEO_ID } },
	modes: ['text-to-video', 'image-ref'],
	params: [
		{ id: 'duration', label: 'Duration', type: 'range', ...MUSE_VIDEO_DURATION, step: 1, unit: 's' },
		{
			id: 'resolution', label: 'Resolution', type: 'select', default: MUSE_VIDEO_RESOLUTION,
			options: [{ label: MUSE_VIDEO_RESOLUTION, value: MUSE_VIDEO_RESOLUTION }],
		},
		{
			id: 'aspect_ratio', label: 'Ratio', type: 'select', default: 'auto',
			options: [{ label: 'Auto', value: 'auto' }, ...MUSE_VIDEO_RATIOS.map(value => ({ label: value, value }))],
		},
	],
}

export const MUSE_VIDEO_2_ID = 'muse-video-2-ext'
export const MUSE_VIDEO_2_DURATION = { min: 4, max: 30, default: 10 }
export const MUSE_VIDEO_2_RATIOS = [...MUSE_VIDEO_RATIOS, '21:9']
const BEATAPI_MUSE_VIDEO_2_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']

export const museVideo2: ModelConfig = {
	id: MUSE_VIDEO_2_ID,
	name: 'Muse Video 2.0 Ext',
	type: 'video',
	supportedProviders: {
		apimart: { apiModelId: MUSE_VIDEO_2_ID, modes: ['text-to-video', 'first-frame', 'first-last-frame', 'image-ref'] },
		beatapi: { apiModelId: 'muse-video-2', modes: ['text-to-video', 'image-ref', 'video-ref', 'video-edit', 'video-extend'] },
	},
	modes: ['text-to-video', 'first-frame', 'first-last-frame', 'image-ref', 'video-ref', 'video-edit', 'video-extend'],
	params: [
		{ id: 'duration', label: 'Duration', type: 'range', ...MUSE_VIDEO_2_DURATION, step: 1, unit: 's' },
		{
			id: 'resolution', label: 'Resolution', type: 'select', default: MUSE_VIDEO_RESOLUTION,
			options: [{ label: MUSE_VIDEO_RESOLUTION, value: MUSE_VIDEO_RESOLUTION }],
		},
		{
			id: 'aspect_ratio', label: 'Ratio', type: 'select', default: 'auto',
			options: [{ label: 'Auto', value: 'auto' }, ...MUSE_VIDEO_2_RATIOS.map(value => ({ label: value, value }))],
			providerOverrides: {
				beatapi: {
					default: '16:9',
					options: BEATAPI_MUSE_VIDEO_2_RATIOS.map(value => ({ label: value, value })),
				},
			},
		},
		{
			id: 'generate_audio', label: 'Audio', type: 'select', default: 'true',
			options: [{ label: 'On', value: 'true' }, { label: 'Off', value: 'false' }],
		},
	],
}
