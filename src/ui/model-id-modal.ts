import { Modal, Notice } from 'obsidian'
import type BragiCanvas from '../main'
import { isApiModelIdEditable, type ModelConfig } from '../models'
import { getConnectedProviderIds, resolveApiModelId, setApiModelIdOverride } from '../provider-model-prefs'
import { getProvider } from '../providers/registry'
import { errorMessage } from '../task-errors'
import { settingsIconButton } from './settings-controls'

export class ModelIdModal extends Modal {
	constructor(private plugin: BragiCanvas, private model: ModelConfig, private onSaved: () => void) {
		super(plugin.app)
	}

	onOpen(): void {
		this.modalEl.addClass('bragi-modal', 'bragi-provider-dialog')
		this.setTitle(`Model ID · ${this.model.name}`)
		const form = this.contentEl.createEl('form', { cls: 'bragi-provider-form' })
		const values = new Map<string, HTMLInputElement>()
		for (const providerId of getConnectedProviderIds(this.plugin.settings, this.model)) {
			const name = getProvider(providerId)?.name ?? providerId
			const id = resolveApiModelId(this.plugin.settings, providerId, this.model)
			const row = form.createDiv({ cls: 'bragi-provider-field' })
			if (!isApiModelIdEditable(this.model, providerId)) {
				row.createSpan({ text: name })
				const fixed = row.createDiv({ cls: 'bragi-model-id-value' })
				fixed.createSpan({ text: id })
				fixed.createSpan({ cls: 'bragi-settings-muted', text: `Fixed by ${name}` })
				continue
			}
			const defaultId = this.model.supportedProviders[providerId]?.apiModelId || this.model.id
			const inputId = `bragi-model-id-${providerId}`
			row.createEl('label', { text: name, attr: { for: inputId } })
			const control = row.createDiv({ cls: 'bragi-model-id-value' })
			const input = control.createEl('input', { type: 'text', value: id, attr: { id: inputId } })
			input.spellcheck = false
			input.autocomplete = 'off'
			const reset = settingsIconButton(control, 'rotate-ccw', 'Reset to default')
			reset.addEventListener('click', () => { input.value = defaultId })
			row.createSpan({ text: `Default: ${defaultId}`, cls: 'bragi-settings-muted' })
			values.set(providerId, input)
		}

		const footer = form.createDiv({ cls: 'modal-button-container' })
		footer.createEl('button', { type: 'button', text: 'Cancel' }).addEventListener('click', () => this.close())
		const save = footer.createEl('button', { type: 'submit', text: 'Save', cls: 'bragi-settings-primary' })
		form.addEventListener('submit', event => {
			event.preventDefault()
			if (save.disabled) return
			save.disabled = true
			for (const [providerId, input] of values) setApiModelIdOverride(this.plugin.settings, this.model, providerId, input.value)
			void this.plugin.saveSettings().then(() => {
				this.close()
				this.onSaved()
			}).catch((error: unknown) => new Notice(errorMessage(error))).finally(() => { save.disabled = false })
		})
	}

	onClose(): void {
		this.contentEl.empty()
	}
}
