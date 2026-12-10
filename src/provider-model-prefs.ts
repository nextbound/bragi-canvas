import type { BragiSettings } from './settings'
import { ALL_MODELS, getModelById, isApiModelIdEditable, type ModelConfig } from './models'
import type { RefDelivery, RefModality } from './models/types'
import { getConfiguredProviderIds, getProvider, type ProviderKey } from './providers/registry'

export type ProviderCredentialDraft = Partial<Record<ProviderKey, string>>

export interface ResolvedRefDelivery {
	delivery: RefDelivery
	relayIfLargerThanBytes?: number
	nativeAssetProvider?: 'byteplus' | 'token360' | 'tokenrouter'
}

/**
 * Resolve how reference media of `modality` should be delivered to `providerId`
 * for `model`: per-model override (`supportedProviders[p].refDelivery`) wins over
 * the provider's `defaultRefDelivery`, falling back to `relay`.
 */
export function getRefDelivery(model: ModelConfig, providerId: string, modality: RefModality): ResolvedRefDelivery {
	const perModel = model.supportedProviders[providerId]?.refDelivery
	const perProvider = getProvider(providerId)?.defaultRefDelivery
	return {
		delivery: perModel?.[modality] ?? perProvider?.[modality] ?? 'relay',
		relayIfLargerThanBytes: perModel?.relayIfLargerThanBytes ?? perProvider?.relayIfLargerThanBytes,
		nativeAssetProvider: perModel?.nativeAssetProvider ?? perProvider?.nativeAssetProvider,
	}
}

function ensureProviderPrefs(settings: BragiSettings, providerId: string): Record<string, boolean> {
	if (!settings.providerModelPrefs) settings.providerModelPrefs = {}
	if (!settings.providerModelPrefs[providerId]) settings.providerModelPrefs[providerId] = {}
	return settings.providerModelPrefs[providerId]
}

export function providerSupportsModel(providerId: string, model: ModelConfig): boolean {
	return model.supportedProviders[providerId] !== undefined
}

/**
 * The API model id to send for `model` via `providerId`. Honours a user override
 * (settings.apiModelIdOverrides), then the catalog default, then the model id.
 */
export function resolveApiModelId(settings: BragiSettings, providerId: string, model: ModelConfig): string {
	return settings.apiModelIdOverrides?.[providerId]?.[model.id]
		|| model.supportedProviders[providerId]?.apiModelId
		|| model.id
}

export function isProviderConnectedToModel(settings: BragiSettings, providerId: string, modelId: string): boolean {
	const model = getModelById(modelId)
	return !!model && providerSupportsModel(providerId, model) && settings.providerModelPrefs?.[providerId]?.[modelId] === true
}

export function getConnectedProviderIds(settings: BragiSettings, model: ModelConfig): string[] {
	return Object.keys(model.supportedProviders)
		.filter(providerId => settings.providerModelPrefs?.[providerId]?.[model.id] === true)
}

/** A model is added once settings contain an enabled preference and a saved connection. */
export function isAddedModel(settings: BragiSettings, model: ModelConfig): boolean {
	return settings.modelPrefs[model.id]?.enabled === true && getConnectedProviderIds(settings, model).length > 0
}

export function getConnectedConfiguredProviderIds(settings: BragiSettings, model: ModelConfig): string[] {
	const configured = new Set(getConfiguredProviderIds(settings))
	return getConnectedProviderIds(settings, model).filter(providerId => configured.has(providerId))
}

export function connectProviderToModel(settings: BragiSettings, providerId: string, modelId: string): boolean {
	const model = getModelById(modelId)
	if (!model || !providerSupportsModel(providerId, model)) return false
	ensureProviderPrefs(settings, providerId)[modelId] = true
	return true
}

export function disconnectProviderFromModel(settings: BragiSettings, providerId: string, modelId: string): void {
	const providerPrefs = settings.providerModelPrefs?.[providerId]
	if (!providerPrefs) return
	delete providerPrefs[modelId]
	if (Object.keys(providerPrefs).length === 0) delete settings.providerModelPrefs[providerId]
}

export function disconnectModelFromAllProviders(settings: BragiSettings, modelId: string): void {
	for (const providerId of Object.keys(settings.providerModelPrefs || {})) {
		disconnectProviderFromModel(settings, providerId, modelId)
	}
}

