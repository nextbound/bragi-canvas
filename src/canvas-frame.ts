import { Notice, setIcon, setTooltip } from 'obsidian'
import type { Canvas, CanvasNode } from './types/canvas-internal'
import { focusFrameViewport } from './canvas-inline-tool'
import { getActiveInteractionTool } from './canvas-interaction-tool'

type Box = Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>
const INSET = 20
const focused = new WeakMap<HTMLElement, { nodeId: string; close: (restoreView?: boolean) => void }>()

// JSON Canvas stores a palette index or a hex color. The host's --canvas-color
// is not always an RGB channel triplet, so wrapping it in rgb() can invalidate
// both the outline and the title's background at computed-value time.
const palette = [
	'var(--color-red, #fb464c)', 'var(--color-orange, #e9973f)', 'var(--color-yellow, #e0de71)',
	'var(--color-green, #44cf6e)', 'var(--color-cyan, #53dfdd)', 'var(--color-purple, #a882ff)',
]

export function frameTint(color?: string): string | undefined {
	if (!color) return
	if (/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(color)) return color
	if (/^[1-6]$/.test(color)) return palette[Number(color) - 1]
}

export function watchFrameColors(wrapper: HTMLElement) {
	const nodes = new WeakMap<HTMLElement, CanvasNode>()
	const Observer = wrapper.ownerDocument?.defaultView?.MutationObserver
	const reset = (el: HTMLElement) => {
		delete el.dataset.bragiFrameTint
		el.style.removeProperty('--bragi-frame-stroke')
	}
	const update = (el: HTMLElement) => {
		const node = nodes.get(el)
		if (!node || node.nodeEl !== el) return
		const color = node.getData().color
		const tint = frameTint(color)
		if (!tint) {
			if (el.dataset.bragiFrameTint) reset(el)
			return
		}
		if (el.dataset.bragiFrameTint === color && el.style.getPropertyValue('--bragi-frame-stroke')) return
		el.style.setProperty('--bragi-frame-stroke', tint)
		el.dataset.bragiFrameTint = color
	}
	const observer = Observer && new Observer(records => {
		for (const el of new Set(records.map(record => record.target as HTMLElement))) update(el)
	})
	return {
		register(node: CanvasNode) {
			const el = node.nodeEl
			if (!el) return
			nodes.set(el, node)
			update(el)
			observer?.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'data-color'] })
		},
		dispose() {
			observer?.disconnect()
			wrapper.querySelectorAll<HTMLElement>('[data-bragi-frame-tint]').forEach(reset)
		},
	}
}

/** Use the same whole-node containment as generation. Nested groups contribute
 * their own bounds, not just their children. No reparenting or node movement. */
export function frameBounds(frame: Box, candidates: Iterable<Box>): Box | null {
	let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
	for (const item of candidates) {
		if (item === frame || item.x < frame.x || item.y < frame.y ||
			item.x + item.width > frame.x + frame.width || item.y + item.height > frame.y + frame.height) continue
		left = Math.min(left, item.x)
		top = Math.min(top, item.y)
		right = Math.max(right, item.x + item.width)
		bottom = Math.max(bottom, item.y + item.height)
	}
	if (!Number.isFinite(left)) return null
	return { x: left - INSET, y: top - INSET, width: right - left + INSET * 2, height: bottom - top + INSET * 2 }
}

function fitBounds(canvas: Canvas, node: CanvasNode): Box | null {
	const candidates = canvas.getContainingNodes && node.getBBox
		? canvas.getContainingNodes(node.getBBox()) : canvas.nodes.values()
	return frameBounds(node, candidates)
}

export function canEditCanvas(canvas: Canvas, wrapper: HTMLElement): boolean {
	return canvas.wrapperEl === wrapper && !canvas.readonly && !wrapper.matches('.mod-readonly, .bragi-inline-tool-mode')
		&& getActiveInteractionTool(canvas) === 'cursor'
}

export function editFrame(canvas: Canvas, node: CanvasNode, action: 'fit' | 'remove'): void {
	const wrapper = canvas.wrapperEl
	if (!wrapper || !canEditCanvas(canvas, wrapper) || canvas.nodes.get(node.id) !== node ||
		canvas.selection.size !== 1 || !canvas.selection.has(node) || node.getData().type !== 'group') return
	if (action === 'fit') {
		const box = fitBounds(canvas, node)
		if (!box || (box.x === node.x && box.y === node.y && box.width === node.width && box.height === node.height)) return
		node.moveAndResize(box)
	} else {
		// Native removeNode deletes incident edges. Never silently drop an edge
		// or leave it pointing at a nonexistent group.
		if (Array.from(canvas.getEdgesForNode(node)).length) {
			new Notice('Disconnect the frame before removing it. Connections between cards can stay.')
			return
		}
		const focus = focused.get(wrapper)
		if (focus?.nodeId === node.id) focus.close(false)
		canvas.removeNode(node)
	}
	// requestSave snapshots the canvas and queues native history itself.
	void canvas.requestSave()
	void canvas.requestFrame()
}

