import { HAPPYWAN_ID } from './models/happywan'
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
import { applyProviderOverride, applyVersionOptions, getModelVersionParam, paramSupportsVersion } from './models/params'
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

type LastSelectionKey = 'lastImage' | 'lastVideo' | 'lastAudio' | 'lastText'
type VoiceMode = VoiceSourceMode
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
	return model.params.filter(param => !(syncedVideo && param.id === 'speech_rate') && paramVisibleForMode(param, mode) && paramSupportsVersion(param, version) && !paramHiddenInGenerator(param, provider))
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
): { provider: string; apiModelId: string } {
	const pref = settings.modelPrefs[model.id]
	const provider = getActiveProvider(model, pref?.selectedProvider, getConnectedConfiguredProviderIds(settings, model)) || Object.keys(model.supportedProviders)[0]
	const apiModelId = resolveApiModelId(settings, provider, model)
	return { provider, apiModelId }
}

function catalogProviderFor(_model: ModelConfig, activeProvider: string): string {
	return activeProvider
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

/**
 * Auto-size a <select> to fit only the currently selected option text.
 * Returns an `update()` — call it after programmatically changing options/value,
 * since assigning .value or innerHTML doesn't fire a `change` event.
 */
function autoSizeSelect(select: HTMLSelectElement): () => void {
	const measure = createSpan({ cls: 'bragi-select-measure' })
	select.classList.add('is-auto-sized')
	const update = () => {
		// Defer the first call until the select is attached to the DOM — otherwise
		// measure.offsetWidth is always 0 and the control collapses to ~26px.
		const parent = select.parentElement
		if (!parent) return
		if (measure.parentElement !== parent) parent.appendChild(measure)
		const text = select.options[select.selectedIndex]?.text || ''
		measure.textContent = text
		select.setCssProps({ '--bragi-select-width': `${measure.offsetWidth + 26}px` })
	}
	select.addEventListener('change', update)
	window.requestAnimationFrame(update)
	return update
}

function mountVersionSelect(bar: HTMLElement, parent: HTMLElement, onChange: (version: string) => void) {
	const select = createEl('select', { cls: 'bragi-bar-select bragi-hidden' })
	select.title = 'Version'
	parent.appendChild(select)
	const resize = autoSizeSelect(select)
	select.addEventListener('change', () => onChange(select.value))
	return (model: ModelConfig | null, provider: string | null, values: Record<string, string | number>) => {
		const param = getModelVersionParam(model, provider)
		select.classList.toggle('bragi-hidden', !param?.options?.length)
		bar.classList.toggle('has-model-version', !!param?.options?.length)
		if (!param?.options?.length) return
		select.setAttribute('aria-label', `${model?.name ?? 'Model'} version`)
		select.replaceChildren(...param.options.map(({ label, value }) => createEl('option', { text: label, value })))
		const version = param.options.find(option => option.value === values.version)?.value ?? String(param.default)
		select.value = version
		values.version = version
		resize()
	}
}

function positionGenerateBar(bar: HTMLElement, selection: SelectionBounds, viewport?: HTMLElement | null): void {
	const bounds = bar.classList.contains('has-model-version') ? viewport?.getBoundingClientRect() : undefined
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
	onSaveSettings?: () => void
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
	let currentType: GenerationType = type
	let models = getModelsForType(currentType)
	let selectedModel: ModelConfig | null = models[0] || null
	let paramValues: Record<string, string | number> = {}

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

	const audioIntentSelect = createEl('select')
	audioIntentSelect.className = 'bragi-bar-select'
	audioIntentSelect.title = 'Audio'
	leftGroup.appendChild(audioIntentSelect)

	const audioVoiceSourceSelect = createEl('select')
	audioVoiceSourceSelect.className = 'bragi-bar-select'
	audioVoiceSourceSelect.title = 'Voice source'
	leftGroup.appendChild(audioVoiceSourceSelect)

	// Model selector
	const modelSelect = createEl('select')
	modelSelect.className = 'bragi-bar-select'
	leftGroup.appendChild(modelSelect)
	const rebuildVersionSelect = mountVersionSelect(bar, leftGroup, version => {
		paramValues.version = version
		rebuildParams()
		updateRunState()
	})

	// Mode selector (for video models with multiple modes)
	const modeSelect = createEl('select')
	modeSelect.className = 'bragi-bar-select'
	leftGroup.appendChild(modeSelect)

	// Right group: params + batch + run
	const rightGroup = createDiv()
	rightGroup.className = 'bragi-bar-right'
	bar.appendChild(rightGroup)

	// Params container
	const paramsEl = createDiv()
	paramsEl.className = 'bragi-bar-params'
	rightGroup.appendChild(paramsEl)

	// Batch count selector
	const batchSelect = createEl('select')
	batchSelect.className = 'bragi-bar-select'
	batchSelect.title = 'Count'
	for (const n of [1, 2, 3, 4]) {
		const opt = createEl('option')
		opt.value = String(n)
		opt.textContent = `x${n}`
		batchSelect.appendChild(opt)
	}
	batchSelect.value = '1'
	rightGroup.appendChild(batchSelect)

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
	if (canvas) {
		const upstream = getUpstreamInputs(canvas, node)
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
		const nodeData = node.getData()
		const nodeLastGen = (nodeData.bragiLastGen || nodeData.ovidLastGen)?.[currentType]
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
		if (currentType !== 'audio') {
			audioIntentSelect.classList.add('bragi-hidden')
			audioVoiceSourceSelect.classList.add('bragi-hidden')
			return
		}

		normalizeAudioControls()

		audioIntentSelect.classList.remove('bragi-hidden')
		audioIntentSelect.innerHTML = ''
		for (const [value, label] of [['speech', 'Speech'], ['music', 'Music']] as Array<[AudioIntent, string]>) {
			const opt = createEl('option')
			opt.value = value
			opt.textContent = label
			opt.disabled = value === 'speech'
				? audioModelsFor('speech', 'builtin').length === 0
					&& (orderedAudios.length === 0 || audioModelsFor('speech', 'reference').length === 0)
					&& (orderedTextRefCount === 0 || audioModelsFor('speech', 'design').length === 0)
				: audioModelsFor('music', audioVoiceSource).length === 0
			audioIntentSelect.appendChild(opt)
		}
		audioIntentSelect.value = audioIntent
		resizeAudioIntent()

		if (audioIntent !== 'speech') {
			audioVoiceSourceSelect.classList.add('bragi-hidden')
			return
		}

		audioVoiceSourceSelect.classList.remove('bragi-hidden')
		audioVoiceSourceSelect.innerHTML = ''
		const builtin = createEl('option')
		builtin.value = 'builtin'
		builtin.textContent = 'Built-in'
		builtin.disabled = audioModelsFor('speech', 'builtin').length === 0
		audioVoiceSourceSelect.appendChild(builtin)

		const custom = createEl('option')
		custom.value = 'reference'
		custom.textContent = 'Voice ref'
		custom.disabled = orderedAudios.length === 0 || audioModelsFor('speech', 'reference').length === 0
		audioVoiceSourceSelect.appendChild(custom)

		const design = createEl('option')
		design.value = 'design'
		design.textContent = 'Design'
		design.disabled = orderedTextRefCount === 0 || audioModelsFor('speech', 'design').length === 0
		audioVoiceSourceSelect.appendChild(design)

		audioVoiceSourceSelect.value = audioVoiceSource
		resizeAudioVoiceSource()
	}

	function rebuildModeList() {
		modeSelect.innerHTML = ''
		const { provider } = selectedModel ? resolveProvider(selectedModel, settings) : { provider: null }
		const modes = selectedModel ? getProviderModes(selectedModel, provider ?? undefined) : []
		const audioOnlyVideoRef = selectedModel?.id === 'kling-4.0' || (selectedModel?.id === 'minimax-h3' && provider === 'pika')
			|| (provider === 'apimart' && !!selectedModel && isSeedance25ModelId(selectedModel.id))
		if (!selectedModel || modes.length <= 1 || selectedModel.inferModeFromInputs) {
			modeSelect.classList.add('bragi-hidden')
			selectedMode = selectedModel?.inferModeFromInputs
				? inferMode(modes, upstreamImageCount, upstreamVideoCount, upstreamAudioCount, audioOnlyVideoRef)
				: modes[0] || null
			return
		}

		modeSelect.classList.remove('bragi-hidden')
		const inferred = selectedModel?.id === 'kling-4.0' && (node.getData().bragiKeyframesActive ?? /\[keyframes\]/i.test(node.text || '')) ? 'keyframes' : inferMode(modes, upstreamImageCount, upstreamVideoCount, upstreamAudioCount, audioOnlyVideoRef)

		for (const mode of modes) {
			const opt = createEl('option')
			opt.value = mode
			opt.textContent = selectedModel.id === 'seed-audio-1.5' && mode === 'tts' ? (upstreamVideoCount ? 'Video voice-over' : 'Create audio') : MODE_LABELS[mode] || mode
			modeSelect.appendChild(opt)
		}

		modeSelect.value = inferred
		selectedMode = inferred
		resizeMode()
	}

	function initDefaults(preserveDynamicVoice = true) {
		const prev = { ...paramValues }
		paramValues = {}
		if (!selectedModel) return
		const { provider } = resolveProvider(selectedModel, settings)
		for (const baseParam of selectedModel.params) {
			if (paramHiddenInGenerator(baseParam, provider)) continue
			const p = applyProviderOverride(baseParam, provider)
			// Keep current value if same param exists and value is valid in new model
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
		const select = createEl('select')
		select.className = 'bragi-bar-select'
		select.title = 'Voice mode'

		const builtin = createEl('option')
		builtin.value = 'builtin'
		builtin.textContent = 'Built-in'
		builtin.disabled = !config.builtin
		select.appendChild(builtin)

		const custom = createEl('option')
		custom.value = 'reference'
		custom.textContent = 'Voice ref'
		custom.disabled = !config.clone || orderedAudios.length === 0
		select.appendChild(custom)

		const design = createEl('option')
		design.value = 'design'
		design.textContent = 'Design'
		design.disabled = !config.design || orderedTextRefCount === 0
		select.appendChild(design)

		select.value = String(paramValues.voiceMode || (config.builtin ? 'builtin' : config.clone ? 'reference' : 'design'))
		select.disabled = (!config.builtin && orderedAudios.length === 0 && (!config.design || orderedTextRefCount === 0))
		select.addEventListener('change', () => {
			paramValues.voiceMode = select.value
			rebuildParams()
			updateRunState()
		})
		paramsEl.appendChild(select)
		autoSizeSelect(select)
	}

	function renderVoiceReferenceSelect() {
		const select = createEl('select')
		select.className = 'bragi-bar-select'
		select.title = 'Voice reference'
		if (orderedAudios.length === 0) {
			const opt = createEl('option')
			opt.value = '0'
			opt.textContent = 'Connect audio'
			select.appendChild(opt)
			select.disabled = true
			paramValues.voiceRefAudioIndex = 0
		} else {
			for (let i = 0; i < orderedAudios.length; i++) {
				const opt = createEl('option')
				opt.value = String(i)
				opt.textContent = audioOrdinal(i)
				select.appendChild(opt)
			}
			const current = Math.min(
				Math.max(parseInt(String(paramValues.voiceRefAudioIndex ?? '0'), 10) || 0, 0),
				orderedAudios.length - 1,
			)
			paramValues.voiceRefAudioIndex = current
			select.value = String(current)
			select.addEventListener('change', () => {
				paramValues.voiceRefAudioIndex = parseInt(select.value, 10) || 0
				updateRunState()
			})
		}
		paramsEl.appendChild(select)
		autoSizeSelect(select)
	}

	function renderVoiceDesignPromptSelect() {
		const select = createEl('select')
		select.className = 'bragi-bar-select'
		select.title = 'Voice design prompt'
		if (orderedTextRefCount === 0) {
			const opt = createEl('option')
			opt.value = '0'
			opt.textContent = 'Connect text'
			select.appendChild(opt)
			select.disabled = true
			paramValues.voiceDesignTextIndex = 0
		} else {
			for (let i = 0; i < orderedTextRefCount; i++) {
				const opt = createEl('option')
				opt.value = String(i)
				opt.textContent = textOrdinal(i)
				select.appendChild(opt)
			}
			const current = Math.min(
				Math.max(parseInt(String(paramValues.voiceDesignTextIndex ?? '0'), 10) || 0, 0),
				orderedTextRefCount - 1,
			)
			paramValues.voiceDesignTextIndex = current
			select.value = String(current)
			select.addEventListener('change', () => {
				paramValues.voiceDesignTextIndex = parseInt(select.value, 10) || 0
				updateRunState()
			})
		}
		paramsEl.appendChild(select)
		autoSizeSelect(select)
	}

	function rebuildParams() {
		paramsEl.innerHTML = ''
		const { provider } = selectedModel ? resolveProvider(selectedModel, settings) : { provider: null }
		rebuildVersionSelect(selectedModel, provider, paramValues)
		if (!selectedModel) return
		for (const baseParam of paramsVisibleForMode(selectedModel, selectedMode, provider, paramValues.version, upstreamVideoCount > 0)) {
			if (baseParam.id === 'version') continue
			const param = applyVersionOptions(applyProviderOverride(baseParam, provider), paramValues.version)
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
								renderVoiceReferenceSelect()
								continue
							}
							if (audioVoiceSource === 'design') {
								renderVoiceDesignPromptSelect()
								continue
							}
						} else {
							renderVoiceModeControl(config)
						}
						if (selectedVoiceMode(paramValues) === 'reference') {
							renderVoiceReferenceSelect()
							continue
						}
						if (selectedVoiceMode(paramValues) === 'design') {
							renderVoiceDesignPromptSelect()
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
						const { provider, apiModelId } = resolveProvider(selectedModel, settings)
						const catalogProvider = catalogProviderFor(selectedModel, provider)
						new VoicePickerModal(app, {
							settings,
							model: selectedModel,
							activeProvider: provider,
							catalogProvider,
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

				const select = createEl('select')
				select.className = 'bragi-bar-select'
				select.title = param.label
				for (const opt of effectiveOptions) {
					const optEl = createEl('option')
					optEl.value = opt.value
					optEl.textContent = opt.label
					select.appendChild(optEl)
				}
				select.value = String(paramValues[param.id] ?? param.default)
				select.addEventListener('change', () => {
					paramValues[param.id] = select.value
					updateRunState()
				})
				paramsEl.appendChild(select)
				autoSizeSelect(select)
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
		const { provider } = resolveProvider(selectedModel, settings)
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
	function textUpstreamIssue(m: ModelConfig): string | null {
		if (m.type !== 'text') return null
		const { provider, apiModelId } = resolveProvider(m, settings)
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
		if (m.type === 'text') return textUpstreamIssue(m) === null
		// Image and audio models — always compatible for now
		if (m.type !== 'video') return true
		if (m.id === HAPPYWAN_ID) {
			const { provider } = resolveProvider(m, settings)
			const modes = getProviderModes(m, provider)
			const hasMedia = upstreamImageCount + upstreamVideoCount + upstreamAudioCount > 0
			return modes.includes(hasMedia ? 'reference-to-video' : 'text-to-video')
		}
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
		modelSelect.innerHTML = ''
		hydrateAudioControlsFromLastSelection()
		rebuildAudioSelectors()
		models = filteredModelsForCurrentSelection()

		if (models.length === 0) {
			const opt = createEl('option')
			opt.textContent = 'No models'
			opt.disabled = true
			modelSelect.appendChild(opt)
			selectedModel = null
		} else {
			// Hide models that can't handle the current upstream inputs entirely,
			// rather than showing a disabled "(not supported)" entry that just
			// makes users wonder why it's there.
			const compatibleModels = models.filter(m => modelSupportsInputs(m))
			if (compatibleModels.length === 0) {
				const opt = createEl('option')
				opt.textContent = 'No models'
				opt.disabled = true
				modelSelect.appendChild(opt)
				selectedModel = null
				resizeModel()
				initDefaults()
				rebuildModeList()
				rebuildParams()
				updateRunState()
				return
			}
			for (const m of compatibleModels) {
				const opt = createEl('option')
				opt.value = m.id
				opt.textContent = m.name
				modelSelect.appendChild(opt)
			}
			// Priority: node metadata > global memory > first compatible
			const last = lastSelectionForCurrentType()
			const lastModel = last?.modelId ? compatibleModels.find(m => m.id === last.modelId) : null

			selectedModel = lastModel || compatibleModels[0]
			modelSelect.value = selectedModel.id
			savedParams = (lastModel && last?.params) ? last.params : null
		}

		resizeModel()
		initDefaults()
		rebuildModeList()

		// Restore saved params AFTER initDefaults (which resets to defaults)
		if (savedParams) {
			paramValues = { ...paramValues, ...savedParams }
			applyInitialVoiceModeDefaults()
		}

		rebuildParams()

		// Apply restored values to the param UI
		if (savedParams) {
			paramsEl.querySelectorAll('select').forEach((select: HTMLSelectElement) => {
				const paramId = select.title
				const model = selectedModel
				if (model) {
					const param = model.params.find(p => p.label === paramId)
					if (param && savedParams?.[param.id] !== undefined) {
						const value = String(savedParams[param.id])
						if ([...select.options].some(option => option.value === value)) select.value = value
					}
				}
			})
		}
	}

	let savedParams: Record<string, string | number> | null = null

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
		let disabled = false
		let title = ''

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

		runBtn.disabled = disabled
		runBtn.title = title
		runBtn.style.opacity = disabled ? '0.4' : '1'
		runBtn.style.cursor = disabled ? 'not-allowed' : 'pointer'
	}

	// ── Wire up events ──

	audioIntentSelect.addEventListener('change', () => {
		audioIntent = audioIntentSelect.value === 'music' ? 'music' : 'speech'
		if (audioIntent === 'speech' && audioVoiceSource === 'reference' && orderedAudios.length === 0) {
			audioVoiceSource = 'builtin'
		}
		if (audioIntent === 'speech' && audioVoiceSource === 'design' && orderedTextRefCount === 0) {
			audioVoiceSource = 'builtin'
		}
		savedParams = null
		rebuildModelList()
		updateRunState()
	})

	audioVoiceSourceSelect.addEventListener('change', () => {
		audioVoiceSource = audioVoiceSourceSelect.value === 'reference'
			? 'reference'
			: audioVoiceSourceSelect.value === 'design'
				? 'design'
				: 'builtin'
		paramValues.voiceMode = audioVoiceSource
		savedParams = null
		rebuildModelList()
		updateRunState()
	})

	modelSelect.addEventListener('change', () => {
		selectedModel = models.find(m => m.id === modelSelect.value) || models[0]
		initDefaults(false)
		const last = lastSelectionForCurrentType()
		if (last && last.modelId === selectedModel?.id && last.params?.version !== undefined) paramValues.version = last.params.version
		rebuildModeList()
		rebuildParams()
		updateRunState()
	})

	modeSelect.addEventListener('change', () => {
		selectedMode = (modeSelect.value as Mode) || null
		if (selectedModel?.id === 'kling-4.0') {
			node.setData({ ...node.getData(), bragiKeyframesActive: selectedMode === 'keyframes' })
			void prepareKeyframes().catch((error: unknown) => new Notice(error instanceof Error ? error.message : String(error)))
		}
		// Params may be mode-dependent (e.g. xAI video duration caps at 10s for image-ref).
		rebuildParams()
		updateRunState()
	})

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

			if (!prompt && !kling4PromptOptional(selectedModel?.id || '', selectedMode) && !allowsEmptyPrompt(selectedModel?.id, selectedMode, upstreamImageCount, upstreamVideoCount + upstreamAudioCount, upstreamPdfCount, selectedModel ? resolveProvider(selectedModel, settings).provider : undefined) && !(canvas && (await getOrderedPrompts(canvas, node, app)).some(text => text.trim()))) {
				new Notice('Bragi canvas: no prompt found in this node')
				return
			}
			if (!selectedModel) {
				new Notice('Bragi canvas: no model selected')
				return
			}
			const batchCount = parseInt(batchSelect.value) || 1

			// Save to global memory
			const lastKey = lastSelectionKey(currentType)
			const submitParams = currentVisibleParamValues()
			;settings[lastKey] = {
				modelId: selectedModel.id,
				params: { ...submitParams },
				batchCount,
			}
			onSaveSettings?.()

			// Save to node metadata (persists in canvas JSON)
			const currentNodeData = node.getData()
			const bragiLastGen = currentNodeData.bragiLastGen || currentNodeData.ovidLastGen || {}
			bragiLastGen[currentType] = {
				modelId: selectedModel.id,
				params: { ...submitParams },
				batchCount,
			}
			// Write new key, drop the legacy one so it doesn't silently drift
			const rest = { ...currentNodeData }
			delete rest.ovidLastGen
			node.setData({ ...rest, bragiLastGen })

			// Resolve active provider and API model ID
			const { provider, apiModelId } = resolveProvider(selectedModel, settings)

			try {
				await onSubmit({ prompt, model: selectedModel, activeProvider: provider, apiModelId, mode: selectedMode, params: submitParams, batchCount })
				hideGenerateBar()
			} catch (error: unknown) {
				new Notice(error instanceof Error ? error.message : String(error))
			}
		})()
	})

	// ── Initialize ──

	// Register auto-sizers BEFORE first rebuild so rebuildModeList can call resizeMode()
	// after it programmatically fills options (.value = … doesn't fire `change`).
	const resizeAudioIntent = autoSizeSelect(audioIntentSelect)
	const resizeAudioVoiceSource = autoSizeSelect(audioVoiceSourceSelect)
	const resizeModel = autoSizeSelect(modelSelect)
	const resizeMode = autoSizeSelect(modeSelect)
	autoSizeSelect(batchSelect)

	rebuildModelList()

	// Restore last batch count (node metadata > global)
	const initNodeData = node.getData()
	const initNodeLast = (initNodeData.bragiLastGen || initNodeData.ovidLastGen)?.[currentType]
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

	let currentType: GenerationType = type
	let models = getModelsForType(currentType)
	let selectedModel: ModelConfig | null = models[0] || null
	let paramValues: Record<string, string | number> = {}

	const bar = createDiv()
	bar.className = 'bragi-generate-bar'
	activeBar = bar
	bar.addEventListener('pointerdown', (e) => e.stopPropagation())
	bar.addEventListener('click', (e) => e.stopPropagation())

	const leftGroup = createDiv()
	leftGroup.className = 'bragi-bar-left'
	bar.appendChild(leftGroup)

	const modelSelect = createEl('select')
	modelSelect.className = 'bragi-bar-select'
	leftGroup.appendChild(modelSelect)
	const rebuildVersionSelect = mountVersionSelect(bar, leftGroup, version => {
		paramValues.version = version
		rebuildParams()
		updateRunState()
	})

	const modeSelect = createEl('select')
	modeSelect.className = 'bragi-bar-select'
	leftGroup.appendChild(modeSelect)

	const rightGroup = createDiv()
	rightGroup.className = 'bragi-bar-right'
	bar.appendChild(rightGroup)

	const paramsEl = createDiv()
	paramsEl.className = 'bragi-bar-params'
	rightGroup.appendChild(paramsEl)

	const batchSelect = createEl('select')
	batchSelect.className = 'bragi-bar-select'
	batchSelect.title = 'Count'
	for (const n of [1, 2, 3, 4]) {
		const opt = createEl('option')
		opt.value = String(n)
		opt.textContent = `x${n}`
		batchSelect.appendChild(opt)
	}
	batchSelect.value = '1'
	rightGroup.appendChild(batchSelect)

	const runBtn = createEl('button')
	runBtn.className = 'bragi-bar-run'
	runBtn.textContent = `Run (${nodes.length})`
	rightGroup.appendChild(runBtn)

	let selectedMode: Mode | null = null

	function rebuildModeList() {
		modeSelect.innerHTML = ''
		const { provider } = selectedModel ? resolveProvider(selectedModel, settings) : { provider: null }
		const modes = selectedModel ? getProviderModes(selectedModel, provider ?? undefined) : []
		if (!selectedModel || modes.length <= 1) {
			modeSelect.classList.add('bragi-hidden')
			selectedMode = modes[0] || null
			return
		}
		modeSelect.classList.remove('bragi-hidden')
		for (const mode of modes) {
			const opt = createEl('option')
			opt.value = mode
			opt.textContent = selectedModel.id === 'seed-audio-1.5' && mode === 'tts' ? 'Create audio' : MODE_LABELS[mode] || mode
			modeSelect.appendChild(opt)
		}
		selectedMode = modes[0]
		modeSelect.value = selectedMode
		resizeMode()
	}

	function initDefaults(preserveDynamicVoice = true) {
		const prev = { ...paramValues }
		paramValues = {}
		if (!selectedModel) return
		const { provider } = resolveProvider(selectedModel, settings)
		for (const baseParam of selectedModel.params) {
			if (paramHiddenInGenerator(baseParam, provider)) continue
			const p = applyProviderOverride(baseParam, provider)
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
		const { provider } = selectedModel ? resolveProvider(selectedModel, settings) : { provider: null }
		rebuildVersionSelect(selectedModel, provider, paramValues)
		if (!selectedModel) return
		for (const baseParam of paramsVisibleForMode(selectedModel, selectedMode, provider, paramValues.version, hasVideo)) {
			if (baseParam.id === 'version') continue
			const param = applyVersionOptions(applyProviderOverride(baseParam, provider), paramValues.version)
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
						const { provider, apiModelId } = resolveProvider(selectedModel, settings)
						const catalogProvider = catalogProviderFor(selectedModel, provider)
						new VoicePickerModal(app, {
							settings,
							model: selectedModel,
							activeProvider: provider,
							catalogProvider,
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

				const select = createEl('select')
				select.className = 'bragi-bar-select'
				select.title = param.label
				for (const opt of effectiveOptions) {
					const optEl = createEl('option')
					optEl.value = opt.value
					optEl.textContent = opt.label
					select.appendChild(optEl)
				}
				select.value = String(paramValues[param.id] ?? param.default)
				select.addEventListener('change', () => { paramValues[param.id] = select.value })
				paramsEl.appendChild(select)
				autoSizeSelect(select)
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
		const { provider } = resolveProvider(selectedModel, settings)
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
		modelSelect.innerHTML = ''
		models = getModelsForType(currentType)
		const last = normalizeMidjourneySelection(settings[lastSelectionKey(currentType)])
		if (models.length === 0) {
			const opt = createEl('option')
			opt.textContent = 'No models'
			opt.disabled = true
			modelSelect.appendChild(opt)
			selectedModel = null
		} else {
			for (const m of models) {
				const opt = createEl('option')
				opt.value = m.id
				opt.textContent = m.name
				modelSelect.appendChild(opt)
			}
			const lastModel = last?.modelId ? models.find(m => m.id === last.modelId) : null
			selectedModel = lastModel || models[0]
			modelSelect.value = selectedModel.id
		}
		resizeModel()
		initDefaults()
		if (last && last.modelId === selectedModel?.id && last.params?.version !== undefined) paramValues.version = last.params.version
		rebuildModeList()
		rebuildParams()
		updateRunState()
	}

	function updateRunState() {
		const config = voiceConfigFor(selectedModel)
		const disabled = !!(selectedModel?.type === 'audio' && selectedMode === 'tts' && (config.clone || config.design) && !config.builtin)
		runBtn.disabled = disabled
		runBtn.title = disabled ? 'This model requires a single-node voice source.' : ''
		runBtn.style.opacity = disabled ? '0.4' : '1'
		runBtn.style.cursor = disabled ? 'not-allowed' : 'pointer'
	}

	modelSelect.addEventListener('change', () => {
		selectedModel = models.find(m => m.id === modelSelect.value) || models[0]
		initDefaults(false)
		const last = normalizeMidjourneySelection(settings[lastSelectionKey(currentType)])
		if (last && last.modelId === selectedModel?.id && last.params?.version !== undefined) paramValues.version = last.params.version
		rebuildModeList()
		rebuildParams()
		updateRunState()
	})

	modeSelect.addEventListener('change', () => {
		selectedMode = (modeSelect.value as Mode) || null
		rebuildParams()
		updateRunState()
	})

	runBtn.addEventListener('click', (e) => {
		e.stopPropagation()
		e.preventDefault()
		if (!selectedModel) {
			new Notice('Bragi canvas: no model selected')
			return
		}
		hideGenerateBar()

		const batchCount = parseInt(batchSelect.value) || 1
		const lastKey = lastSelectionKey(currentType)
		const submitParams = currentVisibleParamValues()
		;settings[lastKey] = {
			modelId: selectedModel.id,
			params: { ...submitParams },
			batchCount,
		}
		onSaveSettings?.()

		const { provider, apiModelId } = resolveProvider(selectedModel, settings)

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

	const resizeModel = autoSizeSelect(modelSelect)
	const resizeMode = autoSizeSelect(modeSelect)
	autoSizeSelect(batchSelect)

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
