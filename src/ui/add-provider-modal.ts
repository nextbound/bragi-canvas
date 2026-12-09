import { Modal, Platform, setIcon, setTooltip } from 'obsidian'
import type BragiCanvas from '../main'
import { applyProviderCredentialDraft, settingsWithProviderCredentialDraft, type ProviderCredentialDraft } from '../provider-model-prefs'
import type { ProviderSpec } from '../providers/registry'
import { errorMessage } from '../task-errors'
import { removeProvider } from './remove-provider-modal'

interface ProviderFormOptions {
	submitLabel: string
	labelProvider?: boolean
	draft?: ProviderCredentialDraft
	onBack?: () => void
	onRemove?: () => void
	onSubmit: (draft: ProviderCredentialDraft) => Promise<void>
}

export function renderProviderForm(parent: HTMLElement, plugin: BragiCanvas, spec: ProviderSpec, options: ProviderFormOptions): void {
	const form = parent.createEl('form', { cls: 'bragi-provider-form' })
	const draft = options.draft ?? {}
	const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>()
	const groups = new Map<string, HTMLElement>()
	const fields = [...spec.fields].sort((a, b) => Number(!!a.optionalGroup) - Number(!!b.optionalGroup))
	for (const [index, field] of fields.entries()) {
		let group: HTMLElement = form
		if (field.optionalGroup) {
			if (!groups.has(field.optionalGroup)) {
				const section = form.createDiv({ cls: 'bragi-provider-field-group' })
				section.createEl('h4', { text: `${field.optionalGroup} (optional)` })
				groups.set(field.optionalGroup, section)
			}
			group = groups.get(field.optionalGroup) ?? form
		}
		const row = group.createDiv({ cls: 'bragi-provider-field' })
		const header = row.createDiv({ cls: 'bragi-provider-field-label' })
		const fieldName = field.label
		const label = header.createEl('label', {
			text: options.labelProvider ? `${spec.name} ${fieldName.replace(/^[A-Z](?=[a-z])/, letter => letter.toLowerCase())}` : fieldName,
		})
		if (index === 0 && spec.docUrl) {
			const link = header.createEl('a', { text: 'Get key', href: spec.docUrl, cls: 'external-link' })
			link.target = '_blank'
			link.rel = 'noopener noreferrer'
		}

		const control = row.createDiv({ cls: 'bragi-provider-field-control' })
		const input = field.type === 'select' && field.options
			? control.createEl('select', { cls: 'dropdown' })
			: control.createEl('input', { type: field.type === 'password' ? 'password' : 'text', placeholder: field.placeholder })
		input.id = `bragi-provider-field-${field.key}`
		label.htmlFor = input.id
		input.required = !field.optionalGroup
		if (input instanceof HTMLSelectElement) {
			for (const option of field.options ?? []) input.createEl('option', { text: option.label, value: option.value })
		} else {
			input.autocomplete = 'off'
			input.spellcheck = false
		}
		input.value = draft[field.key] ?? (plugin.settings.providers[field.key] || field.options?.[0]?.value || '')
		inputs.set(field.key, input)
		input.addEventListener('input', () => {
			draft[field.key] = input.value
			input.setCustomValidity('')
			status.setText('')
		})
		if (field.type === 'password' && input instanceof HTMLInputElement) {
			const eye = control.createEl('button', { type: 'button', cls: 'clickable-icon bragi-provider-eye', attr: { 'aria-label': 'Show key' } })
			setIcon(eye, 'eye-off')
			setTooltip(eye, 'Show key')
			eye.addEventListener('click', event => {
				// Updating the icon replaces its SVG, which can otherwise look
				// like an outside click to Obsidian's modal handler.
				event.preventDefault()
				event.stopPropagation()
				const showing = input.type === 'password'
				input.type = showing ? 'text' : 'password'
				const action = showing ? 'Hide key' : 'Show key'
				eye.setAttribute('aria-label', action)
				setTooltip(eye, action)
				setIcon(eye, showing ? 'eye' : 'eye-off')
			})
		}
	}

	const footer = form.createDiv({ cls: 'bragi-settings-dialog-footer' })
	if (options.onBack) footer.createEl('button', { type: 'button', text: 'Back' }).addEventListener('click', options.onBack)
	if (options.onRemove) {
		const remove = footer.createEl('button', { type: 'button', text: 'Remove key', cls: 'bragi-remove-key' })
		remove.addEventListener('click', options.onRemove)
	}
	const status = footer.createSpan({ cls: 'bragi-provider-test-status', attr: { role: 'status' } })
	const submit = footer.createEl('button', { type: 'submit', text: options.submitLabel, cls: 'bragi-settings-primary' })
	const readDraft = (): ProviderCredentialDraft | null => {
		const values: ProviderCredentialDraft = {}
		for (const field of fields) {
			const input = inputs.get(field.key)
			if (!input) continue
			values[field.key] = input.value.trim()
			input.setCustomValidity(!field.optionalGroup && !values[field.key] ? 'Enter a value.' : '')
		}
		if (!form.reportValidity()) return null
		return spec.isConfigured(settingsWithProviderCredentialDraft(plugin.settings, spec.id, values)) ? values : null
	}
	let test: HTMLButtonElement | undefined
	if (spec.testConnection) {
		const testConnection = spec.testConnection
		test = createEl('button', { type: 'button', text: 'Test' })
		footer.insertBefore(test, submit)
		const button = test
		button.addEventListener('click', () => {
			const values = readDraft()
			if (!values) return
			button.disabled = true
			status.removeClass('is-success', 'is-error')
			status.setText('Checking key…')
			void testConnection(values).then(result => {
				if (!fields.every(field => values[field.key] === inputs.get(field.key)?.value.trim())) return
				status.addClass(result.ok ? 'is-success' : 'is-error')
				const code = result.message.match(/\b(401|403)\b/)?.[1]
				status.setText(result.ok ? 'Connected' : code ? `Key rejected (${code})` : result.message)
			}).catch((error: unknown) => {
				status.addClass('is-error')
				status.setText(errorMessage(error))
			}).finally(() => { button.disabled = false })
		})
	}

	form.addEventListener('submit', event => {
		event.preventDefault()
		if (submit.disabled) return
		const values = readDraft()
		if (!values) return
		submit.disabled = true
		if (test) test.disabled = true
		void options.onSubmit(values).catch((error: unknown) => {
			status.removeClass('is-success')
			status.addClass('is-error')
			status.setText(errorMessage(error))
		}).finally(() => {
			submit.disabled = false
			if (test) test.disabled = false
		})
	})
	if (!Platform.isMobile) inputs.values().next().value?.focus()
}

export class AddProviderModal extends Modal {
	constructor(private plugin: BragiCanvas, private spec: ProviderSpec, private onSaved: () => void) {
		super(plugin.app)
	}

	onOpen(): void {
		this.modalEl.addClass('bragi-modal', 'bragi-provider-dialog')
		this.setTitle(this.spec.name)
		renderProviderForm(this.contentEl, this.plugin, this.spec, {
			submitLabel: 'Save',
			onRemove: this.spec.isConfigured(this.plugin.settings) ? () => {
				removeProvider(this.plugin, this.spec.id, () => {
					this.close()
					this.onSaved()
				})
			} : undefined,
			onSubmit: async draft => {
				applyProviderCredentialDraft(this.plugin.settings, this.spec.id, draft)
				await this.plugin.saveSettings()
				this.close()
				this.onSaved()
			},
		})
	}

	onClose(): void {
		this.contentEl.empty()
	}
}
