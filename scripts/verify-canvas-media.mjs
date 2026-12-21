import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module: { CanvasMedia, findMediaElement }, cleanup } = await testRuntime(
	"export { CanvasMedia, findMediaElement } from './src/media-node-hover'",
)

function events() {
	const listeners = new Map()
	return {
		listeners,
		addEventListener(type, callback) {
			assert.ok(!listeners.has(type), 'Repeated activation installed another listener')
			listeners.set(type, callback)
		},
		removeEventListener(type, callback) {
			assert.equal(listeners.get(type), callback)
			listeners.delete(type)
		},
		fire(type, target, relatedTarget) { listeners.get(type)?.({ type, target, relatedTarget }) },
	}
}

function classes() {
	const names = new Set()
	return {
		add: name => names.add(name),
		remove: name => names.delete(name),
		toggle: (name, enable) => enable ? names.add(name) : names.delete(name),
		contains: name => names.has(name),
	}
}

// Each fake view has its own window, clock and observable transform owner.
function board() {
	const wrapperEl = { ...events(), querySelectorAll: () => [], style: { getPropertyValue: () => '1.4' } }
	const css = new Map()
	const timers = new Map()
	let id = 0
	const win = {
		...events(),
		setTimeout(callback) { timers.set(++id, callback); return id },
		clearTimeout(key) { timers.delete(key) },
		MutationObserver: class {
			constructor(callback) { this.callback = callback }
			observe(target, options) {
				assert.deepEqual(options.attributeFilter, ['style'])
				this.target = target
				target.changed = this.callback
			}
			disconnect() { delete this.target.changed }
		},
	}
	const canvasEl = {
		classList: classes(), isConnected: true, ownerDocument: { defaultView: win },
		style: { setProperty: (k, v) => css.set(k, v), removeProperty: k => css.delete(k) },
		querySelector: () => [...nodes.values()].some(n => n.nodeEl.isConnected && n.media),
	}
	const nodes = new Map()
	return {
		nodes, wrapperEl, canvasEl, win, timers, css, scale: 1,
		addNode(node) { nodes.set(node.id, node) },
		zooming: () => canvasEl.classList.contains('bragi-media-zooming'),
	}
}

class FileNode {
	constructor(canvas, id, file, media) {
		this.canvas = canvas
		this.id = id
		this.file = file
		this.media = media
		this.reads = 0
		this.labelEl = { textContent: file, setText(text) { this.textContent = text } }
		this.containerEl = { classList: classes() }
		this.contentEl = { querySelector: tag => tag === this.media?.tag ? this.media : null }
		this.nodeEl = {
			isConnected: true, nodeType: 1, classList: classes(),
			closest: selector => selector === '.canvas-wrapper' ? canvas.wrapperEl : this.nodeEl,
			contains: el => el === this.media || el === this.nodeEl,
			querySelector: () => this.meta,
			createDiv: () => {
				this.meta = { setText(text) { this.textContent = text }, remove: () => { delete this.meta } }
				return this.meta
			},
		}
		canvas.addNode(this)
	}
	getData() { this.reads++; return { type: 'file', file: this.file } }
	resize(size) { this.moveAndResize(size) }
	moveAndResize(box) { Object.assign(this, box) }
	render() { return this.id }
	updateNodeLabel(text) { this.labelEl.setText(text) }
	fire(type) { this.canvas.wrapperEl.fire(type, this.nodeEl) }
}

const manager = new CanvasMedia()
const first = board(), second = board()
const originalRender = FileNode.prototype.render
const originalResize = FileNode.prototype.resize
const originalAdd = second.addNode
const image = new FileNode(first, 'one', 'still.jpg', { tag: 'img', isConnected: true, naturalWidth: 640, naturalHeight: 480 })
const clip = new FileNode(first, 'two', 'clip.mp4', { tag: 'video', isConnected: true, videoWidth: 0, videoHeight: 0 })
const empty = new FileNode(first, 'three', 'clip.mp4')
const offscreen = new FileNode(first, 'four', 'clip.mp4')
offscreen.nodeEl.isConnected = false
let statReads = 0
let leaves = [first, second].map(canvas => ({ view: { canvas } }))
const app = {
	workspace: { getLeavesOfType: () => leaves },
	vault: {
		get adapter() { return assert.fail('Hover must never request a resource or access disk') },
		getFileByPath: path => { statReads++; return path === 'missing.png' ? null : { stat: { size: 2048 } } },
	},
}

