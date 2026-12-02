import { App, Modal, setIcon } from 'obsidian'

export interface FeatureIntro {
	id: string
	title: string
	description: string
	icons: readonly [string, string]
}

function storageKey(intro: FeatureIntro): string {
	return `bragi-canvas:intro:${intro.id}`
}

export function hasSeenIntro(app: App, intro: FeatureIntro): boolean {
	return app.loadLocalStorage(storageKey(intro)) === true
}

export function openWithFeatureIntro(app: App, intro: FeatureIntro, proceed: () => void): void {
	if (hasSeenIntro(app, intro)) {
		proceed()
		return
	}
	new FeatureIntroModal(app, intro, proceed).open()
}

class FeatureIntroModal extends Modal {
	constructor(app: App, private intro: FeatureIntro, private proceed: () => void) { super(app) }

	onOpen(): void {
		this.modalEl.addClass('bragi-feature-intro')
		const graphic = this.contentEl.createDiv({ cls: 'bragi-intro-graphic', attr: { 'aria-hidden': 'true' } })
		setIcon(graphic.createSpan(), this.intro.icons[0])
		setIcon(graphic.createSpan({ cls: 'bragi-intro-arrow' }), 'arrow-right')
		setIcon(graphic.createSpan(), this.intro.icons[1])
		const title = this.contentEl.createEl('h2', { text: this.intro.title })
		title.id = `bragi-feature-${this.intro.id}`
		this.modalEl.setAttribute('aria-labelledby', title.id)
		this.contentEl.createEl('p', { text: this.intro.description })
		const close = this.contentEl.createDiv({ cls: 'modal-button-container' }).createEl('button', { text: 'Close', cls: 'mod-cta' })
		close.onclick = () => { this.close(); this.proceed() }
		this.app.saveLocalStorage(storageKey(this.intro), true)
	}

	onClose(): void { this.contentEl.empty() }
}
