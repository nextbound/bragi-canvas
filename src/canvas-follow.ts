import { setIcon } from 'obsidian'
import { animateViewportTo, readViewport, scaleToZoom } from './canvas-inline-tool'
import type { AgentFocus, Participant } from './mcp-presence'
import type { Canvas, CanvasEdge, CanvasNode } from './types/canvas-internal'

type Bounds = Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>

function bounds(node?: CanvasNode): Bounds | undefined {
	if (!node) return
	const { x, y, width, height } = node
	if ([x, y, width, height].every(Number.isFinite) && width > 0 && height > 0) return { x, y, width, height }
}

export function focusBounds(canvas: Canvas, focus?: AgentFocus): Bounds | undefined {
	if (!focus) return
	if ('nodeId' in focus) return bounds(canvas.nodes.get(focus.nodeId))
	const edges = canvas.edges as CanvasEdge[] | Map<string, CanvasEdge>
	const edge = edges instanceof Map ? edges.get(focus.edgeId) : edges?.find(item => item.id === focus.edgeId)
	if (!edge) return
	const a = bounds(edge.from?.node)
	const b = bounds(edge.to?.node)
	if (!a || !b) return
	const x = Math.min(a.x, b.x)
	const y = Math.min(a.y, b.y)
	return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

export function focusViewport(canvas: Canvas, box: Bounds, width: number, height: number) {
	const current = readViewport(canvas)
	if (!current || width <= 0 || height <= 0) return null
	const scale = Math.min(2, width * 0.8 / box.width, height * 0.64 / box.height)
	return { x: box.x + box.width / 2, y: box.y + box.height / 2, zoom: scaleToZoom(scale, current) }
}

/** No native selection, node focus, or tab activation. Each wrapper owns its own grant. */
export class CanvasFollow {
	private original: ReturnType<typeof readViewport> = null
	private target?: Participant
	private hovered?: string
	private people: Participant[] = []
	private readonly layer: HTMLElement
	private readonly markers = new Map<string, HTMLElement>()
	private readonly painted = new WeakMap<HTMLElement, string>()
	private readonly recent = new Map<string, number>()
	private frame = 0
	private lastView?: string

	constructor(
		private canvas: Canvas,
		private wrapper: HTMLElement,
		private active: () => boolean,
		private changed: () => void,
	) {
		this.layer = wrapper.createDiv({ cls: 'bragi-presence-layer', attr: { 'aria-hidden': 'true' } })
	}

	get following() { return this.target }

	update(people: Participant[]): void {
		for (const person of people) {
			if (person.focus && this.people.find(item => item.id === person.id)?.focus !== person.focus) {
				this.recent.set(person.id, performance.now() + 2200)
			}
		}
		this.people = people
		for (const id of this.recent.keys()) if (!people.some(p => p.id === id && p.focus)) this.recent.delete(id)
		if (this.target) {
			const next = people.find(p => p.id === this.target?.id)
			if (next?.focus) this.target = next
			else this.stop(false)
		}
		this.schedule()
	}

	hover(id?: string): void {
		this.hovered = id
		this.schedule()
	}

	toggle(id: string): void {
		if (this.target?.id === id) return this.stop(true)
		const next = this.people.find(p => p.id === id)
		if (!next || !focusBounds(this.canvas, next.focus) || !this.active() || !this.canvas.markViewportChanged) return
		this.original ??= readViewport(this.canvas)
		if (!this.original) return
		this.target = next
		this.lastView = undefined
		this.layer.dataset.agent = next.kind
		this.changed()
		this.schedule()
	}

	stop(restore: boolean): void {
		if (!this.target) return
		const before = this.original
		this.original = null
		this.target = undefined
		this.hovered = undefined
		this.recent.clear()
		delete this.layer.dataset.agent
		this.markers.clear()
		this.layer.empty()
		if (restore && before && this.active()) animateViewportTo(this.canvas, before.x, before.y, before.zoom)
		this.changed()
	}

	dispose(): void {
		if (this.frame) this.wrapper.win.cancelAnimationFrame(this.frame)
		this.layer.remove()
	}

	private schedule(): void {
		if (!this.frame) this.frame = this.wrapper.win.requestAnimationFrame(() => this.paint())
	}

	private paint(): void {
		this.frame = 0
		const { canvas, wrapper } = this
		const width = wrapper.clientWidth
		const height = wrapper.clientHeight
		const viewport = readViewport(canvas)
		if (!this.active() || !viewport || !width || !height) {
			this.stop(false)
			this.layer.empty()
			this.markers.clear()
			return
		}
		const keep = new Set<string>()
		for (const person of this.people) {
			const following = this.target?.id === person.id
			if (!following && person.id !== this.hovered && (this.recent.get(person.id) ?? 0) <= performance.now()) continue
			const box = focusBounds(canvas, person.focus)
			if (!box) {
				if (following) this.stop(false)
				continue
			}
			if (following) {
				const next = focusViewport(canvas, box, width, height)
				const key = `${box.x},${box.y},${box.width},${box.height},${width},${height}`
				if (next && this.lastView !== key) {
					this.lastView = key
					animateViewportTo(canvas, next.x, next.y, next.zoom)
				}
			}
			keep.add(person.id)
			let marker = this.markers.get(person.id)
			if (!marker) {
				marker = this.layer.createDiv({ cls: 'bragi-agent-marker' })
				marker.dataset.agent = person.kind
				const pointer = marker.createDiv({ cls: 'bragi-agent-pointer' })
				setIcon(pointer, 'bragi-card-cursor')
				pointer.createSpan({ text: person.name })
				this.markers.set(person.id, marker)
			}
			const left = width / 2 + (box.x - viewport.x) * viewport.scale
			const top = height / 2 + (box.y - viewport.y) * viewport.scale
			const w = box.width * viewport.scale
			const h = box.height * viewport.scale
			const isNode = !!person.focus && 'nodeId' in person.focus
			const geometry = [isNode, left, top, w, h, width, height].join(',')
			if (this.painted.get(marker) === geometry) continue
			this.painted.set(marker, geometry)
			marker.toggleClass('is-node', isNode)
			marker.setCssProps({
				'--focus-left': `${left}px`, '--focus-top': `${top}px`, '--focus-width': `${w}px`, '--focus-height': `${h}px`,
				'--pointer-x': `${Math.max(4, Math.min(width - 124, left + w / 2)) - left}px`,
				'--pointer-y': `${Math.max(4, Math.min(height - 46, top + h / 2)) - top}px`,
			})
		}
		for (const [id, marker] of this.markers) {
			if (keep.has(id)) continue
			marker.remove()
			this.markers.delete(id)
		}
		if (keep.size) this.schedule()
	}
}
