import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import { testRuntime } from './test-runtime.mjs'

const host = new Window()
const { document, HTMLElement, MutationObserver, CustomEvent, Event } = host
const stylesheet = new host.CSSStyleSheet()
stylesheet.replaceSync('.canvas-controls, .canvas-control-group { pointer-events: none; } .canvas-wrapper { --bragi-hover: #eee; }\n' +
	readFileSync('src/styles.css', 'utf8').replaceAll(':hover', '.simulated-hover'))
document.adoptedStyleSheets = [stylesheet]
const runtime = await testRuntime(`
	export { Modal, Setting } from 'obsidian'
	export { CanvasChrome } from './src/ui/canvas-chrome'
	export { ReviewUI } from './src/reviews/view'
	export { ReviewStore } from './src/reviews/store'
	export { agentAuthor } from './src/reviews/identity'
	export { McpPresence, getSessionIdentity } from './src/mcp-presence'
	export { invitationPrompt, renderInvitation } from './src/ui/mcp-invitation'
	export { default as Plugin } from './src/main'
`)
const { Modal, Setting, CanvasChrome, McpPresence, getSessionIdentity, invitationPrompt, renderInvitation, Plugin } = runtime.module

// Minimal Obsidian DOM extensions; animation frames advance only on demand.
const frames = new Map()
let frame = 0
let clipboard
const win = {
	requestAnimationFrame(fn) { frames.set(++frame, fn); return frame },
	cancelAnimationFrame(id) { frames.delete(id) },
	navigator: { clipboard: { writeText: async value => { clipboard = value } } },
	setTimeout: () => 1,
}
function tick() {
	const batch = [...frames.values()]
	frames.clear()
	batch.forEach(fn => fn())
}
Object.assign(globalThis, {
	MutationObserver, CustomEvent,
	ResizeObserver: class { constructor(fn) { this.fn = fn } observe() { this.fn() } disconnect() {} },
})
function createChild(tag, { cls, text, attr } = {}) {
	const el = this.ownerDocument.createElement(tag)
	if (cls) el.className = cls
	if (text) el.textContent = text
	for (const [key, value] of Object.entries(attr ?? {})) el.setAttribute(key, value)
	return this.appendChild(el)
}
Object.assign(HTMLElement.prototype, {
	win,
	createEl: createChild,
	createDiv(opts) { return createChild.call(this, 'div', opts) },
	createSpan(opts) { return createChild.call(this, 'span', opts) },
	addClass(...names) { this.classList.add(...names) },
	removeClass(...names) { this.classList.remove(...names) },
	toggleClass(name, on) { this.classList.toggle(name, on) },
	setText(text) { this.textContent = text },
	empty() { this.replaceChildren() },
	setCssProps(props) { for (const [k, v] of Object.entries(props)) this.style.setProperty(k, v) },
})
const modal = document.body.createDiv()
Object.assign(Modal.prototype, {
	modalEl: modal, titleEl: modal.createDiv(), contentEl: modal.createDiv(),
	open() { this.onOpen?.() }, close() { this.onClose?.() },
})
let description
Object.assign(Setting.prototype, {
	controlEl: document.body.createDiv(),
	setName() { return this },
	setDesc(text) { description = text; return this },
})

