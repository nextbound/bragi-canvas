import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import { testRuntime } from './test-runtime.mjs'

const { module: tools, cleanup } = await testRuntime(`
	export * from './src/canvas-frame'
	export { focusFrameViewport } from './src/canvas-inline-tool'
	export * from './src/media-resize'
	export * from './src/media-playback'
	export * from './src/media-waveform'
	export * from './src/media-player'
`)

function element(classes = '') {
	const listeners = new Map()
	const names = new Set(classes.split(' '))
	const attributes = new Map()
	const children = []
	const el = {
		attributes, children, listeners, dataset: {}, isConnected: true,
		classList: {
			contains: key => names.has(key),
			add: key => names.add(key), remove: key => names.delete(key),
			toggle: (key, on) => on ? names.add(key) : names.delete(key),
		},
		addEventListener(type, fn) {
			if (!listeners.has(type)) listeners.set(type, new Set())
			listeners.get(type).add(fn)
		},
		removeEventListener(type, fn) {
			const set = listeners.get(type)
			set?.delete(fn)
			if (!set?.size) listeners.delete(type)
		},
		fire(type, data = {}) {
			const event = {
				type, target: el, pointerId: 1, isPrimary: true, button: 0, clientX: 0, clientY: 0,
				preventDefault() {}, stopPropagation() { this.stopped = true }, ...data,
			}
			for (const fn of listeners.get(type) ?? []) fn(event)
			return event
		},
		matches: () => false, contains: child => !!child.isConnected,
		setPointerCapture(id) { el.capture = id },
		hasPointerCapture: id => el.capture === id,
		releasePointerCapture() { delete el.capture },
		setAttribute: (name, value) => attributes.set(name, value),
		setText(text) { el.textContent = text },
		setCssStyles(styles) { el.styles = styles },
		style: { setProperty: (name, value) => attributes.set(name, value) },
		createDiv({ cls, attr }) {
			const child = element(cls)
			children.push(child)
			child.ownerDocument = el.ownerDocument
			for (const [key, value] of Object.entries(attr ?? {})) child.setAttribute(key, value)
			child.remove = () => children.splice(children.indexOf(child), 1)
			return child
		},
		createEl(tag, options) { return el.createDiv(options) },
		createSpan(options) { return el.createDiv(options) },
		createSvg(tag, options) { return el.createDiv(options) },
		getBoundingClientRect: () => ({ width: 200, height: 48, left: 50, right: 250, top: 0, bottom: 48 }),
		focus() {},
	}
	return el
}

function board() {
	const wrapper = element(), layer = element()
	const frames = new Map(), observers = []
	let token = 0
	const win = Object.assign(element(), {
		innerWidth: 1440, innerHeight: 900,
		requestAnimationFrame(callback) { frames.set(++token, callback); return token },
		cancelAnimationFrame(id) { frames.delete(id) },
		MutationObserver: class {
			constructor(callback) { this.changed = callback; observers.push(this) }
			observe() {}
			disconnect() { this.closed = true }
		},
		IntersectionObserver: class {
			constructor(callback) { win.visibility = callback }
			observe() {}
			unobserve() {}
			disconnect() { delete win.visibility }
		},
	})
	const flush = () => {
		for (const [id, callback] of Array.from(frames)) { frames.delete(id); callback() }
	}
	wrapper.win = win
	wrapper.ownerDocument = { defaultView: win, querySelectorAll: () => [] }
	wrapper.getBoundingClientRect = () => ({ left: 280, top: 50, right: 1240, bottom: 850, width: 960, height: 800 })
	wrapper.querySelectorAll = () => []
	wrapper.querySelector = () => null
	layer.querySelectorAll = () => []
	const canvas = {
		wrapperEl: wrapper, canvasEl: layer, nodes: new Map(), selection: new Set(),
		x: 30, y: -20, scale: 1, zoom: 0, saves: 0, requestFrame() {}, markViewportChanged() {},
		requestSave() { this.saves++ },
		getEdgesForNode: () => [],
		removeNode(node) { this.nodes.delete(node.id) },
	}
	return { wrapper, win, layer, canvas, frames, flush, observers }
}

