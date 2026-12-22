import type { ModelConfig, Mode } from './types'

export const HAPPYWAN_ID = 'happywan'
export const HAPPYWAN_BETA_ID = 'happywan-beta'
export const HAPPYWAN_PRIME_ID = 'happywan-prime'
export const HAPPYWAN_4K = '4k'
export const HAPPYWAN_4K_HDR = '4k-hdr'
export const HAPPYWAN_PIKA_ID = 'alibaba/happywan/reference-to-video'
export const HAPPYWAN_DASHSCOPE_MODES: Mode[] = ['text-to-video', 'first-frame', 'first-last-frame', 'reference-to-video']
export const HAPPYWAN_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
export const HAPPYWAN_RESOLUTIONS = ['480p', '720p', '1080p']
const STANDARD_RESOLUTION_OPTIONS = HAPPYWAN_RESOLUTIONS.map(value => ({ label: value, value }))
const BEATAPI_HAPPYWAN_DURATIONS = Array.from({ length: 42 }, (_, i) => ({ label: `${i + 4}s`, value: String(i + 4) }))
const BEATAPI_HAPPYWAN_BETA_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']

const PRIME_RESOLUTION_OPTIONS = [
	...STANDARD_RESOLUTION_OPTIONS,
	{ label: '4K SDR', value: HAPPYWAN_4K },
	{ label: '4K HDR', value: HAPPYWAN_4K_HDR },
]

export function isHappywan4K(resolution: unknown): boolean {
	const value = typeof resolution === 'string' ? resolution.trim().toLowerCase() : ''
	return value === HAPPYWAN_4K || value === HAPPYWAN_4K_HDR
}

export const happywan: ModelConfig = {
	id: HAPPYWAN_ID,
	name: 'Happywan',
	type: 'video',
	supportedProviders: {
		pika: { apiModelId: HAPPYWAN_PIKA_ID, modes: ['reference-to-video'] },
		dashscope: { apiModelId: HAPPYWAN_ID, aggregated: true, modes: HAPPYWAN_DASHSCOPE_MODES },
		beatapi: { apiModelId: HAPPYWAN_ID, modes: HAPPYWAN_DASHSCOPE_MODES },
	},
	modes: HAPPYWAN_DASHSCOPE_MODES,
	params: [
		{ id: 'version', label: 'Version', type: 'select', default: 'standard',
			options: [{ label: 'Standard', value: 'standard' }, { label: 'Prime', value: 'prime' }],
			providerOverrides: { pika: { hidden: true }, beatapi: { hidden: true } } },
		{ id: 'duration', label: 'Duration', type: 'select', default: '5',
			options: [{ label: 'Auto', value: 'auto' }, ...Array.from({ length: 44 }, (_, i) => ({ label: `${i + 2}s`, value: String(i + 2) }))],
			providerOverrides: { beatapi: { options: BEATAPI_HAPPYWAN_DURATIONS, default: '5' } } },
		{ id: 'resolution', label: 'Resolution', type: 'select', default: '1080p',
			options: STANDARD_RESOLUTION_OPTIONS,
			providerOverrides: { dashscope: {
				options: PRIME_RESOLUTION_OPTIONS,
				optionsByVersion: { standard: STANDARD_RESOLUTION_OPTIONS, prime: PRIME_RESOLUTION_OPTIONS },
			} } },
		{ id: 'aspect_ratio', label: 'Ratio', type: 'select', default: 'adaptive',
			options: HAPPYWAN_RATIOS.map(value => ({ label: value === 'adaptive' ? 'Adaptive' : value, value })),
			providerOverrides: {
				dashscope: { optionsByMode: {
					'first-frame': [{ label: 'Adaptive', value: 'adaptive' }],
					'first-last-frame': [{ label: 'Adaptive', value: 'adaptive' }],
				} },
				beatapi: { optionsByMode: {
					'first-frame': [{ label: 'Adaptive', value: 'adaptive' }],
					'first-last-frame': [{ label: 'Adaptive', value: 'adaptive' }],
				} },
			} },
		{ id: 'generate_audio', label: 'Audio', type: 'select', default: 'true',
			options: [{ label: 'On', value: 'true' }, { label: 'Off', value: 'false' }] },
		{ id: 'watermark', label: 'Watermark', type: 'select', default: 'false', hiddenInGenerator: true,
			options: [{ label: 'Off', value: 'false' }, { label: 'On', value: 'true' }],
			providerOverrides: { beatapi: { hidden: true } } },
	],
}

export const happywanBeta: ModelConfig = {
	id: HAPPYWAN_BETA_ID,
	name: 'Happywan Beta',
	type: 'video',
	supportedProviders: { beatapi: { apiModelId: HAPPYWAN_BETA_ID } },
	modes: ['text-to-video', 'reference-to-video'],
	params: [
		{ id: 'duration', label: 'Duration', type: 'select', default: '5', options: BEATAPI_HAPPYWAN_DURATIONS },
		{ id: 'resolution', label: 'Resolution', type: 'select', default: '720p', options: STANDARD_RESOLUTION_OPTIONS },
		{ id: 'aspect_ratio', label: 'Ratio', type: 'select', default: '16:9',
			options: BEATAPI_HAPPYWAN_BETA_RATIOS.map(value => ({ label: value, value })) },
		{ id: 'generate_audio', label: 'Audio', type: 'select', default: 'true',
			options: [{ label: 'On', value: 'true' }] },
	],
}
