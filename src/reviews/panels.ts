import { setIcon } from 'obsidian'
import type { Canvas } from '../types/canvas-internal'
import { avatar as participantAvatar } from '../ui/participant-avatar'
import { owner, type ReviewAuthor } from './identity'
import { missingAnchor, optionLabel, participants, type Board, type Thread } from './model'
import { optionGrid } from './layout'
import commentIcon from '../icons/canvas-comment-regular.svg'

export function element<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, cls: string, text?: string) {
	const el = parent.ownerDocument.createElement(tag)
	el.className = `bragi-review-${cls}`
	if (text !== undefined) el.textContent = text
	parent.appendChild(el)
	return el
}

export function button(parent: HTMLElement, cls: string, label: string | null, click: () => void, icon?: string) {
	const el = element(parent, 'button', cls)
	el.type = 'button'
	if (label) el.setAttribute('aria-label', label)
	if (icon) setIcon(el, icon)
	el.addEventListener('click', click)
	return el
}

// Font Awesome Free 7.3.1 comment, © Fonticons, Inc. (CC BY 4.0,
// https://creativecommons.org/licenses/by/4.0/). Bragi's 1.375 px centerline.
export function bubble(parent: HTMLElement) {
	element(parent, 'span', 'bubble').style.setProperty('--bragi-comment-icon', `url(${JSON.stringify(commentIcon)})`)
}

function avatar(parent: HTMLElement, author: ReviewAuthor) {
	const kind = author.authorId === owner.authorId ? 'local' : author.agentKind ?? 'other'
	const el = participantAvatar(parent, kind)
	el.classList.add('bragi-review-avatar')
}

const dayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

function authorRow(parent: HTMLElement, author: ReviewAuthor, time: number) {
	const row = element(parent, 'span', 'author')
	avatar(row, author)
	element(row, 'span', 'name', author.name)
	element(row, 'span', 'date', `${dayFormat.format(time)}, ${timeFormat.format(time)}`)
	return row
}

export function marker(parent: HTMLElement, author: ReviewAuthor, open: () => void) {
	// Obsidian turns aria-label into a second, black tooltip. Keep an accessible
	// name inside the button and let the canvas own the preview.
	const el = button(parent, 'marker', null, open)
	element(el, 'span', 'sr-only', `Comments by ${author.name}`)
	el.setAttribute('aria-expanded', 'false')
	avatar(el, author)
	return el
}

function summary(parent: HTMLElement, t: Thread, missing = false) {
	const first = t.messages[0]
	authorRow(parent, first, first.createdAt)
	element(parent, 'span', 'preview', first.text.split(/\r?\n/, 1)[0])
	const replies = t.messages.length - 1
	const info = []
	if (replies) info.push(`${replies} ${replies === 1 ? 'reply' : 'replies'}`)
	if (missing) info.push('Target unavailable')
	else if (t.options.length && !t.selectedOptionId) info.push('Needs a choice')
	if (info.length) element(parent, 'span', 'status', info.join(' · '))
}

export function preview(layer: HTMLElement, thread: Thread) {
	const el = element(layer, 'div', 'peek')
	el.setAttribute('aria-hidden', 'true')
	summary(el, thread)
	return el
}

