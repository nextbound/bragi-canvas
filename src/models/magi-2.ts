import type { ModelConfig, ModelParam } from './types'

export const MAGI_2_PIKA_ID = 'sand-ai/magi-2'
export const MAGI_2_API_MODEL_ID = 'sand/magi-2'
export const MAGI_2_TEXT_API_MODEL_ID = `${MAGI_2_API_MODEL_ID}/text-to-video`
export const MAGI_2_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
export const MAGI_2_DURATION = { default: 5, min: 4, max: 30 }
export const MAGI_2_MAX_SEED = 4294967295
export const MAGI_2_RESOLUTION = '1080p'

const machgenDurationOptions = [{ label: 'Smart', value: '-1' }, ...Array.from({ length: 27 }, (_, i) => ({ label: (i + 4) + 's', value: String(i + 4) }))]
const machgenRatioOptions = ['adaptive', ...MAGI_2_RATIOS].map(value => ({ label: value === 'adaptive' ? 'Adaptive' : value, value }))
const machgenResolutionOptions = ['540p', '720p', '1080p'].map(value => ({ label: value, value }))
const machgenDuration: ModelParam = { id: 'duration', label: 'Duration', type: 'select', default: '5', options: machgenDurationOptions }

export const magi2: ModelConfig = {
	id: 'magi-2',
	name: 'MAGI-2',
	type: 'video',
	supportedProviders: {
		higgsfield: { apiModelId: MAGI_2_API_MODEL_ID, aggregated: true, taskCheckWindowMs: 45 * 60 * 1000 },
		pika: { apiModelId: MAGI_2_PIKA_ID, aggregated: true },
		sandai: { apiModelId: 'magi-2', modes: ['text-to-video', 'reference-to-video'] },
		machgen: { apiModelId: 'Magi-2', taskCheckWindowMs: 10 * 60 * 1000 },
	},
	modes: ['text-to-video', 'first-frame', 'first-last-frame', 'reference-to-video'],
	params: [
		{ id: 'duration', label: 'Duration', type: 'range', ...MAGI_2_DURATION, step: 1, unit: 's', providerOverrides: { machgen: { type: 'select', options: machgenDurationOptions, default: '5' } } },
		{
			id: 'aspect_ratio', label: 'Ratio', type: 'select', default: '16:9',
			options: MAGI_2_RATIOS.map(value => ({ label: value, value })),
			providerOverrides: { machgen: { options: machgenRatioOptions } },
		},
		{
			id: 'resolution', label: 'Resolution', type: 'select', default: MAGI_2_RESOLUTION,
			options: [{ label: MAGI_2_RESOLUTION, value: MAGI_2_RESOLUTION }],
			providerOverrides: { machgen: { options: machgenResolutionOptions } },
		},
		{
			id: 'generate_audio', label: 'Audio', type: 'select', default: 'true',
			options: [{ label: 'On', value: 'true' }, { label: 'Off', value: 'false' }],
		},
		{ id: 'seed', label: 'Seed (-1 for random)', type: 'number', default: -1, min: -1, max: MAGI_2_MAX_SEED, step: 1, hiddenInGenerator: true },
	],
}

export const magi25: ModelConfig = {
	id: 'magi-2.5',
	name: 'MAGI-2.5',
	type: 'video',
	supportedProviders: { machgen: { apiModelId: 'Magi-2.5', taskCheckWindowMs: 10 * 60 * 1000 } },
	modes: magi2.modes,
	params: [
		machgenDuration,
		{ id: 'aspect_ratio', label: 'Ratio', type: 'select', default: '16:9', options: machgenRatioOptions },
		{ id: 'resolution', label: 'Resolution', type: 'select', default: '1080p', options: [{ label: '1080p', value: '1080p' }] },
		{ id: 'generate_audio', label: 'Audio', type: 'select', default: 'true', options: [{ label: 'On', value: 'true' }, { label: 'Off', value: 'false' }] },
		{ id: 'seed', label: 'Seed (-1 for random)', type: 'number', default: -1, min: -1, max: MAGI_2_MAX_SEED, step: 1, hiddenInGenerator: true },
	],
}