async function frameAppearanceChecks() {
	const win = new Window()
	const doc = win.document
	const wrapper = doc.body.appendChild(doc.createElement('div'))
	wrapper.className = 'canvas-wrapper bragi-frame-media'
	const nodeEl = wrapper.appendChild(doc.createElement('div'))
	nodeEl.className = 'canvas-node canvas-node-group is-themed'
	const colors = tools.watchFrameColors(wrapper)
	let color = '#709eda'
	try {
		colors.register({ nodeEl, getData: () => ({ type: 'group', color }) })
		assert.equal(nodeEl.style.getPropertyValue('--bragi-frame-stroke'), '#709eda')
		for (const index of ['1', '2', '3', '4', '5', '6']) {
			color = index
			nodeEl.dataset.color = index
			await win.happyDOM.waitUntilComplete()
			assert.equal(nodeEl.dataset.bragiFrameTint, index)
			assert.ok(nodeEl.style.getPropertyValue('--bragi-frame-stroke').startsWith('var(--color-'))
		}
		color = undefined
		nodeEl.classList.remove('is-themed')
		await win.happyDOM.waitUntilComplete()
		assert.equal(nodeEl.style.getPropertyValue('--bragi-frame-stroke'), '')
		assert.equal(nodeEl.dataset.bragiFrameTint, undefined)
		assert.equal(tools.frameTint('invalid'), undefined)
		const css = readFileSync('src/canvas-frame-media.css', 'utf8')
		assert.match(css, /--bragi-frame-surface: #efeff1/)
		assert.match(css, /\.bragi-player\.is-audio button\.bragi-player-more:hover \{ background-color: transparent; \}/)
		assert.match(css, /\.bragi-resize-handle::before\s*\{[^}]*border: 1\.5px solid currentColor;/)
		assert.match(css, /z-index: calc\(var\(--layer-cover, 5\) \+ 1\)/, 'The first press must reach the player above the host blocker')
		assert.doesNotMatch(css, /rgb\(var\(--canvas-color\)\)/)
		const menu = css.match(/\.bragi-canvas-menu\.bragi-frame-menu\s*\{([^}]*)\}/)[1]
		assert.match(menu, /min-width: max-content/)
		assert.match(menu, /background: var\(--bragi-surface\)/)
		assert.doesNotMatch(menu, /max-width:\s*100%/)
		const style = new win.CSSStyleSheet()
		style.replaceSync(`
			.canvas-node.is-themed .canvas-node-content, .canvas-node-placeholder { background-color: red; }
			.canvas-node.is-selected.is-themed .canvas-node-container,
			.canvas-node.is-focused.is-themed.is-dragging .canvas-node-container { box-shadow: 0 0 0 2px red; }
		` + css)
		doc.adoptedStyleSheets = [style]
		for (const kind of ['bragi-text-node', 'bragi-audio-node']) {
			const card = wrapper.appendChild(doc.createElement('div'))
			card.className = 'canvas-node is-themed ' + kind
			const surface = card.appendChild(doc.createElement('div'))
			surface.className = 'canvas-node-container'
			if (kind === 'bragi-text-node') assert.match(win.getComputedStyle(surface).borderRadius, /^0(px)?$/)
			for (const state of ['is-selected', 'is-focused is-dragging']) {
				card.className = 'canvas-node is-themed ' + kind + ' ' + state
				assert.equal(win.getComputedStyle(surface).boxShadow, 'none', 'The host must not double the colored outline')
			}
			card.className = 'canvas-node is-themed ' + kind
			for (const cls of ['canvas-node-content', 'canvas-node-placeholder']) {
				const content = card.appendChild(doc.createElement('div'))
				content.className = cls
				assert.equal(win.getComputedStyle(content).backgroundColor, 'transparent')
			}
			card.remove()
		}
		const toolbar = wrapper.appendChild(doc.createElement('div'))
		toolbar.className = 'bragi-canvas-menu'
		const item = cls => {
			const el = toolbar.appendChild(doc.createElement('div'))
			el.className = cls
			return el
		}
		toolbar.createEl = (_, options) => {
			const el = item(options.cls)
			el.createSpan = () => el.appendChild(doc.createElement('span'))
			return el
		}
		const native = { colo: item('clickable-icon'), align: item('clickable-icon'), background: item('clickable-icon') }
		const extra = item('clickable-icon')
		const group = { moveAndResize() {}, x: 0, y: 0, width: 300, height: 150 }
		const canvas = {
			wrapperEl: wrapper, markViewportChanged() {}, requestSave() {}, removeNode() {}, getEdgesForNode() {},
			nodes: new Map([['group', group]]),
		}
		let picker
		native.colo.onclick = () => { picker = item('canvas-menu-color-picker') }
		tools.renderFrameMenu(toolbar, canvas, group, key => native[key])
		native.colo.click()
		assert.equal(win.getComputedStyle(extra).display, 'none')
		assert.equal(win.getComputedStyle(toolbar).overflow, 'visible')
		assert.notEqual(win.getComputedStyle(picker).display, 'none', 'A palette mounted by the host must remain visible')
		tools.clearFrameMenu(toolbar)
		assert.equal(extra.hasAttribute('data-bragi-frame-extra'), false)
	} finally {
		colors.dispose()
		await win.happyDOM.close()
	}
}

