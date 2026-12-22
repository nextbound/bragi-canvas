import { HAPPYWAN_BETA_ID, HAPPYWAN_ID } from './models/happywan'
import { WAND_VEGA_10_MAX, wandVegaMediaIssue } from './models/wand-vega'
import { allowsEmptyPrompt } from './generation-prompt'
import { keyframeTemplate, kling4PromptOptional } from './kling-keyframes'
import { getOrderedImages } from './ref-thumbnails'
import { inferMode } from './generation-mode'
import { isSeedance25ModelId } from './seedance-capabilities'
import type { LastSelection } from './settings'
/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- Obsidian Canvas internals and provider payloads are runtime-shaped data that this plugin narrows at use sites. */
import { Notice, App, setIcon } from 'obsidian'
import type { ModelConfig, GenerationType, Mode, ModelParam, VoiceSourceMode } from './models/types'
import { getEnabledModels, getActiveProvider, getProviderModes } from './models/index'
import { applyProviderOverride, applyVersionOptions, getDefaultModelVersion, getModelVersionParam, paramSupportsVersion } from './models/params'
import { normalizeMidjourneySelection } from './models/midjourney'
import { getTextInputCapability, textInputKindSupported } from './models/text-input-capabilities'
import { getConnectedConfiguredProviderIds, resolveApiModelId } from './provider-model-prefs'
import { getUpstreamInputs } from './edge-parser'
import { getOrderedAudios } from './audio-refs'
import { getOrderedTextRefs, getOrderedPrompts } from './text-refs'
import type { BragiSettings } from './settings'
import type { CanvasNode } from './types/canvas-internal'
import { getNodeElement, getSelectionBounds, positionNodeToolbar, type SelectionBounds } from './node-toolbar-position'
import { VoicePickerModal } from './ui/voice-picker-modal'
import { GenerateMenu } from './ui/generate-menu'
import { getProvider } from './providers/registry'

export interface PanelResult {
	prompt: string
	model: ModelConfig
	activeProvider: string
	apiModelId: string
	mode: Mode | null
	params: Record<string, string | number>
	batchCount: number
}

const MODE_LABELS: Record<string, string> = {
	'text-to-image': 'Text → Image',
	'image-ref-to-image': 'Ref Image → Image',
	'text-to-video': 'Text → Video',
	'first-frame': 'First Frame',
	'image-ref': 'Ref Image',
	'first-last-frame': 'First + Last Frame',
	'keyframes': 'Keyframes',
	'multi-image-ref': 'Multi Image Ref',
	'video-ref': 'Ref Video',
	'reference-to-video': 'Reference to video',
	'video-extend': 'Extend Video',
	'video-edit': 'Edit Video',
	'motion-control': 'Motion Control',
	'text-to-text': 'Text → Text',
	'tts': 'Text to Speech',
	'music': 'Music',
	'video-to-music': 'Video → Music',
	'sound-effect': 'Sound Effect',
	'video-dubbing': 'Video dubbing',
	'stem-separation': 'Stem separation',
}

function generationModeLabel(model: ModelConfig, mode: Mode, hasVideo = false): string {
	if (model.id === 'seed-audio-1.5' && mode === 'tts') return hasVideo ? 'Video voice-over' : 'Create audio'
	if (model.id === WAND_VEGA_10_MAX && mode === 'reference-to-video') return 'Audio reference'
	return MODE_LABELS[mode] || mode
}

type LastSelectionKey = 'lastImage' | 'lastVideo' | 'lastAudio' | 'lastText'
type VoiceMode = VoiceSourceMode
type NodeSelection = LastSelection & { provider?: string }
type OpenModelSettings = (model: ModelConfig) => void

function nodeSelection(node: CanvasNode, type: GenerationType): NodeSelection | undefined {
	const data = node.getData()
	return (data.bragiLastGen || data.ovidLastGen)?.[type] as NodeSelection | undefined
}

function rememberNodeSelection(node: CanvasNode, type: GenerationType, selection: NodeSelection): void {
	const data = node.getData()
	const allSelections = { ...data.ovidLastGen, ...data.bragiLastGen, [type]: selection }
	delete data.ovidLastGen
	node.setData({ ...data, bragiLastGen: allSelections })
	void node.canvas?.requestSave()
}

function rememberedProvider(node: CanvasNode, model: ModelConfig): string {
	const last = nodeSelection(node, model.type)
	return last?.modelId === model.id && typeof last.provider === 'string' ? last.provider : ''
}

const BATCH_OPTIONS = [1, 2, 3, 4].map(n => ({ value: String(n), label: `x${n}` }))
type AudioIntent = 'speech' | 'music'

function lastSelectionKey(type: GenerationType): LastSelectionKey {
	if (type === 'image') return 'lastImage'
	if (type === 'video') return 'lastVideo'
	if (type === 'audio') return 'lastAudio'
	return 'lastText'
}

function allConfiguredModels(getModelsForType: (type: GenerationType) => ModelConfig[]): ModelConfig[] {
	return [
		...getModelsForType('image'),
		...getModelsForType('video'),
		...getModelsForType('text'),
		...getModelsForType('audio'),
	]
}

function voiceDisplayLabel(
	params: Record<string, string | number>,
	options: Array<{ label: string; value: string }> | undefined,
	fallback: string | number,
): string {
	const value = String(params.voice ?? fallback ?? '')
	const savedLabel = typeof params.voiceLabel === 'string' ? params.voiceLabel : ''
	return savedLabel || options?.find(o => o.value === value)?.label || value || 'Choose'
}

function rangeParamValueLabel(param: ModelParam, value: string | number): string {
	return `${value}${param.unit || ''}`
}

function normalizeNumericParamValue(param: ModelParam, value: unknown): number {
	const raw = typeof value === 'number'
		? value
		: typeof value === 'string'
			? parseFloat(value)
			: NaN
	const fallback = typeof param.default === 'number' ? param.default : parseFloat(String(param.default))
	let next = Number.isFinite(raw)
		? raw
		: Number.isFinite(fallback)
			? fallback
			: param.min ?? 0
	const min = param.min
	const max = param.max
	const step = param.step
	if (min !== undefined) next = Math.max(min, next)
	if (max !== undefined) next = Math.min(max, next)
	if (step !== undefined && step > 0 && Number.isFinite(step)) {
		const base = min ?? 0
		next = base + Math.round((next - base) / step) * step
		if (min !== undefined) next = Math.max(min, next)
		if (max !== undefined) next = Math.min(max, next)
	}
	return Number(next.toFixed(6))
}

function paramVisibleForMode(param: ModelParam, mode: Mode | null): boolean {
	return !param.modes || (!!mode && param.modes.includes(mode))
}

function paramHiddenInGenerator(param: ModelParam, provider: string | null | undefined): boolean {
	return param.hiddenInGenerator === true || !!(provider && param.providerOverrides?.[provider]?.hidden)
}

function paramsVisibleForMode(model: ModelConfig, mode: Mode | null, provider: string | null, version: unknown, hasVideo = false): ModelParam[] {
	const syncedVideo = hasVideo && model.id === 'seed-audio-1.5'
	return model.params
		.map(param => applyProviderOverride(param, provider))
		.filter(param => !(syncedVideo && param.id === 'speech_rate') && paramVisibleForMode(param, mode) && paramSupportsVersion(param, version) && !paramHiddenInGenerator(param, provider))
}

