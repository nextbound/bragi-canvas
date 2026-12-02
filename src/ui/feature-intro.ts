import { App, Modal, setIcon } from 'obsidian'

export interface FeatureIntro {
	id: string
	title: string
	description: string
	icon: string
	outputIcon: string
	actionLabel: string
}

export function renderFeatureIcon(container: HTMLElement, assetUrl: string): void {
	const icon = container.createSpan({ cls: 'bragi-feature-icon', attr: { 'aria-hidden': 'true' } })
	icon.setCssProps({ '--bragi-feature-icon': `url(${JSON.stringify(assetUrl)})` })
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
		this.containerEl.addClass('bragi-feature-intro-container')
		const graphic = this.contentEl.createDiv({ cls: 'bragi-intro-graphic', attr: { 'aria-hidden': 'true' } })
		setIcon(graphic.createSpan({ cls: 'bragi-intro-tile bragi-intro-source' }), 'film')
		renderFeatureIcon(graphic.createSpan({ cls: 'bragi-intro-tile bragi-intro-action' }), this.intro.icon)
		setIcon(graphic.createSpan({ cls: 'bragi-intro-tile bragi-intro-output' }), this.intro.outputIcon)
		const body = this.contentEl.createDiv({ cls: 'bragi-intro-body' })
		const title = body.createEl('h2', { text: this.intro.title })
		title.id = `bragi-feature-${this.intro.id}`
		this.modalEl.setAttribute('aria-labelledby', title.id)
		const description = body.createEl('p', { text: this.intro.description })
		description.id = `${title.id}-description`
		this.modalEl.setAttr('aria-describedby', description.id)
		const actions = body.createDiv({ cls: 'bragi-intro-actions' })
		actions.createEl('button', { text: 'Not now' }).onclick = () => this.close()
		actions.createEl('button', { cls: 'bragi-intro-primary', text: this.intro.actionLabel }).onclick = () => {
			this.close()
			this.proceed()
		}
		this.app.saveLocalStorage(storageKey(this.intro), true)
	}

	onClose(): void { this.contentEl.empty() }
}
