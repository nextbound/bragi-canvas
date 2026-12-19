import { around } from 'monkey-around'
import type { Canvas, CanvasNode } from './types/canvas-internal'
import { canEditCanvas } from './canvas-frame'

type Box = Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>
const corners = ['nw', 'ne', 'sw', 'se'] as const
type Corner = typeof corners[number]
const MIN_SIDE = 48

/** Project the pointer delta onto the original diagonal. Round the dimensions
 * before computing the origin because the host rounds all four fields. */
export function resizedBox(start: Box, corner: Corner, dx: number, dy: number, scale: number): Box {
	const { x, y, width, height } = start
	const west = corner.endsWith('w'), north = corner.startsWith('n')
	const along = (west ? -dx : dx) * width + (north ? -dy : dy) * height
	const factor = Math.max(Math.min(1, MIN_SIDE / Math.min(width, height)), 1 + along / scale / (width ** 2 + height ** 2))
	const w = Math.round(width * factor), h = Math.round(height * factor)
	return { x: west ? x + width - w : x, y: north ? y + height - h : y, width: w, height: h }
}

function snapshot({ x, y, width, height }: Box): Box { return { x, y, width, height } }
function same(a: Box, b: Box): boolean {
	return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

export function beginResize(canvas: Canvas, node: CanvasNode, corner: Corner, down: PointerEvent, scale: number) {
	const start = snapshot(node)
	let finished = false
	return {
		move(event: PointerEvent) {
			if (finished) return
			const box = resizedBox(start, corner, event.clientX - down.clientX, event.clientY - down.clientY, scale)
			if (!same(node, box)) node.moveAndResize(box)
		},
		end(commit: boolean) {
			if (finished) return
			finished = true
			if (same(start, node)) return
			if (commit && canvas.nodes.get(node.id) === node) void canvas.requestSave()
			else node.moveAndResize(start)
		},
	}
}

// Capture-phase tools (including comment placement) must yield to these
// targets even before a bubble-phase handler can consume the pointer.
export const MEDIA_GESTURE_TARGET = [
	'.bragi-resize-handle', '.bragi-player-control', '.bragi-player-seek',
	'.canvas-node-resizer', '.canvas-node-connection-point', '.canvas-interaction-path',
].join(', ')

export function ownsMediaGesture(wrapper: HTMLElement, target: Element): boolean {
	return target.closest('.canvas-wrapper') === wrapper &&
		(!!wrapper.dataset.bragiMediaGesture || wrapper.classList.contains('is-dragging') ||
			!!target.closest(`${MEDIA_GESTURE_TARGET}, .canvas.is-connecting`))
}

export function watchMediaResize(canvas: Canvas, wrapper: HTMLElement, nodes: WeakMap<Element, CanvasNode>): () => void {
	const win = wrapper.ownerDocument?.defaultView
	const layer = canvas.canvasEl
	if (!win?.MutationObserver || !layer || !wrapper.setPointerCapture || !canvas.requestSave) return () => {}
	let local: CanvasNode | undefined
	let controls: HTMLElement | undefined
	let cancel: (() => void) | undefined
	let pending = 0
	let candidate: { node: CanvasNode; pointer: number } | undefined
	let disposed = false
	const host = canvas.nodeInteractionLayer
	const syncPoints = () => {
		const target = host?.target
		host?.interactionEl?.classList.toggle('bragi-media-points', !!target &&
			(target === local || target.nodeEl.classList.contains('bragi-audio-node')))
	}
	syncPoints()
	const unpatch = host?.setTarget && around(host, {
		setTarget: next => function (this: typeof host, node: CanvasNode | null) {
			next.call(this, node)
			if (local && !valid(local)) clear()
			syncPoints()
		},
	})
	const valid = (node: CanvasNode) => !disposed && canvas.selection.size === 1 && canvas.selection.has(node)
		&& canvas.nodes.get(node.id) === node && node.nodeEl.isConnected && wrapper.contains(node.nodeEl)
		&& node.nodeEl.matches('.bragi-media-node:not(.bragi-audio-node, .bragi-generating, .bragi-generation-failed)')
		&& canEditCanvas(canvas, wrapper) && !node.isEditing && !!node.moveAndResize
		&& node.width > 0 && node.height > 0 && Number.isFinite(canvas.scale) && (canvas.scale ?? 0) > 0

	const observer = new win.MutationObserver(() => {
		if (!local) return
		if (!valid(local)) clear()
		else position(local)
	})
	function position(node: CanvasNode) {
		if (!controls) return
		controls.setCssStyles({
			transform: `translate(${node.x}px, ${node.y}px)`, width: `${node.width}px`, height: `${node.height}px`,
			zIndex: String((canvas.zIndexCounter ?? node.zIndex ?? 0) + 2),
		})
	}
	function clear() {
		observer.disconnect()
		cancel?.()
		controls?.remove()
		controls = undefined
		local = undefined
		syncPoints()
	}
	function drag(node: CanvasNode, corner: Corner, handle: HTMLElement, down: PointerEvent) {
		if (!win || cancel || down.button !== 0 || !down.isPrimary || !valid(node) || !canvas.scale || wrapper.dataset.bragiMediaGesture) return
		down.stopPropagation()
		down.preventDefault()
		handle.focus({ preventScroll: true })
		handle.setPointerCapture(down.pointerId)
		const resize = beginResize(canvas, node, corner, down, canvas.scale)
		wrapper.dataset.bragiMediaGesture = 'resize'
		const move = (event: PointerEvent) => {
			if (event.pointerId !== down.pointerId) return
			event.stopPropagation()
			if (!valid(node)) return stop()
			resize.move(event)
			position(node)
		}
		const key = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return
			event.stopPropagation()
			event.preventDefault()
			stop()
		}
		const finish = (event: PointerEvent) => {
			if (event.pointerId !== down.pointerId) return
			event.stopPropagation()
			if (event.type === 'pointerup') move(event)
			end(event.type === 'pointerup' && valid(node))
		}
		const stop = () => end(false)
		const end = (commit: boolean) => {
			if (!cancel) return
			cancel = undefined
			delete wrapper.dataset.bragiMediaGesture
			handle.removeEventListener('pointermove', move)
			for (const type of endings) handle.removeEventListener(type, finish)
			wrapper.removeEventListener('keydown', key, true)
			win.removeEventListener('blur', stop)
			if (handle.hasPointerCapture(down.pointerId)) handle.releasePointerCapture(down.pointerId)
			resize.end(commit)
			position(node)
		}
		cancel = stop
		const endings = ['pointerup', 'pointercancel', 'lostpointercapture'] as const
		handle.addEventListener('pointermove', move)
		for (const type of endings) handle.addEventListener(type, finish)
		wrapper.addEventListener('keydown', key, true)
		win.addEventListener('blur', stop)
	}
	const select = (node: CanvasNode) => {
		if (!valid(node)) return
		if (local === node) return
		clear()
		local = node
		// The native interaction layer is a sibling above the selected node.
		// Only the four hit targets sit above it; leave all edge centers alone.
		controls = layer.createDiv({ cls: 'bragi-resize-layer' })
		controls.dataset.nodeId = node.id
		position(node)
		for (const corner of corners) {
			const handle = controls.createDiv({ cls: `bragi-resize-handle is-${corner}` })
			handle.tabIndex = -1
			handle.addEventListener('pointerdown', event => drag(node, corner, handle, event))
			handle.addEventListener('click', event => event.stopPropagation())
			handle.addEventListener('dblclick', event => event.stopPropagation())
		}
		syncPoints()
		observer.observe(node.nodeEl, { attributes: true, attributeFilter: ['class', 'style'] })
		observer.observe(wrapper, { attributes: true, attributeFilter: ['class'] })
		observer.observe(layer, { childList: true })
	}
	const schedule = (node: CanvasNode) => {
		if (pending) win.cancelAnimationFrame(pending)
		pending = win.requestAnimationFrame(() => { pending = 0; select(node) })
	}
	const press = (event: PointerEvent) => {
		const target = event.target as Element
		if (!event.isPrimary) return
		candidate = undefined
		if (event.button !== 0 || target.closest('.canvas-wrapper') !== wrapper || ownsMediaGesture(wrapper, target) ||
			target.closest('.bragi-info-button, [contenteditable=true], button') ||
			!canEditCanvas(canvas, wrapper)) return
		const el = target.closest('.canvas-node')
		const node = el ? nodes.get(el) : undefined
		if (pending) win.cancelAnimationFrame(pending)
		if (!node) return
		// A local press must precede the native single selection. Neither agent
		// focus nor a programmatic selectOnly may introduce grips on its own.
		candidate = { node, pointer: event.pointerId }
		schedule(node)
	}
	// Touch and some host versions finalize click selection only at pointerup.
	const release = (event: PointerEvent) => {
		if (event.pointerId !== candidate?.pointer || !candidate) return
		if (event.type === 'pointerup' && local !== candidate.node) schedule(candidate.node)
		candidate = undefined
	}
	wrapper.addEventListener('pointerdown', press, true)
	wrapper.addEventListener('pointerup', release, true)
	wrapper.addEventListener('pointercancel', release, true)
	return () => {
		disposed = true
		if (pending) win.cancelAnimationFrame(pending)
		clear()
		unpatch?.()
		host?.interactionEl?.classList.remove('bragi-media-points')
		wrapper.removeEventListener('pointerdown', press, true)
		wrapper.removeEventListener('pointerup', release, true)
		wrapper.removeEventListener('pointercancel', release, true)
	}
}