function renderRangeParamDropdown(
	paramsEl: HTMLElement,
	param: ModelParam,
	paramValues: Record<string, string | number>,
): void {
	const details = createEl('details')
	details.className = 'bragi-bar-range-menu'

	const summary = createEl('summary')
	summary.className = 'bragi-bar-range-btn'
	summary.title = param.label

	const popover = createDiv()
	popover.className = 'bragi-bar-range-popover'

	const sliderRow = createDiv()
	sliderRow.className = 'bragi-bar-range-row'

	const range = createEl('input')
	range.type = 'range'
	range.min = String(param.min ?? 0)
	range.max = String(param.max ?? 100)
	range.step = String(param.step ?? 1)
	const initialValue = normalizeNumericParamValue(param, paramValues[param.id] ?? param.default)
	range.value = String(initialValue)
	paramValues[param.id] = initialValue
	range.title = param.label

	const valueLabel = createSpan()
	valueLabel.className = 'bragi-bar-range-value'

	const updateLabel = () => {
		const value = rangeParamValueLabel(param, range.value)
		summary.textContent = `${param.label} (${value})`
		valueLabel.textContent = value
	}

	range.addEventListener('input', () => {
		paramValues[param.id] = normalizeNumericParamValue(param, range.value)
		updateLabel()
	})

	details.addEventListener('toggle', () => {
		if (!details.open) return
		paramsEl.querySelectorAll('details.bragi-bar-range-menu[open]').forEach((el) => {
			if (el !== details) (el as HTMLDetailsElement).open = false
		})
	})

	updateLabel()
	sliderRow.appendChild(range)
	sliderRow.appendChild(valueLabel)
	popover.appendChild(sliderRow)
	details.appendChild(summary)
	details.appendChild(popover)
	paramsEl.appendChild(details)
}

function resolveProvider(
	model: ModelConfig,
	settings: BragiSettings,
	override: string,
): { provider: string | null; apiModelId: string } {
	const connected = getConnectedConfiguredProviderIds(settings, model)
	const pref = settings.modelPrefs[model.id]
	const provider = override
		? connected.includes(override) ? override : null
		: getActiveProvider(model, pref?.selectedProvider, connected)
	return { provider, apiModelId: provider ? resolveApiModelId(settings, provider, model) : model.id }
}

function mountViaPicker(parent: HTMLElement, settings: BragiSettings, onChange: (value: string) => void, openModelSettings?: OpenModelSettings) {
	let model: ModelConfig | null = null
	const picker = new GenerateMenu(parent, 'Provider', onChange, menu => {
		const target = model
		if (!target || !openModelSettings) return
		menu.addSeparator()
		menu.addItem(item => item.setTitle('Change the default in settings…').onClick(() => openModelSettings(target)))
	})
	return (selectedModel: ModelConfig | null, override: string) => {
		model = selectedModel
		picker.setHidden(!model)
		if (!model) return
		const available = getConnectedConfiguredProviderIds(settings, model)
		const defaultId = settings.modelPrefs[model.id]?.selectedProvider
		const name = (id: string) => getProvider(id)?.name ?? id
		const choices = [{
			value: '', label: defaultId ? `Default · ${name(defaultId)}` : 'Default',
			disabled: !defaultId || !available.includes(defaultId),
		}, ...available.filter(id => id !== defaultId || override === defaultId).map(id => ({ value: id, label: name(id), disabled: false }))]
		if (override && !available.includes(override)) choices.push({ value: override, label: `${name(override)} (unavailable)`, disabled: true })
		const provider = override || defaultId
		picker.setChoices(choices, override, '', provider ? `via ${name(provider)}` : 'Choose provider', !!openModelSettings)
	}
}

function voiceConfigFor(model: ModelConfig | null): { builtin: boolean; clone: boolean; design: boolean } {
	return {
		builtin: model?.voiceConfig?.builtin ?? true,
		clone: model?.voiceConfig?.clone ?? false,
		design: model?.voiceConfig?.design ?? false,
	}
}

function audioOrdinal(index: number): string {
	return `Audio ${index + 1}`
}

function textOrdinal(index: number): string {
	return `Text ${index + 1}`
}

function selectedVoiceMode(params: Record<string, string | number>): VoiceMode {
	if (params.voiceMode === 'reference') return 'reference'
	if (params.voiceMode === 'design') return 'design'
	return 'builtin'
}

function audioIntentForModel(model: ModelConfig): AudioIntent {
	return model.modes.includes('tts') ? 'speech' : 'music'
}

function supportsAudioIntent(model: ModelConfig, intent: AudioIntent): boolean {
	if (model.type !== 'audio') return false
	if (intent === 'speech') return model.modes.includes('tts')
	return model.modes.includes('music') || model.modes.includes('video-to-music') || model.modes.includes('sound-effect')
}

function musicSelectionNeedsLyrics(model: ModelConfig | null, params: Record<string, string | number>): boolean {
	return (model?.id === 'minimax-music' && params.instrumental === 'false')
		|| (model?.id === 'mureka-music' && params.generation_mode === 'lyrics')
}

function supportsVoiceSource(model: ModelConfig, source: VoiceMode): boolean {
	const config = voiceConfigFor(model)
	if (!model.modes.includes('tts')) return false
	if (source === 'reference') return config.clone || model.id === 'seed-audio-1.5'
	if (source === 'design') return config.design
	return config.builtin
}

/**
 * Infer the best default mode based on upstream inputs and model's supported modes.
 * Falls through priorities — if the model doesn't support a mode, skip it.
 */


let activeBar: HTMLElement | null = null
let dismissHandler: (() => void) | null = null
let positionRAF: number | null = null

function mountVersionSelect(parent: HTMLElement, onChange: (version: string) => void) {
	const picker = new GenerateMenu(parent, 'Version', onChange)
	return (model: ModelConfig | null, provider: string | null, values: Record<string, string | number>) => {
		const param = getModelVersionParam(model, provider)
		picker.setHidden(!param?.options?.length)
		if (!param?.options?.length) return
		const version = param.options.find(option => option.value === values.version)?.value ?? String(getDefaultModelVersion(model, provider, param, values.resolution))
		picker.setChoices(param.options, version)
		values.version = version
	}
}

function positionGenerateBar(bar: HTMLElement, selection: SelectionBounds, viewport?: HTMLElement | null): void {
	const bounds = viewport?.getBoundingClientRect()
	const horizontalBounds = bounds && bounds.width > 16 ? { left: bounds.left + 8, right: bounds.right - 8 } : undefined
	const maxWidth = horizontalBounds ? `${horizontalBounds.right - horizontalBounds.left}px` : ''
	if (bar.style.maxWidth !== maxWidth) bar.style.maxWidth = maxWidth
	positionNodeToolbar(bar, selection, { placement: 'auto-below', horizontalBounds })
}