function frameChecks() {
	const { canvas, wrapper, win } = board()
	const group = {
		id: 'outer', x: 0, y: 0, width: 500, height: 400, getData: () => ({ type: 'group' }),
		moveAndResize(box) { Object.assign(this, box) },
	}
	const nested = { id: 'nested', x: 40, y: 60, width: 250, height: 250 }
	const inner = { id: 'image', x: 45, y: 70, width: 84, height: 92 }
	const adjacent = { id: 'outside', x: 480, y: 80, width: 55, height: 90 }
	const other = { id: 'clip', x: 305, y: 80, width: 70, height: 80 }
	const members = [nested, inner, other, adjacent]
	const before = structuredClone(members)
	canvas.selection.add(group)
	for (const item of [group, ...members]) canvas.nodes.set(item.id, item)
	assert.equal(tools.frameBounds(group, [group, adjacent]), null)
	tools.editFrame(canvas, group, 'fit')
	assert.deepEqual([group.x, group.y, group.width, group.height], [20, 40, 375, 290])
	assert.deepEqual(members, before)
	tools.editFrame(canvas, group, 'fit')
	assert.equal(canvas.saves, 1, 'No history entry for unchanged bounds')
	canvas.getEdgesForNode = () => [{ toNode: group.id }]
	tools.editFrame(canvas, group, 'remove')
	assert.ok(canvas.nodes.has(group.id))
	canvas.getEdgesForNode = () => []
	tools.editFrame(canvas, group, 'remove')
	assert.deepEqual([...canvas.nodes.values()], members)
	assert.equal(canvas.saves, 2)

	const large = { x: -970, y: -520, width: 2000, height: 1000 }
	const rect = { left: -240, top: -50, width: large.width, height: large.height }
	large.contentEl = { getBoundingClientRect: () => rect }
	large.nodeEl = { ...large.contentEl, querySelector: () => ({ getBoundingClientRect: () => ({ height: 24 }) }) }
	canvas.menu = { menuEl: { getBoundingClientRect: () => ({ height: 38 }) } }
	const restore = tools.focusFrameViewport(canvas, large)
	assert.ok(2 ** canvas.tZoom * large.width < 960)
	assert.ok(canvas.ty < canvas.y, 'Reserve space for the title and selection menu')
	restore()
	assert.deepEqual([canvas.tx, canvas.ty, canvas.tZoom, canvas.saves], [30, -20, 0, 2])
	wrapper.querySelectorAll = selector => selector.includes('data-bragi-viewport-edge') ? [{
		dataset: { bragiViewportEdge: 'left' },
		getBoundingClientRect: () => ({ left: 280, right: 460, top: 50, width: 180, height: 800 }),
	}] : []
	wrapper.hasAttribute = () => true
	wrapper.closest = () => null
	Object.assign(large, { id: 'large', moveAndResize() {}, getData: () => ({ type: 'group' }) })
	canvas.selection = new Set([large])
	canvas.nodes.set(large.id, large)
	const menu = canvas.menu.menuEl = element()
	const native = { colo: element(), align: element(), background: element() }
	tools.renderFrameMenu(menu, canvas, large, key => native[key])
	assert.deepEqual(menu.children.map(el => el.attributes.get('aria-label')), ['Fit to content', 'Focus', 'Remove frame'])
	assert.equal(native.background.dataset.bragiFrameAction, 'background')
	menu.children[1].fire('click')
	assert.ok(2 ** canvas.tZoom * large.width < 780 && canvas.tx < canvas.x, 'Keep a left sidebar clear')
	wrapper.dataset.bragiMediaGesture = 'seek'
	wrapper.fire('keydown', { key: 'Escape' })
	assert.ok(canvas.tx < canvas.x, 'Escape belongs to an active gesture first')
	delete wrapper.dataset.bragiMediaGesture
	wrapper.fire('keydown', { key: 'Escape' })
	assert.equal(canvas.tx, canvas.x)
	menu.children[1].fire('click')
	wrapper.fire('pointerdown', { target: { closest: () => wrapper, matches: () => true } })
	assert.equal(canvas.tZoom, canvas.zoom)
	assert.equal(canvas.saves, 2, 'Focus and dismissal never edit the board')
	canvas.menu = undefined

	let cleared = 0
	canvas.endSnapPointRendering = () => cleared++
	wrapper.querySelector = selector => selector === '.canvas-snaps'
	const stop = tools.watchFrameCanvas(canvas, wrapper)
	wrapper.fire('pointercancel')
	wrapper.fire('pointerup')
	win.fire('blur')
	stop()
	assert.equal(cleared, 4)
	assert.equal(wrapper.listeners.size + win.listeners.size, 0)
}

