import { Modal, Notice } from 'obsidian'
import type BragiCanvas from '../main'
import { getProvider } from '../providers/registry'
import { ALL_MODELS, type ModelConfig } from '../models'
import { applyProviderCredentialDraft, disableModel, getConnectedProviderIds, getReplacementProvider } from '../provider-model-prefs'
import { errorMessage } from '../task-errors'

type Impact = {
	disappearing: ModelConfig[]
	switching: Array<{ model: ModelConfig; to: string }>
	disconnecting: ModelConfig[]
}

/** Compute what happens to enabled models if we remove this provider. */
export function computeRemovalImpact(plugin: BragiCanvas, providerId: string): Impact {
	const settings = plugin.settings
	const impact: Impact = { disappearing: [], switching: [], disconnecting: [] }
	for (const model of ALL_MODELS) {
		const pref = settings.modelPrefs[model.id]
		if (!pref?.enabled || !getConnectedProviderIds(settings, model).includes(providerId)) continue
		if (pref.selectedProvider !== providerId) {
			impact.disconnecting.push(model)
			continue
		}
		const replacement = getReplacementProvider(settings, model, providerId)
		if (replacement) impact.switching.push({ model, to: replacement })
		else impact.disappearing.push(model)
	}
	return impact
}

/** Apply the removal: blank the fields, then update modelPrefs for affected models. */
export async function applyRemoval(plugin: BragiCanvas, providerId: string, impact: Impact) {
	applyProviderCredentialDraft(plugin.settings, providerId, {})
	delete plugin.settings.providerModelPrefs[providerId]
	for (const { model, to } of impact.switching) {
		const pref = plugin.settings.modelPrefs[model.id] || { enabled: true, selectedProvider: to }
		pref.selectedProvider = to
		plugin.settings.modelPrefs[model.id] = pref
	}
	for (const model of impact.disappearing) {
		disableModel(plugin.settings, model.id)
	}
	await plugin.saveSettings()
}

/**
 * Remove a provider. Always pops a confirm modal first — removing a provider
 * clears its credentials, so we confirm even when no models are affected.
 */
export function removeProvider(plugin: BragiCanvas, providerId: string, onDone: () => void) {
	const spec = getProvider(providerId)
	if (!spec) return

	const impact = computeRemovalImpact(plugin, providerId)
	new RemoveProviderConfirmModal(plugin, spec.name, providerId, impact, onDone).open()
}

class RemoveProviderConfirmModal extends Modal {
	constructor(
		private plugin: BragiCanvas,
		private providerName: string,
		private providerId: string,
		private impact: Impact,
		private onDone: () => void,
	) {
		super(plugin.app)
	}

	onOpen() {
		const { contentEl, titleEl, modalEl } = this
		modalEl.classList.add('bragi-modal')
		titleEl.setText(`Remove ${this.providerName} key?`)

		if (this.impact.disappearing.length === 0 && this.impact.switching.length === 0 && this.impact.disconnecting.length === 0) {
			contentEl.createEl('p', { text: `This clears ${this.providerName}'s saved credentials. You can add it again anytime.` })
		}

		if (this.impact.disappearing.length > 0) {
			const p = contentEl.createEl('p', { cls: 'mod-warning' })
			p.setText(`These models will be removed because no other configured provider supports them:`)
			const ul = contentEl.createEl('ul')
			for (const m of this.impact.disappearing) {
				ul.createEl('li', { text: m.name })
			}
		}

		if (this.impact.switching.length > 0) {
			contentEl.createEl('p', { text: `These models will keep working but switch provider:` })
			const ul = contentEl.createEl('ul')
			for (const s of this.impact.switching) {
				const toName = getProvider(s.to)?.name || s.to
				ul.createEl('li', { text: `${s.model.name} → ${toName}` })
			}
		}

		if (this.impact.disconnecting.length > 0) {
			contentEl.createEl('p', { text: `These models will lose ${this.providerName} as a provider option:` })
			const ul = contentEl.createEl('ul')
			for (const model of this.impact.disconnecting) ul.createEl('li', { text: model.name })
		}

		const row = contentEl.createDiv({ cls: 'modal-button-container' })
		const cancel = row.createEl('button', { text: 'Cancel' })
		cancel.addEventListener('click', () => this.close())
		const confirm = row.createEl('button', { text: 'Remove key', cls: 'mod-warning' })
		confirm.addEventListener('click', () => {
			confirm.disabled = true
			void applyRemoval(this.plugin, this.providerId, this.impact).then(() => {
				this.close()
				new Notice(`${this.providerName} removed`)
				this.onDone()
			}).catch((error: unknown) => new Notice(errorMessage(error))).finally(() => { confirm.disabled = false })
		})
	}

	onClose() {
		this.contentEl.empty()
	}
}
