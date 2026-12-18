import type { App } from 'obsidian'
import type { Canvas, CanvasNode } from './types/canvas-internal'
import { getUpstreamInputs } from './edge-parser'
import { clearIncomingRefAttachments, isGeneratingPlaceholderNode } from './generating-node'
import { cancelRefSorting, enableRefSorting, isRefDragActive } from './ref-drag-guard'
import { findFileNodeByPath, getAssetIdsForFiles, getNodeAssetIdMap } from './asset-ids'
import { moveMedia, type MediaReference } from './media-references'
import { missingPreview, releasePreviews, watchPreview } from './reference-preview'

const STRIP_CLASS = 'bragi-ref-strip'
const NODE_HAS_REFS_CLASS = 'bragi-has-refs'

export function getOrderedImages(canvas: Canvas, node: CanvasNode): string[] {
	return getUpstreamInputs(canvas, node).images
}

function enableReorder(strip: HTMLElement, refs: MediaReference[], canvas: Canvas, node: CanvasNode, app: App): void {
	const slots = Array.from(strip.children) as HTMLElement[]
	const commit = (source: number, position: number) => {
		const order = moveMedia(refs, source, position)
		if (!order) return
		const data = { ...node.getData() }
		delete data.ovidImageOrder
		const paths = (kind: MediaReference['kind']) => order.filter(path => refs.some(ref => ref.kind === kind && ref.path === path))
		node.setData({ ...data, bragiMediaOrder: order, bragiImageOrder: paths('image'), bragiAudioOrder: paths('audio') })
		void canvas.requestSave()
		updateRefThumbnails(canvas, node, app)
	}

	slots.forEach((slot, i) => {
		slot.tabIndex = 0
		slot.setAttribute('aria-label', refs[i].label + ', ' + slot.title + '. Use Alt and arrow keys to reorder.')
		slot.addEventListener('keydown', e => {
			if (!e.altKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
			e.preventDefault()
			e.stopPropagation()
			const target = i + (e.key === 'ArrowLeft' ? -1 : 1)
			if (target < 0 || target >= slots.length) return
			commit(i, target < i ? target : target + 1)
			const newStrip = node.contentEl.querySelector<HTMLElement>('.' + STRIP_CLASS)
			newStrip?.querySelectorAll<HTMLElement>('.bragi-ref-thumb-wrapper')[target]?.focus()
		})
	})
	enableRefSorting(strip, true, commit)
}

export function updateRefThumbnails(canvas: Canvas, node: CanvasNode, app: App): void {
	if (isRefDragActive()) return
	const data = node.getData()
	if (data.type !== 'text' && !(data.type === 'file' && /\.md$/i.test(data.file))) return
	if (isGeneratingPlaceholderNode(node)) {
		clearIncomingRefAttachments(node)
		return
	}
	const content = node.contentEl
	if (!content) return
	const nodeEl = node.nodeEl || node.containerEl
	// Older plugin versions could leave their standalone audio row on open canvases.
	if (nodeEl?.hasClass('bragi-has-audio-refs')) {
		content.querySelector('.bragi-audio-ref-strip')?.remove()
		nodeEl.removeClass('bragi-has-audio-refs')
	}
	const existing = content.querySelector<HTMLElement>('.' + STRIP_CLASS)
	const refs = getUpstreamInputs(canvas, node).mediaRefs ?? []
	if (!refs.length) {
		if (existing) {
			releasePreviews(existing)
			existing.remove()
		}
		nodeEl?.removeClass(NODE_HAS_REFS_CLASS)
		return
	}
	const files = refs.map(ref => app.vault.getFileByPath(ref.path))
	const fingerprint = JSON.stringify(refs.map(({ path }, i) => [path, files[i]?.stat.mtime, files[i]?.stat.size]))
	if (existing?.dataset.fingerprint === fingerprint) return
	const scroll = existing?.scrollLeft ?? 0
	if (existing) {
		releasePreviews(existing)
		existing.remove()
	}
	const strip = createDiv({ cls: STRIP_CLASS })
	strip.dataset.fingerprint = fingerprint
	refs.forEach(({ path, kind, label }, i) => {
		const file = files[i]
		const slot = strip.createDiv({ cls: 'bragi-ref-thumb-wrapper' })
		slot.title = file?.name ?? path.split('/').pop() ?? path
		const preview = slot.createDiv({ cls: 'bragi-ref-preview' })
		if (!file) missingPreview(preview, true)
		else if (kind === 'image') {
			const img = preview.createEl('img', { cls: 'bragi-ref-thumb' })
			img.draggable = false
			img.alt = slot.title
			img.loading = 'lazy'
			img.decoding = 'async'
			img.onerror = () => missingPreview(preview, false)
			img.src = app.vault.getResourcePath(file)
			const source = findFileNodeByPath(canvas, path)
			const ids = source ? Object.entries(getNodeAssetIdMap(source)) : []
			if (ids.length) {
				const dot = preview.createSpan({ cls: 'bragi-asset-dot' })
				dot.title = ids.map(([provider, id]) => provider + ': ' + id).join('\n')
			}
		} else watchPreview(preview, app, file, kind === 'video')
		slot.createSpan({ cls: 'bragi-ref-grip' })
		slot.createSpan({ cls: 'bragi-ref-name', text: label })
	})
	enableReorder(strip, refs, canvas, node, app)
	content.prepend(strip)
	nodeEl?.addClass(NODE_HAS_REFS_CLASS)
	strip.scrollLeft = scroll
}

export function getAssetIds(canvas: Canvas, node: CanvasNode, providerId?: string): Record<string, string> {
	return getAssetIdsForFiles(canvas, getOrderedImages(canvas, node), providerId)
}

export function refreshAllThumbnails(canvas: Canvas, app: App): void {
	if (isRefDragActive() || !canvas.nodes) return
	for (const node of canvas.nodes.values()) {
		if (node.contentEl) updateRefThumbnails(canvas, node, app)
	}
}

export function removeAllThumbnails(): void {
	cancelRefSorting()
	releasePreviews()
	activeDocument.querySelectorAll('.' + STRIP_CLASS).forEach(el => el.remove())
	activeDocument.querySelectorAll('.' + NODE_HAS_REFS_CLASS).forEach(el => el.removeClass(NODE_HAS_REFS_CLASS))
}