function resizeChecks() {
	const start = { x: 15, y: -70, width: 400, height: 225 }
	for (const corner of ['nw', 'ne', 'sw', 'se']) {
		for (const scale of [0.25, 1, 2.5]) {
			const left = corner.endsWith('w'), top = corner.startsWith('n')
			const box = tools.resizedBox(start, corner, (left ? -400 : 400) * scale, (top ? -225 : 225) * scale, scale)
			assert.deepEqual(box, { x: left ? -385 : 15, y: top ? -295 : -70, width: 800, height: 450 })
			const small = tools.resizedBox(start, corner, left ? 9000 : -9000, top ? 9000 : -9000, scale)
			assert.equal(small.height, 48)
			assert.ok(Math.abs(small.width - 48 * 16 / 9) < 1)
		}
	}
	const { canvas, wrapper, layer, flush, observers, win } = board()
	const nodeEl = element('bragi-media-node')
	nodeEl.closest = key => key === '.canvas-wrapper' ? wrapper : key === '.canvas-node' ? nodeEl : null
	const node = { ...start, id: 'shot', nodeEl, moveAndResize(box) { Object.assign(this, box) } }
	canvas.nodes.set(node.id, node)
	canvas.selection.add(node)
	const stop = tools.watchMediaResize(canvas, wrapper, new WeakMap([[nodeEl, node]]))
	const press = () => { wrapper.fire('pointerdown', { target: nodeEl }); flush() }
	flush()
	assert.equal(layer.children.length, 0, 'Programmatic selection creates no handles')
	node.color = '2'
	nodeEl.classList.add('bragi-audio-node')
	node.height = 144
	press()
	assert.equal(layer.children[0].children.length, 4)
	assert.equal(layer.children[0].styles.color, 'var(--canvas-color-2, var(--color-accent))')
	for (const handle of layer.children[0].children) {
		handle.fire('pointerdown')
		win.fire('pointermove', { clientX: 80, clientY: 25 })
		assert.notEqual(node.width, 400)
		assert.ok(Math.abs(node.height - node.width * 144 / 400) < 1)
		wrapper.fire('keydown', { key: 'Escape' })
		assert.equal(node.width, 400)
		assert.equal(node.height, 144)
	}
	const corner = layer.children[0].children[0]
	corner.fire('pointerdown')
	assert.ok(!win.fire('pointerup', { target: wrapper, pointerId: 2 }).stopped)
	assert.equal(wrapper.dataset.bragiMediaGesture, 'resize')
	assert.ok(win.fire('pointerup', { target: wrapper, clientX: -50, clientY: -18 }).stopped)
	assert.deepEqual([node.x, node.y, node.width, node.height], [-35, -88, 450, 162])
	assert.equal(canvas.saves, 1, 'Release outside the handle commits once without an intermediate move')
	assert.equal(win.listeners.size, 0)
	canvas.saves = 0
	Object.assign(node, start, { height: 144 })
	assert.equal(tools.resizedBox(node, 'se', -900, -900, 1, true).height, 96)
	assert.equal(tools.resizedBox({ ...node, height: 72 }, 'se', -900, -900, 1, true).height, 72)
	nodeEl.classList.remove('bragi-audio-node')
	node.height = start.height
	canvas.selection.add({})
	observers[0].changed()
	press()
	assert.equal(layer.children.length, 0, 'Multiple selection stays native')
	canvas.selection = new Set([node])
	press()
	const handles = layer.children[0].children
	assert.equal(handles.length, 4)
	const grip = handles[3]
	const neighbor = { id: 'near', nodeEl: element(), x: 600, y: 196, width: 480, height: 156 }
	canvas.nodes.set(neighbor.id, neighbor)
	for (const cancel of [() => wrapper.fire('keydown', { key: 'Escape' }), () => win.fire('pointercancel'),
		() => grip.fire('lostpointercapture'), () => win.fire('blur')]) {
		grip.fire('pointerdown')
		assert.equal(handles.length, 4, 'No guides on press alone')
		win.fire('pointermove', { clientX: 78, clientY: 44 })
		assert.equal(handles.length, 6, 'Matching widths on offset cards show two spans')
		assert.equal(node.width, 480)
		cancel()
		assert.equal(node.width, 400)
		assert.equal(handles.length, 4)
		assert.equal(canvas.saves, 0)
	}
	canvas.nodes.delete(neighbor.id)
	const drag = () => {
		assert.ok(grip.fire('pointerdown').stopped)
		win.fire('pointermove', { clientX: 400, clientY: 225 })
		assert.equal(node.width, 800)
	}
	drag()
	wrapper.fire('keydown', { key: 'Escape' })
	assert.equal(node.width, 400)
	drag()
	win.fire('pointercancel')
	assert.equal(node.width, 400)
	drag()
	win.fire('pointermove', { clientX: 0, clientY: 0 })
	win.fire('pointerup')
	assert.equal(canvas.saves, 0)
	drag()
	win.fire('pointerup', { clientX: 400, clientY: 225 })
	grip.fire('lostpointercapture')
	assert.equal(canvas.saves, 1)
	assert.equal(node.width, 800)
	grip.fire('pointerdown')
	win.fire('pointermove', { clientX: -400, clientY: -225 })
	nodeEl.isConnected = false
	observers[0].changed()
	assert.equal(node.width, 800)
	assert.equal(layer.children.length, 0)
	assert.equal(wrapper.dataset.bragiMediaGesture, undefined)
	assert.equal(canvas.saves, 1)
	stop()
	assert.equal(win.listeners.size + wrapper.listeners.size, 0)
}