const app = { workspace: { getLeavesOfType: () => leaves }, commands: {
	executeCommandById(id) { commands.push(id); return true },
} }
const commands = []
let help = 0
let invites = 0
function board(path) {
	const wrapper = document.body.createDiv({ cls: 'canvas-wrapper' })
	Object.defineProperties(wrapper, { clientWidth: { value: 1000 }, clientHeight: { value: 700 } })
	const controls = wrapper.createDiv({ cls: 'canvas-controls' })
	const history = controls.createDiv({ cls: 'canvas-control-group' })
	let position = 1
	const syncHistory = () => {
		history.children[0].classList.toggle('is-disabled', position === 0)
		history.children[1].setAttribute('aria-disabled', String(position === 1))
	}
	for (const name of ['Undo', 'Redo', 'Zoom in', 'Zoom out', 'Reset zoom', 'Zoom to fit', 'Canvas settings', 'Canvas help']) {
		const parent = name === 'Undo' || name === 'Redo' ? history : controls
		const control = parent.createDiv({ cls: 'canvas-control-item', attr: { 'aria-label': name } })
		if (name === 'Canvas help') control.onclick = () => help++
		if (parent === history) control.onclick = () => {
			position += name === 'Undo' ? -1 : 1
			syncHistory()
		}
	}
	syncHistory()
	const bar = wrapper.createDiv({ cls: 'canvas-card-menu' })
	for (let i = 0; i < 3; i++) bar.createDiv({ cls: 'canvas-card-menu-button mod-draggable' })
	const canvas = {
		wrapperEl: wrapper, canvasEl: wrapper.createDiv(), moverEl: document.createElement('div'),
		x: 20, y: -50, zoom: 0, scale: 1, frames: 0,
		markViewportChanged() { this.frames++ }, requestFrame: async () => {},
		selection: new Set(['mine']),
		nodes: new Map([['a', { x: 100, y: 120, width: 200, height: 100 }], ['b', { x: 800, y: 80, width: 200, height: 200 }]]),
	}
	return { view: { canvas, file: { path } }, wrapper, path, canvas, assertLive() {}, position: () => position }
}
const a = board('A.canvas'), b = board('B.canvas')
const leaves = [a, b]
const paths = new Set([a.path, b.path])
const presence = new McpPresence(path => paths.has(path))
const chrome = new CanvasChrome()
const reviews = new runtime.module.ReviewStore(async () => {})
const reviewUI = new runtime.module.ReviewUI(reviews)
let active = a.canvas
const manifest = { id: 'bragi-canvas', name: 'Bragi Canvas', version: '9.8.7', author: 'Nextbound' }
const options = { app, presence, manifest, reviews, active: () => active, invite: () => invites++ }
const one = selector => a.wrapper.querySelector(selector)
const all = selector => [...a.wrapper.querySelectorAll(selector)]
const escape = () => document.body.dispatchEvent(new host.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' }))

try {
	chrome.sync(options)
	chrome.sync(options)
	assert.equal(all('.bragi-chrome').length, 1)
	assert.equal(all('.bragi-avatar').length, 1)
	assert.equal(all('[data-bragi-control]').length, 6)
	assert.equal(one('[data-bragi-control="reset"]').textContent, '100%')
	const top = one('[data-bragi-control="undo"]')
	const bottom = one('[data-bragi-tool="cursor"]')
	const topStyle = host.getComputedStyle(top)
	const bottomStyle = host.getComputedStyle(bottom)
	assert.equal(top.dataset.tooltipPosition, 'bottom')
	assert.equal(topStyle.getPropertyValue('--icon-size'), '18px')
	assert.equal(topStyle.transition, bottomStyle.transition)
	assert.equal(topStyle.width, '32px')
	const read = selector => host.getComputedStyle(one(selector))
	for (const selector of ['.bragi-view-controls', '.bragi-file-trigger', '.bragi-people']) {
		assert.equal(read(selector).height, '46px', selector)
		assert.equal(read(selector).borderRadius, '14px', selector)
	}
	assert.equal(read('.bragi-file-trigger').width, '46px')
	assert.equal(read('.bragi-people').paddingLeft, '8px')
	assert.equal(read('.bragi-people').paddingRight, '8px')
	const tray = read('.bragi-view-controls')
	assert.equal(tray.width, '217px')
	for (const inset of [tray.paddingLeft, tray.paddingRight, tray.paddingTop, tray.paddingBottom]) {
		assert.equal(inset, '7px')
	}
	assert.equal(Number.parseInt(tray.width) - 2 * Number.parseInt(tray.paddingLeft), 5 * 32 + 42 + 1)
	assert.equal(Number.parseFloat(read('.bragi-view-controls').gap), 0)
	assert.equal(read('.bragi-card-menu-ready').height, '46px')
	assert.equal(read('[data-bragi-control="reset"]').fontWeight, '400')
	assert.equal(read('[data-bragi-control="redo"]').pointerEvents, 'none')
	assert.notEqual(topStyle.color, read('[data-bragi-control="redo"]').color)
	for (const [action, value] of [['undo', 0], ['redo', 1]]) {
		const control = one(`[data-bragi-control="${action}"]`)
		assert.equal(host.getComputedStyle(control).pointerEvents, 'auto')
		const enabledColor = host.getComputedStyle(control).color
		const initial = host.getComputedStyle(control).backgroundColor
		control.classList.add('simulated-hover')
		assert.notEqual(host.getComputedStyle(control).backgroundColor, initial)
		control.click()
		assert.equal(a.position(), value, 'The original history handler must run exactly once')
		assert.equal(host.getComputedStyle(control).pointerEvents, 'none')
		assert.notEqual(host.getComputedStyle(control).color, enabledColor)
		assert.equal(host.getComputedStyle(control).backgroundColor, initial)
		control.classList.remove('simulated-hover')
	}
	assert.equal(host.getComputedStyle(one('[data-bragi-control="reset"]')).width, '42px')
	assert.equal(host.getComputedStyle(one('.bragi-stack .bragi-avatar')).width, '25px')
	assert.equal(host.getComputedStyle(one('.bragi-stack .bragi-avatar img')).width, '11px')
	assert.equal(all('.bragi-card-extra').length, 2)
	one('.bragi-card-extra').click()
	one('.bragi-expand').click()
	assert.deepEqual(all('.bragi-people-menu .bragi-file-action').map(el => el.textContent), ['Invite an agent', 'Canvas notes'])
	one('.bragi-invite').click()
	assert.equal(invites, 2)
	one('.bragi-file-trigger').click()
	assert.equal(read('.bragi-file-action').fontWeight, '400')
	assert.equal(read('.bragi-file-action').height, '38px')
	assert.equal(all('.bragi-file-action[aria-label]').length, 0)
	assert.deepEqual(all('.bragi-file-action').map(el => el.textContent), [
		'Import canvas…', 'Export canvas…', 'Canvas help', 'What’s new', 'Check for updates', 'About Bragi Canvas',
	])
	assert.equal(all('.bragi-file-divider').length, 2)
	one('.bragi-expand').click()
	assert.equal(one('.bragi-file-menu'), null)
	escape()
	assert.equal(one('.bragi-chrome-menu'), null)
	one('.bragi-file-trigger').click()
	document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
	assert.equal(one('.bragi-chrome-menu'), null)
	const urls = []
	window.open = url => urls.push(url)
	for (const index of [0, 1, 2, 3, 4, 5]) {
		one('.bragi-file-trigger').click()
		all('.bragi-file-action')[index].click()
		if (!index) modal.querySelector('.mod-cta').click()
	}
	assert.equal(help, 1)
	assert.deepEqual(urls, ['https://www.bragi.now/changelog'])
	const nativeHelp = one('[aria-label="Canvas help"]')
	nativeHelp.removeAttribute('aria-label')
	one('.bragi-file-trigger').click()
	all('.bragi-file-action')[2].click()
	assert.equal(urls.at(-1), 'https://obsidian.md/help/plugins/canvas')
	nativeHelp.setAttribute('aria-label', 'Canvas help')
	assert.deepEqual(commands, ['bragi-canvas:bragi-import-merge', 'bragi-canvas:bragi-export-canvas', 'bragi-canvas:bragi-check-for-updates'])
	assert.match(modal.textContent, /9\.8\.7/)
	assert.match(modal.textContent, /Made by Nextbound/)

	reviewUI.sync(a.view)
	reviewUI.sync(a.view)
	assert.equal(all('[data-bragi-tool=comment]').length, 1)
	const comment = one('[data-bragi-tool=hand] + [data-bragi-tool=comment]')
	comment.click()
	await host.happyDOM.waitUntilComplete()
	assert.equal(one('.bragi-interaction-tool.is-active'), comment)
	assert.equal(all('.bragi-interaction-tool.is-active').length, 1)
	assert.ok(one('.bragi-review-list'))
	const title = one('.bragi-review-title')
	title.classList.add('simulated-hover')
	assert.equal(read('.bragi-review-title').backgroundColor, 'transparent')
	title.click()
	assert.equal(title.getAttribute('aria-expanded'), 'false')
	assert.equal(read('.bragi-review-title').backgroundColor, 'transparent')
	title.click()
	assert.equal(title.getAttribute('aria-expanded'), 'true')
	title.classList.remove('simulated-hover')
	one('.bragi-file-trigger').click()
	escape()
	assert.equal(one('.bragi-file-menu'), null)
	assert.ok(one('.bragi-review-list'), 'Escape closes the topmost menu only')
	assert.ok(one('[data-bragi-viewport-edge="top"]'))
	assert.ok(one('[data-bragi-viewport-edge="bottom"]'))
	a.canvas.zIndexCounter = 40
	one('.canvas-card-menu').style.zIndex = String(a.canvas.zIndexCounter)
	one('[data-bragi-tool="hand"]').click()
	assert.equal(one('.bragi-review-list'), null)
	assert.equal(a.wrapper.dataset.bragiCommentActive, undefined)
	assert.ok(Number(one('.canvas-card-menu').style.zIndex) > Number(a.canvas.moverEl.style.zIndex))
	assert.equal(one('.is-active').dataset.bragiTool, 'hand')
	assert.equal(b.wrapper.querySelector('.is-active').dataset.bragiTool, 'cursor')
	one('.mod-draggable').dispatchEvent(new Event('pointerdown', { bubbles: true }))
	assert.equal(one('.is-active').dataset.bragiTool, 'cursor')
	assert.equal(one('.canvas-card-menu').style.zIndex, String(a.canvas.zIndexCounter))
	reviewUI.stop()

	const sessions = ['codex', 'claude-code', 'Grok Build', 'chatgpt'].map((name, index) => {
		const session = { selection: new WeakMap() }
		presence.initialize(session, name)
		presence.begin(session)(a, { nodeId: index ? 'b' : 'a' })
		assert.equal(all('.bragi-stack .bragi-avatar').length, Math.min(4, index + 2))
		return session
	})
	const [first, second] = sessions
	assert.deepEqual(runtime.module.agentAuthor(first), {
		authorId: getSessionIdentity(first).id, name: 'Codex', agentKind: 'codex',
	})
	assert.deepEqual(Object.keys(getSessionIdentity(first)).sort(), ['id', 'kind', 'name'])
	assert.equal(getSessionIdentity(), undefined)
	assert.equal(one('.bragi-overflow').textContent, '+1')
	one('.bragi-overflow').click()
	assert.equal(all('.bragi-member').length, 5)
	escape()
	assert.equal(b.wrapper.querySelectorAll('.bragi-avatar').length, 1)
	const codex = () => one('.bragi-stack [data-agent="codex"]').parentElement
	codex().dispatchEvent(new Event('pointerenter'))
	tick()
	const marker = one('.bragi-agent-marker.is-node')
	assert.ok(marker)
	const updates = new MutationObserver(() => {})
	updates.observe(marker, { attributes: true })
	for (let i = 0; i < 120; i++) tick()
	assert.equal(updates.takeRecords().length, 0, 'Stationary markers must not rewrite styles or classes')
	updates.disconnect()
	assert.equal(a.canvas.frames, 0)
	codex().click()
	tick()
	assert.equal(a.canvas.tx, 200)
	assert.equal(a.canvas.frames, 1)
	presence.begin(first)(a, { nodeId: 'a' })
	presence.begin(first)(a, { nodeId: 'b' })
	tick()
	assert.equal(a.canvas.frames, 2)
	assert.equal(a.canvas.tx, 900)
	one('.bragi-stack [data-agent="claude"]').parentElement.click()
	tick()
	assert.match(one('.bragi-following').textContent, /Claude Code/)
	escape()
	assert.deepEqual([a.canvas.tx, a.canvas.ty, a.canvas.tZoom], [20, -50, 0])
	codex().click()
	tick()
	a.wrapper.dispatchEvent(new Event('wheel', { bubbles: true }))
	assert.equal(a.canvas.tx, 900)
	assert.equal(one('.bragi-following').textContent, '')
	codex().click()
	tick()
	const late = presence.begin(first)
	presence.close(first)
	late(a, { nodeId: 'a' })
	assert.equal(getSessionIdentity(first), undefined)
	assert.equal(one('.bragi-presence-layer').hasAttribute('data-agent'), false)
	assert.equal(one('.bragi-overflow'), null)
	assert.deepEqual([...a.canvas.selection], ['mine'])
	one('.bragi-expand').click()
	one('.bragi-member-action').click()
	tick()
	assert.match(one('.bragi-following').textContent, /Claude Code/)
	a.wrapper.addClass('bragi-inline-tool-mode')
	await host.happyDOM.waitUntilComplete()
	assert.equal(one('.bragi-following').textContent, '')
	a.wrapper.removeClass('bragi-inline-tool-mode')
	const stale = presence.begin(second)
	paths.delete(a.path)
	presence.sweep()
	stale(a, { nodeId: 'a' })
	assert.equal(all('.bragi-stack .bragi-avatar').length, 1)
	presence.begin(second)(b, { nodeId: 'a' })
	tick()
	assert.equal(b.canvas.frames, 0)
	active = b.canvas
	chrome.sync(options)
	leaves.shift()
	chrome.sync(options)
	assert.equal(one('.bragi-chrome'), null)
	assert.equal(one('.bragi-presence-layer'), null)
	assert.equal(all('.canvas-card-menu-button').length, 3)
	b.view.canvas = { ...b.canvas }
	active = b.view.canvas
	chrome.sync(options)
	assert.equal(b.wrapper.querySelectorAll('[data-bragi-tool="hand"]').length, 1)
	assert.equal(b.wrapper.querySelectorAll('.bragi-chrome').length, 1)

	const update = renderInvitation(document.body)
	update(17775, false)
	assert.match(description, /Enable/)
	assert.throws(() => invitationPrompt('17775?token=private'))
	update(18000, true)
	const copy = Setting.prototype.controlEl.querySelector('button')
	copy.click()
	await Promise.resolve()
	assert.equal(copy.textContent, 'Copied')
	assert.equal(clipboard, 'Connect to Bragi Canvas over Streamable HTTP at http://127.0.0.1:18000/mcp. Tell me which canvas is open.')
	let selected = false
	document.querySelector('textarea').select = () => { selected = true }
	win.navigator.clipboard.writeText = async () => { throw new Error('Denied') }
	copy.click()
	await Promise.resolve()
	assert.equal(selected, true)
	assert.match(description, /manually/)

	// Exercise the existing update path without GitHub, a plugin install or a vault.
	const plugin = new Plugin()
	globalThis.__notices = []
	plugin.manifest = manifest
	plugin.settings = { updatePrompt: {} }
	plugin.saveSettings = async () => {}
	let latest
	plugin.openUpdateModal = update => { latest = update.latestVersion }
	globalThis.__request = async () => ({ status: 200, json: { tag_name: '9.8.7' } })
	await Promise.all([plugin.checkForUpdatesManually(), plugin.checkForUpdatesManually()])
	assert.match(globalThis.__notices.join(' '), /already running/)
	assert.match(globalThis.__notices.join(' '), /up to date/)
	globalThis.__request = async () => ({ status: 200, json: { tag_name: '10.0.0' } })
	await plugin.checkForUpdatesManually()
	assert.equal(latest, '10.0.0')
	globalThis.__request = async () => { throw new Error('offline') }
	const original = console.error
	try {
		console.error = () => {}
		await plugin.checkForUpdatesManually()
	} finally { console.error = original }
	assert.match(globalThis.__notices.at(-1), /failed.*offline/)
	// Run the real editor and modal lifecycle in the saved board's participants menu.
	Object.assign(globalThis, { window: host, document, Window, HTMLElement, Node: host.Node, DOMRect: host.DOMRect })
	const dialogs = []
	Modal.prototype.open = function () {
		this.modalEl = document.body.createDiv()
		this.titleEl = this.modalEl.createDiv()
		this.contentEl = this.modalEl.createDiv()
		dialogs.push(this)
		this.onOpen()
	}
	Modal.prototype.close = function () {
		this.onClose?.()
		this.modalEl.remove()
		assert.equal(dialogs.pop(), this)
	}
	const openNotes = async () => {
		b.wrapper.querySelector('.bragi-expand').click()
		b.wrapper.querySelector('.bragi-notes-trigger').click()
		await new Promise(resolve => setImmediate(resolve))
		assert.equal(dialogs.length, 1, globalThis.__notices.at(-1))
		return dialogs[0]
	}
	const action = label => [...dialogs.at(-1).contentEl.querySelectorAll('button')].find(button => button.textContent === label)
	const notes = await openNotes()
	assert.equal(notes.titleEl.textContent, 'Canvas notes')
	assert.equal(notes.contentEl.querySelector('.bragi-notes-actions > span').textContent, 'Last update')
	assert.ok(action('Save').disabled)
	const draft = '## Layout\n- Space evenly\n\nNext shot'
	notes.editor.dispatch({ changes: { from: 0, insert: draft }, selection: { anchor: draft.length } })
	assert.ok(!action('Save').disabled)
	assert.equal(notes.contentEl.querySelector('.bragi-notes-heading').textContent, 'Layout')
	assert.equal(notes.contentEl.querySelector('.bragi-notes-bullet').textContent, 'Space evenly')
	action('Cancel').click()
	assert.equal(dialogs.length, 2)
	action('Keep editing').click()
	assert.equal(notes.editor.state.doc.toString(), draft)
	await notes.save()
	assert.equal(dialogs.length, 0)
	const saved = await reviews.getNotes(b)
	assert.equal(saved.markdown, draft)
	const reopened = await openNotes()
	assert.ok(action('Save').disabled)
	reopened.editor.dispatch({ changes: { from: draft.length, insert: ' here' } })
	await reviews.saveNotes(b, saved.notesVersion, '\nAgent decision', true)
	await reopened.save()
	assert.ok(action('Save').disabled)
	assert.equal(reopened.editor.state.doc.toString(), draft + ' here')
	action('Add new text to draft').click()
	assert.equal(reopened.editor.state.doc.toString(), draft + ' here\nAgent decision')
	const persist = reviews.persist
	reviews.persist = async () => { throw new Error('Disk full') }
	await reopened.save()
	assert.match(globalThis.__notices.at(-1), /draft is still open/)
	assert.equal(reopened.editor.state.doc.toString(), draft + ' here\nAgent decision')
	reviews.persist = persist
	await reopened.save()
	assert.equal((await reviews.getNotes(b)).markdown, draft + ' here\nAgent decision')
	const last = await openNotes()
	last.editor.dispatch({ changes: { from: 0, to: last.editor.state.doc.length } })
	last.close()
	action('Discard changes').click()
	assert.equal(dialogs.length, 0)
	assert.equal((await reviews.getNotes(b)).markdown, draft + ' here\nAgent decision')
	const unchanged = await openNotes()
	unchanged.close()
	assert.equal(dialogs.length, 0)
	console.log('Canvas shell, participants, notes editing, conflicts, save failures, follow, mode handoff, invitation and update behavior passed.')
} finally {
	reviewUI.stop()
	chrome.stop()
	await host.happyDOM.close()
	await runtime.cleanup()
}
