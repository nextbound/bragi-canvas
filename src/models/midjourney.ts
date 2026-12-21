import type { LastSelection } from '../settings'
import type { ModelConfig, ParamOption } from './types'

export const MIDJOURNEY_ID = 'midjourney'

const LEGACY_VERSIONS = {
	'midjourney-v8': 'v8.2',
	'midjourney-niji-7': 'niji-7',
	'midjourney-niji-8': 'niji-8',
} as const

export const LEGACY_MIDJOURNEY_IDS = Object.keys(LEGACY_VERSIONS)

export function legacyMidjourneyVersion(modelId: string | undefined): string | undefined {
	return modelId && Object.prototype.hasOwnProperty.call(LEGACY_VERSIONS, modelId)
		? LEGACY_VERSIONS[modelId as keyof typeof LEGACY_VERSIONS]
		: undefined
}

export function normalizeMidjourneySelection(selection: LastSelection | undefined): LastSelection | undefined {
	const version = legacyMidjourneyVersion(selection?.modelId)
	return version ? { ...selection, modelId: MIDJOURNEY_ID, params: { ...selection?.params, version } } : selection
}

const LEGNEXT_VERSIONS = [{ label: 'V8.2', value: 'v8.2' }, { label: 'Niji 7', value: 'niji-7' }]
const APIMART_VERSIONS = [LEGNEXT_VERSIONS[0], { label: 'Niji 8', value: 'niji-8' }, LEGNEXT_VERSIONS[1]]
const BEATAPI_VERSIONS = [{ label: 'V9', value: 'v9' }, LEGNEXT_VERSIONS[0]]
const BASE_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'].map(ratio => ({ label: ratio, value: ratio }))
const RATIOS = [...BASE_RATIOS, ...['4:5', '5:4', '21:9'].map(ratio => ({ label: ratio, value: ratio }))]
const BEATAPI_RATIOS = [...RATIOS, ...['9:21', '2:1', '1:2'].map(ratio => ({ label: ratio, value: ratio }))]
const SPEEDS = [{ label: 'Relax', value: 'relax' }, { label: 'Fast', value: 'fast' }]
const HD_RESOLUTIONS = [{ label: 'Standard', value: 'standard' }, { label: 'HD', value: 'hd' }]
const V9_RESOLUTIONS = [...HD_RESOLUTIONS, { label: '4K', value: '4k' }]
const HD_VERSIONS = ['v8.2', 'niji-8', 'v9']
const SPEED_VERSIONS = ['v8.2', 'niji-8', 'niji-7']

export const midjourney: ModelConfig = {
	id: MIDJOURNEY_ID,
	name: 'Midjourney',
	type: 'image',
	supportedProviders: {
		legnext: { apiModelId: MIDJOURNEY_ID },
		apimart: { apiModelId: MIDJOURNEY_ID },
		beatapi: { apiModelId: 'mj-v9', aggregated: true },
	},
	modes: ['text-to-image'],
	params: [
		{
			id: 'version', label: 'Version', type: 'select', default: 'v8.2', options: APIMART_VERSIONS,
			providerOverrides: {
				legnext: { options: LEGNEXT_VERSIONS },
				beatapi: { options: BEATAPI_VERSIONS, default: 'v9' },
			},
		},
		{
			id: 'ar', label: 'Aspect ratio', type: 'select', default: '1:1', options: RATIOS,
			optionsByVersion: { 'niji-7': BASE_RATIOS },
			providerOverrides: { beatapi: { options: BEATAPI_RATIOS } },
		},
		{
			id: 'resolution', label: 'Resolution', type: 'select', default: 'standard', options: HD_RESOLUTIONS,
			versions: HD_VERSIONS,
			optionsByVersion: { v9: V9_RESOLUTIONS },
			providerOverrides: { legnext: { options: [
					{ label: 'Standard (1K)', value: 'standard' }, { label: 'HD (2K, 1.5x cost)', value: 'hd' },
				] } },
		},
		{ id: 'stylize', label: 'Stylize', type: 'range', min: 0, max: 1000, step: 50, default: 100 },
		{ id: 'chaos', label: 'Chaos', type: 'range', min: 0, max: 100, step: 1, default: 0, versions: HD_VERSIONS },
		{
			id: 'style', label: 'Style', type: 'select', default: 'default', versions: HD_VERSIONS,
			options: [{ label: 'Default', value: 'default' }, { label: 'Raw', value: 'raw' }],
		},
		{
			id: 'stop', label: 'Stop', type: 'range', min: 10, max: 100, step: 10, default: 100, versions: ['v8.2'],
			providerOverrides: { apimart: { hidden: true }, beatapi: { hidden: true } },
		},
		{ id: 'weird', label: 'Weird', type: 'range', min: 0, max: 3000, step: 50, default: 0, versions: HD_VERSIONS },
		{
			id: 'speed', label: 'Speed', type: 'select', default: 'relax', options: SPEEDS,
			versions: SPEED_VERSIONS,
			optionsByVersion: { 'niji-7': [...SPEEDS, { label: 'Turbo', value: 'turbo' }] },
			providerOverrides: { legnext: { hidden: true }, beatapi: { default: 'fast' } },
		},
		{
			id: 'reference_kind', label: 'Reference type', type: 'select', default: 'image',
			options: [{ label: 'Image prompt', value: 'image' }, { label: 'Style reference', value: 'style' }],
			providerOverrides: { legnext: { hidden: true } },
		},
	],
}

export function getMidjourneyVersionOptions(provider: string): ParamOption[] {
	if (provider === 'legnext') return LEGNEXT_VERSIONS
	if (provider === 'beatapi') return BEATAPI_VERSIONS
	return APIMART_VERSIONS
}
