import { App, Modal, Setting } from 'obsidian'
import { SEED_AUDIO_TARGET_LANGUAGES } from '../models/seed-audio'
import type { FeatureIntro } from './feature-intro'

export const VIDEO_AUDIO_ACTIONS = {
	dubbing: {
		id: 'seed-audio-dubbing', label: 'Dubbing', title: 'Dub this video', icons: ['film', 'languages'],
		description: 'Translate the dialogue while keeping the original picture. Choose a language or add a translated SRT file to follow your own lines and timing.',
	},
	separate: {
		id: 'seed-audio-stems', label: 'Separate the soundtrack', title: 'Separate the soundtrack', icons: ['film', 'audio-lines'],
		description: 'Create separate tracks for dialogue, music and sound effects. Close this guide to start. For a custom split, connect the clip to a prompt node.',
	},
} as const satisfies Record<string, FeatureIntro & { label: string }>

export type VideoAudioAction = keyof typeof VIDEO_AUDIO_ACTIONS
export const THREE_STEM_PROMPT = 'Separate this soundtrack into exactly three distinct audio tracks: all spoken voices in one track (speaker), all background music in a second track (bgm), and all sound effects and ambience in a third track (sfx). Do not combine categories.'

export class DubbingModal extends Modal {
	constructor(app: App, private submit: (language: string, subtitles?: File) => void) { super(app) }

	onOpen(): void {
		this.titleEl.setText('Dub video')
		let language = 'en'
		new Setting(this.contentEl).setName('Target language').addDropdown(control => {
			for (const [id, label] of SEED_AUDIO_TARGET_LANGUAGES) control.addOption(id, label)
			control.setValue(language).onChange(value => { language = value })
		})
		const setting = new Setting(this.contentEl).setName('Translated subtitles (optional)').setDesc('Choose a UTF-8 .srt file to follow its wording and timing.')
		const input = setting.controlEl.createEl('input', { type: 'file', attr: { accept: '.srt', 'aria-label': 'Translated subtitles' } })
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