export function showGenerateBar(
	node: CanvasNode,
	type: GenerationType,
	settings: BragiSettings,
	app: App,
	onSubmit: (result: PanelResult) => void | Promise<unknown>,
	onSaveSettings?: () => void,
	openModelSettings?: OpenModelSettings,
): void {
	hideGenerateBar()

	function getModelsForType(t: GenerationType) {
		const orderKey = t
		return getEnabledModels(t, settings.modelOrder[orderKey], settings.modelPrefs, model => getConnectedConfiguredProviderIds(settings, model))
	}

	const allEnabled = allConfiguredModels(getModelsForType)
	if (allEnabled.length === 0) {
		new Notice('Bragi canvas: no models available. Add models in settings.')
		return
	}

	// State
	const currentType: GenerationType = type
	let models = getModelsForType(currentType)
	let selectedModel: ModelConfig | null = models[0] || null
	let paramValues: Record<string, string | number> = {}
	let providerOverride = ''

	// ── Create all DOM elements first ──

	const bar = createDiv()
	bar.className = 'bragi-generate-bar'
	activeBar = bar
	bar.addEventListener('pointerdown', (e) => e.stopPropagation())
	bar.addEventListener('click', (e) => e.stopPropagation())

	// Left group: model + mode selectors
	const leftGroup = createDiv()
	leftGroup.className = 'bragi-bar-left'
	bar.appendChild(leftGroup)

	const audioIntentSelect = new GenerateMenu(leftGroup, 'Audio', changeAudioIntent)
	const audioVoiceSourceSelect = new GenerateMenu(leftGroup, 'Voice source', changeAudioVoiceSource)
	const modelSelect = new GenerateMenu(leftGroup, 'Model', changeModel)
	const rebuildVersionSelect = mountVersionSelect(leftGroup, version => {
		paramValues.version = version
		rebuildParams()
		updateRunState()
	})
	const modeSelect = new GenerateMenu(leftGroup, 'Mode', changeMode)
	const rebuildViaPicker = mountViaPicker(leftGroup, settings, changeProvider, openModelSettings)

	// Right group: params + batch + run
	const rightGroup = createDiv()
	rightGroup.className = 'bragi-bar-right'
	bar.appendChild(rightGroup)

	// Params container
	const paramsEl = createDiv()
	paramsEl.className = 'bragi-bar-params'
	rightGroup.appendChild(paramsEl)

	// Batch count selector
	const batchSelect = new GenerateMenu(rightGroup, 'Count')
	batchSelect.setChoices(BATCH_OPTIONS, '1')

	// Run button
	const runBtn = createEl('button')
	runBtn.className = 'bragi-bar-run'
	runBtn.textContent = 'Run'
	rightGroup.appendChild(runBtn)

	const upstreamMediaHint = createSpan()
	upstreamMediaHint.className = 'bragi-bar-upstream-hint bragi-bar-upstream-hint-hidden'
	leftGroup.appendChild(upstreamMediaHint)

	const bindFramesBtn = createEl('button')
	bindFramesBtn.className = 'bragi-bar-keyframe-bind bragi-hidden'
	bindFramesBtn.setAttribute('aria-label', 'Bind image numbers')
	setIcon(bindFramesBtn, 'list-ordered')
	bindFramesBtn.title = 'Review the thumbnails, then bind image numbers to their current images. Line order controls the frame sequence; [@ImageN] marks the optional final frame.'
	leftGroup.appendChild(bindFramesBtn)
	bindFramesBtn.addEventListener('click', () => {
		if (!canvas) return
		node.setData({ ...node.getData(), bragiKeyframeImages: [...getOrderedImages(canvas, node)] })
		void canvas.requestSave()
		new Notice('Keyframe image numbers bound to the current thumbnails.')
	})

	async function prepareKeyframes(): Promise<void> {
		if (!canvas || selectedModel?.id !== 'kling-4.0' || selectedMode !== 'keyframes') return
		const data = node.getData()
		const upstreamPrompts = await getOrderedPrompts(canvas, node, app)
		let text = data.type === 'text' ? node.text || data.text || '' : ''
		const file = data.type === 'file' && data.file?.endsWith('.md') ? app.vault.getFileByPath(data.file) : null
		if (file) text = await app.vault.read(file)
		if (selectedMode !== 'keyframes') return
		if (!/\[keyframes\]/i.test([...upstreamPrompts, text].join('\n'))) {
			const next = `${keyframeTemplate(getOrderedImages(canvas, node).length)}\n\n${text}`.trim()
			if (data.type === 'text') await node.setText(next)
			else if (file) await app.vault.modify(file, next)
		}
		if (!node.getData().bragiKeyframeImages) node.setData({ ...node.getData(), bragiKeyframeImages: [...getOrderedImages(canvas, node)] })
		await canvas.requestSave()
	}

	// ── Read upstream for mode inference ──

	let upstreamImageCount = 0
	let upstreamVideoCount = 0
	let upstreamPdfCount = 0
	let upstreamAudioCount = 0
	let orderedAudios: string[] = []
	let orderedTextRefCount = 0
	const canvas = node.canvas
	const upstream = canvas ? getUpstreamInputs(canvas, node) : null
	if (canvas && upstream) {
		upstreamImageCount = [...new Set(upstream.images)].length
		upstreamVideoCount = upstream.videos.length
		upstreamPdfCount = upstream.pdfs.length
		upstreamAudioCount = upstream.audios.length
		orderedAudios = getOrderedAudios(canvas, node)
		orderedTextRefCount = getOrderedTextRefs(canvas, node).length
	}

	let selectedMode: Mode | null = null
	let audioIntent: AudioIntent = 'speech'
	let audioVoiceSource: VoiceMode = orderedAudios.length > 0 ? 'reference' : 'builtin'
	let audioControlsInitialized = false

	// ── Define functions (all DOM elements exist now) ──

	function lastSelectionForCurrentType(): LastSelection | null {
		const nodeLastGen = nodeSelection(node, currentType)
		const globalLastKey = lastSelectionKey(currentType)
		const globalLast = settings[globalLastKey]
		return normalizeMidjourneySelection(nodeLastGen || globalLast) ?? null
	}

	function audioModelsFor(intent: AudioIntent, source: VoiceMode): ModelConfig[] {
		const audioModels = getModelsForType('audio')
		if (intent === 'music') return audioModels.filter(model => supportsAudioIntent(model, 'music'))
		return audioModels.filter(model => supportsAudioIntent(model, 'speech') && supportsVoiceSource(model, source))
	}

	function filteredModelsForCurrentSelection(): ModelConfig[] {
		if (currentType !== 'audio') return getModelsForType(currentType)
		return audioModelsFor(audioIntent, audioVoiceSource)
	}

	function normalizeAudioControls() {
		if (currentType !== 'audio') return
		const speechBuiltin = audioModelsFor('speech', 'builtin')
		const speechReference = orderedAudios.length > 0 ? audioModelsFor('speech', 'reference') : []
		const speechDesign = orderedTextRefCount > 0 ? audioModelsFor('speech', 'design') : []
		const musicModels = audioModelsFor('music', audioVoiceSource)

		if (audioIntent === 'music') {
			if (musicModels.length === 0 && (speechBuiltin.length > 0 || speechReference.length > 0 || speechDesign.length > 0)) {
				audioIntent = 'speech'
				audioVoiceSource = speechReference.length > 0 ? 'reference' : speechBuiltin.length > 0 ? 'builtin' : 'design'
			}
			return
		}

		if (audioVoiceSource === 'reference' && speechReference.length === 0) {
			audioVoiceSource = speechBuiltin.length > 0 ? 'builtin' : speechDesign.length > 0 ? 'design' : 'reference'
		}
		if (audioVoiceSource === 'design' && speechDesign.length === 0) {
			audioVoiceSource = speechBuiltin.length > 0 ? 'builtin' : speechReference.length > 0 ? 'reference' : 'design'
		}
		if (audioVoiceSource === 'builtin' && speechBuiltin.length === 0) {
			audioVoiceSource = speechReference.length > 0 ? 'reference' : speechDesign.length > 0 ? 'design' : 'builtin'
		}
		if (audioModelsFor('speech', audioVoiceSource).length === 0 && musicModels.length > 0) {
			audioIntent = 'music'
		}
	}

	function hydrateAudioControlsFromLastSelection() {
		if (currentType !== 'audio' || audioControlsInitialized) return
		const last = lastSelectionForCurrentType()
		const lastModel = last?.modelId
			? getModelsForType('audio').find(model => model.id === last.modelId)
			: null
		if (lastModel && audioIntentForModel(lastModel) === 'music') {
			audioIntent = 'music'
		} else {
			audioIntent = 'speech'
			audioVoiceSource = orderedAudios.length > 0 ? 'reference' : 'builtin'
		}
		normalizeAudioControls()
		audioControlsInitialized = true
	}

	function rebuildAudioSelectors() {
		audioIntentSelect.setHidden(currentType !== 'audio')
		audioVoiceSourceSelect.setHidden(currentType !== 'audio' || audioIntent !== 'speech')
		if (currentType !== 'audio') return

		normalizeAudioControls()
		audioIntentSelect.setChoices([
			{ value: 'speech', label: 'Speech', disabled: audioModelsFor('speech', 'builtin').length === 0
				&& (orderedAudios.length === 0 || audioModelsFor('speech', 'reference').length === 0)
				&& (orderedTextRefCount === 0 || audioModelsFor('speech', 'design').length === 0) },
			{ value: 'music', label: 'Music', disabled: audioModelsFor('music', audioVoiceSource).length === 0 },
		], audioIntent)
		audioVoiceSourceSelect.setHidden(audioIntent !== 'speech')
		if (audioIntent !== 'speech') return
		audioVoiceSourceSelect.setChoices([
			{ value: 'builtin', label: 'Built-in', disabled: audioModelsFor('speech', 'builtin').length === 0 },
			{ value: 'reference', label: 'Voice ref', disabled: orderedAudios.length === 0 || audioModelsFor('speech', 'reference').length === 0 },
			{ value: 'design', label: 'Design', disabled: orderedTextRefCount === 0 || audioModelsFor('speech', 'design').length === 0 },
		], audioVoiceSource)
	}

	function rebuildModeList() {
		const { provider } = selectedModel ? resolveProvider(selectedModel, settings, providerOverride) : { provider: null }
		const modes = selectedModel ? getProviderModes(selectedModel, provider ?? undefined) : []
		const audioOnlyVideoRef = selectedModel?.id === 'kling-4.0' || (selectedModel?.id === 'minimax-h3' && provider === 'pika')
			|| (provider === 'apimart' && !!selectedModel && isSeedance25ModelId(selectedModel.id))
		if (!selectedModel || modes.length <= 1 || selectedModel.inferModeFromInputs) {
			modeSelect.setHidden(true)
			selectedMode = selectedModel?.inferModeFromInputs
				? inferMode(modes, upstreamImageCount, upstreamVideoCount, upstreamAudioCount, audioOnlyVideoRef)
				: modes[0] || null
			return
		}

		modeSelect.setHidden(false)
		const inferred = selectedModel?.id === 'kling-4.0' && (node.getData().bragiKeyframesActive ?? /\[keyframes\]/i.test(node.text || '')) ? 'keyframes' : inferMode(modes, upstreamImageCount, upstreamVideoCount, upstreamAudioCount, audioOnlyVideoRef)

		const model = selectedModel
		modeSelect.setChoices(modes.map(mode => ({
			value: mode,
			label: generationModeLabel(model, mode, upstreamVideoCount > 0),
		})), inferred)
		selectedMode = inferred
	}

	function initDefaults(preserveDynamicVoice = true) {
		const prev = { ...paramValues }
		paramValues = {}
		if (!selectedModel) return
		const { provider } = resolveProvider(selectedModel, settings, providerOverride)
		for (const baseParam of selectedModel.params) {
			if (paramHiddenInGenerator(baseParam, provider)) continue
			const p = applyProviderOverride(baseParam, provider)
			// Keep current value if same param exists and value is valid in new model
			if (p.id === 'version' && prev.version === undefined) continue
			const canKeepDynamicVoice = preserveDynamicVoice && p.id === 'voice' && (p.options?.length || 0) === 0
			if (prev[p.id] !== undefined && (canKeepDynamicVoice || p.options?.some(o => o.value === String(prev[p.id])))) {
				paramValues[p.id] = prev[p.id]
			} else if (prev[p.id] !== undefined && (p.type === 'range' || p.type === 'number')) {
				paramValues[p.id] = normalizeNumericParamValue(p, prev[p.id])
			} else {
				paramValues[p.id] = p.default
			}
		}
		if (preserveDynamicVoice && typeof prev.voiceLabel === 'string') paramValues.voiceLabel = prev.voiceLabel
		applyInitialVoiceModeDefaults()
	}

	function applyInitialVoiceModeDefaults() {
		const config = voiceConfigFor(selectedModel)
		if (!selectedModel || selectedModel.type !== 'audio' || (!config.clone && !config.design)) {
			delete paramValues.voiceMode
			delete paramValues.voiceRefAudioIndex
			delete paramValues.voiceDesignTextIndex
			return
		}
		paramValues.voiceMode = currentType === 'audio' && audioIntent === 'speech'
			? audioVoiceSource
			: orderedAudios.length > 0 ? 'reference' : orderedTextRefCount > 0 && config.design ? 'design' : (config.builtin ? 'builtin' : 'reference')
		const rawIndex = typeof paramValues.voiceRefAudioIndex === 'number'
			? paramValues.voiceRefAudioIndex
			: parseInt(String(paramValues.voiceRefAudioIndex ?? '0'), 10)
		const maxIndex = Math.max(0, orderedAudios.length - 1)
		paramValues.voiceRefAudioIndex = Number.isFinite(rawIndex) ? Math.min(Math.max(rawIndex, 0), maxIndex) : 0
		const rawDesignIndex = typeof paramValues.voiceDesignTextIndex === 'number'
			? paramValues.voiceDesignTextIndex
			: parseInt(String(paramValues.voiceDesignTextIndex ?? '0'), 10)
		const maxDesignIndex = Math.max(0, orderedTextRefCount - 1)
		paramValues.voiceDesignTextIndex = Number.isFinite(rawDesignIndex) ? Math.min(Math.max(rawDesignIndex, 0), maxDesignIndex) : 0
	}

	function renderVoiceModeControl(config: { builtin: boolean; clone: boolean; design: boolean }) {
		const picker = new GenerateMenu(paramsEl, 'Voice mode', value => {
			paramValues.voiceMode = value
			rebuildParams()
			updateRunState()
		})
		picker.setChoices([
			{ value: 'builtin', label: 'Built-in', disabled: !config.builtin },
			{ value: 'reference', label: 'Voice ref', disabled: !config.clone || orderedAudios.length === 0 },
			{ value: 'design', label: 'Design', disabled: !config.design || orderedTextRefCount === 0 },
		], String(paramValues.voiceMode || (config.builtin ? 'builtin' : config.clone ? 'reference' : 'design')))
	}

	function renderVoiceSourcePicker(paramId: string, label: string, count: number, choiceLabel: (index: number) => string, emptyLabel: string) {
		const picker = new GenerateMenu(paramsEl, label, value => {
			paramValues[paramId] = Number(value)
			updateRunState()
		})
		const current = Math.min(Math.max(parseInt(String(paramValues[paramId] ?? '0'), 10) || 0, 0), Math.max(0, count - 1))
		paramValues[paramId] = current
		picker.setChoices(Array.from({ length: count }, (_, i) => ({ value: String(i), label: choiceLabel(i) })), String(current), emptyLabel)
	}

	function rebuildParams() {
		paramsEl.innerHTML = ''
		const { provider } = selectedModel ? resolveProvider(selectedModel, settings, providerOverride) : { provider: null }
		rebuildVersionSelect(selectedModel, provider, paramValues)
		if (!selectedModel) return
		for (const baseParam of paramsVisibleForMode(selectedModel, selectedMode, provider, paramValues.version, upstreamVideoCount > 0)) {
			if (baseParam.id === 'version') continue
			const param = applyVersionOptions(baseParam, paramValues.version)
			if (param.type === 'select' && param.options) {
				// Pick mode-specific options if declared; otherwise the base list.
				const effectiveOptions = (selectedMode && param.optionsByMode?.[selectedMode]) || param.options

				// If current value isn't valid in the new option set, snap back to default.
				const currentValue = String(paramValues[param.id] ?? param.default)
				const valid = effectiveOptions.some(o => o.value === currentValue)
				if (!valid && param.id !== 'voice') paramValues[param.id] = param.default

				if (param.id === 'voice') {
					const config = voiceConfigFor(selectedModel)
					if (config.clone || config.design) {
						applyInitialVoiceModeDefaults()
						if (currentType === 'audio' && audioIntent === 'speech') {
							if (audioVoiceSource === 'reference') {
								renderVoiceSourcePicker('voiceRefAudioIndex', 'Voice reference', orderedAudios.length, audioOrdinal, 'Connect audio')
								continue
							}
							if (audioVoiceSource === 'design') {
								renderVoiceSourcePicker('voiceDesignTextIndex', 'Voice design prompt', orderedTextRefCount, textOrdinal, 'Connect text')
								continue
							}
						} else {
							renderVoiceModeControl(config)
						}
						if (selectedVoiceMode(paramValues) === 'reference') {
							renderVoiceSourcePicker('voiceRefAudioIndex', 'Voice reference', orderedAudios.length, audioOrdinal, 'Connect audio')
							continue
						}
						if (selectedVoiceMode(paramValues) === 'design') {
							renderVoiceSourcePicker('voiceDesignTextIndex', 'Voice design prompt', orderedTextRefCount, textOrdinal, 'Connect text')
							continue
						}
					}
					const button = createEl('button')
					button.className = 'bragi-bar-voice-btn'
					button.title = param.label
					button.disabled = (config.clone || config.design) && !config.builtin
					const updateLabel = () => {
						button.textContent = voiceDisplayLabel(paramValues, effectiveOptions, param.default)
					}
					updateLabel()
					button.addEventListener('click', () => {
						if (!selectedModel) return
						const { provider, apiModelId } = resolveProvider(selectedModel, settings, providerOverride)
						if (!provider) return
						new VoicePickerModal(app, {
							settings,
							model: selectedModel,
							activeProvider: provider,
							catalogProvider: provider,
							apiModelId,
							currentVoice: String(paramValues[param.id] ?? ''),
							currentVoiceLabel: typeof paramValues.voiceLabel === 'string' ? paramValues.voiceLabel : '',
							staticOptions: effectiveOptions,
							voiceSource: 'builtin',
							onSelect: (voice) => {
								paramValues[param.id] = voice.id
								paramValues.voiceLabel = voice.name || voice.id
								updateLabel()
								updateRunState()
							},
						}).open()
					})
					paramsEl.appendChild(button)
					continue
				}

				const picker = new GenerateMenu(paramsEl, param.label, value => {
					paramValues[param.id] = value
					updateRunState()
				})
				picker.setChoices(effectiveOptions, String(paramValues[param.id] ?? param.default))
			} else if (param.type === 'range') {
				renderRangeParamDropdown(paramsEl, param, paramValues)
			} else if (param.type === 'number') {
				const input = createEl('input')
				input.type = 'number'
				input.className = 'bragi-bar-number'
				input.title = param.label
				if (param.min !== undefined) input.min = String(param.min)
				if (param.max !== undefined) input.max = String(param.max)
				if (param.step !== undefined) input.step = String(param.step)
				input.value = String(paramValues[param.id] ?? param.default)
				input.addEventListener('change', () => {
					const parsed = input.value.trim() ? parseFloat(input.value) : ''
					paramValues[param.id] = typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : ''
					updateRunState()
				})
				paramsEl.appendChild(input)
			}
		}
	}

	function currentVisibleParamValues(): Record<string, string | number> {
		if (!selectedModel) return {}
		const { provider } = resolveProvider(selectedModel, settings, providerOverride)
		const visibleIds = new Set(paramsVisibleForMode(selectedModel, selectedMode, provider, paramValues.version, upstreamVideoCount > 0).map(param => param.id))
		const result: Record<string, string | number> = {}
		for (const [key, value] of Object.entries(paramValues)) {
			if (visibleIds.has(key) || key === 'voiceLabel' || key === 'voiceMode' || key === 'voiceRefAudioIndex' || key === 'voiceDesignTextIndex') {
				const baseParam = selectedModel.params.find(param => param.id === key)
				const param = baseParam ? applyProviderOverride(baseParam, provider) : null
				result[key] = param && (param.type === 'range' || param.type === 'number')
					? normalizeNumericParamValue(param, value)
					: value
			}
		}
		return result
	}

	/**
	 * Check if a model can handle the current upstream inputs.
	 */
	function textUpstreamIssue(m: ModelConfig, choice = providerOverride): string | null {
		if (m.type !== 'text') return null
		const { provider, apiModelId } = resolveProvider(m, settings, choice)
		if (!provider) return 'Choose an available provider'
		const capability = getTextInputCapability(m.id, provider, apiModelId)
		const checks = [
			{ kind: 'image' as const, count: upstreamImageCount },
			{ kind: 'pdf' as const, count: upstreamPdfCount },
			{ kind: 'video' as const, count: upstreamVideoCount },
			{ kind: 'audio' as const, count: upstreamAudioCount },
		]
		for (const { kind, count } of checks) {
			if (count > 0 && !textInputKindSupported(capability, kind)) {
				const label = kind === 'pdf' ? 'PDF' : kind
				return `Upstream ${label} not supported for ${m.name} via ${provider}`
			}
		}
		return null
	}

	function modelSupportsInputs(m: ModelConfig): boolean {
		if (m.type === 'text') return getConnectedConfiguredProviderIds(settings, m).some(id => textUpstreamIssue(m, id) === null)
		// Image and audio models — always compatible for now
		if (m.type !== 'video') return true
		if (m.id === HAPPYWAN_ID || m.id === HAPPYWAN_BETA_ID) {
			const hasMedia = upstreamImageCount + upstreamVideoCount + upstreamAudioCount > 0
			const mode = hasMedia ? 'reference-to-video' : 'text-to-video'
			return getConnectedConfiguredProviderIds(settings, m).some(id => getProviderModes(m, id).includes(mode))
		}
		// Keep Wand Vega selectable so the run button can explain incompatible connections.
		if (m.supportedProviders.tokenhub) return true
		if (m.id === 'pixverse-v7') return upstreamPdfCount === 0
		// No special inputs — only text-to-video models can run without refs.
		if (upstreamImageCount === 0 && upstreamVideoCount === 0) return m.modes.includes('text-to-video')
		// Has video input — needs a video-input mode. Motion Control also qualifies,
		// but only when an image is present too (it needs both a character + a clip).
		if (upstreamVideoCount > 0) {
			if (upstreamImageCount > 0 && m.modes.includes('motion-control')) return true
			return m.modes.includes('reference-to-video') || m.modes.includes('video-ref') || m.modes.includes('video-extend') || m.modes.includes('video-edit')
		}
		// Has 2+ images — needs first-last-frame, multi-image-ref, or image-ref
		if (upstreamImageCount >= 2) {
			return m.modes.includes('first-last-frame') || m.modes.includes('multi-image-ref') || m.modes.includes('image-ref')
		}
		// Has 1 image — needs first-frame or image-ref
		if (upstreamImageCount === 1) {
			return m.modes.includes('first-frame') || m.modes.includes('image-ref')
		}
		return true
	}

	function rebuildModelList() {
		hydrateAudioControlsFromLastSelection()
		rebuildAudioSelectors()
		models = filteredModelsForCurrentSelection().filter(modelSupportsInputs)
		const last = lastSelectionForCurrentType()
		const lastModel = models.find(model => model.id === last?.modelId)
		selectedModel = lastModel || models[0] || null
		providerOverride = selectedModel ? rememberedProvider(node, selectedModel) : ''
		modelSelect.setChoices(models.map(model => ({ value: model.id, label: model.name })), selectedModel?.id ?? '', 'No models')
		initDefaults()
		rebuildModeList()
		rebuildViaPicker(selectedModel, providerOverride)
		if (lastModel && last?.params) {
			paramValues = { ...paramValues, ...last.params }
			applyInitialVoiceModeDefaults()
		}
		rebuildParams()
	}

	function updateUpstreamMediaHint() {
		if (currentType !== 'text') {
			upstreamMediaHint.textContent = ''
			upstreamMediaHint.classList.add('bragi-bar-upstream-hint-hidden')
			return
		}
		const parts: string[] = []
		if (upstreamPdfCount > 0) parts.push(`${upstreamPdfCount} PDF`)
		if (upstreamVideoCount > 0) parts.push(`${upstreamVideoCount} video`)
		if (upstreamAudioCount > 0) parts.push(`${upstreamAudioCount} audio`)
		if (parts.length === 0) {
			upstreamMediaHint.textContent = ''
			upstreamMediaHint.classList.add('bragi-bar-upstream-hint-hidden')
			return
		}
		upstreamMediaHint.textContent = `Upstream: ${parts.join(', ')}`
		upstreamMediaHint.classList.remove('bragi-bar-upstream-hint-hidden')
	}

	// ── Run button state ──

	function updateRunState() {
		bindFramesBtn.classList.toggle('bragi-hidden', selectedModel?.id !== 'kling-4.0' || selectedMode !== 'keyframes')
		updateUpstreamMediaHint()
		let disabled = !selectedModel
		let title = disabled ? 'Choose a model' : ''

		// Lyrics modes consume ordered upstream text while the target node stays the style prompt.
		if (musicSelectionNeedsLyrics(selectedModel, paramValues)) {
			const canvas = node.canvas
			if (canvas && getUpstreamInputs(canvas, node).prompts.length === 0) {
				disabled = true
				title = 'Connect a lyrics text node'
			}
		}
		if (selectedModel?.id === 'sonilo-music' && selectedMode === 'video-to-music' && upstreamVideoCount !== 1) {
			disabled = true
			title = 'Connect exactly one upstream video'
		}

		const voiceConfig = voiceConfigFor(selectedModel)
		if (selectedModel?.type === 'audio' && selectedMode === 'tts' && (voiceConfig.clone || voiceConfig.design)) {
			if (selectedVoiceMode(paramValues) === 'reference') {
				if (orderedAudios.length === 0) {
					disabled = true
					title = 'Connect an upstream audio node to use a voice reference'
				}
			} else if (selectedVoiceMode(paramValues) === 'design') {
				if (orderedTextRefCount === 0) {
					disabled = true
					title = 'Connect an upstream text node to design a voice'
				}
			} else if (!voiceConfig.builtin) {
				disabled = true
				title = 'Choose voice ref or design.'
			}
		}

		if (selectedModel?.type === 'text') {
			const issue = textUpstreamIssue(selectedModel)
			if (issue) {
				disabled = true
				title = issue
			}
		}

		if (selectedModel) {
			const { provider } = resolveProvider(selectedModel, settings, providerOverride)
			if (!provider) {
				disabled = true
				title = 'Choose an available provider'
			} else if (provider === 'tokenhub') {
				const issue = wandVegaMediaIssue(selectedModel.id, selectedMode, {
					images: upstreamImageCount,
					videos: new Set(upstream?.videos).size,
					audios: new Set(orderedAudios).size,
					unsupported: upstreamPdfCount + (upstream?.otherFiles?.length ?? 0),
				})
				if (issue) {
					disabled = true
					title = issue
				}
			}
		}

		runBtn.disabled = disabled
		runBtn.title = title
		runBtn.style.opacity = disabled ? '0.4' : '1'
		runBtn.style.cursor = disabled ? 'not-allowed' : 'pointer'
	}

	// ── Wire up events ──

	function changeAudioIntent(value: string) {
		audioIntent = value === 'music' ? 'music' : 'speech'
		if (audioIntent === 'speech' && audioVoiceSource === 'reference' && orderedAudios.length === 0) {
			audioVoiceSource = 'builtin'
		}
		if (audioIntent === 'speech' && audioVoiceSource === 'design' && orderedTextRefCount === 0) {
			audioVoiceSource = 'builtin'
		}
		rebuildModelList()
		updateRunState()
	}

	function changeAudioVoiceSource(value: string) {
		audioVoiceSource = value === 'reference'
			? 'reference'
			: value === 'design'
				? 'design'
				: 'builtin'
		paramValues.voiceMode = audioVoiceSource
		rebuildModelList()
		updateRunState()
	}

	function changeModel(value: string) {
		selectedModel = models.find(m => m.id === value) ?? null
		providerOverride = selectedModel ? rememberedProvider(node, selectedModel) : ''
		rebuildViaPicker(selectedModel, providerOverride)
		initDefaults(false)
		const last = lastSelectionForCurrentType()
		if (last && last.modelId === selectedModel?.id && last.params?.version !== undefined) paramValues.version = last.params.version
		rebuildModeList()
		rebuildParams()
		updateRunState()
	}

	function changeMode(value: string) {
		selectedMode = (value as Mode) || null
		if (selectedModel?.id === 'kling-4.0') {
			node.setData({ ...node.getData(), bragiKeyframesActive: selectedMode === 'keyframes' })
			void prepareKeyframes().catch((error: unknown) => new Notice(error instanceof Error ? error.message : String(error)))
		}
		// Params may be mode-dependent (e.g. xAI video duration caps at 10s for image-ref).
		rebuildParams()
		updateRunState()
	}

	function changeProvider(value: string) {
		if (!selectedModel || value === providerOverride) return
		providerOverride = value
		initDefaults(false)
		rebuildModeList()
		rebuildParams()
		rebuildViaPicker(selectedModel, providerOverride)
		rememberNodeSelection(node, currentType, {
			modelId: selectedModel.id, provider: providerOverride,
			params: currentVisibleParamValues(), batchCount: Number(batchSelect.value),
		})
		updateRunState()
	}

	runBtn.addEventListener('click', (e) => {
		e.stopPropagation()
		e.preventDefault()

		void (async () => {
			let prompt = ''
			const nodeData = node.getData()
			if (nodeData.type === 'text') {
				prompt = node.text?.trim() || ''
			} else if (nodeData.type === 'file' && nodeData.file?.endsWith('.md')) {
				const filePath = nodeData.file
				const file = app.vault.getFileByPath(filePath)
				if (file) {
					prompt = (await app.vault.read(file)).trim()
				}
			}

			if (!selectedModel) {
				new Notice('Bragi canvas: no model selected')
				return
			}
			const { provider, apiModelId } = resolveProvider(selectedModel, settings, providerOverride)
			if (!provider) {
				new Notice('Choose an available provider')
				return
			}
			if (!prompt && !kling4PromptOptional(selectedModel.id, selectedMode)
				&& !allowsEmptyPrompt(selectedModel.id, selectedMode, upstreamImageCount, upstreamVideoCount + upstreamAudioCount, upstreamPdfCount, provider, upstreamAudioCount)
				&& !(canvas && (await getOrderedPrompts(canvas, node, app)).some(text => text.trim()))) {
				new Notice('Bragi canvas: no prompt found in this node')
				return
			}
			const batchCount = Number(batchSelect.value) || 1
			const lastKey = lastSelectionKey(currentType)
			const submitParams = currentVisibleParamValues()
			settings[lastKey] = {
				modelId: selectedModel.id,
				...(providerOverride ? {} : { params: { ...submitParams } }),
				batchCount,
			}
			onSaveSettings?.()
			rememberNodeSelection(node, currentType, {
				modelId: selectedModel.id, params: submitParams, batchCount, provider: providerOverride,
			})

			try {
				await onSubmit({ prompt, model: selectedModel, activeProvider: provider, apiModelId, mode: selectedMode, params: submitParams, batchCount })
				hideGenerateBar()
			} catch (error: unknown) {
				new Notice(error instanceof Error ? error.message : String(error))
			}
		})()
	})

	// ── Initialize ──


	rebuildModelList()

	// Restore last batch count (node metadata > global)
	const initNodeLast = nodeSelection(node, currentType)
	const initGlobalKey = lastSelectionKey(currentType)
	const initGlobalLast = settings[initGlobalKey]
	const initLast = initNodeLast || initGlobalLast
	if (initLast?.batchCount) {
		batchSelect.value = String(initLast.batchCount)
	}

	updateRunState()

	// ── Attach to DOM ──

	const nodeCanvas = node.canvas
	let barParent: HTMLElement | null = null

	const menu = nodeCanvas.menu
	if (menu?.menuEl?.parentElement) {
		barParent = menu.menuEl.parentElement
	}
	if (!barParent && nodeCanvas.wrapperEl?.parentElement) {
		barParent = nodeCanvas.wrapperEl.parentElement
	}
	if (!barParent) {
		barParent = activeDocument.body
		bar.classList.add('is-body-attached')
	}

	barParent.appendChild(bar)

	// ── Position tracking ──

	const nodeEl = getNodeElement(node)
	function updatePosition() {
		if (!activeBar) return
		const bounds = getSelectionBounds([node])
		if (!bounds) return
		positionGenerateBar(activeBar, bounds, nodeCanvas.wrapperEl)
		positionRAF = window.requestAnimationFrame(updatePosition)
	}
	positionRAF = window.requestAnimationFrame(updatePosition)

	// ── Auto-dismiss ──

	window.setTimeout(() => {
		const wrapper = nodeCanvas?.wrapperEl
		if (wrapper) {
			const handler = (e: Event) => {
				if (bar.contains(e.target as Node)) return
				if (nodeEl?.contains(e.target as Node)) return
				hideGenerateBar()
			}
			wrapper.addEventListener('pointerdown', handler, { capture: true })
			dismissHandler = () => wrapper.removeEventListener('pointerdown', handler, { capture: true })
		}
	}, 100)
}

