import { Modal, Notice, setIcon, type App, type PluginManifest } from 'obsidian'
import { CanvasFollow, focusBounds } from '../canvas-follow'
import { setCanvasInteractionTool } from '../canvas-interaction-tool'
import { BragiImportChoiceModal, mountCanvasToolbars } from '../toolbar'
import type { Canvas, CanvasView } from '../types/canvas-internal'
import type { McpPresence, Participant } from '../mcp-presence'
import { renderFeatureIcon } from './feature-intro'
import { openCanvasNotes } from './canvas-notes'
import type { ReviewStore } from '../reviews/store'
import { avatar } from './participant-avatar'
import fileIcon from '../icons/canvas-file-menu.svg'
import invite from '../icons/canvas-invite-menu.svg'

function button(parent: HTMLElement, label: string | null, cls: string, action: () => void): HTMLButtonElement {
	const el = parent.createEl('button', { cls: `bragi-chrome-button ${cls}`, attr: { type: 'button' } })
	// Obsidian displays aria-label as a tooltip, even over a row with the same text.
	if (label) el.setAttribute('aria-label', label)
	el.addEventListener('click', action)
	return el
}

function about(app: App, manifest: PluginManifest): void {
	const modal = new Modal(app)
	modal.modalEl.addClass('bragi-about')
	modal.titleEl.setText(manifest.name)
	modal.titleEl.createSpan({ text: manifest.version })
	modal.contentEl.createEl('p', { text: 'Create images, videos, audio and text with AI, then connect them in Obsidian Canvas.' })
	const footer = modal.contentEl.createDiv({ cls: 'bragi-about-footer', text: `Made by ${manifest.author}` })
	const link = footer.createEl('a', { text: 'bragi.now', href: 'https://bragi.now', attr: { target: '_blank', rel: 'noopener' } })
	setIcon(link.createSpan(), 'external-link')
	modal.open()
}

interface ChromeOptions {
	app: App
	manifest: PluginManifest
	reviews: ReviewStore
	presence: McpPresence
	active: () => Canvas | null
	invite: () => void
}

type Menu = 'file' | 'people'

/** One instance per loaded wrapper. Menus never select, focus or write to nodes. */
class Chrome {
	private readonly events = new AbortController()
	private readonly follow: CanvasFollow
	private readonly header: HTMLElement
	private readonly file: HTMLButtonElement
	private readonly people: HTMLElement
	private readonly stack: HTMLElement
	private readonly expand: HTMLButtonElement
	private readonly indicator: HTMLElement
	private readonly resize: ResizeObserver
	private readonly lock: MutationObserver
	private readonly unsubscribe: () => void
	private readonly release: () => void
	private menu?: { type: Menu; el: HTMLElement }
	private members: Participant[] = []
	private signature = ''
	private selected = ''
	readonly nativeMenu: Element | null
	readonly controls: Element | null

