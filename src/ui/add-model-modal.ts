import { Modal, Notice, Platform, setIcon } from 'obsidian'
import type BragiCanvas from '../main'
import { ALL_MODELS, isApiModelIdEditable, type GenerationType, type ModelConfig } from '../models'
import {
	addModelWithProvider, applyProviderCredentialDraft, enableModelWithProvider, getConnectedProviderIds,
	isAddedModel, resolveApiModelId, setApiModelIdOverride, type ProviderCredentialDraft,
} from '../provider-model-prefs'
import { getProvider, PROVIDERS, type ProviderSpec } from '../providers/registry'
import { errorMessage } from '../task-errors'
import { renderProviderForm } from './add-provider-modal'
import { settingsSearch, settingsTabs } from './settings-controls'

export const MODEL_TYPES: { value: GenerationType; label: string }[] = [
	{ value: 'image', label: 'Image' },
	{ value: 'video', label: 'Video' },
	{ value: 'text', label: 'Text' },
	{ value: 'audio', label: 'Audio' },
]

export class AddModelModal extends Modal {
	private query = ''
	private modelIds = new Map<string, string>()
	private drafts = new Map<string, ProviderCredentialDraft>()
	private editingIds = new Set<string>()
	private committing = false

	constructor(
		private plugin: BragiCanvas,
		private onChanged: (model: ModelConfig) => void,
		private type: GenerationType,
		private existingModel?: ModelConfig,
	) {
		super(plugin.app)
	}

	onOpen(): void {
		this.modalEl.addClass('bragi-modal', 'bragi-add-model-dialog')
		if (this.existingModel) this.renderProviders(this.existingModel)
		else this.renderModels()
	}

	onClose(): void {
		this.contentEl.empty()
	}

	private renderModels(): void {
		this.setTitle('Add a model')
		this.contentEl.empty()
		const search = settingsSearch(this.contentEl, 'Search models', this.query)
		settingsTabs(this.contentEl, MODEL_TYPES, this.type, 'Model type', type => {
			this.type = type
			renderList()
		}, true)
		const list = this.contentEl.createDiv({ cls: 'bragi-settings-table bragi-model-catalog' })
		const renderList = () => {
			list.empty()
			const query = this.query.trim().toLowerCase()
			const candidates = ALL_MODELS.filter(model => model.type === this.type && model.name.toLowerCase().includes(query))
			if (!candidates.length) {
				list.createDiv({ cls: 'bragi-settings-empty', text: 'No matching models' })
				return
			}
			const header = list.createDiv({ cls: 'bragi-settings-table-head bragi-model-catalog-row' })
			header.createSpan({ text: 'Model' })
			header.createSpan({ text: 'Runs on' })
			for (const model of candidates) {
				const added = isAddedModel(this.plugin.settings, model)
				const row = list.createEl('button', { type: 'button', cls: 'bragi-settings-table-button bragi-model-catalog-row' })
				row.createSpan({ text: model.name })
				const providerIds = Object.keys(model.supportedProviders)
				const defaultId = this.plugin.settings.modelPrefs[model.id]?.selectedProvider
				const primaryId = added && defaultId && providerIds.includes(defaultId) ? defaultId : providerIds[0]
				const runsOn = row.createSpan({ cls: 'bragi-settings-runs-on' })
				runsOn.createSpan({ text: getProvider(primaryId)?.name ?? primaryId, cls: 'bragi-settings-muted' })
				if (providerIds.length > 1) {
					runsOn.createSpan({ text: `+${providerIds.length - 1}`, cls: 'bragi-settings-count-badge' })
				}
				if (added) row.createSpan({ text: 'Added', cls: 'bragi-settings-muted' })
				else setIcon(row.createSpan({ cls: 'bragi-settings-row-icon' }), 'chevron-right')
				row.addEventListener('click', () => {
					if (added) {
						this.close()
						this.onChanged(model)
					} else {
						this.renderProviders(model)
					}
				})
			}
		}
		search.addEventListener('input', () => {
			this.query = search.value
			renderList()
		})
		renderList()
		if (!Platform.isMobile) search.focus()
	}

