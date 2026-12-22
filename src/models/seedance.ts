import type { ModelConfig, ModelParam, VideoMode } from './types'

const seedance2Modes: VideoMode[] = ['text-to-video', 'first-frame', 'image-ref', 'video-ref']
const apimartModes: VideoMode[] = ['text-to-video', 'first-frame', 'first-last-frame', 'image-ref', 'video-ref']

function durationOptions(maximum: number) {
	return Array.from({ length: maximum - 3 }, (_, index) => {
		const seconds = index + 4
		return { label: `${seconds}s`, value: String(seconds) }
	})
}

const autoDuration = { label: 'Auto', value: '-1' }
const shortDurations = durationOptions(15)
const longDurations = durationOptions(30)
const adaptiveOnly = [{ label: 'Adaptive', value: 'adaptive' }]
const seedance2FastRatios = ['16:9', '9:16', '1:1'].map(value => ({ label: value, value }))
const seedance2Ratios = [...seedance2FastRatios, ...['4:3', '3:4'].map(value => ({ label: value, value }))]
const seedance25Ratios = [
	...adaptiveOnly,
	...['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'].map(value => ({ label: value, value })),
]
const seedance25FrameRatios = {
	'first-frame': adaptiveOnly,
	'first-last-frame': adaptiveOnly,
}

const fastResolutions = [
	{ label: '480p', value: '480p' },
	{ label: '720p', value: '720p' },
]
const seedance25Resolutions = [...fastResolutions, { label: '1080p', value: '1080p' }]
const resolutions4k = [...seedance25Resolutions, { label: '4K', value: '4k' }]
// Draft is offered only by providers that implement the draft-to-final flow.
const draftResolutions = [{ label: 'Draft', value: 'draft' }, ...seedance25Resolutions]

const generateAudio: ModelParam = {
	id: 'generate_audio',
	label: 'Audio',
	type: 'select',
	options: [
		{ label: 'On', value: 'true' },
		{ label: 'Off', value: 'false' },
	],
	default: 'true',
}

export const seedance25: ModelConfig = {
	id: 'seedance-2.5',
	name: 'Seedance 2.5',
	type: 'video',
	supportedProviders: {
		bytedance: { apiModelId: 'doubao-seedance-2-5-260628', editableApiModelId: true },
		byteplus: {
			apiModelId: 'dreamina-seedance-2-5-260628',
			editableApiModelId: true,
			refDelivery: { image: 'native_asset', video: 'native_asset', audio: 'native_asset', nativeAssetProvider: 'byteplus' },
		},
		svnewapi: { apiModelId: 'sv-seedance-2.5' },
		apimart: { apiModelId: 'seedance-2.5', modes: apimartModes },
		beatapi: { apiModelId: 'seedance-2.5' },
	},
	modes: [...apimartModes, 'video-extend', 'video-edit'],
	params: [
		{
			id: 'duration',
			label: 'Duration',
			type: 'select',
			options: [autoDuration, ...longDurations],
			optionsByMode: { 'video-edit': [autoDuration] },
			default: '-1',
			providerOverrides: { apimart: { options: longDurations, optionsByMode: {}, default: '5' } },
		},
		{
			id: 'ratio',
			label: 'Ratio',
			type: 'select',
			options: seedance25Ratios,
			optionsByMode: { ...seedance25FrameRatios, 'video-extend': adaptiveOnly, 'video-edit': adaptiveOnly },
			default: 'adaptive',
		},
		{
			id: 'resolution',
			label: 'Resolution',
			type: 'select',
			providerOverrides: {
				byteplus: { options: [...draftResolutions, { label: '4K', value: '4k' }] },
				svnewapi: { options: draftResolutions },
				apimart: { options: resolutions4k },
				beatapi: { options: resolutions4k },
			},
			options: seedance25Resolutions,
			default: '720p',
		},
		generateAudio,
		{
			id: 'output_format',
			label: 'Format',
			type: 'select',
			options: [
				{ label: 'MP4', value: 'mp4' },
				{ label: 'MOV', value: 'mov' },
			],
			default: 'mp4',
			providerOverrides: { apimart: { hidden: true } },
		},
	],
}

export const seedance26: ModelConfig = {
	id: 'seedance-2.6',
	name: 'Seedance 2.6',
	type: 'video',
	supportedProviders: {
		byteplus: {
			apiModelId: 'dreamina-seedance-2-6-261215',
			editableApiModelId: true,
			refDelivery: { image: 'native_asset', video: 'native_asset', audio: 'native_asset', nativeAssetProvider: 'byteplus' },
		},
		svnewapi: { apiModelId: 'sv-seedance-2.6' },
		beatapi: { apiModelId: 'seedance-2.6' },
	},
	modes: seedance25.modes,
	params: seedance25.params.map(param => ({
		...param,
		providerOverrides: param.id === 'output_format'
			? { beatapi: { hidden: true } }
			: undefined,
		...(param.id === 'resolution' ? { options: resolutions4k.filter(option => option.value !== '480p') } : {}),
	})),
}

