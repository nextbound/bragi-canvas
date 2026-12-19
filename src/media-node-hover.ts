import { around } from 'monkey-around'
import type { App } from 'obsidian'
import type { Canvas, CanvasNode, CanvasView } from './types/canvas-internal'
import { getMediaKind, type MediaKind } from './canvas-media-kind'
import { watchMediaZoom } from './canvas-media-zoom'
import { watchFrameCanvas, watchFrameColors } from './canvas-frame'
import { watchMediaResize } from './media-resize'
import { watchMediaPlayers } from './media-player'
import { ImageGenerationTooltip } from './ui/image-generation-tooltip'

const MEDIA_NODE_CLASS = 'bragi-media-node'
const MEDIA_CONTAINER_CLASS = 'bragi-media-container'
const META_LABEL_CLASS = 'bragi-media-meta-label'

type FileNode = CanvasNode & { labelEl?: HTMLElement }
type FileNodePrototype = {
	resize: (size: Pick<CanvasNode, 'width' | 'height'>) => void
	render: (...args: unknown[]) => unknown
	updateNodeLabel: (...args: unknown[]) => unknown
}

function formatExtensionLabel(filePath: string): string {
	const ext = filePath.split('.').pop()
	return ext ? ext.toUpperCase() : ''
}

function formatFileSize(bytes: number | null | undefined): string {
	if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return ''
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) {
		const kb = bytes / 1024
		return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`
	}
	const mb = bytes / (1024 * 1024)
	return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

export function findMediaElement(node: CanvasNode, kind: MediaKind): HTMLImageElement | HTMLVideoElement | null {
	const root = node.contentEl || node.containerEl || node.nodeEl
	if (!root) return null
	if (kind === 'image') return root.querySelector('img')
	if (kind === 'video') return root.querySelector('video')
	return null
}

// Only the host owns the source and its lifetime. An unmounted or unready embed
// can show file size immediately and supply dimensions on its native load event.
function mediaLabel(app: App, node: CanvasNode): string {
	const data = node.getData()
	if (data.type !== 'file') return ''
	const kind = getMediaKind(data.file)
	if (!kind) return ''
	const stat = node.file?.path === data.file ? node.file.stat : undefined
	const size = formatFileSize(stat?.size ?? app.vault.getFileByPath(data.file)?.stat?.size)
	const media = findMediaElement(node, kind)
	if (!media?.isConnected || !node.nodeEl.contains(media)) return size

	const width = 'naturalWidth' in media ? media.naturalWidth : media.videoWidth
	const height = 'naturalHeight' in media ? media.naturalHeight : media.videoHeight
	if (!width || !height) return size
	return [`${width}×${height}`, size].filter(Boolean).join(' · ')
}

function watchHover(app: App, canvas: Canvas, wrapper: HTMLElement, nodes: WeakMap<Element, CanvasNode>): () => void {
	let hovered: HTMLElement | null = null
	let focused: HTMLElement | null = null

	function remove(el: HTMLElement | null) {
		el?.querySelector(`:scope > .${META_LABEL_CLASS}`)?.remove()
	}

	function update(el: HTMLElement) {
		const node = nodes.get(el)
		if (!node || node.nodeEl !== el || canvas.nodes.get(node.id) !== node || !el.isConnected) return
		const text = mediaLabel(app, node)
		if (!text) return remove(el)
		const label = el.querySelector<HTMLElement>(`:scope > .${META_LABEL_CLASS}`) ??
			el.createDiv({ cls: `canvas-node-label ${META_LABEL_CLASS} mod-hover-label` })
		if (label.textContent !== text) label.setText(text)
	}

	function interaction(event: PointerEvent | FocusEvent) {
		const el = (event.target as Element | null)?.closest?.<HTMLElement>('.canvas-node')
		if (!el || !nodes.has(el) || el.classList.contains('bragi-text-node') || el.closest('.canvas-wrapper') !== wrapper) return
		const other = event.relatedTarget as Node | null
		if (other?.nodeType && el.contains(other)) return
		const pointer = event.type.startsWith('pointer')
		const previous = pointer ? hovered : focused
		const next = event.type === 'pointerover' || event.type === 'focusin' ? el : null
		if (pointer) hovered = next
		else focused = next
		if (previous !== hovered && previous !== focused) remove(previous)
		if (next) update(next)
	}

	function ready(event: Event) {
		if (!hovered && !focused) return
		const target = event.target as Element
		if (hovered?.contains(target)) update(hovered)
		if (focused !== hovered && focused?.contains(target)) update(focused)
	}

	const interactions = ['pointerover', 'pointerout', 'focusin', 'focusout'] as const
	const readiness = ['load', 'loadedmetadata', 'emptied', 'error'] as const
	for (const type of interactions) wrapper.addEventListener(type, interaction, true)
	for (const type of readiness) wrapper.addEventListener(type, ready, true)
	return () => {
		for (const type of interactions) wrapper.removeEventListener(type, interaction, true)
		for (const type of readiness) wrapper.removeEventListener(type, ready, true)
		remove(hovered)
		remove(focused)
	}
}

interface MediaBinding {
	wrapper: HTMLElement
	layer?: HTMLElement
	info: ImageGenerationTooltip
	dispose: () => void
}

/** Each live Canvas gets its own delegated listeners. File prototypes are shared. */
export class CanvasMedia {
	private readonly bindings = new Map<Canvas, MediaBinding>()
	private readonly patches = new Map<FileNodePrototype, () => void>()
	private readonly nodes = new WeakMap<Element, CanvasNode>()
	private readonly originalLabels = new WeakMap<HTMLElement, { native: string; extension: string }>()

	sync(app: App): void {
		const live = new Set<Canvas>()
		for (const leaf of app.workspace.getLeavesOfType('canvas')) {
			if (leaf.isDeferred) continue
			const canvas = (leaf.view as CanvasView).canvas
			if (!canvas?.wrapperEl) continue
			live.add(canvas)
			const current = this.bindings.get(canvas)
			if (current?.wrapper === canvas.wrapperEl && current.layer === canvas.canvasEl) continue
			current?.dispose()
			this.bindings.set(canvas, this.bind(app, canvas, canvas.wrapperEl))
		}
		for (const [canvas, binding] of this.bindings) {
			if (live.has(canvas)) continue
			binding.dispose()
			this.bindings.delete(canvas)
		}
	}

	stop(): void {
		for (const unpatch of this.patches.values()) unpatch()
		this.patches.clear()
		for (const binding of this.bindings.values()) binding.dispose()
		this.bindings.clear()
	}

	private bind(app: App, canvas: Canvas, wrapper: HTMLElement): MediaBinding {
		const layer = canvas.canvasEl
		// A hot reload from a separate settings window can leave legacy labels behind.
		wrapper.querySelectorAll(`.${META_LABEL_CLASS}[data-meta-key]`).forEach(el => el.remove())
		const info = new ImageGenerationTooltip(wrapper)
		const stopHover = watchHover(app, canvas, wrapper, this.nodes)
		const stopZoom = layer && watchMediaZoom(canvas, layer)
		const frameColors = watchFrameColors(wrapper)
		const register = (node: CanvasNode) => {
			const data = node.getData()
			if (data.type === 'group') return frameColors.register(node)
			if (data.type === 'text') {
				if (node.nodeEl) {
					node.nodeEl.classList.add('bragi-text-node')
					this.nodes.set(node.nodeEl, node)
				}
				return
			}
			if (data.type !== 'file') return
			this.patchFileNode(node)
			this.decorate(node, info, data)
		}

		// A new board may have no file nodes until the first drop or MCP import.
		const unpatch = typeof canvas.addNode === 'function' && around(canvas, {
			addNode: next => function (this: Canvas, ...args: Parameters<Canvas['addNode']>) {
				const result = next.apply(this, args)
				register(args[0])
				return result
			},
		})
		for (const node of canvas.nodes.values()) register(node)
		const stopFrame = watchFrameCanvas(canvas, wrapper)
		const stopResize = watchMediaResize(canvas, wrapper, this.nodes)
		const stopPlayers = watchMediaPlayers(app, canvas, wrapper, this.nodes)
		return {
			wrapper, layer, info,
			dispose: () => {
				if (unpatch) unpatch()
				stopPlayers()
				stopResize()
				stopFrame()
				frameColors.dispose()
				stopHover()
				stopZoom?.()
				info.close()
				for (const node of canvas.nodes.values()) {
					if (node.nodeEl?.classList.contains('bragi-text-node')) {
						node.nodeEl.classList.remove('bragi-text-node')
						this.nodes.delete(node.nodeEl)
					} else this.clear(node, info)
				}
			},
		}
	}

	private decorate(node: FileNode, info: ImageGenerationTooltip, data = node.getData()): void {
		if (data.type !== 'file') return this.clear(node, info)
		const kind = getMediaKind(data.file)
		if (!kind) return this.clear(node, info)
		const el = node.nodeEl
		if (!el) return
		this.nodes.set(el, node)
		if (kind === 'image') info.sync(node, data)
		else info.clear(el)
		if (!el.classList.contains(MEDIA_NODE_CLASS)) el.classList.add(MEDIA_NODE_CLASS)
		el.classList.toggle('bragi-audio-node', kind === 'audio')
		el.classList.toggle('bragi-video-node', kind === 'video')
		node.containerEl?.classList.toggle(MEDIA_CONTAINER_CLASS, kind !== 'audio')
		const label = this.nativeLabel(node)
		const ext = formatExtensionLabel(data.file)
		if (label && label.textContent !== ext) {
			this.originalLabels.set(label, { native: label.textContent ?? '', extension: ext })
			label.setText(ext)
		}
	}

	private clear(node: FileNode, info: ImageGenerationTooltip): void {
		const el = node.nodeEl
		if (!el || !this.nodes.delete(el)) return
		info.clear(el)
		el.classList.remove(MEDIA_NODE_CLASS)
		el.classList.remove('bragi-audio-node')
		el.classList.remove('bragi-video-node')
		node.containerEl?.classList.remove(MEDIA_CONTAINER_CLASS)
		el.querySelector(`:scope > .${META_LABEL_CLASS}`)?.remove()
		const label = this.nativeLabel(node)
		if (label) {
			const saved = this.originalLabels.get(label)
			if (saved && label.textContent === saved.extension) label.setText(saved.native)
			this.originalLabels.delete(label)
		}
	}

	private nativeLabel(node: FileNode): HTMLElement | null {
		return node.labelEl ?? node.nodeEl.querySelector<HTMLElement>(`:scope > .canvas-node-label:not(.${META_LABEL_CLASS})`)
	}

	private patchFileNode(sample: CanvasNode): void {
		const proto = Object.getPrototypeOf(sample) as FileNodePrototype | null
		if (!proto?.render || !proto.updateNodeLabel || this.patches.has(proto)) return
		const decorate = (node: CanvasNode) => {
			const binding = this.bindings.get(node.canvas)
			if (binding) this.decorate(node, binding.info)
		}
		const afterRender = (next: (...args: unknown[]) => unknown) => function (this: CanvasNode, ...args: unknown[]) {
			const result = next.apply(this, args)
			decorate(this)
			return result
		}
		// Obsidian fits audio embeds to the native controls on load and again
		// on insertion (42px when hidden). Bragi supplies its own controls.
		// Leave explicit sizing, including moveAndResize gestures, untouched.
		const bindings = this.bindings
		const keepAudioHeight = (next: FileNodePrototype['resize']) => function (this: CanvasNode, size: Pick<CanvasNode, 'width' | 'height'>) {
			const audio = this.contentEl?.firstElementChild
			if (audio?.tagName === 'AUDIO' && bindings.has(this.canvas) && this.nodeEl.classList.contains('bragi-audio-node')
				&& this.height > 0 && size.width === this.width && size.height === (audio.clientHeight || 42)) return
			return next.call(this, size)
		}
		this.patches.set(proto, around(proto, {
			render: afterRender, updateNodeLabel: afterRender,
			...(typeof proto.resize === 'function' ? { resize: keepAudioHeight } : {}),
		}))
	}
}
