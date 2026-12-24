import type { Canvas } from './types/canvas-internal'

export type CanvasInteractionTool = 'cursor' | 'hand'

interface CanvasPanInternals {
	isHoldingSpace?: boolean
	moverEl?: HTMLElement & { detach?: () => void }
	wrapperEl?: HTMLElement | null
	zIndexCounter?: number
}

interface ToolState {
	wrapper: HTMLElement
	preferred: CanvasInteractionTool
	observer: MutationObserver
	layers: Map<HTMLElement, string>
	refresh?: () => void
}
const tools = new Map<Canvas, ToolState>()

function stateFor(canvas: Canvas): ToolState | undefined {
	const wrapper = canvas.wrapperEl
	if (!wrapper) return
	const current = tools.get(canvas)
	if (current?.wrapper === wrapper) return current
	if (current) teardownCanvasInteractionTool(canvas)
	const observer = new MutationObserver(() => {
		const state = tools.get(canvas)
		if (!state || state.wrapper !== wrapper) return
		if (state.preferred === 'hand' && !isObsidianPanActive(canvas) && wrapper.dataset.bragiCommentActive !== 'true') {
			applyCanvasInteractionTool(canvas, 'hand')
		}
		state.refresh?.()
	})
	observer.observe(wrapper, { childList: true, attributes: true, attributeFilter: ['data-bragi-comment-active'] })
	const state: ToolState = { preferred: 'cursor', observer, wrapper, layers: new Map() }
	tools.set(canvas, state)
	return state
}

export function getActiveInteractionTool(canvas: Canvas): CanvasInteractionTool | null {
	if (canvas.wrapperEl?.dataset.bragiCommentActive === 'true') return null
	if (tools.get(canvas)?.preferred === 'hand') return 'hand'
	return isObsidianPanActive(canvas) ? 'hand' : 'cursor'
}

export function exitCanvasComment(canvas: Canvas): void {
	const wrapper = canvas.wrapperEl
	if (wrapper?.dataset.bragiCommentActive === 'true') wrapper.dispatchEvent(new CustomEvent('bragi:comment-exit'))
}

export function setCanvasInteractionTool(canvas: Canvas, tool: CanvasInteractionTool): void {
	const state = stateFor(canvas)
	if (!state) return
	exitCanvasComment(canvas)
	state.preferred = tool
	applyCanvasInteractionTool(canvas, tool)
	state.refresh?.()
}

export function syncCanvasInteractionTool(canvas: Canvas, refresh: () => void): void {
	const state = stateFor(canvas)
	if (!state) return
	state.refresh = refresh
	refresh()
}

export function teardownCanvasInteractionTool(canvas?: Canvas): void {
	for (const [key, state] of tools) {
		if (canvas && key !== canvas) continue
		state.observer.disconnect()
		if (state.preferred === 'hand' && key.wrapperEl === state.wrapper) applyCanvasInteractionTool(key, 'cursor')
		state.wrapper.classList.remove('bragi-canvas-hand-tool')
		restoreLayers(state)
		tools.delete(key)
	}
}

function isObsidianPanActive(canvas: Canvas): boolean {
	const internals = canvas as unknown as CanvasPanInternals
	return !!internals.isHoldingSpace && !!internals.moverEl?.parentElement
}

function applyCanvasInteractionTool(canvas: Canvas, tool: CanvasInteractionTool): void {
	const internals = canvas as unknown as CanvasPanInternals
	const wrapper = internals.wrapperEl
	const mover = internals.moverEl
	const state = tools.get(canvas)
	if (!wrapper || !mover || !state) return

	if (tool === 'hand') {
		if (!mover.parentElement) {
			wrapper.appendChild(mover)
			raise(state, mover, (internals.zIndexCounter ?? 0) + 4)
		}
		internals.isHoldingSpace = true
		wrapper.classList.add('bragi-canvas-hand-tool')
		// The host sets inline stacking values, so stylesheet order alone
		// cannot guarantee the hand can be turned off.
		const depth = (internals.zIndexCounter ?? 0) + 10
		wrapper.querySelectorAll<HTMLElement>('.bragi-card-menu-ready, .bragi-view-controls')
			.forEach(el => raise(state, el, depth))
		wrapper.setCssProps({ '--bragi-hand-layer': String(depth + 1) })
		return
	}

	if (typeof mover.detach === 'function') mover.detach()
	else mover.remove()
	internals.isHoldingSpace = false
	wrapper.classList.remove('bragi-canvas-hand-tool')
	restoreLayers(state)
}

function raise(state: ToolState, el: HTMLElement, depth: number): void {
	if (!state.layers.has(el)) state.layers.set(el, el.style.zIndex)
	el.style.zIndex = String(depth)
}

function restoreLayers(state: ToolState): void {
	for (const [el, value] of state.layers) {
		if (value) el.style.zIndex = value
		else el.style.removeProperty('z-index')
	}
	state.layers.clear()
	state.wrapper.style.removeProperty('--bragi-hand-layer')
}
