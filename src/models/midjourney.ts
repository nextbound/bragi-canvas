import type { ModelConfig, ModelParam } from './types'

const MIDJOURNEY_SPEEDS = [
	{ label: 'Relax', value: 'relax' },
	{ label: 'Fast', value: 'fast' },
]

const apimartSpeed: ModelParam = {
	id: 'speed', label: 'Speed', type: 'select', default: 'relax', options: MIDJOURNEY_SPEEDS,
	providerOverrides: { legnext: { hidden: true } },
}

const apimartReferenceKind: ModelParam = {
	id: 'reference_kind', label: 'Reference type', type: 'select', default: 'image',
	options: [{ label: 'Image prompt', value: 'image' }, { label: 'Style reference', value: 'style' }],
	providerOverrides: { legnext: { hidden: true } },
}

const apimartResolution = [
	{ label: 'Standard', value: 'standard' },
	{ label: 'HD', value: 'hd' },
]

export const midjourneyV8: ModelConfig = {
	id: 'midjourney-v8',
	name: 'Midjourney V8.2',
	type: 'image',
	supportedProviders: {
		legnext: { apiModelId: 'midjourney' },
		apimart: { apiModelId: 'midjourney' },
	},
	modes: ['text-to-image'],
	params: [
		{
			id: 'ar',
			label: 'Aspect Ratio',
			type: 'select',
			options: [
				{ label: '1:1', value: '1:1' },
				{ label: '16:9', value: '16:9' },
				{ label: '9:16', value: '9:16' },
				{ label: '4:3', value: '4:3' },
				{ label: '3:4', value: '3:4' },
				{ label: '3:2', value: '3:2' },
				{ label: '2:3', value: '2:3' },
				{ label: '4:5', value: '4:5' },
				{ label: '5:4', value: '5:4' },
				{ label: '21:9', value: '21:9' },
			],
			default: '1:1',
		},
		{
			id: 'resolution',
			label: 'Resolution',
			type: 'select',
			options: [
				{ label: 'Standard (1K)', value: 'standard' },
				{ label: 'HD (2K, 1.5x cost)', value: 'hd' },
			],
			default: 'standard',
			providerOverrides: { apimart: { options: apimartResolution } },
		},
		{
			id: 'stylize',
			label: 'Stylize',
			type: 'range',
			min: 0,
			max: 1000,
			step: 50,
			default: 100,
		},
		{
			id: 'chaos',
			label: 'Chaos',
			type: 'range',
			min: 0,
			max: 100,
			step: 1,
			default: 0,
		},
		{
			id: 'style',
			label: 'Style',
			type: 'select',
			options: [
				{ label: 'Default', value: 'default' },
				{ label: 'Raw', value: 'raw' },
			],
			default: 'default',
		},
		{
			id: 'stop',
			label: 'Stop',
			type: 'range',
			min: 10,
			max: 100,
			step: 10,
			default: 100,
			providerOverrides: { apimart: { hidden: true } },
		},
		{
			id: 'weird',
			label: 'Weird',
			type: 'range',
			min: 0,
			max: 3000,
			step: 50,
			default: 0,
		},
		apimartSpeed,
		apimartReferenceKind,
	],
}

export const midjourneyNiji7: ModelConfig = {
	id: 'midjourney-niji-7',
	name: 'Midjourney niji 7',
	type: 'image',
	supportedProviders: {
		legnext: { apiModelId: 'midjourney' },
		apimart: { apiModelId: 'midjourney' },
	},
	modes: ['text-to-image'],
	params: [
		{
			id: 'ar',
			label: 'Aspect Ratio',
			type: 'select',
			options: [
				{ label: '1:1', value: '1:1' },
				{ label: '16:9', value: '16:9' },
				{ label: '9:16', value: '9:16' },
				{ label: '4:3', value: '4:3' },
				{ label: '3:4', value: '3:4' },
				{ label: '3:2', value: '3:2' },
				{ label: '2:3', value: '2:3' },
			],
			default: '1:1',
		},
		{
			id: 'stylize',
			label: 'Stylize',
			type: 'range',
			min: 0,
			max: 1000,
			step: 50,
			default: 100,
		},
		{
			...apimartSpeed,
			options: [...MIDJOURNEY_SPEEDS, { label: 'Turbo', value: 'turbo' }],
		},
		apimartReferenceKind,
	],
}

export const midjourneyNiji8: ModelConfig = {
	id: 'midjourney-niji-8',
	name: 'Midjourney niji 8',
	type: 'image',
	supportedProviders: { apimart: { apiModelId: 'midjourney' } },
	modes: ['text-to-image'],
	params: midjourneyV8.params
		.filter(param => param.id !== 'stop')
		.map(({ providerOverrides, ...param }) => ({ ...param, ...providerOverrides?.apimart })),
}