export function createList(layer: HTMLElement, open: (t: Thread) => void) {
	const hint = element(layer, 'div', 'hint')
	bubble(hint)
	element(hint, 'span', 'label', 'Click to comment')
	element(hint, 'span', 'key', 'Esc')
	const list = element(layer, 'div', 'list')
	let collapsed = false
	let latest: { threads: Thread[]; canvas: Canvas } | undefined
	function collapse(on: boolean) {
		collapsed = on
		list.classList.toggle('is-collapsed', on)
		title.setAttribute('aria-expanded', String(!on))
		if (latest) render()
	}
	const title = button(list, 'title', null, () => collapse(!list.classList.contains('is-collapsed')))
	collapse(false)
	element(title, 'span', 'label', 'Comments')
	const count = element(title, 'span', 'count')
	const people = element(title, 'span', 'people')
	setIcon(element(title, 'span', 'chevron'), 'chevron-down')
	const rows = element(list, 'div', 'rows')
	let active: string | undefined
	const items = new Map<string, { el: HTMLElement; thread: Thread }>()
	let empty: HTMLElement | undefined
	function updateRow(el: HTMLElement, t: Thread, canvas: Canvas, changed: boolean) {
		const missing = missingAnchor(canvas, t.anchor)
		if (!changed && el.dataset.missing === String(missing)) return
		el.dataset.missing = String(missing)
		el.replaceChildren()
		summary(el, t, missing)
	}
	function render() {
		if (!latest) return
		const { threads, canvas } = latest
		if (collapsed) {
			const authors = participants(threads)
			people.replaceChildren()
			for (const author of authors.slice(0, 3)) avatar(people, author)
			if (authors.length > 3) element(people, 'span', 'overflow', `+${authors.length - 3}`)
			list.style.setProperty('--bragi-list-width', `${127 + (authors.length ? 14 + Math.min(4, authors.length) * 19 : 0)}px`)
			return
		}
		const scroll = rows.scrollTop
		const keep = new Set(threads.map(t => t.threadId))
		for (const [id, item] of items) if (!keep.has(id)) {
			item.el.remove()
			items.delete(id)
		}
		if (!threads.length && !empty) {
			empty = element(rows, 'div', 'empty', 'No comments yet')
			element(empty, 'span', 'date', 'Click to comment')
		} else if (threads.length && empty) {
			empty.remove()
			empty = undefined
		}
		const ordered = [...threads].sort((a, b) => b.sequence - a.sequence)
		for (const [index, t] of ordered.entries()) {
			const id = t.threadId
			let item = items.get(id)
			const changed = item?.thread !== t
			if (!item) {
				const el = button(rows, 'item', null, () => {
					const current = items.get(id)
					if (current) open(current.thread)
				})
				item = { el, thread: t }
				items.set(id, item)
				if (active === id) el.setAttribute('aria-current', 'true')
			}
			item.thread = t
			if (rows.children[index] !== item.el) rows.insertBefore(item.el, rows.children[index] ?? null)
			updateRow(item.el, t, canvas, changed)
		}
		rows.scrollTop = scroll
	}
	return {
		list,
		collapse,
		syncTargets() {
			if (!latest || collapsed) return
			for (const { el, thread } of items.values()) updateRow(el, thread, latest.canvas, false)
		},
		setActive(id?: string) {
			if (active) items.get(active)?.el.removeAttribute('aria-current')
			active = id
			if (active) items.get(active)?.el.setAttribute('aria-current', 'true')
		},
		remove() { list.remove(); hint.remove() },
		refresh(board: Board, canvas: Canvas) {
			if (latest?.threads === board.threads && latest.canvas === canvas) return
			latest = { threads: board.threads, canvas }
			if (count.textContent !== String(board.threads.length)) count.textContent = String(board.threads.length)
			render()
		},
	}
}

interface Actions {
	close: () => void
	send: (text: string) => void
	choose: (optionId: string) => void
	remove: () => void
	layout: () => void
}

export function composing(e: KeyboardEvent) {
	// eslint-disable-next-line @typescript-eslint/no-deprecated -- Some IMEs clear isComposing on the committing keydown but still send 229.
	return e.isComposing || e.keyCode === 229
}

/** Keep the editor mounted across incoming messages, including during IME input. */
export class Conversation {
	readonly panel: HTMLElement
	private history: HTMLElement
	private options: HTMLElement
	private editor: HTMLTextAreaElement
	private send: HTMLButtonElement
	private confirm: HTMLElement
	private editing = false
	private busy = false
	private inComposition = false
	private gridKey = ''
	private thread?: Thread
	private board: Board

	constructor(layer: HTMLElement, private canvas: Canvas, board: Board, thread: Thread | undefined, private actions: Actions) {
		this.board = board
		this.panel = element(layer, 'section', 'panel')
		this.panel.setAttribute('aria-label', 'Comments')
		const header = element(this.panel, 'div', 'header')
		element(header, 'span', 'label', 'Comments')
		if (thread) button(header, 'control', 'Delete thread', () => this.confirmDelete(true), 'trash-2')
		button(header, 'control', 'Close', () => this.confirm.hidden ? actions.close() : this.confirmDelete(false), 'x')
		this.confirm = element(this.panel, 'div', 'confirm')
		this.confirm.hidden = true
		element(this.confirm, 'div', 'label', 'Delete this thread?')
		element(this.confirm, 'div', 'explain', 'The conversation will be removed. Media and captions will stay.')
		const controls = element(this.confirm, 'div', 'actions')
		button(controls, 'cancel', 'Cancel', () => this.confirmDelete(false)).textContent = 'Cancel'
		button(controls, 'delete', 'Delete thread', () => actions.remove()).textContent = 'Delete thread'
		this.history = element(this.panel, 'div', 'history')
		this.options = element(this.panel, 'div', 'options')
		const composer = element(this.panel, 'div', 'composer')
		const input = this.editor = element(composer, 'textarea', 'editor')
		input.placeholder = thread ? 'Reply…' : 'Add a comment…'
		input.setAttribute('aria-label', thread ? 'Reply' : 'Add a comment')
		input.rows = 1
		input.maxLength = 12000
		const submit = () => {
			if (!this.busy && !this.inComposition && input.value.trim()) actions.send(input.value.trim())
		}
		this.send = button(composer, 'send', 'Send', submit, 'arrow-up')
		this.send.disabled = true
		input.addEventListener('compositionstart', () => { this.inComposition = true })
		input.addEventListener('compositionend', () => { this.inComposition = false })
		input.addEventListener('input', () => this.resize())
		input.addEventListener('keydown', event => {
			event.stopPropagation()
			if (composing(event) || this.inComposition) return
			if (event.key === 'Escape') {
				event.preventDefault()
				input.blur()
			} else if (event.key === 'Enter' && !event.shiftKey) {
				event.preventDefault()
				if (!event.repeat) submit()
			}
		})
		this.refresh(board, thread)
		if (!thread) input.focus()
	}