export function enableModelWithProvider(
	settings: BragiSettings,
	modelId: string,
	providerId: string,
	options: { preserveActiveProvider?: boolean } = {},
): boolean {
	if (!connectProviderToModel(settings, providerId, modelId)) return false
	const existing = settings.modelPrefs[modelId]
	const keepActive = options.preserveActiveProvider !== false
		&& existing?.enabled === true
		&& !!existing.selectedProvider
	settings.modelPrefs[modelId] = {
		enabled: true,
		selectedProvider: keepActive ? existing.selectedProvider : providerId,
	}
	return true
}

export function disableModel(settings: BragiSettings, modelId: string): void {
	const pref = settings.modelPrefs[modelId]
	settings.modelPrefs[modelId] = {
		enabled: false,
		selectedProvider: pref?.selectedProvider || '',
	}
	disconnectModelFromAllProviders(settings, modelId)
}

export function getReplacementProvider(settings: BragiSettings, model: ModelConfig, removedProviderId: string): string | null {
	return getConnectedConfiguredProviderIds(settings, model)
		.find(providerId => providerId !== removedProviderId) || null
}

export function applyProviderCredentialDraft(
	settings: BragiSettings,
	providerId: string,
	draft: ProviderCredentialDraft,
): void {
	const spec = getProvider(providerId)
	if (!spec) return
	const providers = settings.providers as Record<ProviderKey, string>
	for (const field of spec.fields) {
		providers[field.key] = (draft[field.key] || '').trim()
	}
}

export function settingsWithProviderCredentialDraft(
	settings: BragiSettings,
	providerId: string,
	draft: ProviderCredentialDraft,
): BragiSettings {
	const next = { ...settings, providers: { ...settings.providers } }
	applyProviderCredentialDraft(next, providerId, draft)
	return next
}

/** Add a model with an explicit default and connect other compatible saved keys. */
export function addModelWithProvider(settings: BragiSettings, model: ModelConfig, providerId: string): void {
	enableModelWithProvider(settings, model.id, providerId, { preserveActiveProvider: false })
	for (const configuredId of getConfiguredProviderIds(settings)) {
		if (configuredId !== providerId) connectProviderToModel(settings, configuredId, model.id)
	}
}

export function setApiModelIdOverride(settings: BragiSettings, model: ModelConfig, providerId: string, rawValue: string): void {
	if (!isApiModelIdEditable(model, providerId)) return
	const value = rawValue.trim()
	const defaultId = model.supportedProviders[providerId]?.apiModelId || model.id
	if (value && value !== defaultId) {
		(settings.apiModelIdOverrides[providerId] ??= {})[model.id] = value
		return
	}
	const overrides = settings.apiModelIdOverrides[providerId]
	if (!overrides) return
	delete overrides[model.id]
	if (Object.keys(overrides).length === 0) delete settings.apiModelIdOverrides[providerId]
}

/**
 * Drop stored API-model-id overrides that the settings UI can no longer show or
 * edit — the model left the catalog, the provider dropped it, or the
 * provider×model is not (or is no longer) `editableApiModelId`.
 *
 * `resolveApiModelId` applies an override unconditionally, so an unreachable one
 * silently rewrites every request with no way to inspect or clear it. Runs on
 * every load to keep the invariant: an override exists only where a user could
 * have set it.
 */
export function pruneApiModelIdOverrides(settings: BragiSettings): void {
	for (const [providerId, overrides] of Object.entries(settings.apiModelIdOverrides || {})) {
		for (const modelId of Object.keys(overrides)) {
			const model = getModelById(modelId)
			if (!model || !isApiModelIdEditable(model, providerId)) delete overrides[modelId]
		}
		if (Object.keys(overrides).length === 0) delete settings.apiModelIdOverrides[providerId]
	}
}

export function pruneProviderModelPrefs(settings: BragiSettings): void {
	const validModelIds = new Set(ALL_MODELS.map(model => model.id))
	for (const [providerId, prefs] of Object.entries(settings.providerModelPrefs || {})) {
		const provider = getProvider(providerId)
		if (!provider) {
			delete settings.providerModelPrefs[providerId]
			continue
		}
		for (const modelId of Object.keys(prefs)) {
			const model = getModelById(modelId)
			if (!validModelIds.has(modelId) || !model || !providerSupportsModel(providerId, model) || prefs[modelId] !== true) {
				delete prefs[modelId]
			}
		}
		if (Object.keys(prefs).length === 0) delete settings.providerModelPrefs[providerId]
	}
}