export const seedance26Flash: ModelConfig = {
	id: 'seedance-2.6-flash',
	name: 'Seedance 2.6 Flash',
	type: 'video',
	supportedProviders: {
		beatapi: { apiModelId: 'seedance-2.6-flash' },
	},
	modes: seedance25.modes,
	params: [
		{
			id: 'duration',
			label: 'Duration',
			type: 'select',
			options: [autoDuration, ...longDurations],
			optionsByMode: { 'video-edit': [autoDuration] },
			default: '-1',
		},
		{
			id: 'ratio',
			label: 'Ratio',
			type: 'select',
			options: seedance25Ratios,
			optionsByMode: { ...seedance25FrameRatios, 'video-extend': adaptiveOnly, 'video-edit': adaptiveOnly },
			default: 'adaptive',
		},
		{
			id: 'resolution',
			label: 'Resolution',
			type: 'select',
			options: [
				{ label: '720p', value: '720p' },
				{ label: '1080p', value: '1080p' },
			],
			default: '720p',
		},
		generateAudio,
	],
}

function seedance2Params(fast: boolean, apimartOnly = false): ModelParam[] {
	return [
		{
			id: 'duration',
			label: 'Duration',
			type: 'select',
			options: apimartOnly ? shortDurations : [autoDuration, ...shortDurations],
			default: '5',
			...(apimartOnly ? {} : { providerOverrides: { apimart: { options: shortDurations } } }),
		},
		{
			id: 'ratio',
			label: 'Ratio',
			type: 'select',
			options: fast ? seedance2FastRatios : seedance2Ratios,
			default: '16:9',
		},
		{
			id: 'resolution',
			label: 'Resolution',
			type: 'select',
			options: fast ? fastResolutions : resolutions4k,
			default: '720p',
		},
		generateAudio,
	]
}

export const seedance2: ModelConfig = {
	id: 'seedance-2.0',
	name: 'Seedance 2.0',
	type: 'video',
	supportedProviders: {
		bytedance: { apiModelId: 'doubao-seedance-2-0-260128', editableApiModelId: true, modes: seedance2Modes },
		byteplus: { apiModelId: 'dreamina-seedance-2-0-260128', editableApiModelId: true, modes: seedance2Modes, refDelivery: { image: 'native_asset', video: 'native_asset', audio: 'native_asset', nativeAssetProvider: 'byteplus' } },
		fal: { apiModelId: 'bytedance/seedance-2.0', modes: seedance2Modes },
		tokenrouter: { apiModelId: 'dreamina-seedance-2-0-260128', refDelivery: { image: 'native_asset', video: 'native_asset', audio: 'native_asset', nativeAssetProvider: 'tokenrouter' }, modes: seedance2Modes },
		token360: { apiModelId: 'seedance-2.0', modes: seedance2Modes, refDelivery: { image: 'native_asset', nativeAssetProvider: 'token360' } },
		svnewapi: { apiModelId: 'sv-seedance-2.0', modes: seedance2Modes },
		apimart: { apiModelId: 'seedance-2.0' },
	},
	modes: apimartModes,
	params: seedance2Params(false),
}

export const seedance2Fast: ModelConfig = {
	id: 'seedance-2.0-fast',
	name: 'Seedance 2.0 Fast',
	type: 'video',
	supportedProviders: {
		bytedance: { apiModelId: 'doubao-seedance-2-0-fast-260128', editableApiModelId: true, modes: seedance2Modes },
		byteplus: { apiModelId: 'dreamina-seedance-2-0-fast-260128', editableApiModelId: true, modes: seedance2Modes, refDelivery: { image: 'native_asset', video: 'native_asset', audio: 'native_asset', nativeAssetProvider: 'byteplus' } },
		tokenrouter: { apiModelId: 'dreamina-seedance-2-0-fast-260128', refDelivery: { image: 'native_asset', video: 'native_asset', audio: 'native_asset', nativeAssetProvider: 'tokenrouter' }, modes: seedance2Modes },
		token360: { apiModelId: 'seedance-2.0-fast', modes: seedance2Modes, refDelivery: { image: 'native_asset', nativeAssetProvider: 'token360' } },
		apimart: { apiModelId: 'seedance-2.0-fast' },
	},
	modes: apimartModes,
	params: seedance2Params(true),
}

export const seedance2Mini: ModelConfig = {
	id: 'seedance-2.0-mini',
	name: 'Seedance 2.0 Mini',
	type: 'video',
	supportedProviders: { apimart: { apiModelId: 'seedance-2.0-mini' } },
	modes: apimartModes,
	params: seedance2Params(true, true),
}

export const seedance25Flash: ModelConfig = {
	id: 'seedance-2.5-flash',
	name: 'Seedance 2.5 Flash',
	type: 'video',
	supportedProviders: {
		apimart: { apiModelId: 'seedance-2-5-flash' },
		beatapi: { apiModelId: 'seedance-2.5-flash' },
	},
	modes: apimartModes,
	params: [
		{ id: 'duration', label: 'Duration', type: 'select', options: longDurations, default: '5' },
		{ id: 'ratio', label: 'Ratio', type: 'select', options: seedance25Ratios, optionsByMode: seedance25FrameRatios, default: 'adaptive' },
		{ id: 'resolution', label: 'Resolution', type: 'select', options: fastResolutions, default: '720p' },
		generateAudio,
	],
}

export const apimartSeedanceModels = [seedance25, seedance2, seedance2Fast, seedance2Mini, seedance25Flash]