function toggleFocus(canvas: Canvas, node: CanvasNode, wrapper: HTMLElement): void {
	const previous = focused.get(wrapper)
	if (previous?.nodeId === node.id) return previous.close()
	previous?.close(false)
	const restore = focusFrameViewport(canvas, node)
	if (!restore) return
	const hadTabIndex = wrapper.hasAttribute('tabindex')
	if (!hadTabIndex) wrapper.tabIndex = -1
	wrapper.focus({ preventScroll: true })
	const close = (restoreView = true) => {
		focused.delete(wrapper)
		wrapper.removeEventListener('keydown', key, true)
		wrapper.removeEventListener('pointerdown', blank, true)
		if (!hadTabIndex) wrapper.removeAttribute('tabindex')
		if (restoreView && canvas.wrapperEl === wrapper) restore()
	}
	const key = (event: KeyboardEvent) => {
		if (event.key !== 'Escape' || wrapper.dataset.bragiMediaGesture || wrapper.matches('.bragi-inline-tool-mode, .is-dragging') ||
			(event.target as Element).closest('[contenteditable=true], input, textarea')) return
		event.preventDefault()
		event.stopPropagation()
		close()
	}
	const blank = (event: PointerEvent) => {
		const target = event.target as Element
		if (event.button !== 0 || target.closest('.canvas-wrapper') !== wrapper ||
			!target.matches('.canvas-wrapper, .canvas, .canvas-background, .canvas-edges, .canvas-background *')) return
		event.stopPropagation()
		event.preventDefault()
		close()
	}
	focused.set(wrapper, { nodeId: node.id, close })
	wrapper.addEventListener('keydown', key, true)
	wrapper.addEventListener('pointerdown', blank, true)
}

export function clearFrameMenu(menu: HTMLElement): void {
	if (!menu.classList.contains('bragi-frame-menu')) return
	menu.classList.remove('bragi-frame-menu')
	menu.classList.remove('bragi-frame-compact')
	menu.querySelectorAll<HTMLElement>('[data-bragi-frame-action]').forEach(el => delete el.dataset.bragiFrameAction)
	menu.querySelectorAll<HTMLElement>('[data-bragi-frame-extra]').forEach(el => delete el.dataset.bragiFrameExtra)
	menu.querySelectorAll('.bragi-frame-action').forEach(el => el.remove())
}

/** Keep the real color, align and background buttons (including native popovers
 * and localized labels). An unknown menu layout stays entirely native. */
export function renderFrameMenu(menu: HTMLElement, canvas: Canvas, node: CanvasNode, find: (key: string) => HTMLElement | null): void {
	const wrapper = canvas.wrapperEl
	if (!wrapper || !wrapper.contains(menu) || !canEditCanvas(canvas, wrapper) || !canvas.markViewportChanged ||
		!canvas.requestSave || !node.moveAndResize || !canvas.removeNode || !canvas.getEdgesForNode) return
	const native = (key: string, icon: string) => find(key) ??
		menu.querySelector(`.lucide-${icon}`)?.closest<HTMLElement>('.clickable-icon')
	const color = native('colo', 'palette')
	const align = native('align', 'align-start-vertical') ?? find('arrange')
	const background = native('background', 'image')
	if (!color || !align || !background) return
	menu.classList.add('bragi-frame-menu')
	for (const [button, name] of [[color, 'color'], [align, 'align'], [background, 'background']] as const) {
		button.dataset.bragiFrameAction = name
		setIcon(button, `bragi-${name}`)
	}
	for (const child of Array.from(menu.children)) {
		if (!child.matches('.clickable-icon, .canvas-menu-separator') || child.hasAttribute('data-bragi-frame-action')) continue
		child.setAttribute('data-bragi-frame-extra', '')
	}
	const button = (label: string, icon: string, run: () => void, showText = true) => {
		const el = menu.createEl('button', { cls: 'clickable-icon bragi-frame-action bragi-menu-injected', attr: { type: 'button', 'aria-label': label } })
		setIcon(el, icon)
		if (showText) el.createSpan({ cls: 'bragi-menu-button-label', text: label })
		else setTooltip(el, label)
		el.addEventListener('click', event => {
			event.stopPropagation()
			if (canvas.selection.size === 1 && canvas.selection.has(node) && canvas.nodes.get(node.id) === node && canEditCanvas(canvas, wrapper)) run()
		})
		return el
	}
	button('Fit to content', 'bragi-ctrl-zoom-fit', () => editFrame(canvas, node, 'fit')).disabled = !fitBounds(canvas, node)
	button('Focus', 'bragi-focus', () => toggleFocus(canvas, node, wrapper))
	button('Remove frame', 'bragi-delete', () => editFrame(canvas, node, 'remove'), false)
}

/** The host computes and renders SVG snap hits. Do not draw a second guide. */
export function watchFrameCanvas(canvas: Canvas, wrapper: HTMLElement): () => void {
	const win = wrapper.ownerDocument?.defaultView
	if (!win) return () => {}
	wrapper.classList.add('bragi-frame-media')
	const clear = () => {
		if (canvas.wrapperEl !== wrapper || !wrapper.querySelector('.canvas-snaps')) return
		canvas.clearSnapPoints?.()
		canvas.endSnapPointRendering?.()
	}
	const key = (event: KeyboardEvent) => { if (event.key === 'Escape') clear() }
	wrapper.addEventListener('keydown', key, true)
	wrapper.addEventListener('pointerup', clear, true)
	wrapper.addEventListener('pointercancel', clear, true)
	win.addEventListener('blur', clear)
	return () => {
		focused.get(wrapper)?.close()
		if (canvas.menu?.menuEl && wrapper.contains(canvas.menu.menuEl)) clearFrameMenu(canvas.menu.menuEl)
		wrapper.classList.remove('bragi-frame-media')
		wrapper.removeEventListener('keydown', key, true)
		wrapper.removeEventListener('pointerup', clear, true)
		wrapper.removeEventListener('pointercancel', clear, true)
		win.removeEventListener('blur', clear)
		clear()
	}
}
