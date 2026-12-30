import type { CanvasNode } from '../types/canvas-internal'
import { generationGroups, generationRecord, type InfoRow } from '../generation-info'
import { ESTIMATED_COST_HELP } from '../estimated-cost'
import infoIcon from '../icons/generation-info.svg'
import arrow from '../icons/generation-info-arrow.svg'

let nextId = 0

function renderRows(panel: HTMLElement, groups: InfoRow[][]) {
	panel.empty()
	panel.classList.toggle('has-cost', groups.some(rows => rows.some(row => row.kind === 'cost')))
	for (const rows of groups) {
		const group = panel.createDiv({ cls: 'bragi-info-group' })
		for (const { label, value, kind } of rows) {
			const row = group.createDiv({ cls: 'bragi-info-row' })
			if (kind) row.classList.add('is-' + kind)
			if (kind === 'time' && value.length > 8) row.classList.add('is-extended')
			const caption = row.createSpan({ text: label })
			let help: HTMLElement | undefined
			if (kind === 'cost') {
				const id = 'bragi-cost-help-' + ++nextId
				const question = caption.createEl('button', { text: '?', cls: 'bragi-cost-help', attr: {
					type: 'button', 'aria-label': 'About estimated cost', 'aria-expanded': 'false', 'aria-controls': id, title: ESTIMATED_COST_HELP,
				} })
				question.addEventListener('click', () => {
					if (!help) return
					help.hidden = !help.hidden
					question.setAttribute('aria-expanded', String(!help.hidden))
				})
				help = group.createDiv({ cls: 'bragi-cost-explanation', text: ESTIMATED_COST_HELP, attr: { id } })
				help.hidden = true
			}
			row.createSpan({ text: value })
		}
	}
}

function position(wrapper: HTMLElement, button: HTMLElement, panel: HTMLElement) {
	const view = wrapper.getBoundingClientRect()
	const anchor = button.getBoundingClientRect()
	if (anchor.bottom <= view.top || anchor.top >= view.bottom || anchor.right <= view.left || anchor.left >= view.right) return false
	const { width, height } = panel.getBoundingClientRect()
	const right = anchor.right - view.left + 18
	const left = anchor.left - view.left - width - 18
	const flip = right + width > view.width - 6
	const stacked = flip && left < 6
	const x = Math.max(6, Math.min(flip && !stacked ? left : right, view.width - width - 6))
	const top = anchor.top - view.top
	const below = anchor.bottom - view.top + 6
	const above = top - height - 6
	const stackedY = below + height <= view.height - 6 || above < 6 ? below : above
	const y = Math.max(6, Math.min(stacked ? stackedY : top + 2, view.height - height - 6))
	panel.classList.toggle('is-left', flip)
	panel.classList.toggle('is-stacked', stacked)
	panel.classList.toggle('is-constrained', height >= view.height - 12)
	panel.setCssProps({
		'--bragi-info-x': x + 'px',
		'--bragi-info-y': y + 'px',
		'--bragi-info-arrow-y': Math.max(10, Math.min(anchor.top - view.top + 16 - y, height - 10)) + 'px',
	})
	return true
}

function stop(event: Event) {
	event.stopPropagation()
}

/** One open tooltip per Canvas. Only the visible tooltip observes geometry. */
export class GenerationTooltip {
	private buttons = new WeakMap<HTMLElement, HTMLButtonElement>()
	private active?: { button: HTMLButtonElement; pinned: boolean; close: () => void; leave: () => void }

	constructor(private wrapper: HTMLElement) {}