try {
	manager.sync(app)
	const reads = offscreen.reads
	manager.sync(app)
	manager.sync(app)
	assert.equal(offscreen.reads, reads)
	assert.equal(clip.render(), clip.id)
	clip.updateNodeLabel('clip.mp4')
	assert.equal(clip.labelEl.textContent, 'MP4')
	assert.equal(clip.meta, undefined)
	offscreen.fire('pointerover')
	assert.equal(statReads, 0)
	assert.equal(first.timers.size, 0)
	assert.equal(findMediaElement(clip, 'video'), clip.media, 'Trim still uses the native player')

	clip.fire('pointerover')
	assert.equal(clip.meta.textContent, '2.0 KB')
	clip.media.videoWidth = 1920
	clip.media.videoHeight = 1080
	first.wrapperEl.fire('loadedmetadata', clip.media)
	assert.equal(clip.meta.textContent, '1920×1080 · 2.0 KB')
	clip.fire('focusin')
	clip.fire('pointerout')
	assert.ok(clip.meta)
	clip.fire('focusout')
	first.wrapperEl.fire('loadedmetadata', clip.media)
	assert.equal(clip.meta, undefined)

	image.fire('focusin')
	assert.equal(image.meta.textContent, '640×480 · 2.0 KB')
	image.fire('focusout')
	image.media.naturalWidth = 1280
	image.media.naturalHeight = 720
	image.fire('pointerover')
	assert.equal(image.meta.textContent, '1280×720 · 2.0 KB', 'A replacement at the same path has fresh dimensions')
	image.fire('pointerout')
	empty.fire('pointerover')
	assert.equal(empty.meta.textContent, '2.0 KB')
	empty.fire('pointerout')
	assert.equal(first.timers.size, 0, 'Missing media must not enqueue a fallback')
	const firstDrop = new FileNode(second, 'one', 'take.wav')
	Object.assign(firstDrop, { width: 400, height: 144 })
	const audio = firstDrop.contentEl.firstElementChild = { tagName: 'AUDIO', clientHeight: 0 }
	firstDrop.resize({ width: 400, height: 42 })
	assert.equal(firstDrop.height, 144, 'A hidden player must not collapse a generated card')
	audio.clientHeight = 54
	firstDrop.resize({ width: 400, height: 54 })
	assert.equal(firstDrop.height, 144, 'The insertion callback must not fit to native controls')
	firstDrop.resize({ width: 400, height: 100 })
	firstDrop.resize({ width: 400, height: 54 })
	assert.equal(firstDrop.height, 100, 'Keep earlier saved heights')
	firstDrop.moveAndResize({ width: 400, height: 54 })
	assert.equal(firstDrop.height, 54, 'A direct gesture may explicitly choose the native height')
	firstDrop.resize({ width: 520, height: 54 })
	assert.equal(firstDrop.width, 520)
	Object.assign(image, { width: 400, height: 144 })
	image.contentEl.firstElementChild = { tagName: 'IMG', clientHeight: 42 }
	image.resize({ width: 400, height: 42 })
	assert.equal(image.height, 42, 'Host image aspect correction is untouched')
	firstDrop.fire('focusin')
	assert.equal(firstDrop.meta.textContent, '2.0 KB')
	assert.equal(image.meta, undefined)
	assert.equal(firstDrop.containerEl.classList.contains('bragi-media-container'), false)
	const missing = new FileNode(second, 'other', 'missing.png')
	missing.fire('pointerover')
	assert.equal(missing.meta, undefined)
	const note = new FileNode(second, 'note', 'notes.md')
	note.updateNodeLabel('My notes')
	assert.equal(note.labelEl.textContent, 'My notes')
	assert.equal(note.nodeEl.classList.contains('bragi-media-node'), false)
	const text = { id: 'prompt', nodeEl: { classList: classes() }, getData: () => ({ type: 'text' }) }
	second.addNode(text)
	assert.equal(text.nodeEl.classList.contains('bragi-text-node'), true)
	assert.equal(note.nodeEl.classList.contains('bragi-text-node'), false)

	first.canvasEl.changed()
	assert.equal(first.zooming(), false, 'A pan retains the scale')
	second.scale = 0.2
	second.canvasEl.changed()
	assert.equal(second.zooming(), false, 'No visual media on the second board')
	first.scale = 0.5
	first.canvasEl.changed()
	assert.equal(first.zooming(), true)
	first.wrapperEl.style.getPropertyValue = () => '2.5'
	first.scale = 0.4
	first.canvasEl.changed()
	assert.equal(first.css.get('--bragi-media-zoom-multiplier'), '1.4')
	assert.equal(first.timers.size, 1)
	for (const callback of [...first.timers.values()]) callback()
	assert.equal(first.zooming(), false)
	assert.equal(first.css.size, 0)
	first.scale = 0.6
	first.canvasEl.changed()
	assert.equal(first.css.get('--bragi-media-zoom-multiplier'), '2.5')
	first.win.fire('blur')
	assert.equal(first.zooming(), false)
	assert.equal(first.css.size, 0)
	first.wrapperEl.style.getPropertyValue = () => ''
	first.scale = 0.7
	first.canvasEl.changed()
	assert.equal(first.zooming(), false, 'Unknown host styles should keep native rendering')
	first.win.fire('blur')
	first.wrapperEl.style.getPropertyValue = () => '1.5'
	first.scale = 1
	first.canvasEl.changed()
	image.fire('pointerover')
	leaves = leaves.slice(1)
	manager.sync(app)
	assert.equal(first.wrapperEl.listeners.size, 0)
	assert.equal(first.timers.size, 0)
	assert.equal(first.canvasEl.changed, undefined)
	assert.equal(first.zooming(), false)
	assert.equal(first.css.size, 0)
	assert.equal(image.meta, undefined)
	assert.equal(image.labelEl.textContent, 'still.jpg')
	assert.ok(firstDrop.meta)
	manager.stop()
	assert.equal(firstDrop.meta, undefined)
	assert.equal(second.addNode, originalAdd)
	assert.equal(FileNode.prototype.resize, originalResize)
	firstDrop.height = 144
	firstDrop.resize({ width: 520, height: 54 })
	assert.equal(firstDrop.height, 54)
	assert.equal(text.nodeEl.classList.contains('bragi-text-node'), false)
	assert.equal(second.win.listeners.size, 0)
	assert.equal(FileNode.prototype.render, originalRender)

	// The first file must install decoration hooks even if no other board exists.
	const fresh = board()
	leaves = [{ view: { canvas: fresh } }, { isDeferred: true, get view() { throw Error('Deferred view accessed') } }]
	manager.sync(app)
	const dropped = new FileNode(fresh, 'new', 'first.jpg')
	dropped.updateNodeLabel('first.jpg')
	assert.equal(dropped.labelEl.textContent, 'JPG')
	dropped.fire('pointerover')
	manager.stop()
	fresh.wrapperEl.fire('load', dropped.nodeEl)
	assert.equal(dropped.meta, undefined)
	assert.equal(dropped.labelEl.textContent, 'first.jpg')
	assert.equal(FileNode.prototype.render, originalRender)
	// Match the live addNode path, including a provider-only legacy node.
	const results = board()
	leaves = [{ view: { canvas: results } }]
	manager.sync(app)
	const buttons = new Set()
	for (const [id, data, visible] of [
		['image', { type: 'file', file: 'image.png' }, true],
		['audio', { type: 'file', file: 'sound.mp3' }, true],
		['video', { type: 'file', file: 'movie.mp4' }, true],
		['text', { type: 'text' }, true],
		['plain', { type: 'text', bragiGenerationProvider: undefined }, false],
		['busy', { type: 'text', bragiGenerating: true }, false],
		['failed', { type: 'text', bragiGenerationFailed: true }, false],
	]) {
		const nodeEl = {
			classList: classes(), querySelector: () => null,
			createEl(tag, { cls, attr }) {
				assert.equal(tag, 'button')
				assert.equal(cls, 'bragi-info-button')
				assert.equal(attr['aria-label'], 'Generation info')
				assert.ok(!buttons.has(id))
				buttons.add(id)
				return { ...events(), parentElement: nodeEl, setCssProps() {}, remove() { buttons.delete(id) } }
			},
		}
		results.addNode({ id, nodeEl, getData: () => ({ bragiGenerationProvider: 'gemini', ...data }) })
		assert.equal(buttons.has(id), visible, id)
	}
	manager.stop()
	assert.equal(buttons.size, 0)
	console.log('Canvas media hover, native readiness, zoom and view cleanup passed.')
} finally {
	manager.stop()
	await cleanup()
}
