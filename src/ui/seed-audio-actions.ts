import { App, Modal, Setting } from 'obsidian'
import { SEED_AUDIO_TARGET_LANGUAGES } from '../models/seed-audio'
import translateIcon from '../icons/translate-auto.svg'
import separationIcon from '../icons/separate-tracks.svg'
import type { FeatureIntro } from './feature-intro'
import { renderSeedAudioMotion } from './seed-audio-motion'

export const VIDEO_AUDIO_ACTIONS = {
	dubbing: {
		id: 'seed-audio-dubbing', label: 'Dubbing', title: 'Dub this video', icon: translateIcon,
		renderGraphic: container => renderSeedAudioMotion(container, 'dubbing', translateIcon),
		description: 'Translate the dialogue while keeping the original picture. Choose a language and optionally add an SRT file for your own wording and timing.',
		actionLabel: 'Choose language',
	},
	separate: {
		id: 'seed-audio-stems', label: 'Separate the soundtrack', title: 'Separate the soundtrack', icon: separationIcon,
		renderGraphic: container => renderSeedAudioMotion(container, 'separate', separationIcon),
		description: 'Split this video into dialogue, music and sound effects. Each track appears on the canvas. For a custom split, connect the video to a prompt node.',
		actionLabel: 'Separate tracks',
	},
} as const satisfies Record<string, FeatureIntro & { label: string; icon: string }>

export type VideoAudioAction = keyof typeof VIDEO_AUDIO_ACTIONS
export const THREE_STEM_PROMPT = 'Separate this soundtrack into exactly three distinct audio tracks: all spoken voices in one track (speaker), all background music in a second track (bgm), and all sound effects and ambience in a third track (sfx). Do not combine categories.'

export class DubbingModal extends Modal {
	constructor(app: App, private submit: (language: string, subtitles?: File) => void) { super(app) }

	onOpen(): void {
		this.titleEl.setText('Dub video')
		this.contentEl.addClass('bragi-dubbing-form')
		let language = 'en'
		new Setting(this.contentEl).setName('Target language').addDropdown(control => {
			for (const [id, label] of SEED_AUDIO_TARGET_LANGUAGES) control.addOption(id, label)
			control.setValue(language).onChange(value => { language = value })
		})
		const fileHint = 'Choose a .srt file'
		// eslint-disable-next-line obsidianmd/ui/sentence-case -- Preserve the approved subtitle field label.
		const setting = new Setting(this.contentEl).setName('Subtitle file(Optional)').setDesc(fileHint)
		setting.descEl.setAttr('aria-live', 'polite')
		const input = setting.controlEl.createEl('input', { type: 'file', attr: { accept: '.srt', hidden: '' } })
		setting.addButton(button => {
			button.setButtonText('Choose file').onClick(() => input.click())
			button.buttonEl.ariaDescribedByElements = [setting.nameEl, setting.descEl]
		})
		input.addEventListener('change', () => {
			const name = input.files?.[0]?.name
			setting.setDesc(name || fileHint)
			setting.descEl.title = name || ''
		})
		const row = this.contentEl.createDiv({ cls: 'modal-button-container' })
		row.createEl('button', { text: 'Cancel' }).onclick = () => this.close()
		row.createEl('button', { text: 'Dub video', cls: 'mod-cta' }).onclick = () => {
			const file = input.files?.[0]
			this.close()
			this.submit(language, file)
		}
	}

	onClose(): void { this.contentEl.empty() }
}