function textResizeChecks() {
	const { canvas, wrapper, layer, flush, observers, win } = board()
	const el = element('bragi-text-node')
	el.closest = selector => selector === '.canvas-wrapper' ? wrapper : selector === '.canvas-node' ? el : null
	const start = { x: 30, y: 20, width: 320, height: 128 }
	const node = { ...start, id: 'text', nodeEl: el, color: '#9164df', moveAndResize(box) { Object.assign(this, box) } }
	canvas.nodes.set(node.id, node)
	canvas.selection.add(node)
	const stop = tools.watchMediaResize(canvas, wrapper, new WeakMap([[el, node]]))
	const press = () => { wrapper.fire('pointerdown', { target: el }); flush() }
	node.isEditing = true
	press()
	assert.equal(layer.children.length, 0)
	node.isEditing = false
	press()
	const box = layer.children[0]
	assert.equal(box.styles.color, '#9164df')
	assert.equal(box.children.length, 4)
	for (const color of ['1', '2', '3', '4', '5', '6', '']) {
		node.color = color
		observers[0].changed()
		assert.equal(box.styles.color, color ? 'var(--canvas-color-' + color + ', var(--color-accent))' : 'var(--color-accent)')
	}
	for (const scale of [0.25, 1, 2.5]) {
		canvas.scale = scale
		for (const [i, grip] of box.children.entries()) {
			const west = i % 2 === 0, north = i < 2
			grip.fire('pointerdown')
			win.fire('pointermove', { clientX: (west ? 70 : -70) * scale, clientY: (north ? -95 : 95) * scale })
			assert.deepEqual([node.x, node.y, node.width, node.height], [west ? 100 : 30, north ? -75 : 20, 250, 223])
			wrapper.fire('keydown', { key: 'Escape' })
			assert.deepEqual([node.x, node.y, node.width, node.height], [30, 20, 320, 128])
		}
	}
	canvas.config = { minContainerDimension: 56 }
	box.children[3].fire('pointerdown')
	win.fire('pointerup', { clientX: -1000, clientY: 0 })
	assert.equal(node.width, 56)
	assert.equal(node.height, 128)
	assert.equal(canvas.saves, 1)
	node.isEditing = true
	observers[0].changed()
	assert.equal(layer.children.length, 0, 'Entering text editing removes the grips')
	stop()
	assert.equal(win.listeners.size + wrapper.listeners.size, 0)
}

