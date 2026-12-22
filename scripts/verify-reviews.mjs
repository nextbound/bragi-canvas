import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Window } from 'happy-dom'
import { testRuntime } from './test-runtime.mjs'

const { module: { ReviewStore, ReviewUI, changes, readThread, participants, optionGrid, threadPosition, topClearance, BragiCanvas }, cleanup } =
	await testRuntime(`
		export {ReviewStore} from './src/reviews/store'
		export {ReviewUI} from './src/reviews/view'
		export {changes, readThread, participants} from './src/reviews/model'
		export {optionGrid, threadPosition, topClearance} from './src/reviews/layout'
		export {default as BragiCanvas} from './src/main'
	`)

const win = new Window()
globalThis.MutationObserver = win.MutationObserver
globalThis.CustomEvent = win.CustomEvent
const doc = win.document
const css = await readFile('src/styles.css', 'utf8')
const sheet = new win.CSSStyleSheet()
// Let the simulated DOM match the in-flight hover state at the current frame.
sheet.replaceSync(css.replaceAll(':hover', '.simulated-hover').replace('@media (prefers-reduced-motion: no-preference)', '@media all'))
doc.adoptedStyleSheets = [sheet]
const frames = new Map()
let counter = 0
win.requestAnimationFrame = fn => { frames.set(++counter, fn); return counter }
win.cancelAnimationFrame = id => frames.delete(id)
win.IntersectionObserver = class {
	constructor(notify) { this.notify = notify }
	observe(target) { this.notify([{ target, isIntersecting: true }]) }
	unobserve() {}
	disconnect() {}
}
async function flush(time = 0) {
	await new Promise(resolve => setImmediate(resolve))
	for (const [id, fn] of [...frames]) {
		if (!frames.has(id)) continue
		frames.delete(id)
		fn(time)
	}
}
const path = 'Tests/Opening.canvas'
const plugin = new BragiCanvas()
let disk
plugin.saveData = async data => { disk = structuredClone(data) }
const store = plugin.reviews
const ui = new ReviewUI(store)
const add = (parent, cls) => {
	const el = parent.appendChild(doc.createElement('div'))
	el.className = cls
	return el
}
const wrapper = add(doc.body, 'canvas-wrapper')
wrapper.getBoundingClientRect = () => new win.DOMRect(0, 0, 960, 720)
const canvasEl = add(wrapper, 'canvas')
const canvas = { wrapperEl: wrapper, canvasEl, nodes: new Map(), selection: new Set() }
const view = { canvas, file: { path } }
const target = { path, canvas, assertLive() {} }
const agent = { authorId: 'agent:1', name: 'Codex', agentKind: 'codex' }
const board = () => store.board(path)
const q = selector => wrapper.querySelector(selector)
const all = selector => [...wrapper.querySelectorAll(selector)]
const press = (key, el = doc.body, init = {}) => el.dispatchEvent(new win.KeyboardEvent('keydown', {
	key, bubbles: true, cancelable: true, ...init,
}))
function menu() {
	const el = add(wrapper, 'canvas-card-menu')
	for (const tool of ['cursor', 'hand']) add(el, 'canvas-card-menu-button').dataset.bragiTool = tool
	return el
}
function insert(id, x, y, file) {
	const nodeEl = add(canvasEl, 'canvas-node')
	const node = { id, nodeEl, x, y, width: 180, height: 120, getData: () => file ? { id, type: 'file', file } : { id, type: 'group' } }
	nodeEl.getBoundingClientRect = () => new win.DOMRect(node.x, node.y, node.width, node.height)
	canvas.nodes.set(id, node)
	return node
}
insert('frame', 100, 100)
const a = insert('a', 100, 110, 'A.png')
const b = insert('b', 310, 110, 'B.mov')
const c = insert('c', 100, 260, 'C.mp3')
const d = insert('d', 310, 260, 'D.jpg')
const anchor = { nodeId: 'frame', u: 1, v: 0 }
const options = [d, c, b, a].map(({ id }) => ({ nodeId: id, label: id }))
const create = { kind: 'create', text: 'Choose one', anchor, options }
const getThread = () => board().threads[0]
const clickNode = (el, drag = false) => {
	const init = { clientX: 140, clientY: 140, bubbles: true, cancelable: true, isPrimary: true, pointerId: 1 }
	el.dispatchEvent(new win.PointerEvent('pointerdown', init))
	if (drag) el.dispatchEvent(new win.PointerEvent('pointermove', { ...init, clientY: 190 }))
	el.dispatchEvent(new win.MouseEvent('click', init))
}
function input(text) {
	const el = q('textarea')
	el.value = text
	el.dispatchEvent(new win.Event('input'))
	return el
}