	private renderProviders(model: ModelConfig, chosenId?: string): void {
		this.contentEl.empty()
		const connecting = !!this.existingModel
		this.setTitle(connecting ? `Connect a provider · ${model.name}` : `Add ${model.name}`)
		const settings = this.plugin.settings
		const connected = new Set(getConnectedProviderIds(settings, model))
		const providers = PROVIDERS.filter(provider => model.supportedProviders[provider.id] && (!connecting || !connected.has(provider.id)))
			.sort((a, b) => Number(b.isConfigured(settings)) - Number(a.isConfigured(settings)) || a.name.localeCompare(b.name))
		const selected = providers.find(provider => provider.id === chosenId) ?? providers[0]
		const form = this.contentEl.createEl('form')
		if (!selected) form.createDiv({ cls: 'bragi-settings-empty', text: 'All supported providers are connected' })
		const list = form.createDiv({ cls: 'bragi-settings-table', attr: { role: 'radiogroup', 'aria-label': 'Runs on' } })
		const footer = form.createDiv({ cls: 'modal-button-container' })
		footer.createEl('button', { type: 'button', text: connecting ? 'Cancel' : 'Back' }).addEventListener('click', () => {
			if (connecting) this.close()
			else this.renderModels()
		})
		const submit = footer.createEl('button', { type: 'submit', cls: 'bragi-settings-primary' })
		submit.disabled = !selected
		let current = selected
		const submitLabel = connecting ? 'Connect provider' : 'Add model'
		const entries = providers.map(provider => {
			const row = list.createDiv({ cls: 'bragi-provider-choice' })
			const label = row.createEl('label', { cls: 'bragi-provider-choice-label' })
			const radio = label.createEl('input', { type: 'radio', attr: { name: 'bragi-model-provider' } })
			radio.checked = provider === selected
			const name = label.createSpan()
			name.createSpan({ text: provider.name })
			if (provider.isConfigured(settings)) name.createSpan({ text: 'Key saved', cls: 'bragi-settings-muted' })
			const details = row.createDiv({ cls: 'bragi-provider-choice-extra bragi-hidden' })
			radio.addEventListener('change', () => {
				current = provider
				refresh()
			})
			return { provider, row, details }
		})
		const refresh = () => {
			submit.setText(current?.isConfigured(settings) ? submitLabel : current ? 'Next' : submitLabel)
			for (const { provider, row, details } of entries) {
				const editable = !connecting && current === provider && isApiModelIdEditable(model, provider.id)
				row.classList.toggle('is-selected', current === provider)
				details.classList.toggle('bragi-hidden', !editable)
				if (editable && !details.childElementCount) this.renderModelId(details, model, provider)
			}
		}
		refresh()
		form.addEventListener('submit', event => {
			event.preventDefault()
			if (!current || this.committing) return
			if (!current.isConfigured(settings)) {
				this.renderCredentials(model, current, submitLabel)
				return
			}
			submit.disabled = true
			void this.commit(model, current).catch((error: unknown) => new Notice(errorMessage(error))).finally(() => {
				submit.disabled = false
			})
		})
	}

	private renderModelId(container: HTMLElement, model: ModelConfig, provider: ProviderSpec): void {
		container.empty()
		const value = this.modelIds.get(provider.id) ?? resolveApiModelId(this.plugin.settings, provider.id, model)
		container.createSpan({ text: 'Model ID', cls: 'bragi-settings-muted' })
		if (this.editingIds.has(provider.id)) {
			const input = container.createEl('input', { type: 'text', value, attr: { 'aria-label': `${provider.name} model ID` } })
			input.autocomplete = 'off'
			input.spellcheck = false
			input.addEventListener('input', () => this.modelIds.set(provider.id, input.value))
			return
		}
		container.createSpan({ text: value, cls: 'bragi-model-id-text' })
		container.createEl('button', { type: 'button', text: 'Edit', cls: 'bragi-settings-text-button' }).addEventListener('click', () => {
			this.editingIds.add(provider.id)
			this.renderModelId(container, model, provider)
			container.querySelector('input')?.focus()
		})
	}

	private renderCredentials(model: ModelConfig, provider: ProviderSpec, submitLabel: string): void {
		const draft = this.drafts.get(provider.id) ?? {}
		this.drafts.set(provider.id, draft)
		this.contentEl.empty()
		renderProviderForm(this.contentEl, this.plugin, provider, {
			submitLabel,
			labelProvider: true,
			draft,
			onBack: () => this.renderProviders(model, provider.id),
			onSubmit: values => this.commit(model, provider, values),
		})
	}

	private async commit(model: ModelConfig, provider: ProviderSpec, draft?: ProviderCredentialDraft): Promise<void> {
		if (this.committing) return
		this.committing = true
		try {
			const settings = this.plugin.settings
			if (draft) applyProviderCredentialDraft(settings, provider.id, draft)
			if (this.existingModel) enableModelWithProvider(settings, model.id, provider.id)
			else addModelWithProvider(settings, model, provider.id)
			const modelId = this.modelIds.get(provider.id)
			if (modelId !== undefined) setApiModelIdOverride(settings, model, provider.id, modelId)
			await this.plugin.saveSettings()
			this.close()
			this.onChanged(model)
		} finally {
			this.committing = false
		}
	}
}
