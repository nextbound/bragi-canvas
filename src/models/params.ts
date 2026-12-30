import { HAPPYWAN_ID, isHappywan4K } from './happywan'
import type { ModelConfig, ModelParam } from './types'

export function applyProviderOverride(param: ModelParam, provider?: string | null): ModelParam {
	const override = provider ? param.providerOverrides?.[provider] : undefined
	if (!override) return param
	const effective = { ...param, ...override }
	if (override.type === 'select' && param.type !== 'select') {
		delete effective.min
		delete effective.max
		delete effective.step
		delete effective.unit
	}
	return effective
}

export function getModelVersionParam(model: ModelConfig | null, provider?: string | null): ModelParam | undefined {
	const param = model?.params.find(param => param.id === 'version' && param.type === 'select')
	return param && !(provider && param.providerOverrides?.[provider]?.hidden) ? applyProviderOverride(param, provider) : undefined
}

export function paramSupportsVersion(param: ModelParam, version: unknown): boolean {
	return !param.versions || (typeof version === 'string' && param.versions.includes(version))
}

export function applyVersionOptions(param: ModelParam, version: unknown): ModelParam {
	const options = typeof version === 'string' ? param.optionsByVersion?.[version] : undefined
	return options?.length ? { ...param, options, default: options.some(option => option.value === String(param.default)) ? param.default : options[0].value } : param
}

/** Older Happywan selections have a resolution but no explicit version. */
export function getDefaultModelVersion(model: ModelConfig | null, provider: string | null, param: ModelParam, resolution: unknown): string | number {
	return model?.id === HAPPYWAN_ID && provider === 'dashscope' && isHappywan4K(resolution) ? 'prime' : param.default
}