	private resize() {
		this.editor.style.removeProperty('height')
		this.editor.style.height = `${Math.max(18, this.editor.scrollHeight)}px`
		this.send.disabled = this.busy || !this.editor.value.trim()
		this.actions.layout()
	}

	setBusy(busy: boolean) {
		this.busy = busy
		this.editor.readOnly = busy
		this.send.disabled = busy || !this.editor.value.trim()
	}

	sent() {
		this.editor.value = ''
		this.resize()
		this.editor.focus()
	}

	private confirmDelete(on: boolean) {
		this.confirm.hidden = !on
		this.panel.classList.toggle('is-confirming', on)
		if (on) this.confirm.querySelector('button')?.focus()
		this.actions.layout()
	}

	escape() {
		if (!this.confirm.hidden) this.confirmDelete(false)
		else if (this.editing) {
			this.editing = false
			this.refresh(this.board, this.thread)
		} else this.actions.close()
	}

	get choosing() {
		return !!this.thread?.options.length && (!this.thread.selectedOptionId || this.editing) && this.confirm.hidden
	}

	refresh(board: Board, thread?: Thread) {
		if (board !== this.board && this.thread === thread) {
			const captionsChanged = board.captions !== this.board.captions
			this.board = board
			if (captionsChanged && this.choosing) {
				this.gridKey = ''
				this.updateGrid()
			}
			return
		}
		this.board = board
		this.panel.dataset.agent = thread?.messages[0]?.agentKind ?? 'other'
		// A new reply invalidates the deletion the owner was about to confirm.
		if (!this.confirm.hidden && thread?.revision !== this.thread?.revision) this.confirmDelete(false)
		if (thread?.selectedOptionId !== this.thread?.selectedOptionId) this.editing = false
		this.thread = thread
		this.history.replaceChildren()
		if (!thread) authorRow(this.history, owner, Date.now())
		else {
			const lastChoice = [...thread.messages].reverse().find(m => m.choice)
			for (const m of thread.messages) {
				const row = authorRow(this.history, m, m.createdAt)
				if (m === lastChoice && !this.editing) button(row, 'control', 'Change choice', () => {
					this.editing = true
					this.refresh(this.board, this.thread)
				}, 'pencil')
				element(this.history, 'div', 'message', m.text)
			}
			this.history.scrollTop = this.history.scrollHeight
		}
		this.gridKey = ''
		this.updateGrid()
		this.actions.layout()
	}

	updateGrid() {
		const t = this.thread
		if (!t) return
		const { ordered, columns } = optionGrid(this.canvas, t.options)
		const missing = missingAnchor(this.canvas, t.anchor)
		const key = JSON.stringify([missing, columns, this.choosing, ordered.map(o => [o.id, this.canvas.nodes.has(o.nodeId)])])
		if (key === this.gridKey) return
		this.gridKey = key
		this.options.replaceChildren()
		this.options.classList.toggle('is-vertical', columns === 1)
		if (missing || ordered.some(o => !this.canvas.nodes.has(o.nodeId))) {
			element(this.options, 'span', 'warning', missing ? 'Target unavailable' : 'Some candidates are unavailable.')
		}
		if (!this.choosing) return
		for (const o of ordered) {
			const label = optionLabel(this.board, o)
			const el = button(this.options, 'option', label, () => this.actions.choose(o.id))
			el.textContent = el.title = label
			el.disabled = missing || !this.canvas.nodes.has(o.nodeId)
			el.setAttribute('aria-pressed', String(t.selectedOptionId === o.id))
		}
	}
}