	sync(node: CanvasNode, data: Record<string, unknown>) {
		const el = node.nodeEl
		if (!generationRecord(data)) return this.clear(el)
		const existing = this.buttons.get(el)
		if (existing?.parentElement === el) return
		const button = el.createEl('button', {
			cls: 'bragi-info-button',
			attr: { type: 'button', 'aria-label': 'Generation info', 'aria-pressed': 'false' },
		})
		this.buttons.set(el, button)
		button.setCssProps({ '--bragi-info-icon': `url(${JSON.stringify(infoIcon)})` })
		const preview = () => this.open(node, button, false)
		const leave = () => {
			if (this.active?.button === button) this.active.leave()
		}
		button.addEventListener('pointerenter', preview)
		button.addEventListener('pointerleave', leave)
		button.addEventListener('focus', preview)
		button.addEventListener('blur', leave)
		button.addEventListener('pointerdown', stop)
		button.addEventListener('mousedown', event => {
			event.preventDefault()
			stop(event)
		})
		button.addEventListener('dblclick', stop)
		button.addEventListener('keydown', event => {
			if (event.key !== 'Enter' && event.key !== ' ') return
			event.preventDefault()
			stop(event)
			if (!event.repeat) button.click()
		})
		button.addEventListener('click', event => {
			stop(event)
			if (this.active?.button === button && this.active.pinned) this.close()
			else this.open(node, button, true)
		})
	}

	clear(el: HTMLElement) {
		const button = this.buttons.get(el)
		if (!button) return
		if (this.active?.button === button) this.close()
		button.remove()
		this.buttons.delete(el)
	}

	close() {
		this.active?.close()
	}

	private open(node: CanvasNode, button: HTMLButtonElement, pinned: boolean) {
		const { wrapper } = this
		const doc = wrapper.ownerDocument
		const win = doc.defaultView
		if (!win || (!pinned && this.active?.pinned) || wrapper.classList.contains('bragi-inline-tool-mode')) return
		const record = generationRecord(node.getData())
		if (!record) return this.clear(node.nodeEl)
		this.close()
		const groups = generationGroups(record)
		const panel = wrapper.createDiv({
			cls: 'bragi-info-tooltip', attr: { id: 'bragi-generation-' + ++nextId, role: pinned ? 'dialog' : 'tooltip', ...(pinned ? { 'aria-label': 'Generation info' } : {}) },
		})
		panel.setCssProps({ '--bragi-info-arrow': `url(${JSON.stringify(arrow)})` })
		renderRows(panel, pinned ? groups : groups.slice(0, 1))
		button.setAttribute('aria-describedby', panel.id)
		button.setAttribute('aria-pressed', String(pinned))

		let timer: number | undefined
		const cancel = () => win.clearTimeout(timer)
		const leave = () => {
			cancel()
			if (!pinned) timer = win.setTimeout(() => {
				if (!panel.matches(':hover') && !panel.contains(doc.activeElement) && !button.matches(':hover, :focus-visible')) close()
			}, 140)
		}
		const outside = (event: PointerEvent) => {
			const target = event.target as Node
			if (!button.contains(target) && !panel.contains(target)) close()
		}
		const escape = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				if (event.target === doc.body || wrapper.contains(event.target as Node)) {
					event.preventDefault()
					stop(event)
				}
				close()
			}
		}
		const update = () => {
			if (!button.isConnected || !wrapper.contains(button) || wrapper.classList.contains('bragi-inline-tool-mode')
				|| node.canvas.nodes.get(node.id) !== node || !wrapper.clientWidth) return close()
			if (!position(wrapper, button, panel)) close()
		}
		const changes = new win.MutationObserver(update)
		const size = new win.ResizeObserver(update)
		const close = () => {
			cancel()
			changes.disconnect()
			size.disconnect()
			doc.removeEventListener('pointerdown', outside, true)
			doc.removeEventListener('keydown', escape, true)
			win.removeEventListener('blur', close)
			button.removeAttribute('aria-describedby')
			button.setAttribute('aria-pressed', 'false')
			panel.remove()
			this.active = undefined
		}
		this.active = { button, pinned, leave, close }
		panel.addEventListener('pointerenter', cancel)
		panel.addEventListener('pointerleave', leave)
		panel.addEventListener('pointerdown', stop)
		panel.addEventListener('mousedown', stop)
		panel.addEventListener('click', stop)
		doc.addEventListener('pointerdown', outside, true)
		doc.addEventListener('keydown', escape, true)
		win.addEventListener('blur', close)
		const observe = { childList: true, attributeFilter: ['style'] }
		changes.observe(wrapper, { childList: true, attributeFilter: ['class'] })
		changes.observe(node.nodeEl, observe)
		if (node.canvas.canvasEl) changes.observe(node.canvas.canvasEl, observe)
		size.observe(wrapper)
		size.observe(panel)
		update()
	}
}
