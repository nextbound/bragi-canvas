import { around } from 'monkey-around'
import type { Canvas, CanvasNode } from './types/canvas-internal'
import { canEditCanvas } from './canvas-frame'
import { trackMediaPointer } from './media-pointer'

type Box = Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>
const corners = ['nw', 'ne', 'sw', 'se'] as const
type Corner = typeof corners[number]
const MIN_SIDE = 48

// Leave room for the time, seek bar and caption. Smaller saved cards may
// grow from their original size without jumping on the first pointer move.
function minimumScale({ width, height }: Box, audio: boolean) {
	return Math.min(1, Math.max((audio ? 160 : MIN_SIDE) / width, (audio ? 96 : MIN_SIDE) / height))
}

/** Project the pointer delta onto the original diagonal. Round the dimensions
 * before computing the origin because the host rounds all four fields. */
export function resizedBox(start: Box, corner: Corner, dx: number, dy: number, scale: number, audio = false): Box {
	const { width, height } = start
	const west = corner.endsWith('w'), north = corner.startsWith('n')
	const along = (west ? -dx : dx) * width + (north ? -dy : dy) * height
	const factor = Math.max(minimumScale(start, audio), 1 + along / scale / (width ** 2 + height ** 2))
	return scaledBox(start, corner, factor)
}

function scaledBox(start: Box, corner: Corner, factor: number): Box {
	return anchoredBox(start, corner, Math.round(start.width * factor), Math.round(start.height * factor))
}

function anchoredBox({ x, y, width, height }: Box, corner: Corner, w: number, h: number): Box {
	return {
		x: corner.endsWith('w') ? x + width - w : x,
		y: corner.startsWith('n') ? y + height - h : y,
		width: w, height: h,
	}
}

// Change the text box, never the editor transform. Keep the opposite corner
// fixed even at the host minimum or when a saved note is already smaller.
function resizedTextBox(start: Box, corner: Corner, dx: number, dy: number, scale: number, minimum: number): Box {
	const w = Math.round(start.width + (corner.endsWith('w') ? -dx : dx) / scale)
	const h = Math.round(start.height + (corner.startsWith('n') ? -dy : dy) / scale)
	return anchoredBox(start, corner, Math.max(Math.min(start.width, minimum), w), Math.max(Math.min(start.height, minimum), h))
}

// The grip layer is a sibling of the selected card. Use the same theme
// variables without forcing a computed style read during every pointer move.
function gripColor(node: CanvasNode): string {
	const { color, nodeEl } = node
	if (color && (nodeEl.classList.contains('bragi-text-node') || nodeEl.classList.contains('bragi-audio-node'))) {
		if (/^[1-6]$/.test(color)) return 'var(--canvas-color-' + color + ', var(--color-accent))'
		if (/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(color)) return color
	}
	return 'var(--color-accent)'
}

