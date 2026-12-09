import type { ModelConfig, Mode } from './types'

export const HAPPYWAN_ID = 'happywan'
export const HAPPYWAN_PIKA_ID = 'alibaba/happywan/reference-to-video'
export const HAPPYWAN_DASHSCOPE_MODES: Mode[] = ['text-to-video', 'first-frame', 'first-last-frame', 'reference-to-video']
export const HAPPYWAN_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
export const HAPPYWAN_RESOLUTIONS = ['480p', '720p', '1080p']

export const happywan: ModelConfig = {
	id: HAPPYWAN_ID,
	name: 'Happywan',
	type: 'video',
	supportedProviders: {
		pika: { apiModelId: HAPPYWAN_PIKA_ID, modes: ['reference-to-video'] },
		dashscope: { apiModelId: HAPPYWAN_ID, modes: HAPPYWAN_DASHSCOPE_MODES },
	},
	modes: HAPPYWAN_DASHSCOPE_MODES,
	params: [
		{ id: 'duration', label: 'Duration', type: 'select', default: '5',
			options: [{ label: 'Auto', value: 'auto' }, ...Array.from({ length: 44 }, (_, i) => ({ label: `${i + 2}s`, value: String(i + 2) }))] },
		{ id: 'resolution', label: 'Resolution', type: 'select', default: '1080p',
			options: HAPPYWAN_RESOLUTIONS.map(value => ({ label: value, value })) },
		{ id: 'aspect_ratio', label: 'Ratio', type: 'select', default: 'adaptive',
			options: HAPPYWAN_RATIOS.map(value => ({ label: value === 'adaptive' ? 'Adaptive' : value, value })),
			providerOverrides: { dashscope: { optionsByMode: {
				'first-frame': [{ label: 'Adaptive', value: 'adaptive' }],
				'first-last-frame': [{ label: 'Adaptive', value: 'adaptive' }],
			} } } },
		{ id: 'generate_audio', label: 'Audio', type: 'select', default: 'true',
			options: [{ label: 'On', value: 'true' }, { label: 'Off', value: 'false' }] },
		{ id: 'watermark', label: 'Watermark', type: 'select', default: 'false', hiddenInGenerator: true,
			options: [{ label: 'Off', value: 'false' }, { label: 'On', value: 'true' }] },
	],
}
