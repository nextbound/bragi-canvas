import { Notice, setTooltip } from 'obsidian'
import { animateViewportTo, readViewport } from '../canvas-inline-tool'
import { getActiveInteractionTool, setCanvasInteractionTool } from '../canvas-interaction-tool'
import commentCursor from '../icons/canvas-comment-cursor.svg'
import { ownsMediaGesture } from '../media-resize'
import type { CanvasTarget } from '../mcp-canvas'
import type { Canvas, CanvasNode, CanvasView } from '../types/canvas-internal'
import { owner } from './identity'
import { canvasPoint, clamp, editing, isControl, screenPoint, threadPosition, topClearance, type Point, type Rect } from './layout'
import { mediaKind, missingAnchor, type Anchor, type Board, type ReviewWrite, type Thread } from './model'
import { bubble, button, composing, Conversation, createList, element, marker, preview } from './panels'
import type { ReviewStore } from './store'

const positions = new WeakMap<HTMLElement, Point>()

function place(el: HTMLElement, x: number, y: number) {
	const last = positions.get(el)
	if (last && Math.abs(last.x - x) < 0.001 && Math.abs(last.y - y) < 0.001) return
	positions.set(el, { x, y })
	el.style.transform = `translate(${x}px, ${y}px)`
}

// Captions now live inside native nodes. Keep editing gestures out of the
// host selection and drag handlers, while allowing the canvas wheel to pan.
function isolateCaption(el: HTMLElement) {
	for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'keydown']) {
		el.addEventListener(type, event => event.stopPropagation())
	}
}

function failed(error: unknown) {
	new Notice(error instanceof Error ? error.message : 'Could not save review.')
}

interface OpenThread {
	threadId?: string
	anchor: Anchor
	conversation: Conversation
	slideFrom?: Point
	writing?: boolean
}

/** The active leaf owns all listeners and overlays, never the MCP target. */
export class ReviewUI {
	private current?: ReviewView

	constructor(private store: ReviewStore) {}

	sync(view: CanvasView | null) {
		const canvas = view?.canvas
		const wrapper = canvas?.wrapperEl
		const path = view?.file?.path
		if (this.current && this.current.matches(canvas, wrapper, path)) return
		this.stop()
		if (!view || !canvas || !wrapper || !path) return
		try {
			const board = this.store.board(path)
			this.current = new ReviewView(this.store, view, canvas, wrapper, path, board)
		} catch (error) {
			failed(error)
		}
	}

	stop() {
		this.current?.dispose()
		this.current = undefined
	}
}

class ReviewView {
	private layer: HTMLElement
	private scene: HTMLElement
	private origin?: Point & { scale: number }
	private offset: Point = { x: 0, y: 0 }
	private tool: HTMLButtonElement
	private target: CanvasTarget
	private unsubscribe: () => void
	private events: AbortController
	private mutations: MutationObserver
	private resize: ResizeObserver
	private intersection?: IntersectionObserver
	private watched = new Map<string, HTMLElement>()
	private visible = new Set<string>()
	private anchored = new Map<string, Thread[]>()
	private freePins: { point: Point; thread: Thread }[] = []
	private indexed?: Thread[]
	private threads = new Map<string, Thread>()
	private labels = new Map<string, string>()
	private kinds = new WeakMap<CanvasNode, { path?: string; kind: ReturnType<typeof mediaKind> }>()
	private captionState = new WeakMap<HTMLElement, { text?: string; audio: boolean; compact: boolean; editing: boolean; width: number }>()
	private markerState = new WeakMap<HTMLElement, { expanded: boolean; quiet: boolean }>()
	private byElement = new WeakMap<Element, CanvasNode>()
	private markers = new Map<string, HTMLElement>()
	private captions = new Map<string, HTMLButtonElement>()
	private editor?: { nodeId: string; input: HTMLInputElement }
	private outline: HTMLElement
	private list?: ReturnType<typeof createList>
	private open?: OpenThread
	private peek?: { id: string; el: HTMLElement }
	private frame?: number
	private glide?: number
	private press?: { id?: string; x: number; y: number; pointer: number; dragged: boolean }

