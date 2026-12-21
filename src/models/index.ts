import type { ModelConfig, GenerationType, Mode } from './types'
import { gptImage, gptImageOfficial, gptImage25, gptImage26 } from './gpt-image'
import { flux2Klein9b } from './flux'
import { nanoBananaPro, nanoBanana2, nanoBanana3 } from './nano-banana'
import { seedream55, seedream5Pro, seedream5Flash, seedream5, seedream5Lite, seedream45 } from './seedream'
import { seedAudio15 } from './seed-audio'
import { seedance25, seedance25Flash, seedance26, seedance26Flash, seedance2, seedance2Fast, seedance2Mini } from './seedance'
import { kling45Preview, kling4, kling3, klingOmni3, kling26 } from './kling'
import { klingLongImage } from './kling-long-image'
import { happyHorse11 } from './happyhorse'
import { happywan, happywanBeta } from './happywan'
import { veo31, veo31Lite } from './veo'
import { zImageSpicy, qwenImageEditSpicy, wan30, wan27 } from './wan'
import { gpt55, gpt55Pro, gemini31Pro, gemini35Flash, gemini3Flash, claudeOpus47, claudeSonnet46, qwen36Plus, grok43, grok4Fast } from './text-gen'
import { grokImagine, grokVideo } from './grok'
import { midjourney } from './midjourney'
import { lumaUni1 } from './luma'
import { omniFlashExt } from './omni-flash'
import { minimaxH3 } from './minimax-h3'
import { viduQ4 } from './vidu'
import { fastH3Omni } from './fast-h3-omni'
import { magi2 } from './magi-2'
import { museImage, museImage2 } from './muse-image'
import { pixverseV7 } from './pixverse'
import { museVideo, museVideo2 } from './muse-video'
import { wandVegaModels } from './wand-vega'
import {
	elevenLabsTTS,
	minimaxTTS,
	dashScopeCosyVoice35Plus,
	dashScopeCosyVoice35Flash,
	dashScopeQwenVoice,
	breezeVoiceDesign,
	grokTTS,
	elevenLabsMusic,
	minimaxMusic,
	murekaMusic,
	soniloMusic,
	elevenLabsSFX,
} from './audio'

// All registered models (default order within each type)
export const ALL_MODELS: ModelConfig[] = [
	// Image
	flux2Klein9b,
	nanoBananaPro,
	nanoBanana2,
	nanoBanana3,
	gptImage,
	gptImageOfficial,
	gptImage25,
	gptImage26,
	klingLongImage,
	museImage,
	museImage2,
	grokImagine,
	midjourney,
	lumaUni1,
	seedream55,
	seedream5Pro,
	seedream5Flash,
	seedream5,
	seedream5Lite,
	seedream45,
	zImageSpicy,
	qwenImageEditSpicy,
	// Video
	seedance26,
	seedance26Flash,
	seedance25,
	seedance25Flash,
	seedance2,
	seedance2Fast,
	seedance2Mini,
	kling45Preview,
	kling4,
	kling3,
	klingOmni3,
	kling26,
	happyHorse11,
	happywan,
	happywanBeta,
	wan30,
	wan27,
	veo31,
	veo31Lite,
	grokVideo,
	minimaxH3,
	viduQ4,
	fastH3Omni,
	magi2,
	omniFlashExt,
	museVideo,
	pixverseV7,
	museVideo2,
	...wandVegaModels,
	// Text
	claudeOpus47,
	claudeSonnet46,
	gemini35Flash,
	gemini3Flash,
	gemini31Pro,
	grok43,
	grok4Fast,
	qwen36Plus,
	gpt55Pro,
	gpt55,
	// Audio
	seedAudio15,
	dashScopeCosyVoice35Plus,
	dashScopeCosyVoice35Flash,
	dashScopeQwenVoice,
	breezeVoiceDesign,
	elevenLabsTTS,
	minimaxTTS,
	grokTTS,
	elevenLabsMusic,
	minimaxMusic,
	murekaMusic,
	soniloMusic,
	elevenLabsSFX,
]

/** Get all models of a given type */
export function getModelsByType(type: GenerationType): ModelConfig[] {
	return ALL_MODELS.filter(m => m.type === type)
}

/**
 * The modes a given provider actually exposes for a model. A provider may
 * restrict itself to a subset of the model's modes via `supportedProviders[p].modes`
 * (e.g. MuleRouter only offers Wan 2.7 first-frame). Falls back to the model's modes.
 */
export function getProviderModes(model: ModelConfig, providerId: string | undefined): Mode[] {
	const restricted = providerId ? model.supportedProviders[providerId]?.modes : undefined
	if (!restricted) return model.modes
	return model.modes.filter(mode => restricted.includes(mode))
}

/** Whether this provider routes the model's modes to multiple upstream ids internally. */
export function isAggregated(model: ModelConfig, providerId: string | undefined): boolean {
	return !!(providerId && model.supportedProviders[providerId]?.aggregated)
}

/**
 * Whether the API model id is user-editable for this provider×model.
 *
 * Aggregated providers route to multiple upstream ids internally, so a single
 * editable id is meaningless and could corrupt routing — always locked. Every
 * other pairing is opt-in via `editableApiModelId`. This is the single source
 * of truth: the settings pencil and the stored-override pruning both use it, so
 * an override can never outlive the editor that produced it.
 */
export function isApiModelIdEditable(model: ModelConfig, providerId: string | undefined): boolean {
	const cfg = providerId ? model.supportedProviders[providerId] : undefined
	if (!cfg || cfg.aggregated) return false
	return cfg.editableApiModelId === true
}

/** Get model by ID */
export function getModelById(id: string): ModelConfig | undefined {
	if (id === 'gpt-5.4') return gpt55
	if (id === 'gpt-5.4-pro') return gpt55Pro
	return ALL_MODELS.find(m => m.id === id)
}

/**
 * Get the active provider for a model, considering user preference and key availability.
 * Returns null if no provider is available.
 */
export function getActiveProvider(
	model: ModelConfig,
	selectedProvider: string | undefined,
	configuredProviders: string[]
): string | null {
	return selectedProvider && model.supportedProviders[selectedProvider] && configuredProviders.includes(selectedProvider)
		? selectedProvider
		: null
}

/**
 * Get the ordered list of enabled models for a type, based on user settings.
 */
export function getEnabledModels(
	type: GenerationType,
	modelOrder: string[] | undefined,
	modelPrefs: Record<string, { enabled: boolean; selectedProvider: string }>,
	availableProviders: string[] | ((model: ModelConfig) => string[])
): ModelConfig[] {
	const allOfType = getModelsByType(type)

	// Apply user ordering
	let ordered: ModelConfig[]
	if (modelOrder && modelOrder.length > 0) {
		// Start with user-ordered models
		ordered = []
		for (const id of modelOrder) {
			const m = allOfType.find(m => m.id === id)
			if (m) ordered.push(m)
		}
		// Append any new models not in the saved order (e.g., added in an update)
		for (const m of allOfType) {
			if (!ordered.includes(m)) ordered.push(m)
		}
	} else {
		ordered = allOfType
	}

	// Filter to enabled models that have at least one configured provider
	return ordered.filter(m => {
		const pref = modelPrefs[m.id]
		if (pref?.enabled !== true) return false
		const providers = typeof availableProviders === 'function'
			? availableProviders(m)
			: availableProviders
		// Must have at least one working provider connected to this model.
		return getActiveProvider(m, pref.selectedProvider, providers) !== null
	})
}

export type { ModelConfig, GenerationType, Mode } from './types'