export function showBatchGenerateBar(
	nodes: CanvasNode[],
	type: GenerationType,
	settings: BragiSettings,
	app: App,
	onSubmit: (nodes: CanvasNode[], result: PanelResult) => void,
	onSaveSettings?: () => void,
	openModelSettings?: OpenModelSettings,
): void {
	hideGenerateBar()

	function getModelsForType(t: GenerationType) {
		const orderKey = t
		return getEnabledModels(t, settings.modelOrder[orderKey], settings.modelPrefs, model => getConnectedConfiguredProviderIds(settings, model))
	}

	const hasVideo = nodes.some(node => node.canvas && getUpstreamInputs(node.canvas, node).videos.length > 0)
	const allEnabled = allConfiguredModels(getModelsForType)
	if (allEnabled.length === 0) {
		new Notice('Bragi canvas: no models available. Add models in settings.')
		return
	}

	const currentType: GenerationType = type
	let models = getModelsForType(currentType)
	let selectedModel: ModelConfig | null = models[0] || null
	let paramValues: Record<string, string | number> = {}
	let providerOverride = ''

	const bar = createDiv()
	bar.className = 'bragi-generate-bar'
	activeBar = bar
	bar.addEventListener('pointerdown', (e) => e.stopPropagation())
	bar.addEventListener('click', (e) => e.stopPropagation())

	const leftGroup = createDiv()
	leftGroup.className = 'bragi-bar-left'
	bar.appendChild(leftGroup)

	const modelSelect = new GenerateMenu(leftGroup, 'Model', changeModel)
	const rebuildVersionSelect = mountVersionSelect(leftGroup, version => {
		paramValues.version = version
		rebuildParams()
		updateRunState()
	})
	const modeSelect = new GenerateMenu(leftGroup, 'Mode', changeMode)
	const rebuildViaPicker = mountViaPicker(leftGroup, settings, changeProvider, openModelSettings)

	const rightGroup = createDiv()
	rightGroup.className = 'bragi-bar-right'
	bar.appendChild(rightGroup)

	const paramsEl = createDiv()
	paramsEl.className = 'bragi-bar-params'
	rightGroup.appendChild(paramsEl)

	const batchSelect = new GenerateMenu(rightGroup, 'Count')
	batchSelect.setChoices(BATCH_OPTIONS, '1')

	const runBtn = createEl('button')
	runBtn.className = 'bragi-bar-run'
	runBtn.textContent = `Run (${nodes.length})`
	rightGroup.appendChild(runBtn)

	let selectedMode: Mode | null = null

	function rebuildModeList() {
		const { provider } = selectedModel ? resolveProvider(selectedModel, settings, providerOverride) : { provider: null }
		const modes = selectedModel ? getProviderModes(selectedModel, provider ?? undefined) : []
		if (!selectedModel || modes.length <= 1) {
			modeSelect.setHidden(true)
			selectedMode = modes[0] || null
			return
		}
		modeSelect.setHidden(false)
		selectedMode = modes[0]
		const model = selectedModel
		modeSelect.setChoices(modes.map(mode => ({
			value: mode,
			label: generationModeLabel(model, mode),
		})), selectedMode)
	}

	function initDefaults(preserveDynamicVoice = true) {
		const prev = { ...paramValues }
		paramValues = {}
		if (!selectedModel) return
		const { provider } = resolveProvider(selectedModel, settings, providerOverride)
		for (const baseParam of selectedModel.params) {
			if (paramHiddenInGenerator(baseParam, provider)) continue
			const p = applyProviderOverride(baseParam, provider)
			if (p.id === 'version' && prev.version === undefined) continue
			const canKeepDynamicVoice = preserveDynamicVoice && p.id === 'voice' && (p.options?.length || 0) === 0
			if (prev[p.id] !== undefined && (canKeepDynamicVoice || p.options?.some(o => o.value === String(prev[p.id])))) {
				paramValues[p.id] = prev[p.id]
			} else if (prev[p.id] !== undefined && (p.type === 'range' || p.type === 'number')) {
				paramValues[p.id] = normalizeNumericParamValue(p, prev[p.id])
			} else {
				paramValues[p.id] = p.default
			}
		}
		if (preserveDynamicVoice && typeof prev.voiceLabel === 'string') paramValues.voiceLabel = prev.voiceLabel
	}

	function rebuildParams() {
		paramsEl.innerHTML = ''
		const { provider } = selectedModel ? resolveProvider(selectedModel, settings, providerOverride) : { provider: null }
		rebuildVersionSelect(selectedModel, provider, paramValues)
		if (!selectedModel) return
		for (const baseParam of paramsVisibleForMode(selectedModel, selectedMode, provider, paramValues.version, hasVideo)) {
			if (baseParam.id === 'version') continue
			const param = applyVersionOptions(baseParam, paramValues.version)
			if (param.type === 'select' && param.options) {
				const effectiveOptions = (selectedMode && param.optionsByMode?.[selectedMode]) || param.options
				const currentValue = String(paramValues[param.id] ?? param.default)
				if (!effectiveOptions.some(o => o.value === currentValue) && param.id !== 'voice') paramValues[param.id] = param.default

				if (param.id === 'voice') {
						const config = voiceConfigFor(selectedModel)
						const button = createEl('button')
						button.className = 'bragi-bar-voice-btn'
						button.title = param.label
						button.disabled = (config.clone || config.design) && !config.builtin
						const updateLabel = () => {
							button.textContent = (config.clone || config.design) && !config.builtin
								? 'Single node only'
								: voiceDisplayLabel(paramValues, effectiveOptions, param.default)
						}
					updateLabel()
					button.addEventListener('click', () => {
						if (button.disabled) return
						if (!selectedModel) return
						const { provider, apiModelId } = resolveProvider(selectedModel, settings, providerOverride)
						if (!provider) return
						new VoicePickerModal(app, {
							settings,
							model: selectedModel,
							activeProvider: provider,
							catalogProvider: provider,
							apiModelId,
							currentVoice: String(paramValues[param.id] ?? ''),
							currentVoiceLabel: typeof paramValues.voiceLabel === 'string' ? paramValues.voiceLabel : '',
							staticOptions: effectiveOptions,
							voiceSource: 'builtin',
							onSelect: (voice) => {
								paramValues[param.id] = voice.id
								paramValues.voiceLabel = voice.name || voice.id
								updateLabel()
							},
						}).open()
					})
					paramsEl.appendChild(button)
					continue
				}

				const picker = new GenerateMenu(paramsEl, param.label, value => {
					paramValues[param.id] = value
					updateRunState()
				})
				picker.setChoices(effectiveOptions, String(paramValues[param.id] ?? param.default))
			} else if (param.type === 'range') {
				renderRangeParamDropdown(paramsEl, param, paramValues)
			} else if (param.type === 'number') {
				const input = createEl('input')
				input.type = 'number'
				input.className = 'bragi-bar-number'
				input.title = param.label
				if (param.min !== undefined) input.min = String(param.min)
				if (param.max !== undefined) input.max = String(param.max)
				if (param.step !== undefined) input.step = String(param.step)
				input.value = String(paramValues[param.id] ?? param.default)
				input.addEventListener('change', () => {
					const parsed = input.value.trim() ? parseFloat(input.value) : ''
					paramValues[param.id] = typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : ''
				})
				paramsEl.appendChild(input)
			}
		}
	}

	function currentVisibleParamValues(): Record<string, string | number> {
		if (!selectedModel) return {}
		const { provider } = resolveProvider(selectedModel, settings, providerOverride)
		const visibleIds = new Set(paramsVisibleForMode(selectedModel, selectedMode, provider, paramValues.version, hasVideo).map(param => param.id))
		const result: Record<string, string | number> = {}
		for (const [key, value] of Object.entries(paramValues)) {
			if (visibleIds.has(key) || key === 'voiceLabel') {
				const baseParam = selectedModel.params.find(param => param.id === key)
				const param = baseParam ? applyProviderOverride(baseParam, provider) : null
				result[key] = param && (param.type === 'range' || param.type === 'number')
					? normalizeNumericParamValue(param, value)
					: value
			}
		}
		return result
	}

	function rebuildModelList() {
		models = getModelsForType(currentType)
		const last = normalizeMidjourneySelection(settings[lastSelectionKey(currentType)])
		selectedModel = models.find(model => model.id === last?.modelId) || models[0] || null
		modelSelect.setChoices(models.map(model => ({ value: model.id, label: model.name })), selectedModel?.id ?? '', 'No models')
		initDefaults()
		if (last && last.modelId === selectedModel?.id && last.params?.version !== undefined) paramValues.version = last.params.version
		rebuildModeList()
		rebuildViaPicker(selectedModel, providerOverride)
		rebuildParams()
		updateRunState()
	}

	function updateRunState() {
		const config = voiceConfigFor(selectedModel)
		const unavailable = !selectedModel || !resolveProvider(selectedModel, settings, providerOverride).provider
		const disabled = unavailable || !!(selectedModel?.type === 'audio' && selectedMode === 'tts' && (config.clone || config.design) && !config.builtin)
		runBtn.disabled = disabled
		runBtn.title = unavailable ? 'Choose a model with an available provider' : disabled ? 'This model requires a single-node voice source.' : ''
		runBtn.style.opacity = disabled ? '0.4' : '1'
		runBtn.style.cursor = disabled ? 'not-allowed' : 'pointer'
	}

	function changeModel(value: string) {
		selectedModel = models.find(m => m.id === value) ?? null
		providerOverride = ''
		rebuildViaPicker(selectedModel, providerOverride)
		initDefaults(false)
		const last = normalizeMidjourneySelection(settings[lastSelectionKey(currentType)])
		if (last && last.modelId === selectedModel?.id && last.params?.version !== undefined) paramValues.version = last.params.version
		rebuildModeList()
		rebuildParams()
		updateRunState()
	}

	function changeMode(value: string) {
		selectedMode = (value as Mode) || null
		rebuildParams()
		updateRunState()
	}

	function changeProvider(value: string) {
		if (value === providerOverride) return
		providerOverride = value
		initDefaults(false)
		rebuildModeList()
		rebuildParams()
		rebuildViaPicker(selectedModel, providerOverride)
		updateRunState()
	}

	runBtn.addEventListener('click', (e) => {
		e.stopPropagation()
		e.preventDefault()
		if (!selectedModel) {
			new Notice('Bragi canvas: no model selected')
			return
		}
		const { provider, apiModelId } = resolveProvider(selectedModel, settings, providerOverride)
		if (!provider) {
			new Notice('Choose an available provider')
			return
		}
		hideGenerateBar()

		const batchCount = Number(batchSelect.value) || 1
		const lastKey = lastSelectionKey(currentType)
		const submitParams = currentVisibleParamValues()
		settings[lastKey] = {
			modelId: selectedModel.id,
			...(providerOverride ? {} : { params: { ...submitParams } }),
			batchCount,
		}
		onSaveSettings?.()
		for (const node of nodes) rememberNodeSelection(node, currentType, {
			modelId: selectedModel.id, params: submitParams, batchCount, provider: providerOverride,
		})

		onSubmit(nodes, {
			prompt: '',
			model: selectedModel,
			activeProvider: provider,
			apiModelId,
			mode: selectedMode,
			params: submitParams,
			batchCount,
		})
	})


	rebuildModelList()

	const globalLastKey = lastSelectionKey(currentType)
	const globalLast = settings[globalLastKey]
	if (globalLast?.batchCount) batchSelect.value = String(globalLast.batchCount)

	// Attach to DOM — use the first node's canvas
	const nodeCanvas = nodes[0].canvas
	let barParent: HTMLElement | null = null
	const menu = nodeCanvas?.menu
	if (menu?.menuEl?.parentElement) barParent = menu.menuEl.parentElement
	if (!barParent && nodeCanvas?.wrapperEl?.parentElement) barParent = nodeCanvas.wrapperEl.parentElement
	if (!barParent) { barParent = activeDocument.body; bar.classList.add('is-body-attached') }
	barParent.appendChild(bar)

	function updatePosition() {
		if (!activeBar) return
		const bounds = getSelectionBounds(nodes)
		if (!bounds) return
		positionGenerateBar(activeBar, bounds, nodeCanvas?.wrapperEl)
		positionRAF = window.requestAnimationFrame(updatePosition)
	}
	positionRAF = window.requestAnimationFrame(updatePosition)

	// Auto-dismiss
	window.setTimeout(() => {
		const wrapper = nodeCanvas?.wrapperEl
		if (wrapper) {
			const handler = (e: Event) => {
				if (bar.contains(e.target as Node)) return
				hideGenerateBar()
			}
			wrapper.addEventListener('pointerdown', handler, { capture: true })
			dismissHandler = () => wrapper.removeEventListener('pointerdown', handler, { capture: true })
		}
	}, 100)
}

export function hideGenerateBar(): void {
	if (positionRAF !== null) {
		window.cancelAnimationFrame(positionRAF)
		positionRAF = null
	}
	if (activeBar) {
		activeBar.remove()
		activeBar = null
	}
	if (dismissHandler) {
		dismissHandler()
		dismissHandler = null
	}
}

/* eslint-enable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- Resume strict linting after the runtime-shaped data boundary. */
