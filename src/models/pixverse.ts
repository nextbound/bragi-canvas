import type { ModelConfig } from './types'

export const PIXVERSE_V7_ID = 'pixverse-v7'
export const PIXVERSE_V7_DURATION = { min: 3, max: 60, default: 5 }
export const PIXVERSE_V7_RESOLUTIONS = ['480p', '720p', '1080p', '2k']
export const PIXVERSE_V7_RATIOS = ['16:9', '4:3', '3:2', '21:9', '1:1', '9:16', '3:4', '2:3']

export const pixverseV7: ModelConfig = {
	id: PIXVERSE_V7_ID,
	name: 'PixVerse V7',
	type: 'video',
	supportedProviders: { apimart: { apiModelId: PIXVERSE_V7_ID } },
	modes: ['text-to-video', 'first-frame', 'reference-to-video'],
	params: [
		{ id: 'duration', label: 'Duration', type: 'range', ...PIXVERSE_V7_DURATION, step: 1, unit: 's' },
		{ id: 'resolution', label: 'Resolution', type: 'select', default: '720p', options: PIXVERSE_V7_RESOLUTIONS.map(value => ({ label: value === '2k' ? '2K' : value, value })) },
		{ id: 'aspect_ratio', label: 'Ratio', type: 'select', default: 'auto', modes: ['text-to-video', 'reference-to-video'], options: ['auto', ...PIXVERSE_V7_RATIOS].map(value => ({ label: value === 'auto' ? 'Auto' : value, value })) },
		{ id: 'audio', label: 'Audio', type: 'select', default: 'false', options: [{ label: 'Off', value: 'false' }, { label: 'On', value: 'true' }] },
	],
}