function resizeGuideChecks() {
	for (const scale of [0.25, 1, 2.5]) {
		for (const corner of ['nw', 'ne', 'sw', 'se']) {
			const { canvas, layer } = board()
			const west = corner.endsWith('w'), north = corner.startsWith('n')
			const sx = west ? -1 : 1, sy = north ? -1 : 1
			const start = { x: -120, y: -220, width: 400, height: 200 }
			const node = { id: 'a', nodeEl: element(), ...start, moveAndResize(box) { Object.assign(this, box) } }
			const peer = { id: 'b', nodeEl: element(), x: 750, y: 510, width: 500, height: 120 }
			const before = { ...peer }
			canvas.nodes.set('a', node)
			canvas.nodes.set('b', peer)
			let scans = 0
			canvas.getViewportNodes = exclude => { scans++; assert.ok(exclude); return [node, peer] }
			canvas.canSnap = event => !event.ctrlKey
			const pointer = (screenGap, ctrlKey = false) => ({
				clientX: sx * (100 * scale - screenGap), clientY: sy * (100 * scale - screenGap) / 2, ctrlKey,
			})
			const drag = tools.beginResize(canvas, node, corner, { clientX: 0, clientY: 0 }, scale, layer)
			drag.move(pointer(9))
			assert.equal(layer.children.length, 0)
			drag.move(pointer(4))
			assert.deepEqual([node.x, node.y, node.width, node.height], [west ? -220 : -120, north ? -270 : -220, 500, 250])
			assert.deepEqual(layer.children.map(el => el.styles.width), ['500px', '500px'])
			const line = layer.children[0]
			for (let n = 0; n < 120; n++) drag.move(pointer(3))
			assert.equal(scans, 1, 'No canvas query during movement')
			assert.equal(layer.children[0], line, 'Reuse a held match')
			drag.move(pointer(4, true))
			assert.notEqual(node.width, 500)
			assert.equal(layer.children.length, 0)
			drag.move(pointer(3))
			drag.end(true)
			assert.equal(canvas.saves, 1)
			assert.equal(layer.children.length, 0)
			assert.deepEqual(peer, before)
			Object.assign(node, start)
			peer.width = 130
			peer.x = west ? -220 : 250
			const edgeDrag = tools.beginResize(canvas, node, corner, { clientX: 0, clientY: 0 }, scale, layer)
			edgeDrag.move(pointer(4))
			assert.equal(node.width, 500)
			assert.equal(layer.children.length, 1)
			assert.ok(layer.children[0].classList.contains('is-vertical'))
			peer.x += 50
			edgeDrag.move(pointer(4))
			assert.equal(layer.children.length, 0, 'A moved peer is no longer a valid guide')
			edgeDrag.end(false)
			peer.x = 750
			peer.y = north ? -270 : -90
			const horizontal = tools.beginResize(canvas, node, corner, { clientX: 0, clientY: 0 }, scale, layer)
			horizontal.move(pointer(3))
			assert.equal(node.height, 250)
			assert.equal(layer.children.length, 1)
			assert.ok(!layer.children[0].classList.contains('is-vertical'))
			horizontal.end(false)
			canvas.options = { snapToObjects: false }
			const free = tools.beginResize(canvas, node, corner, { clientX: 0, clientY: 0 }, scale, layer)
			free.move(pointer(4))
			assert.notEqual(node.width, 500)
			assert.equal(layer.children.length, 0)
			free.end(false)
			assert.equal(canvas.saves, 1)
		}
	}
}