	constructor(
		private store: ReviewStore, view: CanvasView, private canvas: Canvas,
		private wrapper: HTMLElement, private path: string, private board: Board,
	) {
		const doc = wrapper.ownerDocument
		const win = doc.defaultView!
		this.events = new win.AbortController()
		const { signal } = this.events
		this.target = { canvas, path, scoped: true, assertLive: () => {
			if (signal.aborted || view.canvas !== canvas || view.file?.path !== path || !wrapper.isConnected) {
				throw new Error('Canvas closed or changed.')
			}
		} }
		this.layer = element(wrapper, 'div', 'layer')
		this.outline = element(this.layer, 'div', 'outline')
		this.outline.hidden = true
		this.scene = element(this.layer, 'div', 'scene')
		this.tool = button(this.layer, 'tool', 'Comment', () => {
			if (this.list) this.close()
			this.mode(!this.list)
		})
		this.tool.remove()
		this.tool.classList.add('canvas-card-menu-button', 'bragi-interaction-tool')
		this.tool.dataset.bragiTool = 'comment'
		this.tool.setAttribute('aria-keyshortcuts', 'C')
		bubble(this.tool)
		setTooltip(this.tool, 'Comment (C)', { placement: 'top' })
		this.attachTool()
		for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'wheel', 'keydown']) {
			this.layer.addEventListener(type, event => event.stopPropagation(), { signal })
		}
		wrapper.addEventListener('bragi:comment-exit', () => {
			this.mode(false)
			this.close()
		}, { signal })
		doc.addEventListener('keydown', this.keydown, { signal, capture: true })
		wrapper.addEventListener('pointerdown', this.pointerDown, { signal, capture: true })
		wrapper.addEventListener('wheel', this.stopGlide, { signal, capture: true, passive: true })
		wrapper.addEventListener('pointermove', this.pointerMove, { signal, capture: true })
		wrapper.addEventListener('pointercancel', () => { this.press = undefined }, { signal })
		wrapper.addEventListener('click', this.click, { signal, capture: true })
		this.resize = new win.ResizeObserver(this.schedule)
		this.resize.observe(wrapper)
		if (win.IntersectionObserver) {
			this.intersection = new win.IntersectionObserver(entries => {
				for (const entry of entries) {
					const node = this.byElement.get(entry.target)
					if (!node || this.watched.get(node.id) !== entry.target) continue
					if (entry.isIntersecting) this.visible.add(node.id)
					else this.visible.delete(node.id)
				}
				this.schedule()
			}, { root: wrapper })
		}
		this.mutations = new win.MutationObserver(records => {
			let structural = false
			let selection = false
			for (const record of records) {
				const target = record.target as Element
				if (this.layer.contains(target)) continue
				if (record.type === 'childList') {
					if (target === wrapper || target.closest('.canvas-card-menu')) this.attachTool()
					if (target === canvas.canvasEl || target.matches('.canvas')) structural = true
					if (target.matches('.canvas-node')) {
						const node = this.byElement.get(target)
						if (node) this.kinds.delete(node)
						this.schedule()
					}
				} else if (target.matches('.canvas-node, .canvas, .canvas-wrapper')) {
					if (record.attributeName === 'class' && target.matches('.canvas-node')) {
						selection = true
						const node = this.byElement.get(target)
						if (node) this.kinds.delete(node)
					}
					this.schedule()
				}
			}
			if (structural) this.list?.syncTargets()
			if (structural || selection) this.track()
		})
		this.mutations.observe(wrapper, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] })
		this.unsubscribe = store.subscribe(changed => {
			if (changed === path) this.refresh()
		})
		this.refresh()
	}

	matches(canvas?: Canvas, wrapper?: HTMLElement | null, path?: string) {
		return this.canvas === canvas && this.wrapper === wrapper && this.path === path
	}

	private attachTool() {
		const hand = this.wrapper.querySelector<HTMLElement>('.canvas-card-menu [data-bragi-tool="hand"]')
		if (!hand) return
		if (hand.nextElementSibling !== this.tool) hand.after(this.tool)
		const active = this.list ? 'comment' : getActiveInteractionTool(this.canvas)
		for (const btn of hand.parentElement!.querySelectorAll<HTMLElement>('[data-bragi-tool]')) {
			const selected = btn.dataset.bragiTool === active
			btn.classList.toggle('is-active', selected)
			btn.setAttribute('aria-pressed', String(selected))
		}
	}

	private mode(on: boolean) {
		if (on) {
			if (this.list) return
			this.close()
			setCanvasInteractionTool(this.canvas, 'cursor')
			this.wrapper.dataset.bragiCommentActive = 'true'
			// At 20 px, the bubble tip (3, 29) in the 32-unit viewBox rounds to (2, 18).
			this.wrapper.style.setProperty('--bragi-comment-cursor', `url(${JSON.stringify(commentCursor)}) 2 18, crosshair`)
			this.list = createList(this.layer, t => this.show(t.anchor, t, true))
			this.resize.observe(this.list.list)
			this.list.refresh(this.board, this.canvas)
		} else {
			delete this.wrapper.dataset.bragiCommentActive
			this.wrapper.style.removeProperty('--bragi-comment-cursor')
			if (this.list) this.resize.unobserve(this.list.list)
			this.list?.remove()
			this.list = undefined
		}
		this.press = undefined
		this.attachTool()
		this.schedule()
	}

	private keydown = (event: KeyboardEvent) => {
		if (event.defaultPrevented || composing(event) || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
		const target = event.target as Element
		const doc = this.wrapper.ownerDocument
		if (target !== doc.body && !this.wrapper.contains(target)) return
		if (this.wrapper.querySelector('.bragi-chrome-menu')) return
		// The document capture listener must not consume Escape before the
		// focused resize handle or seek slider can cancel its gesture.
		if (this.wrapper.dataset.bragiMediaGesture || this.wrapper.classList.contains('is-dragging') ||
			this.canvas.canvasEl?.classList.contains('is-connecting')) return
		if (target.closest(editing) || doc.activeElement?.closest(editing) ||
			this.wrapper.matches('.bragi-inline-tool-mode, .bragi-annotation-mode') ||
			[...this.canvas.selection].some(n => n.isEditing)) return
		if (event.key === 'Escape' && this.peek) this.hidePreview()
		else if (event.key === 'Escape' && this.open) this.open.conversation.escape()
		else if (event.key === 'Escape' && this.list) this.mode(false)
		else if (event.key.toLowerCase() === 'c' && !event.shiftKey) this.mode(true)
		else return
		event.preventDefault()
		event.stopPropagation()
	}

	private nodeAt(el: Element) {
		const nodeEl = el.closest('.canvas-node')
		if (!nodeEl || nodeEl.closest('.canvas-wrapper') !== this.wrapper) return
		const known = this.byElement.get(nodeEl)
		if (known?.nodeEl === nodeEl && this.canvas.nodes.get(known.id) === known) return known
		for (const node of this.canvas.nodes.values()) {
			if (node.nodeEl) this.byElement.set(node.nodeEl, node)
		}
		const node = this.byElement.get(nodeEl)
		return node && this.canvas.nodes.get(node.id) === node && node.nodeEl === nodeEl ? node : undefined
	}

	private get thread() {
		return this.open?.threadId ? this.threads.get(this.open.threadId) : undefined
	}

	private background(el: Element) {
		return el === this.wrapper || el === this.canvas.canvasEl ||
			(el.closest('.canvas-wrapper') === this.wrapper && el.matches('.canvas-background, .canvas-background *, svg.canvas-edges'))
	}

	private pointerDown = (event: PointerEvent) => {
		this.stopGlide()
		this.press = undefined
		const el = event.target as Element
		if (ownsMediaGesture(this.wrapper, el)) return
		if (el.closest('.canvas-card-menu-button') && !this.tool.contains(el)) {
			if (this.list) this.mode(false)
			this.close()
			return
		}
		if (!this.list && !this.open) return
		const blank = this.background(el)
		if (event.button !== 0 || event.isPrimary === false || event.defaultPrevented || (!blank && isControl(el, event.clientY)) ||
			this.wrapper.matches('.bragi-inline-tool-mode, .bragi-annotation-mode') || getActiveInteractionTool(this.canvas) === 'hand') return
		const node = this.nodeAt(el)
		if (node?.isEditing || (!node && !(blank && this.list))) {
			if (this.open && !node) this.close()
			return
		}
		if (!this.list && !(this.open?.conversation.choosing && this.thread?.options.some(o => o.nodeId === node?.id))) return
		this.press = { id: node?.id, x: event.clientX, y: event.clientY, pointer: event.pointerId, dragged: false }
		event.preventDefault()
		event.stopPropagation()
	}

	private pointerMove = (event: PointerEvent) => {
		const p = this.press
		if (p && p.pointer === event.pointerId && Math.hypot(event.clientX - p.x, event.clientY - p.y) > 4) p.dragged = true
	}

	private click = (event: MouseEvent) => {
		const el = event.target as Element
		const p = this.press
		this.press = undefined
		if (ownsMediaGesture(this.wrapper, el)) return
		if (el.closest('[data-bragi-tool="cursor"], [data-bragi-tool="hand"]')) {
			this.mode(false)
			this.close()
		}
		if (!p || (!this.background(el) && isControl(el, event.clientY))) return
		event.stopPropagation()
		event.preventDefault()
		const node = this.nodeAt(el)
		if (p.dragged || node?.id !== p.id || Math.hypot(event.clientX - p.x, event.clientY - p.y) > 4) return
		if (!node) {
			if (!this.list || !this.background(el)) return
			const camera = readViewport(this.canvas)
			if (!camera) return
			const view = this.wrapper.getBoundingClientRect()
			this.show(canvasPoint({ x: p.x - view.left, y: p.y - view.top }, view, camera))
			return
		}
		const option = this.open?.conversation.choosing && this.thread?.options.find(o => o.nodeId === p.id)
		if (option) {
			this.choose(option.id)
		} else if (this.list) {
			const r = node.nodeEl.getBoundingClientRect()
			if (r.width && r.height) this.show({
				nodeId: node.id, u: clamp((p.x - r.left) / r.width, 0, 1), v: clamp((p.y - r.top) / r.height, 0, 1),
			})
		}
	}

	private clearance(view: DOMRect) {
		return this.list?.list.offsetTop || topClearance(view.width,
			view.width < 670 && !!this.wrapper.querySelector('.bragi-following:not(:empty)'))
	}

	private available(view: DOMRect, navigating = false) {
		const list = this.list?.list
		if (!list || list.classList.contains('is-collapsed')) return view
		const width = view.width - list.getBoundingClientRect().width - 24
		if (width < 400) {
			if (navigating) this.list?.collapse(true)
			return view
		}
		return { x: 0, y: 0, width, height: view.height }
	}

	private stopGlide = () => {
		if (this.glide === undefined) return
		this.wrapper.ownerDocument.defaultView!.cancelAnimationFrame(this.glide)
		this.glide = undefined
	}

	private reveal(anchor: Anchor) {
		this.stopGlide()
		const view = this.wrapper.getBoundingClientRect()
		const { width, height } = this.available(view, true)
		const viewport = readViewport(this.canvas)
		let world: Point
		let point: Point | undefined
		if ('nodeId' in anchor) {
			const node = this.canvas.nodes.get(anchor.nodeId)
			if (!node) return
			world = { x: node.x + anchor.u * node.width, y: node.y + anchor.v * node.height }
			const r = this.rect(node.id, view)
			if (r) point = { x: r.x + r.width * anchor.u, y: r.y + r.height * anchor.v }
		} else {
			world = anchor
			if (viewport) point = screenPoint(anchor, view, viewport)
		}
		if (point) {
			const { x: px, y: py } = point
			// A large frame can intersect the viewport while its pin is off screen.
			if (px >= 30 && px <= width - 30 && py >= this.clearance(view) + 20 && py <= height - 90 &&
				Math.max(px, width - px) >= 372) return
		}
		if (!viewport || !this.canvas.markViewportChanged) {
			this.canvas.panTo?.(world.x, world.y)
			return
		}
		const win = this.wrapper.ownerDocument.defaultView!
		const targetX = Math.max(30, (width - 336) / 2)
		const center = world.x + (view.width / 2 - targetX) / viewport.scale
		if (win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
			animateViewportTo(this.canvas, center, world.y, viewport.zoom)
			return
		}
		let start: number | undefined
		const tick = (now: number) => {
			start ??= now
			const t = Math.min(1, (now - start) / 240)
			const progress = t * t * (3 - 2 * t)
			animateViewportTo(this.canvas, viewport.x + (center - viewport.x) * progress,
				viewport.y + (world.y - viewport.y) * progress, viewport.zoom)
			this.schedule()
			this.glide = t < 1 ? win.requestAnimationFrame(tick) : undefined
		}
		this.glide = win.requestAnimationFrame(tick)
	}

	private show(anchor: Anchor, thread?: Thread, navigate = false) {
		this.hidePreview()
		if (thread && this.open?.threadId === thread.threadId) {
			if (navigate) this.reveal(anchor)
			return
		}
		const previous = this.open?.conversation.panel
		const oldRect = navigate && previous && !previous.hidden ? previous.getBoundingClientRect() : null
		this.close()
		if (navigate) this.reveal(anchor)
		this.list?.setActive(thread?.threadId)
		const conversation = new Conversation(this.layer, this.canvas, this.board, thread, {
			close: () => this.close(), layout: this.schedule,
			choose: id => this.choose(id),
			send: text => {
				const t = this.thread
				if (t) this.submit({ kind: 'reply', threadId: t.threadId, expectedRevision: t.revision, text })
				else if (!thread) this.submit({ kind: 'create', anchor, text })
			},
			remove: () => {
				const t = this.thread
				if (t) this.submit({ kind: 'delete', threadId: t.threadId, expectedRevision: t.revision })
			},
		})
		this.open = {
			anchor, threadId: thread?.threadId, conversation,
			slideFrom: oldRect ? { x: oldRect.left, y: oldRect.top } : undefined,
		}
		this.resize.observe(conversation.panel)
		this.track()
		this.layout()
	}

	private choose(optionId: string) {
		const t = this.thread
		if (!t || !this.open?.conversation.choosing) return
		if (t.selectedOptionId === optionId) {
			this.open.conversation.escape()
			return
		}
		this.submit({ kind: 'choose', threadId: t.threadId, expectedRevision: t.revision, optionId })
	}

	private submit(action: ReviewWrite) {
		const open = this.open
		if (!open || open.writing) return
		open.writing = true
		open.conversation.setBusy(true)
		void this.store.local(this.target, action).then(result => {
			if (this.open !== open || this.events.signal.aborted) return
			if (action.kind === 'create' && result.kind === 'thread') {
				this.show(result.anchor, this.threads.get(result.threadId))
				this.open?.conversation.sent()
			} else if (action.kind === 'reply') open.conversation.sent()
		}).catch(failed).finally(() => {
			open.writing = false
			open.conversation.setBusy(false)
		})
	}

	private close() {
		this.stopGlide()
		if (!this.open) return
		if (this.open.threadId) {
			const pin = this.markers.get(this.open.threadId)
			if (pin) {
				pin.setAttribute('aria-expanded', 'false')
				this.markerState.delete(pin)
			}
		}
		this.resize.unobserve(this.open.conversation.panel)
		this.open.conversation.panel.remove()
		this.open = undefined
		this.list?.setActive()
		this.outline.hidden = true
		this.track()
	}

	private hidePreview() {
		this.peek?.el.remove()
		this.peek = undefined
	}

	private previewMarker(id: string) {
		if (this.peek?.id === id) return
		this.hidePreview()
		if (this.open?.threadId === id || !this.markers.has(id)) return
		const thread = this.threads.get(id)
		if (!thread) return
		this.peek = { id, el: preview(this.layer, thread) }
		this.layout()
	}

	private refresh() {
		const before = this.board
		this.board = this.store.board(this.path)
		if (!this.indexed || before.captions !== this.board.captions) {
			this.labels = new Map(this.board.captions.filter(c => c.text).map(c => [c.nodeId, c.text]))
		}
		const threadsChanged = this.indexed !== this.board.threads
		if (threadsChanged) {
			this.indexed = this.board.threads
			this.anchored.clear()
			this.threads.clear()
			this.freePins = []
			for (const t of this.board.threads) {
				this.threads.set(t.threadId, t)
				if (!('nodeId' in t.anchor)) {
					this.freePins.push({ point: t.anchor, thread: t })
					continue
				}
				const list = this.anchored.get(t.anchor.nodeId) ?? []
				list.push(t)
				this.anchored.set(t.anchor.nodeId, list)
			}
			this.freePins.sort((a, b) => a.point.x - b.point.x)
		}
		if (this.open?.threadId && !this.thread) this.close()
		this.open?.conversation.refresh(this.board, this.thread)
		this.list?.refresh(this.board, this.canvas)
		this.track()
		if (this.peek && threadsChanged) {
			const id = this.peek.id
			this.hidePreview()
			this.previewMarker(id)
		}
	}

	private track() {
		const ids = new Set([...this.anchored.keys(), ...this.labels.keys()])
		if (this.open && 'nodeId' in this.open.anchor) ids.add(this.open.anchor.nodeId)
		if (this.editor) ids.add(this.editor.nodeId)
		for (const node of this.canvas.selection) ids.add(node.id)
		for (const [id, el] of this.watched) {
			if (ids.has(id) && this.canvas.nodes.get(id)?.nodeEl === el) {
				ids.delete(id)
				continue
			}
			this.intersection?.unobserve(el)
			this.visible.delete(id)
			this.watched.delete(id)
		}
		for (const id of ids) {
			const node = this.canvas.nodes.get(id)
			const el = node?.nodeEl
			if (!node || !el || this.watched.has(id)) continue
			this.watched.set(id, el)
			this.byElement.set(el, node)
			if (this.intersection) this.intersection.observe(el)
			else this.visible.add(id)
		}
		this.schedule()
	}

	private schedule = () => {
		if (this.frame !== undefined || this.events.signal.aborted) return
		if (!this.open && !this.editor && !this.visible.size && !this.freePins.length && !this.markers.size && !this.captions.size) return
		this.frame = this.wrapper.ownerDocument.defaultView!.requestAnimationFrame(() => {
			this.frame = undefined
			this.layout()
		})
	}

	private rect(id: string, view: DOMRect): Rect | undefined {
		const el = this.canvas.nodes.get(id)?.nodeEl
		if (!el?.isConnected) return
		const r = el.getBoundingClientRect()
		if (!r.width || !r.height || r.bottom <= view.top || r.top >= view.bottom || r.left >= view.right || r.right <= view.left) return
		return { x: r.left - view.left, y: r.top - view.top, width: r.width, height: r.height }
	}

	/** Sample one mounted node to account for the host's pan, zoom and pane
	 * offsets. Non-uniform transforms fall back to measured rectangles. */
	private visibleRects(view: DOMRect, camera: ReturnType<typeof readViewport>) {
		const rects = new Map<string, Rect>()
		let transform: typeof this.origin
		for (const id of this.visible) {
			const node = this.canvas.nodes.get(id)
			if (!node?.nodeEl?.isConnected) continue
			if (!transform) {
				const r = this.rect(id, view)
				if (!r) continue
				rects.set(id, r)
				const scale = camera?.scale ?? r.width / node.width
				if (Number.isFinite(scale) && scale > 0 &&
					Math.abs(node.width * scale - r.width) < 0.5 && Math.abs(node.height * scale - r.height) < 0.5) {
					transform = { x: r.x - node.x * scale, y: r.y - node.y * scale, scale }
				}
				continue
			}
			const { scale } = transform
			const x = transform.x + node.x * scale, y = transform.y + node.y * scale
			const width = node.width * scale, height = node.height * scale
			if (x < view.width && y < view.height && x + width > 0 && y + height > 0) rects.set(id, { x, y, width, height })
		}
		// The shared translation handles a pure pan without rewriting each
		// marker. Rebase after zoom or a long trip across the board.
		if (!transform && camera) transform = { ...screenPoint({ x: 0, y: 0 }, view, camera), scale: camera.scale }
		if (!transform || !this.origin || this.origin.scale !== transform.scale ||
			Math.abs(transform.x - this.origin.x) > 4096 || Math.abs(transform.y - this.origin.y) > 4096) this.origin = transform
		this.offset.x = transform && this.origin ? transform.x - this.origin.x : 0
		this.offset.y = transform && this.origin ? transform.y - this.origin.y : 0
		place(this.scene, this.offset.x, this.offset.y)
		return rects
	}

	private layout() {
		const view = this.wrapper.getBoundingClientRect()
		const camera = readViewport(this.canvas)
		const rects = this.visibleRects(view, camera)
		this.layoutCaptions(rects, view)
		const shown = new Set<string>()
		const project = (anchor: Anchor) => {
			if (!('nodeId' in anchor)) return camera && screenPoint(anchor, view, camera)
			const r = rects.get(anchor.nodeId) ?? this.rect(anchor.nodeId, view)
			if (!r) return
			return { x: r.x + r.width * anchor.u, y: r.y + r.height * anchor.v }
		}
		const render = (anchor: Anchor, t?: Thread) => {
			const point = project(anchor)
			if (!point) return
			const { x, y } = point
			if (x < 0 || y < 0 || x > view.width || y > view.height) return
			const id = t?.threadId ?? 'draft'
			shown.add(id)
			let el = this.markers.get(id)
			if (!el) {
				el = marker(this.scene, t?.messages[0] ?? owner, () => {
					if (this.open && (this.open.threadId ?? 'draft') === id) {
						this.close()
						return
					}
					const live = this.threads.get(id)
					if (live) this.show(live.anchor, live)
				})
				if (t) {
					const leave = () => { if (this.peek?.id === id) this.hidePreview() }
					el.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') this.previewMarker(id) })
					el.addEventListener('pointerleave', leave)
					el.addEventListener('focus', () => { if (el?.matches(':focus-visible')) this.previewMarker(id) })
					el.addEventListener('blur', leave)
				}
				this.markers.set(id, el)
			}
			const expanded = !!this.open && (this.open.threadId ?? 'draft') === id
			const quiet = !!t?.selectedOptionId && !expanded
			const state = this.markerState.get(el)
			if (state?.expanded !== expanded || state.quiet !== quiet) {
				el.setAttribute('aria-expanded', String(expanded))
				el.classList.toggle('is-quiet', quiet)
				this.markerState.set(el, { expanded, quiet })
				// The active pin must stay above the panel, outside the pan layer.
				const parent = expanded ? this.layer : this.scene
				if (el.parentElement !== parent) parent.appendChild(el)
			}
			place(el, clamp(x - 18, 0, view.width - 36) - (expanded ? 0 : this.offset.x),
				clamp(y - 18, 0, view.height - 36) - (expanded ? 0 : this.offset.y))
			if (this.peek?.id === id) {
				const tip = this.peek.el
				const pos = threadPosition(view, tip.getBoundingClientRect(), { x, y }, [], this.clearance(view))
				place(tip, pos.x, pos.y)
			}
		}
		for (const id of rects.keys()) for (const t of this.anchored.get(id) ?? []) render(t.anchor, t)
		if (camera && this.freePins.length) {
			const halfWidth = view.width / (2 * camera.scale), halfHeight = view.height / (2 * camera.scale)
			let low = 0, high = this.freePins.length
			while (low < high) {
				const mid = (low + high) >>> 1
				if (this.freePins[mid].point.x < camera.x - halfWidth) low = mid + 1
				else high = mid
			}
			for (let i = low; i < this.freePins.length; i++) {
				const { point, thread } = this.freePins[i]
				if (point.x > camera.x + halfWidth) break
				if (Math.abs(point.y - camera.y) <= halfHeight) render(point, thread)
			}
		}
		if (this.open && !this.open.threadId) render(this.open.anchor)
		for (const [id, el] of this.markers) if (!shown.has(id)) {
			if (this.peek?.id === id) this.hidePreview()
			el.remove()
			this.markers.delete(id)
		}
		if (!this.open) {
			if (!this.outline.hidden) this.outline.hidden = true
			return
		}
		const { anchor, conversation } = this.open
		if (missingAnchor(this.canvas, anchor)) {
			this.outline.hidden = true
			// Preserve access to history and deletion if a node really was removed.
			// Never guess a replacement node or attach an orphan to the list.
			conversation.panel.hidden = false
			conversation.updateGrid()
			const size = conversation.panel.getBoundingClientRect()
			place(conversation.panel, Math.max(6, (this.available(view).width - size.width) / 2),
				Math.max(6, (view.height - size.height) / 2))
			return
		}
		const point = project(anchor)
		// Never substitute the list's position for an off-screen anchor while
		// the viewport animates or Obsidian mounts a virtualized node.
		if (!point || point.x < 0 || point.y < 0 || point.x > view.width || point.y > view.height) {
			this.outline.hidden = true
			conversation.panel.hidden = true
			return
		}
		conversation.panel.hidden = false
		conversation.updateGrid()
		const avoid: Rect[] = []
		const thread = this.thread
		let outline = false
		for (const o of thread?.options ?? []) {
			const r = rects.get(o.nodeId) ?? this.rect(o.nodeId, view)
			if (!r) continue
			avoid.push(r)
			if (o.id === thread?.selectedOptionId) {
				outline = true
				const kind = thread.messages[0]?.agentKind ?? 'other'
				if (this.outline.dataset.agent !== kind) this.outline.dataset.agent = kind
				if (this.outline.style.width !== `${r.width}px`) this.outline.style.width = `${r.width}px`
				if (this.outline.style.height !== `${r.height}px`) this.outline.style.height = `${r.height}px`
				place(this.outline, r.x, r.y)
			}
		}
		if (this.outline.hidden === outline) this.outline.hidden = !outline
		const pos = threadPosition(this.available(view), conversation.panel.getBoundingClientRect(), point, avoid, this.clearance(view))
		place(conversation.panel, pos.x, pos.y)
		const from = this.open.slideFrom
		if (from) {
			this.open.slideFrom = undefined
			if (!this.wrapper.ownerDocument.defaultView!.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
				const offset = `${from.x - view.left - pos.x}px ${from.y - view.top - pos.y}px`
				conversation.panel.animate?.([{ translate: offset }, { translate: '0px 0px' }],
					{ duration: 210, easing: 'cubic-bezier(.2,.75,.25,1)' })
			}
		}
	}

	private layoutCaptions(rects: Map<string, Rect>, view: DOMRect) {
		const shown = new Set<string>()
		for (const [id, r] of rects) {
			const node = this.canvas.nodes.get(id)
			if (!node || r.width < 42 || r.height < 34) continue
			const text = this.labels.get(id)
			if (!text && !this.canvas.selection.has(node) && this.editor?.nodeId !== id) continue
			let cached = this.kinds.get(node)
			if (!cached || cached.path !== node.file?.path) {
				cached = { path: node.file?.path, kind: mediaKind(node) }
				this.kinds.set(node, cached)
			}
			const { kind } = cached
			if (!kind) continue
			const audio = kind === 'audio', editing = this.editor?.nodeId === id
			const compact = audio && node.height < 120
			// Reserve the top right of an audio card for playback options.
			const scale = r.width / node.width
			const width = Math.min(160, audio ? (node.width - 44) * Math.max(1, scale) - 12 : r.width - 20)
			if (!editing && (width < 22 || (audio && node.height < 80))) continue
			shown.add(id)
			let el = this.captions.get(id)
			if (!el) {
				el = button(node.nodeEl, 'caption', 'Edit caption', () => this.editCaption(id))
				isolateCaption(el)
				this.captions.set(id, el)
			} else if (el.parentElement !== node.nodeEl) {
				// A virtualized file node may be remounted with the same ID.
				node.nodeEl.appendChild(el)
			}
			const state = this.captionState.get(el)
			if (!state || state.text !== text || state.audio !== audio || state.compact !== compact || state.editing !== editing || state.width !== width) {
				if (!state || state.text !== text) {
					el.classList.toggle('is-empty', !text)
					el.title = text || 'Add caption'
					el.textContent = text || 'Add caption…'
				}
				if (state?.audio !== audio) el.classList.toggle('is-audio', audio)
				if (state?.compact !== compact) el.classList.toggle('is-compact-audio', compact)
				if (state?.editing !== editing) el.hidden = editing
				if (state?.width !== width) el.style.maxWidth = `${width}px`
				this.captionState.set(el, { text, audio, compact, editing, width })
			}
			if (this.editor?.nodeId === id) {
				const input = this.editor.input
				if (input.parentElement !== node.nodeEl) {
					input.blur()
					continue
				}
				input.classList.toggle('is-audio', audio)
				input.classList.toggle('is-compact-audio', compact)
				const displayScale = audio ? Math.min(1, scale) : 1
				const x = r.x + (audio ? 12 * displayScale : 10)
				const limit = Math.min(376, Math.max(48, (view.width - x - 6) / displayScale))
				if (input.style.maxWidth !== limit + 'px') input.style.maxWidth = limit + 'px'
			}
		}
		for (const [id, el] of this.captions) if (!shown.has(id)) {
			el.remove()
			this.captions.delete(id)
		}
		if (this.editor && !shown.has(this.editor.nodeId)) this.editor.input.blur()
	}

	private editCaption(nodeId: string) {
		this.editor?.input.blur()
		const current = this.board.captions.find(c => c.nodeId === nodeId)
		const host = this.canvas.nodes.get(nodeId)?.nodeEl
		if (!host?.isConnected) return
		const input = element(host, 'input', 'caption-input')
		isolateCaption(input)
		this.editor = { nodeId, input }
		input.type = 'text'
		input.setAttribute('aria-label', 'Caption')
		input.maxLength = 512
		input.value = current?.text ?? ''
		let cancel = false
		let inComposition = false
		input.addEventListener('compositionstart', () => { inComposition = true })
		input.addEventListener('compositionend', () => { inComposition = false })
		input.addEventListener('keydown', event => {
			event.stopPropagation()
			if (inComposition || composing(event) || (event.key !== 'Escape' && event.key !== 'Enter')) return
			event.preventDefault()
			cancel = event.key === 'Escape'
			input.blur()
		})
		input.addEventListener('blur', () => {
			this.editor = undefined
			input.remove()
			this.track()
			const text = input.value.trim()
			if (!cancel && text !== (current?.text ?? '')) {
				void this.store.local(this.target, { kind: 'caption', nodeId, text, expectedRevision: current?.revision ?? 0 }).catch(failed)
			}
		}, { once: true, signal: this.events.signal })
		this.layout()
		input.focus()
		input.select()
	}

	dispose() {
		this.stopGlide()
		this.events.abort()
		this.hidePreview()
		this.unsubscribe()
		this.mutations.disconnect()
		this.intersection?.disconnect()
		this.resize.disconnect()
		if (this.frame !== undefined) this.wrapper.ownerDocument.defaultView?.cancelAnimationFrame(this.frame)
		this.mode(false)
		this.editor?.input.remove()
		for (const caption of this.captions.values()) caption.remove()
		this.captions.clear()
		this.layer.remove()
		this.tool.remove()
	}
}
