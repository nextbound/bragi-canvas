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