async function playerChecks() {
	const { wrapper, canvas, win, frames } = board()
	const nodeEl = element(), containerEl = element()
	const media = Object.assign(element(), {
		tagName: 'AUDIO', controls: true, paused: true, currentTime: 0, duration: 3664,
		play() { this.paused = false; this.fire('play'); return Promise.resolve() },
		pause() { this.paused = true; this.fire('pause') },
	})
	nodeEl.matches = () => true
	media.matches = () => true
	media.closest = () => nodeEl
	const node = { id: 'sound', canvas, width: 400, nodeEl, containerEl, contentEl: { querySelector: () => media } }
	canvas.nodes.set(node.id, node)
	const timers = new Set()
	win.setTimeout = fn => { timers.add(fn); return fn }
	win.clearTimeout = fn => timers.delete(fn)
	const file = { path: 'instrument.wav', stat: { size: 4000, mtime: 20 } }
	node.getData = () => ({ type: 'file', file: file.path })
	let reads = 0
	const app = { vault: { getFileByPath: () => file, readBinary() { reads++; return new ArrayBuffer(2) } } }
	const stop = tools.watchMediaPlayers(app, canvas, wrapper, new WeakMap([[nodeEl, node]]))
	assert.equal(containerEl.children.length, 0)
	const visible = isIntersecting => win.visibility([{ target: nodeEl, isIntersecting }])
	visible(true)
	visible(true)
	assert.equal(containerEl.children.length, 1)
	assert.equal(media.controls, false)
	containerEl.children[0].isConnected = false
	visible(true)
	assert.equal(containerEl.children.length, 1)
	assert.ok(containerEl.children[0].isConnected, 'Rebind a host-replaced player layer')
	const [slider, toggle, time] = containerEl.children[0].children
	assert.equal(time.textContent, '0:00 / 1:01:04')
	slider.fire('pointerdown', { clientX: 150 })
	assert.equal(media.currentTime, 1832)
	assert.equal(slider.attributes.get('--bragi-elapsed'), '50%')
	win.fire('pointermove', { clientX: 100 })
	assert.equal(media.currentTime, 916)
	assert.equal(time.textContent, '15:16 / 1:01:04')
	assert.equal(slider.attributes.get('--bragi-elapsed'), '25%')
	assert.equal(win.fire('pointerup', { pointerId: 2, clientX: 300 }).stopped, undefined)
	assert.equal(wrapper.dataset.bragiMediaGesture, 'seek')
	assert.ok(win.fire('pointerup', { target: wrapper, clientX: 300 }).stopped)
	assert.equal(win.listeners.has('pointerup'), false)
	assert.equal(containerEl.children[0].fire('pointerup').stopped, undefined, 'A native drag can end over the player')
	assert.equal(media.currentTime, 3664)
	assert.equal(slider.attributes.get('--bragi-elapsed'), '100%')
	assert.equal(media.paused, true)
	slider.fire('keydown', { key: 'Home' })
	toggle.fire('click')
	slider.fire('pointerdown', { clientX: 100 })
	assert.equal(media.paused, true)
	win.fire('pointerup', { clientX: 0 })
	assert.equal(media.currentTime, 0)
	assert.equal(media.paused, false)
	slider.fire('pointerdown', { clientX: 200 })
	win.fire('pointercancel')
	assert.equal(media.currentTime, 0)
	assert.equal(media.paused, false)
	for (const duration of [Infinity, NaN, 0, -1]) {
		media.duration = duration
		media.fire('durationchange')
		slider.fire('pointerdown', { clientX: 150 })
		assert.equal(slider.attributes.get('aria-disabled'), 'true')
		assert.equal(wrapper.dataset.bragiMediaGesture, undefined)
		assert.equal(media.currentTime, 0)
	}
	visible(false)
	assert.equal(media.controls, true)
	assert.equal(containerEl.children.length + media.listeners.size + timers.size + frames.size, 0)
	globalThis.OfflineAudioContext = class {
		decodeAudioData() {
			return { duration: 20, length: 64, numberOfChannels: 1, getChannelData: () => new Float32Array(64) }
		}
	}
	media.duration = 20
	media.paused = true
	visible(true)
	media.fire('loadedmetadata')
	assert.equal(timers.size + reads, 0, 'Visibility and metadata alone do not request audio')
	nodeEl.fire('pointerenter')
	assert.equal(timers.size, 1)
	nodeEl.fire('pointerleave')
	assert.equal(timers.size + reads, 0, 'A passing pointer does not trigger a read')
	containerEl.children[0].fire('focusin')
	await new Promise(resolve => setImmediate(resolve))
	assert.equal(reads, 1)
	assert.ok(containerEl.children[0].children[0].classList.contains('has-waveform'))
	visible(false)
	node.width = 600
	visible(true)
	assert.ok(containerEl.children[0].children[0].classList.contains('has-waveform'))
	assert.equal(reads, 1)
	visible(false)
	delete globalThis.OfflineAudioContext
	media.tagName = 'VIDEO'
	visible(true)
	assert.ok(containerEl.children[0].classList.contains('is-video'))
	wrapper.fire('error', { target: media })
	assert.equal(media.controls, true)
	assert.equal(containerEl.children.length, 0)
	stop()
	assert.equal(wrapper.listeners.size, 0)
	assert.equal(win.visibility, undefined)
}