try {
	assert.equal(participants([]).length, 0)
	assert.equal(participants([{ messages: [{ authorId: 'local' }, { authorId: 'local' }] }]).length, 0)
	assert.equal(participants([{ messages: [agent, agent, ...[2, 3, 4, 5].map(authorId => ({ authorId, name: 'Agent' }))] }]).length, 5)
	const two = options.slice(2)
	assert.equal(optionGrid(canvas, two).columns, 2)
	assert.equal(optionGrid(canvas, [options[1], options[3]]).columns, 1)
	assert.deepEqual(optionGrid(canvas, options).ordered.map(o => o.nodeId), ['a', 'b', 'c', 'd'])
	assert.equal(topClearance(960), 70)
	assert.equal(topClearance(420), 124)
	assert.equal(topClearance(640, true), 124)
	assert.equal(topClearance(420, true), 178)
	for (const x of [0, 960]) for (const y of [0, 720]) {
		const pos = threadPosition({ width: 960, height: 720 }, { width: 336, height: 290 }, { x, y }, [])
		assert.ok(pos.x >= 6 && pos.x + 336 <= 954 && pos.y >= 70 && pos.y + 290 <= 642)
	}
	await assert.rejects(store.agent(target, { ...create, options: [two[0], two[0]] }, agent, 'bad'), /distinct/)
	await assert.rejects(store.local(target, { kind: 'caption', nodeId: 'frame', text: 'No', expectedRevision: 0 }), /media|image/)
	const question = await store.agent(target, create, agent, 'ask')
	const { threadId } = question
	assert.equal(question.revision, 1)
	assert.equal((await store.agent(target, create, agent, 'ask')).threadId, threadId)
	await assert.rejects(store.agent(target, { ...create, text: 'Different' }, agent, 'ask'), /already used/)
	const cursor = changes(board(), canvas, undefined, 1).nextCursor
	const beforeCaptions = board()
	await Promise.all([a, b, c].map(node => store.local(target, {
		kind: 'caption', nodeId: node.id, expectedRevision: 0, text: node.id.toUpperCase(),
	})))
	assert.equal(board().threads, beforeCaptions.threads, 'Caption writes share untouched threads')
	assert.equal(beforeCaptions.captions.length, 0)
	const page = changes(board(), canvas, cursor, 2)
	assert.equal(page.hasMore, true)
	assert.equal(changes(board(), canvas, page.nextCursor, 2).changes.length, 1)
	assert.equal(changes(board(), canvas, 'old:2', 2).reset, true)
	assert.equal(changes(board(), canvas, `${board().epoch}:999`, 2).reset, true)
	await assert.rejects(store.local(target, { kind: 'caption', nodeId: 'b', text: 'Overwrite', expectedRevision: 0 }), /conflict/)
	const oldMenu = menu()
	canvas.selection.add(d)
	ui.sync(view)
	await flush()
	assert.equal(all('.bragi-review-caption').length, 4)
	assert.equal(q('.is-audio').textContent, 'C')
	assert.equal(q('.is-audio').parentElement, c.nodeEl)
	assert.equal(q('.is-compact-audio'), null)
	c.height = 100
	c.nodeEl.classList.add('is-selected')
	await flush()
	assert.equal(q('.is-compact-audio')?.textContent, 'C')
	q('.is-compact-audio').click()
	assert.ok(q('input.is-compact-audio'))
	press('Escape', q('input.is-compact-audio'))
	c.height = 120
	c.nodeEl.classList.remove('is-selected')
	await flush()
	assert.equal(q('.is-compact-audio'), null)
	assert.equal(win.getComputedStyle(q('.bragi-review-caption')).fontWeight, '400')
	oldMenu.remove()
	menu()
	await win.happyDOM.waitUntilComplete()
	assert.equal(all('[data-bragi-tool=comment]').length, 1)
	assert.ok(q('[data-bragi-tool=hand] + [data-bragi-tool=comment]'))
	const size = selector => {
		const { width, height } = win.getComputedStyle(q(selector))
		return [width, height]
	}
	assert.deepEqual(size('.bragi-review-tool'), ['32px', '32px'])
	assert.deepEqual(size('.bragi-review-bubble'), ['24px', '24px'])
	assert.deepEqual(size('.bragi-review-marker'), ['36px', '36px'])
	assert.deepEqual(size('.bragi-review-marker .bragi-avatar[data-agent=codex] img'), ['11px', '11px'])
	assert.match(q('.bragi-review-bubble').style.getPropertyValue('--bragi-comment-icon'), /stroke-width=\\"1\.375\\"/)
	const other = doc.body.appendChild(doc.createElement('input'))
	press('c', other)
	press('c', doc.body, { isComposing: true })
	assert.equal(wrapper.dataset.bragiCommentActive, undefined)
	press('c')
	assert.equal(wrapper.dataset.bragiCommentActive, 'true')
	assert.equal(q('.bragi-review-hint .bragi-review-label').textContent, 'Click to comment')
	assert.match(wrapper.style.getPropertyValue('--bragi-comment-cursor'), /url\(.*\) 2 18, crosshair$/, 'The hotspot stays on the lower-left tip')
	const cursorSvg = new win.DOMParser().parseFromString(await readFile('src/icons/canvas-comment-cursor.svg', 'utf8'), 'image/svg+xml')
	const bubble = cursorSvg.documentElement
	assert.equal(bubble.getAttribute('width'), '20')
	assert.equal(bubble.getAttribute('height'), '20')
	assert.equal(bubble.getAttribute('viewBox'), '0 0 32 32')
	assert.equal(cursorSvg.querySelectorAll('path').length, 1, 'The bubble replaces the arrow')
	assert.equal(cursorSvg.querySelector('path').getAttribute('fill'), 'white')
	assert.equal(cursorSvg.querySelector('path').getAttribute('stroke'), '#171719')
	assert.equal(cursorSvg.querySelectorAll('g[fill="#171719"] circle').length, 3)
	assert.equal(q('.bragi-review-count').textContent, '1')
	assert.equal(win.getComputedStyle(q('.bragi-review-title')).fontWeight, '400')
	assert.equal(win.getComputedStyle(q('.bragi-review-title')).fontSize, '13px')
	assert.equal(q('.bragi-review-item').hasAttribute('aria-label'), false, 'No duplicated Obsidian tooltip')
	assert.equal(q('.bragi-review-item .bragi-review-preview').textContent, create.text)
	assert.equal(q('.bragi-review-item .bragi-review-next'), null)
	const pin = q('.bragi-review-marker')
	// At large translations the old scale on the hit box threw the marker
	// completely out from under a stationary pointer. Exercise the real CSS
	// target and event listeners across repeated enter/leave cycles.
	const frameNode = canvas.nodes.get('frame')
	frameNode.x = 638
	frameNode.nodeEl.classList.add('is-dragging')
	await win.happyDOM.waitUntilComplete()
	await flush()
	const transform = pin.style.transform
	assert.match(transform, /translate\(800px,/)
	const oldLocation = new win.DOMMatrix().scale(1.06).translate(800, 82)
	assert.ok(oldLocation.e - 800 > 36)
	for (let cycle = 0; cycle < 20; cycle++) {
		pin.classList.add('simulated-hover')
		pin.dispatchEvent(new win.PointerEvent('pointerenter', { pointerType: 'mouse' }))
		const tip = q('.bragi-review-peek')
		assert.ok(tip)
		assert.equal(win.getComputedStyle(tip).pointerEvents, 'none')
		assert.notEqual(win.getComputedStyle(pin).getPropertyValue('scale'), '1.06')
		assert.equal(win.getComputedStyle(pin.querySelector('.bragi-review-avatar')).getPropertyValue('scale'), '1.06')
		pin.dispatchEvent(new win.PointerEvent('pointerenter', { pointerType: 'mouse' }))
		assert.equal(tip, q('.bragi-review-peek'))
		assert.equal(pin.style.transform, transform)
		pin.classList.remove('simulated-hover')
		pin.dispatchEvent(new win.PointerEvent('pointerleave'))
		assert.equal(q('.bragi-review-peek'), null)
	}
	frameNode.x = 100
	pin.dispatchEvent(new win.PointerEvent('pointerenter', { pointerType: 'mouse' }))
	assert.equal(q('.bragi-review-peek .bragi-review-preview').textContent, create.text)
	assert.equal(q('.bragi-review-panel'), null)
	pin.dispatchEvent(new win.PointerEvent('pointerleave'))
	assert.equal(q('.bragi-review-peek'), null)
	pin.click()
	assert.equal(pin.getAttribute('aria-expanded'), 'true')
	assert.ok(q('.bragi-review-panel'))
	pin.click()
	assert.equal(q('.bragi-review-panel'), null)
	assert.equal(pin.getAttribute('aria-expanded'), 'false')
	assert.ok(q('.bragi-review-list'))
	// Only part of the frame intersects the viewport. Its anchor is off screen.
	frameNode.width = 1500
	let pan
	canvas.panTo = (x, y) => { pan = [x, y] }
	q('.bragi-review-item').click()
	assert.deepEqual(pan, [1600, 100])
	assert.equal(q('.bragi-review-panel').hidden, true, 'Do not open a duplicate panel in the list')
	assert.equal(q('.bragi-review-list .bragi-review-editor'), null)
	frameNode.width = 180
	await flush()
	assert.equal(q('.bragi-review-panel').hidden, false)
	assert.ok(q('.bragi-review-item[aria-current=true]'))
	assert.equal(q('.bragi-review-list').parentElement, q('.bragi-review-panel').parentElement)
	assert.ok(q('.bragi-review-panel .bragi-review-editor'))
	q('.bragi-review-marker').click()
	assert.equal(q('.bragi-review-panel'), null)
	assert.equal(q('.bragi-review-item[aria-current=true]'), null)
	// When the pin is under the list, reserve space for both surfaces and
	// keep the user's existing zoom and selection intact.
	frameNode.x = 640
	q('.bragi-review-list').getBoundingClientRect = () => new win.DOMRect(608, 70, 336, 290)
	Object.assign(canvas, { x: 0, y: 0, zoom: 1, scale: 2, markViewportChanged() {}, requestFrame() {} })
	q('.bragi-review-item').click()
	await flush(0)
	assert.equal(canvas.tx, 0, 'No teleport on the initial frame')
	await flush(120)
	assert.equal(canvas.tx, (820 + (480 - 132) / 2) / 2)
	assert.equal(canvas.ty, 50)
	await flush(240)
	assert.equal(canvas.tZoom, 1)
	assert.equal(canvas.tx, 820 + (480 - 132) / 2)
	assert.equal(canvas.ty, 100)
	assert.deepEqual([...canvas.selection], [d])
	press('Escape')
	canvas.nodes.delete('frame')
	frameNode.nodeEl.remove()
	await win.happyDOM.waitUntilComplete()
	assert.equal(q('.bragi-review-item').dataset.missing, 'true')
	q('.bragi-review-item').click()
	assert.equal(q('.bragi-review-warning').textContent, 'Target unavailable')
	assert.ok(q('.bragi-review-header [aria-label="Delete thread"]'))
	assert.equal(q('.bragi-review-list .bragi-review-panel'), null)
	press('Escape')
	frameNode.x = 100
	canvas.nodes.set('frame', frameNode)
	canvasEl.appendChild(frameNode.nodeEl)
	await win.happyDOM.waitUntilComplete()
	await flush()
	assert.equal(q('.bragi-review-item').dataset.missing, 'false')
	assert.ok(q('.bragi-review-marker'))
	// The review listener runs on the document before a seek/resize can
	// handle Escape at its focused control. Do not dismiss both modes.
	for (const gesture of ['seek', 'resize']) {
		wrapper.dataset.bragiMediaGesture = gesture
		const control = add(a.nodeEl, gesture === 'seek' ? 'bragi-player-seek' : 'bragi-resize-handle')
		assert.equal(press('Escape', control), true)
		clickNode(a.nodeEl)
		assert.equal(wrapper.dataset.bragiCommentActive, 'true')
		assert.equal(q('.bragi-review-panel'), null)
		delete wrapper.dataset.bragiMediaGesture
		// The handle can still have focus after pointer capture is released.
		assert.equal(press('Escape', control), false)
		assert.equal(wrapper.dataset.bragiCommentActive, undefined)
		control.remove()
		press('c')
	}
	q('.bragi-review-title').click()
	assert.equal(q('.bragi-review-title').getAttribute('aria-expanded'), 'false')
	assert.equal(all('.bragi-review-people .bragi-review-avatar').length, 1)
	assert.deepEqual(size('.bragi-review-people .bragi-avatar[data-agent=codex] img'), ['11px', '11px'])
	wrapper.dispatchEvent(new win.CustomEvent('bragi:comment-exit'))
	assert.equal(q('.bragi-review-list'), null)
	assert.equal(wrapper.style.getPropertyValue('--bragi-comment-cursor'), '')
	q('.bragi-review-marker').click()
	await flush()
	assert.equal(all('.bragi-review-option').length, 4)
	assert.equal(q('.bragi-review-send').disabled, true)
	const editor = input('Hold <img src=x> a beat.')
	press('Enter', editor, { isComposing: true })
	editor.dispatchEvent(new win.Event('compositionstart'))
	assert.equal(press('Enter', editor), true, 'An IME commit must not submit the reply')
	assert.equal(press('Escape', editor), true, 'The IME handles cancellation')
	editor.dispatchEvent(new win.Event('compositionend'))
	await flush()
	assert.equal(getThread().revision, 1)
	press('Enter', editor)
	await flush()
	assert.equal(getThread().revision, 2)
	assert.equal(getThread().selectedOptionId, null)
	assert.equal(all('.bragi-review-message img').length, 0)
	assert.equal(all('.bragi-review-history img').length, 2)
	assert.deepEqual(size('.bragi-review-history .bragi-avatar[data-agent=local] img'), ['11px', '11px'])
	assert.equal(all('.bragi-review-message').at(-1).textContent, 'Hold <img src=x> a beat.')
	clickNode(a.nodeEl, true)
	for (const cls of ['canvas-node-resizer', 'canvas-node-connection-point', 'canvas-interaction-path',
		'bragi-player-controls', 'bragi-waveform', 'bragi-resize-handle', 'bragi-player-seek']) {
		clickNode(add(a.nodeEl, cls))
	}
	canvasEl.classList.add('is-connecting')
	clickNode(a.nodeEl)
	canvasEl.classList.remove('is-connecting')
	wrapper.classList.add('is-dragging')
	clickNode(a.nodeEl)
	wrapper.classList.remove('is-dragging')
	// A captured pointer can stop on another node just as a gesture begins.
	a.nodeEl.dispatchEvent(new win.PointerEvent('pointerdown', {
		clientX: 140, clientY: 140, bubbles: true, isPrimary: true, pointerId: 1,
	}))
	wrapper.dataset.bragiMediaGesture = 'seek'
	a.nodeEl.dispatchEvent(new win.MouseEvent('click', { clientX: 140, clientY: 140, bubbles: true }))
	delete wrapper.dataset.bragiMediaGesture
	await flush()
	assert.equal(getThread().revision, 2)
	q('.bragi-review-option').click()
	await flush()
	const firstChoice = question.options.find(o => o.nodeId === 'a').id
	assert.equal(getThread().selectedOptionId, firstChoice)
	assert.equal(q('.bragi-review-outline').dataset.agent, 'codex')
	q('[aria-label="Change choice"]').click()
	clickNode(a.nodeEl)
	await flush()
	assert.equal(getThread().selectedOptionId, firstChoice)
	q('[aria-label="Change choice"]').click()
	clickNode(b.nodeEl)
	await flush()
	assert.equal(getThread().messages.at(-1).choice.nodeId, 'b')
	assert.equal(getThread().messages.at(-1).choice.labelSnapshot, 'B')
	assert.deepEqual([...canvas.selection], [d])
	b.x = 20
	const editB = () => all('.bragi-review-caption').find(el => el.textContent === 'B').click()
	editB()
	assert.equal(q('input').parentElement, b.nodeEl)
	assert.equal(win.getComputedStyle(b.nodeEl.querySelector('button.bragi-review-caption')).display, 'none')
	q('input').dispatchEvent(new win.Event('compositionstart'))
	press('Enter', q('input'))
	assert.ok(q('input'))
	q('input').dispatchEvent(new win.Event('compositionend'))
	q('input').value = 'Cancel'
	press('Escape', q('input'))
	await flush()
	editB()
	q('input').value = 'New caption'
	press('Enter', q('input'))
	await flush()
	assert.equal(getThread().messages.at(-1).choice.labelSnapshot, 'B')
	assert.equal(readThread(board(), canvas, threadId).options.find(o => o.nodeId === 'b').label, 'New caption')
	canvas.nodes.delete('b')
	assert.equal(readThread(board(), canvas, threadId).options.find(o => o.nodeId === 'b').missing, true)
	await assert.rejects(store.local(target, { kind: 'choose', expectedRevision: getThread().revision, threadId, optionId: getThread().selectedOptionId }), /unavailable/)
	canvas.nodes.set('b', b)
	q('.bragi-review-header [aria-label="Delete thread"]').click()
	press('Escape')
	assert.ok(q('.bragi-review-confirm').hidden)
	q('.bragi-review-header [aria-label="Delete thread"]').click()
	q('.bragi-review-delete').click()
	await flush()
	assert.equal(q('.bragi-review-panel'), null)
	assert.equal(board().captions.length, 3)
	assert.equal((await store.agent(target, create, agent, 'ask')).kind, 'deleted')
	assert.equal(changes(board(), canvas, cursor, 25).changes.at(-1).kind, 'deleted')
	assert.ok(!JSON.stringify(disk._reviews).includes('Hold <img'))
	press('c')
	clickNode(a.nodeEl)
	await flush()
	assert.equal(wrapper.dataset.bragiCommentActive, 'true')
	assert.equal(q('textarea').placeholder, 'Add a comment…')
	press('Enter', input('   '))
	assert.equal(board().threads.length, 0)
	press('Enter', input('Owner comment'))
	await flush()
	assert.equal(getThread().messages[0].authorId, 'local')
	assert.equal(getThread().anchor.v, 0.25)
	const reply = input('Long line\n'.repeat(30))
	press('Enter', reply)
	await flush()
	assert.equal(getThread().messages.length, 2)
	press('Escape', reply)
	press('Escape')
	assert.equal(q('.bragi-review-panel'), null)
	const ownerPin = q('.bragi-review-marker')
	ownerPin.dispatchEvent(new win.PointerEvent('pointerenter', { pointerType: 'mouse' }))
	assert.equal(q('.bragi-review-peek .bragi-review-preview').textContent, 'Owner comment')
	assert.equal(q('.bragi-review-peek .bragi-review-status').textContent, '1 reply')
	ownerPin.click()
	assert.equal(q('.bragi-review-peek'), null)
	ownerPin.click()
	press('c')
	assert.equal(q('.bragi-review-item .bragi-review-status').textContent, '1 reply')
	q('.bragi-review-title').click()
	assert.equal(all('.bragi-review-people .bragi-review-avatar').length, 0)
	const frozenRow = q('.bragi-review-item')
	const frozenSummary = q('.bragi-review-item .bragi-review-status')
	const beforeReplies = getThread()
	for (let i = 1; i <= 4; i++) {
		await store.agent(target, {
			kind: 'reply', threadId: getThread().threadId, expectedRevision: getThread().revision, text: 'Following',
		}, { authorId: `agent:${i}`, name: 'Agent' }, `follow-${i}`)
	}
	assert.equal(all('.bragi-review-people .bragi-review-avatar').length, 3)
	assert.equal(q('.bragi-review-overflow').textContent, '+2')
	assert.equal(beforeReplies.messages.length, 2, 'Published messages are immutable')
	assert.equal(q('.bragi-review-item .bragi-review-status'), frozenSummary, 'Collapsed rows are not rebuilt')
	q('.bragi-review-title').click()
	assert.equal(q('.bragi-review-item'), frozenRow)
	assert.equal(q('.bragi-review-item .bragi-review-status').textContent, '5 replies')
	q('.bragi-review-title').click()
	// A second pin on the background is fixed to the board, not the screen.
	const nodesBefore = canvas.nodes.size
	clickNode(canvasEl, true)
	assert.equal(q('.bragi-review-panel'), null)
	clickNode(canvasEl)
	assert.equal(q('textarea').placeholder, 'Add a comment…')
	assert.equal(wrapper.dataset.bragiCommentActive, 'true')
	press('Enter', input('Canvas note'))
	await flush()
	assert.equal(wrapper.dataset.bragiCommentActive, 'true')
	const free = board().threads[1]
	assert.deepEqual(free.anchor, { x: -170, y: -110 })
	assert.equal(canvas.nodes.size, nodesBefore)
	assert.equal(readThread(board(), canvas, free.threadId).anchor.missing, false)
	assert.equal(all('.bragi-review-marker').length, 2)
	canvas.x = 20
	canvas.scale = 1
	canvasEl.classList.add('is-panning')
	await win.happyDOM.waitUntilComplete()
	await flush()
	assert.equal(q('.bragi-review-marker[aria-expanded=true]').style.transform, 'translate(272px, 232px)')
	const slides = []
	const animate = win.HTMLElement.prototype.animate
	win.HTMLElement.prototype.animate = (keyframes, settings) => slides.push({ keyframes, settings })
	q('.bragi-review-title').click()
	assert.equal(all('.bragi-review-item')[1], frozenRow, 'A new thread preserves existing rows and order')
	const unchangedSummary = frozenRow.querySelector('.bragi-review-status')
	await store.local(target, { kind: 'caption', nodeId: 'c', text: 'New audio label', expectedRevision: 1 })
	assert.equal(frozenRow.querySelector('.bragi-review-status'), unchangedSummary)
	q('.bragi-review-panel').getBoundingClientRect = () => new win.DOMRect(420, 218, 336, 210)
	all('.bragi-review-item')[1].click()
	assert.equal(slides.length, 1)
	assert.notEqual(slides[0].keyframes[0].translate, slides[0].keyframes[1].translate)
	assert.equal(slides[0].settings.duration, 210)
	win.HTMLElement.prototype.animate = animate
	await store.local(target, { kind: 'delete', threadId: free.threadId, expectedRevision: free.revision })
	q('[data-bragi-tool=hand]').click()
	assert.equal(wrapper.dataset.bragiCommentActive, undefined)
	ui.sync(null)
	press('c')
	assert.equal(q('.bragi-review-layer'), null)
	assert.equal(q('[data-bragi-tool=comment]'), null)

	// Settings writes queued during a review commit must retain the durable record.
	const caption = store.local(target, { kind: 'caption', nodeId: 'a', text: '', expectedRevision: 1 })
	await Promise.resolve()
	await Promise.all([caption, plugin.saveSettings()])
	assert.equal(disk._reviews.boards[0].captions.find(c => c.nodeId === 'a').revision, 2)
	assert.ok(!('_reviews' in plugin.settings))
	const legacy = new ReviewStore(async () => {})
	legacy.restore(disk._reviews)
	assert.deepEqual(await legacy.getNotes(target), { markdown: '', notesVersion: null })
	const saves = await Promise.allSettled([store.saveNotes(target, null, 'Human'), store.saveNotes(target, null, 'Agent')])
	assert.deepEqual(saves.map(result => result.status), ['fulfilled', 'rejected'])
	assert.equal(saves[1].reason.latest.markdown, 'Human')
	const notes = await store.getNotes(target)
	assert.deepEqual(await store.saveNotes(target, notes.notesVersion, notes.markdown), notes)
	await plugin.saveSettings()
	const restored = new ReviewStore(async () => {})
	restored.restore(JSON.parse(JSON.stringify(disk._reviews)))
	assert.equal(restored.board(path).threads.length, 1)
	assert.equal(restored.board('Copy.canvas').threads.length, 0)
	assert.deepEqual(await restored.getNotes(target), notes)
	assert.equal(restored.board('Copy.canvas').notes, undefined)
	await restored.move('Tests', 'Shots')
	assert.deepEqual(restored.board('Shots/Opening.canvas').notes, notes)
	assert.equal(restored.board(path).notes, undefined)
	assert.equal(restored.board('Shots/Opening.canvas').threads.length, 1)
	await restored.move('Shots/Opening.canvas')
	assert.equal(restored.board('Shots/Opening.canvas').threads.length, 0)
	assert.equal(restored.board('Shots/Opening.canvas').notes, undefined)
	const broken = new ReviewStore(async () => { throw new Error('Disk full') })
	await assert.rejects(broken.local(target, create), /Disk full/)
	assert.equal(broken.board(path).threads.length, 0)
	broken.restore(disk._reviews)
	const published = broken.board(path)
	const prior = structuredClone(published)
	const original = published.threads[0]
	for (const action of [
		{ kind: 'reply', threadId: original.threadId, expectedRevision: original.revision, text: 'Not saved' },
		{ kind: 'delete', threadId: original.threadId, expectedRevision: original.revision },
		{ kind: 'caption', nodeId: 'a', text: 'Not saved', expectedRevision: 2 },
	]) {
		await assert.rejects(broken.local(target, action), /Disk full/)
		assert.deepEqual(broken.board(path), prior)
	}
	await assert.rejects(broken.saveNotes(target, notes.notesVersion, 'Draft'), /Disk full/)
	assert.deepEqual(await broken.getNotes(target), notes)
	broken.restore({ version: 2 })
	await assert.rejects(broken.getNotes(target), /unavailable/)
	await assert.rejects(broken.saveNotes(target, null, 'Draft'), /unavailable/)
	assert.throws(() => broken.board(path), /unavailable/)
	console.log('Reviews: DOM, composer, choice identity, media captions, persistence, retries, pagination and tombstones passed.')
} finally {
	ui.stop()
	await win.happyDOM.close()
	await cleanup()
}