function snapshot({ x, y, width, height }: Box): Box { return { x, y, width, height } }
function same(a: Box, b: Box): boolean {
	return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

type Match = { peer: CanvasNode; before: Box; box: Box; distance: number }

/** A proportional resize has just one degree of freedom. Index possible sizes
 * once on pointerdown so moves never measure or walk the canvas. */
function resizeGuides(canvas: Canvas, node: CanvasNode, start: Box, corner: Corner, scale: number, layer: HTMLElement, audio: boolean) {
	if (canvas.options?.snapToObjects === false) return
	const west = corner.endsWith('w'), north = corner.startsWith('n')
	const fixedX = start.x + (west ? start.width : 0), fixedY = start.y + (north ? start.height : 0)
	const minimum = minimumScale(start, audio)
	const matches = new Map<number, Match>()
	for (const peer of canvas.getViewportNodes?.(true) ?? canvas.nodes.values()) {
		if (peer === node || !peer.nodeEl?.isConnected || peer.width <= 0 || peer.height <= 0) continue
		const before = snapshot(peer)
		const { x, y, width, height } = before
		const distance = (x + width / 2 - fixedX) ** 2 + (y + height / 2 - fixedY) ** 2
		if (!Number.isFinite(distance)) continue
		const add = (factor: number) => {
			if (factor < minimum) return
			const box = scaledBox(start, corner, factor)
			const key = Math.max(box.width, box.height)
			const old = matches.get(key)
			if (!old || distance < old.distance) matches.set(key, { peer, before, box, distance })
		}
		for (const edge of [x, x + width]) add((edge - fixedX) / (west ? -start.width : start.width))
		for (const edge of [y, y + height]) add((edge - fixedY) / (north ? -start.height : start.height))
		if (!peer.nodeEl.classList.contains('canvas-node-group')) {
			add(width / start.width)
			add(height / start.height)
		}
	}
	if (!matches.size) return
	const sizes = Array.from(matches.keys()).sort((a, b) => a - b)
	const tolerance = Math.min(6 / scale, canvas.snapDistance ?? Infinity)
	const guides: HTMLElement[] = []
	let shown: Match | undefined
	function clear() {
		for (const line of guides) line.remove()
		guides.length = 0
		shown = undefined
	}
	function draw(hit: Match) {
		const { box, before: other } = hit
		const line = (vertical: boolean, x: number, y: number, length: number) => {
			const el = layer.createDiv({ cls: 'bragi-resize-guide', attr: { 'aria-hidden': 'true' } })
			el.classList.toggle('is-vertical', vertical)
			el.setCssStyles({
				transform: `translate(${x - box.x}px, ${y - box.y}px)`,
				[vertical ? 'height' : 'width']: `${length}px`,
			})
			guides.push(el)
		}
		const x = west ? box.x : box.x + box.width, y = north ? box.y : box.y + box.height
		const left = Math.min(box.x, other.x), top = Math.min(box.y, other.y)
		if (x === other.x || x === other.x + other.width) {
			line(true, x, top, Math.max(box.y + box.height, other.y + other.height) - top)
		}
		if (y === other.y || y === other.y + other.height) {
			line(false, left, y, Math.max(box.x + box.width, other.x + other.width) - left)
		}
		// Offset parallel spans show a size match even on staggered cards.
		if (!guides.length && (box.width === other.width || box.height === other.height)) {
			const vertical = box.width !== other.width
			const gap = 6 / scale
			for (const b of [box, other]) {
				if (vertical) line(true, b.x - gap, b.y, b.height)
				else line(false, b.x, b.y - gap, b.width)
			}
		}
		shown = hit
	}
	return {
		clear,
		snap(box: Box, event: PointerEvent) {
			const size = Math.max(box.width, box.height)
			let lo = 0, hi = sizes.length
			while (lo < hi) {
				const mid = (lo + hi) >>> 1
				if (sizes[mid] < size) lo = mid + 1
				else hi = mid
			}
			const useLower = lo > 0 && (lo === sizes.length || size - sizes[lo - 1] <= sizes[lo] - size)
			const key = sizes[useLower ? lo - 1 : lo]
			const hit = matches.get(key)
			if (!hit || Math.abs(size - key) > tolerance || same(start, box) || canvas.canSnap?.(event) === false ||
				canvas.options?.snapToObjects === false || canvas.nodes.get(hit.peer.id) !== hit.peer ||
				!hit.peer.nodeEl.isConnected || !same(hit.peer, hit.before)) {
				clear()
				return box
			}
			if (hit !== shown) {
				clear()
				draw(hit)
			}
			return hit.box
		},
	}
}

export function beginResize(canvas: Canvas, node: CanvasNode, corner: Corner, down: PointerEvent, scale: number, layer?: HTMLElement) {
	const start = snapshot(node)
	const audio = node.nodeEl.classList.contains('bragi-audio-node')
	const text = node.nodeEl.classList.contains('bragi-text-node')
	const guides = !text && layer ? resizeGuides(canvas, node, start, corner, scale, layer, audio) : undefined
	let finished = false
	return {
		move(event: PointerEvent) {
			if (finished) return
			const dx = event.clientX - down.clientX, dy = event.clientY - down.clientY
			const raw = text
				? resizedTextBox(start, corner, dx, dy, scale, canvas.config?.minContainerDimension ?? 50)
				: resizedBox(start, corner, dx, dy, scale, audio)
			const box = guides?.snap(raw, event) ?? raw
			if (!same(node, box)) node.moveAndResize(box)
		},
		end(commit: boolean) {
			if (finished) return
			finished = true
			guides?.clear()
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
		host?.interactionEl?.classList.toggle('bragi-media-points', !!target && target === local)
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
		&& (node.nodeEl.classList.contains('bragi-text-node') || node.nodeEl.classList.contains('bragi-media-node'))
		&& !node.nodeEl.matches('.bragi-generating, .bragi-generation-failed, .is-editing')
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
			color: gripColor(node),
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
		const resize = beginResize(canvas, node, corner, down, canvas.scale, controls)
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
			untrack()
			wrapper.removeEventListener('keydown', key, true)
			win.removeEventListener('blur', stop)
			if (handle.hasPointerCapture(down.pointerId)) handle.releasePointerCapture(down.pointerId)
			resize.end(commit)
			position(node)
		}
		cancel = stop
		const untrack = trackMediaPointer(win, handle, move, finish)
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
			target.closest('.bragi-info-button, [contenteditable=true], button, a, input, textarea, .cm-editor') ||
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