async function waveChecks() {
	let reads = 0
	const queue = new tools.WaveformQueue({ vault: { readBinary() { reads++; return new ArrayBuffer(1) } } })
	const file = { path: 'recording.ogg', stat: { size: 22000, mtime: 1 } }
	const results = []
	const draw = bars => results.push(bars)
	const drain = () => new Promise(resolve => setImmediate(resolve))
	globalThis.OfflineAudioContext = class {
		decodeAudioData() {
			return { duration: 32, length: 500, numberOfChannels: 2, getChannelData: index => new Float32Array(500).fill(index, 250) }
		}
	}
	queue.request(file, 2000, 240, draw)
	queue.request({ ...file, stat: { size: 12 * 1024 * 1024 } }, 30, 240, draw)
	assert.equal(reads, 0)
	queue.request(file, 32, 240, draw)
	queue.request(file, 32, 240, draw)
	const cancel = queue.request(file, 32, 150, draw)
	cancel()
	await drain()
	assert.equal(reads, 1)
	assert.equal(results.length, 2)
	assert.equal(results[0].length, 80)
	assert.equal(results[0][0], 1)
	assert.equal(results[0][79], 17)
	for (let i = 1; i < 25; i++) queue.request({ ...file, path: i + '.ogg' }, 32, 240, draw)
	await drain()
	assert.equal(reads, 25)
	for (let i = 0; i < 25; i++) queue.request(i ? { ...file, path: i + '.ogg' } : file, 32, 300, draw)
	await drain()
	assert.equal(reads, 25, 'Changing width and revisiting 25 recordings must reuse samples')
	assert.equal(results.at(-1).length, 100)
	const beforeDisposal = results.length
	queue.request({ ...file, path: 'disposed.ogg' }, 32, 300, draw)
	queue.dispose()
	await drain()
	assert.equal(results.length, beforeDisposal, 'An in-flight decode cannot paint after disposal')
	delete globalThis.OfflineAudioContext
}

try {
	await frameAppearanceChecks()
	frameChecks()
	resizeChecks()
	textResizeChecks()
	resizeGuideChecks()
	await playerChecks()
	await waveChecks()
	const css = readFileSync('src/canvas-frame-media.css', 'utf8')
	for (const rule of ['stroke-dasharray: calc(4px * var(--bragi-inverse-scale)) calc(4px * var(--bragi-inverse-scale))',
		'vector-effect: non-scaling-stroke', 'opacity: 0.64', 'width: calc(20px * var(--bragi-inverse-scale))',
		'opacity: 0.23', 'clip-path: inset(0 calc(100% - var(--bragi-elapsed))', 'height: 56px']) assert.ok(css.includes(rule), rule)
	console.log('Frame geometry, safe viewport, native snap cleanup, resize transactions, playback and waveform budgets passed.')
} finally {
	await cleanup()
}