	constructor(
		readonly wrapper: HTMLElement,
		readonly path: string | undefined,
		private canvas: Canvas,
		private view: CanvasView,
		private options: ChromeOptions,
	) {
		const { app, manifest, presence } = options
		const { signal } = this.events
		const doc = wrapper.ownerDocument
		this.nativeMenu = wrapper.querySelector('.canvas-card-menu:not(.bragi-canvas-menu)')
		this.controls = wrapper.querySelector('.canvas-controls')
		this.release = mountCanvasToolbars(wrapper, canvas, options.invite, () => {
			app.setting.open()
			app.setting.openTabById(manifest.id)
		})
		this.header = wrapper.createDiv({ cls: 'bragi-chrome' })
		this.header.dataset.bragiViewportEdge = 'top'
		this.file = button(this.header, 'File menu', 'bragi-file-trigger bragi-floating', () => this.toggle('file'))
		renderFeatureIcon(this.file, fileIcon)
		this.people = this.header.createDiv({ cls: 'bragi-people bragi-floating' })
		this.stack = this.people.createDiv({ cls: 'bragi-stack' })
		this.expand = button(this.people, 'Online participants', 'bragi-expand', () => this.toggle('people'))
		setIcon(this.expand, 'chevron-down')
		for (const el of [this.file, this.expand]) el.setAttribute('aria-expanded', 'false')
		this.indicator = this.people.createDiv({ cls: 'bragi-following' })
		this.follow = new CanvasFollow(canvas, wrapper, () => this.active(), () => this.renderFollowing())
		this.unsubscribe = presence.subscribe(changed => {
			if (changed === this.path) this.syncPeople()
		})
		this.syncPeople()
		this.resize = new ResizeObserver(() => {
			wrapper.setCssProps({ '--bragi-board-width': `${wrapper.clientWidth}px`, '--bragi-board-height': `${wrapper.clientHeight}px` })
			wrapper.toggleClass('bragi-narrow', wrapper.clientWidth < 460)
			wrapper.toggleClass('bragi-compact', wrapper.clientWidth < 670)
		})
		this.resize.observe(wrapper)
		this.lock = new MutationObserver(() => this.syncActive())
		this.lock.observe(wrapper, { attributes: true, attributeFilter: ['class', 'data-bragi-comment-active'] })
		for (const name of ['pointerdown', 'mousedown', 'click', 'dblclick', 'wheel']) {
			this.header.addEventListener(name, event => event.stopPropagation())
		}
		doc.addEventListener('pointerdown', event => {
			if (this.menu && !event.composedPath().includes(this.header)) this.close()
		}, { capture: true, signal })
		const takeover = (event: Event) => {
			if (!event.composedPath().includes(this.header)) this.follow.stop(false)
		}
		wrapper.addEventListener('pointerdown', takeover, { capture: true, signal })
		wrapper.addEventListener('wheel', takeover, { capture: true, passive: true, signal })
		doc.addEventListener('keydown', event => {
			if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || !this.active()) return
			if (wrapper.dataset.bragiMediaGesture || wrapper.classList.contains('is-dragging')) return
			const target = event.target as HTMLElement
			if (target !== doc.body && !wrapper.contains(target)) return
			if (target.closest('input, textarea, [contenteditable=true], .bragi-generate-bar')) return
			if (this.menu) this.close(true)
			else if (this.follow.following) this.follow.stop(true)
			else return
			event.preventDefault()
			event.stopPropagation()
		}, { capture: true, signal })
	}

	private active(): boolean {
		return this.options.active() === this.canvas && this.wrapper.isConnected && this.canvas.wrapperEl === this.wrapper &&
			this.view.canvas === this.canvas && this.view.file?.path === this.path &&
			!this.wrapper.matches('.bragi-inline-tool-mode, .bragi-annotation-mode')
	}

	syncActive(): void {
		if (!this.active()) {
			this.close()
			this.follow.stop(false)
		}
	}

	owns(view: CanvasView, wrapper: HTMLElement): boolean {
		return this.view === view && this.wrapper === wrapper && this.header.parentElement === wrapper &&
			this.path === view.file?.path && this.controls === wrapper.querySelector('.canvas-controls') &&
			this.nativeMenu === wrapper.querySelector('.canvas-card-menu:not(.bragi-canvas-menu)')
	}

	private close(restore = false): void {
		if (!this.menu) return
		const trigger = this.menu.type === 'file' ? this.file : this.expand
		this.menu.el.remove()
		this.menu = undefined
		trigger.setAttribute('aria-expanded', 'false')
		this.follow.hover()
		if (restore) trigger.focus({ preventScroll: true })
	}

	private toggle(type: Menu): void {
		const previous = this.menu?.type
		this.close()
		if (previous === type) return
		const parent = type === 'file' ? this.header : this.people
		const trigger = type === 'file' ? this.file : this.expand
		trigger.setAttribute('aria-expanded', 'true')
		const el = parent.createDiv({ cls: `bragi-floating bragi-chrome-menu bragi-${type}-menu` })
		this.menu = { type, el }
		if (type === 'file') this.renderFiles(el)
		else this.renderMembers(el)
		el.addEventListener('keydown', event => {
			if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
			event.preventDefault()
			event.stopPropagation()
			const items = [...el.querySelectorAll('button')]
			const index = items.indexOf(event.target as HTMLButtonElement)
			items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
		})
		el.querySelector('button')?.focus({ preventScroll: true })
	}

	private renderFiles(el: HTMLElement): void {
		const { app, manifest } = this.options
		const command = (id: string) => {
			if (!this.active() || !app.commands.executeCommandById(`${manifest.id}:${id}`)) {
				new Notice('Return to the original canvas and try again.')
			}
		}
		const item = (title: string, icon: string, run: () => void) => {
			const row = button(el, null, 'bragi-file-action', () => { this.close(); run() })
			setIcon(row.createSpan(), icon)
			row.createSpan({ text: title })
		}
		item('Import canvas…', 'bragi-card-import', () => {
			setCanvasInteractionTool(this.canvas, 'cursor')
			new BragiImportChoiceModal(app, mode => command(`bragi-import-${mode}`)).open()
		})
		item('Export canvas…', 'bragi-card-export', () => command('bragi-export-canvas'))
		el.createDiv({ cls: 'bragi-file-divider' })
		item('Canvas help', 'help-circle', () => {
			const help = this.controls?.querySelector<HTMLElement>('[aria-label^="Canvas help" i]')
			if (help) help.click()
			else window.open('https://obsidian.md/help/plugins/canvas', '_blank', 'noopener,noreferrer')
		})
		item('What’s new', 'external-link', () => window.open('https://www.bragi.now/changelog', '_blank'))
		item('Check for updates', 'refresh-cw', () => command('bragi-check-for-updates'))
		el.createDiv({ cls: 'bragi-file-divider' })
		item('About Bragi Canvas', 'info', () => about(app, manifest))
	}

	private syncPeople(): void {
		const seen = new Map<string, number>()
		this.members = this.path ? this.options.presence.list(this.path).map(person => {
			const n = (seen.get(person.name) ?? 0) + 1
			seen.set(person.name, n)
			return n === 1 ? person : { ...person, name: `${person.name} ${n}` }
		}) : []
		this.follow.update(this.members)
		const signature = JSON.stringify(this.members.map(p => [p.id, !!focusBounds(this.canvas, p.focus)]))
		if (signature === this.signature) return
		this.signature = signature
		this.follow.hover()
		this.stack.empty()
		avatar(button(this.stack, 'You', 'bragi-face', () => this.toggle('people')), 'local')
		for (const person of this.members.slice(0, 3)) {
			const face = button(this.stack, person.name, 'bragi-face', () => this.choose(person.id))
			avatar(face, person.kind)
			this.locate(face, person.id)
		}
		if (this.members.length > 3) {
			const remaining = this.members.length - 3
			button(this.stack, `${remaining} more participants`, 'bragi-face bragi-overflow', () => this.toggle('people')).setText(`+${remaining}`)
		}
		if (this.menu?.type === 'people') this.renderMembers(this.menu.el)
		this.renderFollowing()
	}

	private choose(id: string): void {
		const person = this.members.find(p => p.id === id)
		if (!focusBounds(this.canvas, person?.focus)) {
			if (this.menu?.type !== 'people') this.toggle('people')
			return
		}
		this.close()
		this.follow.toggle(id)
	}

	private locate(el: HTMLElement, id: string): void {
		el.addEventListener('pointerenter', () => this.follow.hover(id))
		el.addEventListener('pointerleave', () => this.follow.hover())
		el.addEventListener('focus', () => this.follow.hover(id))
		el.addEventListener('blur', () => this.follow.hover())
	}

	private renderMembers(el: HTMLElement): void {
		el.empty()
		const me = el.createDiv({ cls: 'bragi-member' })
		avatar(me, 'local')
		me.createSpan({ text: 'You' })
		for (const person of this.members) {
			const row = el.createDiv({ cls: 'bragi-member' })
			this.locate(row, person.id)
			avatar(row, person.kind)
			row.createSpan({ text: person.name })
			if (!focusBounds(this.canvas, person.focus)) {
				row.createSpan({ cls: 'bragi-member-idle', text: 'Idle' })
				continue
			}
			const action = this.follow.following?.id === person.id ? 'Stop' : 'Follow'
			const follow = button(row, `${action} ${person.name}`, 'bragi-member-action', () => this.choose(person.id))
			setIcon(follow.createSpan(), 'eye')
			follow.createSpan({ text: action })
			this.locate(follow, person.id)
		}
		const inviteButton = button(el, null, 'bragi-file-action bragi-invite', () => {
			this.close()
			this.options.invite()
		})
		renderFeatureIcon(inviteButton, invite)
		inviteButton.createSpan({ text: 'Invite an agent' })
		if (!this.path) return
		const notes = button(el, null, 'bragi-file-action bragi-notes-trigger', () => {
			this.close()
			void openCanvasNotes(this.options.app, this.options.reviews, {
				path: this.path, canvas: this.canvas, scoped: true,
				assertLive: () => {
					if (!this.wrapper.isConnected || this.view.canvas !== this.canvas || this.view.file?.path !== this.path) {
						throw new Error('Canvas closed or changed.')
					}
				},
			})
		})
		setIcon(notes.createSpan(), 'file-text')
		notes.createSpan({ text: 'Canvas notes' })
	}

	private renderFollowing(): void {
		const person = this.follow.following
		this.indicator.empty()
		this.stack.querySelectorAll<HTMLButtonElement>('.bragi-face').forEach((face, index) => {
			const member = this.members[index - 1]
			if (!member || index > 3) return
			const following = person?.id === member.id
			const action = following ? 'Stop following' : 'Follow'
			face.setAttribute('aria-pressed', String(following))
			face.setAttribute('aria-label', focusBounds(this.canvas, member.focus) ? `${action} ${member.name}` : `${member.name} · Idle`)
		})
		if (this.selected !== (person?.id ?? '') && this.menu?.type === 'people') this.renderMembers(this.menu.el)
		this.selected = person?.id ?? ''
		if (!person) return
		this.indicator.dataset.agent = person.kind
		setIcon(this.indicator.createSpan(), 'eye')
		this.indicator.createSpan({ text: `Following ${person.name}` })
		setIcon(button(this.indicator, 'Stop following', 'bragi-stop-follow', () => this.follow.stop(true)), 'x')
	}

	dispose(): void {
		this.events.abort()
		this.unsubscribe()
		this.lock.disconnect()
		this.resize.disconnect()
		this.follow.dispose()
		this.header.remove()
		this.release()
		this.wrapper.removeClass('bragi-narrow', 'bragi-compact')
		this.wrapper.style.removeProperty('--bragi-board-width')
		this.wrapper.style.removeProperty('--bragi-board-height')
	}
}

export class CanvasChrome {
	private views = new Map<Canvas, Chrome>()

	sync(options: ChromeOptions): void {
		const live = new Map<Canvas, CanvasView>()
		for (const leaf of options.app.workspace.getLeavesOfType('canvas')) {
			if (leaf.isDeferred) continue
			const view = leaf.view as CanvasView
			if (view.canvas?.wrapperEl) live.set(view.canvas, view)
		}
		// Release first: the host can recycle a wrapper for a new canvas object.
		for (const [canvas, chrome] of this.views) {
			const view = live.get(canvas)
			if (view && canvas.wrapperEl && chrome.owns(view, canvas.wrapperEl)) continue
			chrome.dispose()
			this.views.delete(canvas)
		}
		options.presence.sweep()
		for (const [canvas, view] of live) {
			const current = this.views.get(canvas)
			if (current) current.syncActive()
			else if (canvas.wrapperEl) this.views.set(canvas, new Chrome(canvas.wrapperEl, view.file?.path, canvas, view, options))
		}
	}

	stop(): void {
		for (const chrome of this.views.values()) chrome.dispose()
		this.views.clear()
	}
}
