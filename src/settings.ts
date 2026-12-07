/* eslint-disable @typescript-eslint/no-unsafe-argument -- Obsidian Canvas internals and provider payloads are runtime-shaped data that this plugin narrows at use sites. */
import { App, Menu, Modal, Notice, PluginSettingTab, Setting, setIcon } from 'obsidian'
import type BragiCanvas from './main'
import { ALL_MODELS, getActiveProvider, isApiModelIdEditable, type GenerationType, type ModelConfig } from './models'
import { disableModel, getConnectedConfiguredProviderIds, getConnectedProviderIds, isAddedModel } from './provider-model-prefs'
import { getProvider, PROVIDERS } from './providers/registry'
import { AddProviderModal } from './ui/add-provider-modal'
import { AddModelModal, MODEL_TYPES } from './ui/add-model-modal'
import { ModelIdModal } from './ui/model-id-modal'
import { settingsIconButton, settingsSearch, settingsTabs, showAnchoredMenu } from './ui/settings-controls'
import { migrateSettings } from './settings-migrations'
import { BYTEPLUS_SEEDANCE_ENDPOINT } from './providers/seedance-endpoints'
import { errorMessage } from './task-errors'

const SETTINGS_TABS = [
	{ value: 'general', label: 'General' },
	{ value: 'keys', label: 'API keys' },
	{ value: 'models', label: 'Models' },
	{ value: 'mcp', label: 'MCP server' },
] as const

type SettingsTab = (typeof SETTINGS_TABS)[number]['value']

export interface LastSelection {
	modelId?: string
	params?: Record<string, string | number>
	batchCount?: number
}

export interface ModelPref {
	enabled: boolean
	selectedProvider: string
}

export interface GeneratedAssetRecord {
	path: string
	canvasPath: string
	createdAt: number
}

export interface UpdatePromptState {
	lastCheckedAt?: number
	latestVersion?: string
	latestReleaseUrl?: string
	latestReleaseName?: string
	lastPromptedVersion?: string
	lastPromptedAt?: number
}

export interface BragiSettings {
	settingsSchemaVersion: number
	outputDir: string
	/** Set to true once the user has been prompted about the legacy ss/ → _bragi/assets/ migration. */
	migrationPrompted: boolean
	/** Set to true once the 1.9.0 provider-prefs migration ran. */
	migrationProviders_1_9: boolean

	// Provider keys
	providers: {
		openai: string
		gemini: string
		anthropic: string
		bedrockAccessKeyId: string
		bedrockSecretAccessKey: string
		bedrockRegion: string
		bytedance: string
		byteplus: string
			byteplusSeedanceEndpoint: string
			byteplusAccessKey: string
			byteplusSecretKey: string
			byteplusAssetGroupId: string
			klingAk: string
			klingSk: string
			bfl: string
			runpod: string
			fal: string
			pika: string
			higgsfield: string
		minimax: string
		mureka: string
		sonilo: string
		breezeblue: string
		elevenlabs: string
		legnext: string
		tokenrouter: string
		tokenrouterModelArkAssetGroupId: string
		token360: string
		token360AssetGroupId: string
		mulerouter: string
		apimart: string
		suchuang: string
		lumaToken: string
		xai: string
		dashscope: string
		dashscopeBaseUrl: string
		svnewapi: string
		svnewapiBaseUrl: string
	}

	// Per-model preferences
	modelPrefs: Record<string, ModelPref>
	providerModelPrefs: Record<string, Record<string, boolean>>
	/** Per-provider override of the API model id sent for a model. providerId → modelId → apiModelId. */
	apiModelIdOverrides: Record<string, Record<string, string>>

	// Model display order per type
	modelOrder: {
		image: string[]
		video: string[]
		text: string[]
		audio: string[]
	}

	// Last selection memory
	lastImage?: LastSelection
	lastVideo?: LastSelection
	lastAudio?: LastSelection
	lastText?: LastSelection

	// Community-review-safe indexes. These replace whole-vault enumeration for
	// MCP canvas listing and generated asset cleanup.
	knownCanvases: string[]
	generatedAssets: GeneratedAssetRecord[]
	updatePrompt: UpdatePromptState

	// MCP server
	mcpEnabled: boolean
	mcpPort: number
	mcpToken: string   // optional; when non-empty, all requests require Authorization: Bearer <token>

}

export const DEFAULT_SETTINGS: BragiSettings = {
	settingsSchemaVersion: 0,
	outputDir: 'assets',
	migrationPrompted: false,
	migrationProviders_1_9: false,
	providers: {
		openai: '',
		gemini: '',
		anthropic: '',
		bedrockAccessKeyId: '',
		bedrockSecretAccessKey: '',
		bedrockRegion: 'us-east-1',
		bytedance: '',
		byteplus: '',
			byteplusSeedanceEndpoint: BYTEPLUS_SEEDANCE_ENDPOINT,
			byteplusAccessKey: '',
			byteplusSecretKey: '',
			byteplusAssetGroupId: '',
			klingAk: '',
			klingSk: '',
			bfl: '',
			runpod: '',
			fal: '',
			pika: '',
			higgsfield: '',
		minimax: '',
		mureka: '',
		sonilo: '',
		breezeblue: '',
		elevenlabs: '',
		legnext: '',
		tokenrouter: '',
		tokenrouterModelArkAssetGroupId: '',
		token360: '',
		token360AssetGroupId: '',
		mulerouter: '',
		apimart: '',
		suchuang: '',
		lumaToken: '',
		xai: '',
		dashscope: '',
		dashscopeBaseUrl: 'https://dashscope.aliyuncs.com/api/v1',
		svnewapi: '',
		svnewapiBaseUrl: '',
	},
	modelPrefs: {},
	providerModelPrefs: {},
	apiModelIdOverrides: {},
	modelOrder: {
		image: [],
		video: [],
		text: [],
		audio: [],
	},
	mcpEnabled: false,
	mcpPort: 17775,
	mcpToken: '',
	knownCanvases: [],
	generatedAssets: [],
	updatePrompt: {},
}

export class BragiSettingTab extends PluginSettingTab {
	plugin: BragiCanvas
	private activeTab: SettingsTab = 'general'
	private modelType: GenerationType = 'image'
	private modelQuery = ''
	private providerQuery = ''
	private expandedTypes = new Set<GenerationType>()

	constructor(app: App, plugin: BragiCanvas) {
		super(app, plugin)
		this.plugin = plugin
	}

	// PluginSettingTab.display() is deprecated since Obsidian 1.13.0 in favor of
	// the declarative getSettingDefinitions(), but it remains the required
	// imperative entry point for plugins that target Obsidian < 1.13.0 (our
	// minAppVersion is 1.8.7). Keep this override thin and route every render —
	// including internal re-renders — through renderSettings() so no deprecated
	// member is referenced.
	display(): void {
		this.renderSettings()
	}

	showModels(model?: ModelConfig): void {
		this.activeTab = 'models'
		if (model) {
			this.modelType = model.type
			this.modelQuery = ''
			this.expandedTypes.add(model.type)
		}
		this.app.setting.open()
		this.app.setting.openTabById(this.plugin.manifest.id)
		this.renderSettings(model)
	}

	private renderSettings(focusModel?: ModelConfig): void {
		const { containerEl } = this
		const scrollTop = containerEl.scrollTop
		const restoreScroll = !focusModel
		containerEl.empty()
		containerEl.addClass('bragi-settings')
		const tabs = containerEl.createDiv()
		const content = containerEl.createDiv({ attr: { role: 'tabpanel' } })
		const renderPane = () => {
			content.empty()
			switch (this.activeTab) {
				case 'general': this.renderGeneral(content); break
				case 'keys': this.renderProvidersSection(content); break
				case 'models': this.renderModels(content, focusModel); break
				case 'mcp': this.renderMcp(content); break
			}
			focusModel = undefined
		}
		settingsTabs(tabs, [...SETTINGS_TABS], this.activeTab, 'Bragi Canvas settings', tab => {
			this.activeTab = tab
			renderPane()
			containerEl.scrollTop = 0
		})
		renderPane()
		if (restoreScroll) containerEl.scrollTop = scrollTop
	}

	private renderGeneral(containerEl: HTMLElement): void {
		new Setting(containerEl)
			.setName('Clean up unused files')
			.setDesc('Delete bragi-generated files that are indexed for the active canvas but no longer used there')
			.addButton(btn => btn
				.setButtonText('Clean up')
				.onClick(() => {
					void this.cleanUpUnusedAssets()
				}))

		const importInput = containerEl.createEl('input', {
			type: 'file',
			cls: 'bragi-hidden',
		})
		importInput.accept = '.json,application/json'
		importInput.addEventListener('change', () => {
			const file = importInput.files?.[0]
			importInput.value = ''
			if (!file) return
			void this.handleSettingsImportFile(file)
		})

		new Setting(containerEl)
			.setName('Import settings')
			.setDesc('Choose a data.json file. If it looks valid, you can replace your current settings.')
			.addButton(btn => btn
				.setButtonText('Choose file')
				.onClick(() => importInput.click()))

		this.renderCloudStorageSection(containerEl)

	}

	private renderMcp(containerEl: HTMLElement): void {
		new Setting(containerEl)
			.setName('Enable mcp server')
			.setDesc('Allow clients to control canvas operations through the mcp protocol')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.mcpEnabled)
				.onChange((v) => {
					void (async () => {
						this.plugin.settings.mcpEnabled = v
						await this.plugin.saveSettings()
						if (v) this.plugin.startMcpServer()
						else this.plugin.stopMcpServer()
					})()
				}))

		new Setting(containerEl)
			.setName('Mcp port')
			.setDesc('Localhost port for mcp server (requires restart)')
			.addText(text => text
				.setValue(String(this.plugin.settings.mcpPort))
				.onChange((v) => {
					void (async () => {
						const port = parseInt(v, 10)
						if (!isNaN(port) && port > 0 && port < 65536) {
							this.plugin.settings.mcpPort = port
							await this.plugin.saveSettings()
						}
					})()
				}))

		new Setting(containerEl)
			.setName('Mcp access token')
			.setDesc('Optional. When set, clients must send "Authorization: Bearer <token>" on every request. Leave blank for open localhost access.')
			.addText(text => {
				text.inputEl.type = 'password'
				text.setPlaceholder('Leave blank to disable auth')
					.setValue(this.plugin.settings.mcpToken)
					.onChange((v) => {
						void (async () => {
							this.plugin.settings.mcpToken = v.trim()
							await this.plugin.saveSettings()
						})()
					})
		})

	}

	private renderCloudStorageSection(containerEl: HTMLElement): void {
		new Setting(containerEl)
			.setName('Temporary cloud')
			.setDesc('Briefly hosts your files so model apis can fetch them. Scheduled to expire after one day.')
			.addDropdown(dd => {
				dd.addOption('bragi', 'Bragi')
				dd.setValue('bragi')
				dd.setDisabled(true)
			})
			.addButton(btn => btn
				.setButtonText('Test')
				.onClick(() => {
					void (async () => {
						btn.setDisabled(true).setButtonText('Testing…')
						try {
							const { testBragiRelay, BUILTIN_BRAGI_RELAY } = await import('./providers/bragi-relay')
							const result = await testBragiRelay(BUILTIN_BRAGI_RELAY)
							if (result.ok) new Notice('Cloud storage works')
							else new Notice(`Test failed: ${result.error}`)
						} finally {
							btn.setDisabled(false).setButtonText('Test')
						}
					})()
				}))
	}

	private renderProvidersSection(containerEl: HTMLElement): void {
		const search = settingsSearch(containerEl, 'Search providers', this.providerQuery)
		const table = containerEl.createDiv({ cls: 'bragi-settings-table bragi-keys-table' })
		const providers = [...PROVIDERS].sort((a, b) => a.name.localeCompare(b.name))
		const renderList = () => {
			table.empty()
			const query = this.providerQuery.trim().toLowerCase()
			const matches = providers.filter(provider => provider.name.toLowerCase().includes(query))
			if (!matches.length) {
				table.createDiv({ cls: 'bragi-settings-empty', text: 'No matching providers' })
				return
			}
			const head = table.createDiv({ cls: 'bragi-settings-table-head bragi-provider-row' })
			head.createSpan({ text: 'Provider' })
			head.createSpan({ text: 'Key' })
			for (const spec of matches) {
				const row = table.createEl('button', { type: 'button', cls: 'bragi-settings-table-button bragi-provider-row' })
				row.createSpan({ text: spec.name })
				const key = this.plugin.settings.providers[spec.fields[0].key] ?? ''
				const configured = spec.isConfigured(this.plugin.settings)
				row.createSpan({
					text: configured ? `••••${key.length > 4 ? ` ${key.slice(-4)}` : ''}` : 'Add',
					cls: configured ? 'bragi-settings-muted' : 'bragi-settings-link',
				})
				setIcon(row.createSpan({ cls: 'bragi-settings-row-icon' }), 'chevron-right')
				row.addEventListener('click', () => new AddProviderModal(this.plugin, spec, renderList).open())
			}
		}
		search.addEventListener('input', () => {
			this.providerQuery = search.value
			renderList()
		})
		renderList()
	}

	private async handleSettingsImportFile(file: File): Promise<void> {
		if (!file.name.toLowerCase().endsWith('.json')) {
			this.showImportFailedModal()
			return
		}

		let parsed: unknown
		try {
			parsed = JSON.parse(await file.text())
		} catch {
			this.showImportFailedModal()
			return
		}

		const result = migrateSettings(parsed, DEFAULT_SETTINGS, { requireRecognizable: true, strict: true })
		if (!result.valid) {
			this.showImportFailedModal()
			return
		}

		this.showImportConfirmModal(file.name, result.settings)
	}

	private showImportFailedModal(): void {
		const modal = new Modal(this.app)
		modal.modalEl.classList.add('bragi-modal')
		modal.titleEl.setText('Can\'t import this file')
		modal.contentEl.createEl('p', {
			text: 'This does not look like a settings file. Please choose data.json from a plugin folder.',
		})
		modal.contentEl.createEl('p', {
			text: 'No settings were changed.',
			cls: 'mod-muted',
		})

		const row = modal.contentEl.createDiv({ cls: 'modal-button-container' })
		const closeBtn = row.createEl('button', { text: 'Close' })
		closeBtn.addEventListener('click', () => modal.close())
		modal.open()
	}

	private showImportConfirmModal(fileName: string, importedSettings: BragiSettings): void {
		const modal = new Modal(this.app)
		modal.modalEl.classList.add('bragi-modal')
		modal.titleEl.setText('Import settings?')
		modal.contentEl.createEl('p', {
			text: `The file "${fileName}" looks OK.`,
		})
		modal.contentEl.createEl('p', {
			text: 'This will replace your current settings, including providers, model list, model order, and local server options.',
		})
		modal.contentEl.createEl('p', {
			text: 'This can\'t be undone. Only import a file from someone you trust because it can include API keys.',
			cls: 'mod-warning',
		})

		const row = modal.contentEl.createDiv({ cls: 'modal-button-container' })
		const cancelBtn = row.createEl('button', { text: 'Cancel' })
		cancelBtn.addEventListener('click', () => modal.close())

		const importBtn = row.createEl('button', { text: 'Import settings', cls: 'mod-destructive' })
		importBtn.classList.add('bragi-danger-button')
		importBtn.addEventListener('click', () => {
			void (async () => {
				const previousSettings = this.plugin.settings
				try {
					this.plugin.settings = importedSettings
					await this.plugin.saveSettings()
					this.plugin.stopMcpServer()
					if (this.plugin.settings.mcpEnabled) this.plugin.startMcpServer()
					modal.close()
					this.renderSettings()
					new Notice('Settings imported')
				} catch (err) {
					this.plugin.settings = previousSettings
					console.error('Bragi Canvas: settings import failed', err)
					new Notice('Import failed. No settings were changed.')
				}
			})()
		})

		modal.open()
	}

	private renderModels(container: HTMLElement, focusModel?: ModelConfig): void {
		const settings = this.plugin.settings
		const tools = container.createDiv({ cls: 'bragi-settings-tools' })
		const search = settingsSearch(tools, 'Search models', this.modelQuery)
		const add = tools.createEl('button', { type: 'button', cls: 'bragi-settings-primary' })
		setIcon(add.createSpan(), 'plus')
		add.createSpan({ text: 'Add model' })
		add.addEventListener('click', () => new AddModelModal(this.plugin, model => this.focusModel(model), this.modelType).open())
		const counts = MODEL_TYPES.map(type => ({
			...type, count: ALL_MODELS.filter(model => model.type === type.value && isAddedModel(settings, model)).length,
		}))
		settingsTabs(container, counts, this.modelType, 'Model type', type => {
			this.modelType = type
			renderList()
		}, true)
		const list = container.createDiv({ cls: 'bragi-settings-table' })
		const renderList = () => {
			list.empty()
			const query = this.modelQuery.trim().toLowerCase()
			const enabled = ALL_MODELS.filter(model => model.type === this.modelType && isAddedModel(settings, model))
			const enabledById = new Map(enabled.map(model => [model.id, model]))
			const ordered = new Set([
				...settings.modelOrder[this.modelType].flatMap(id => enabledById.get(id) ?? []),
				...enabled,
			])
			const matches = [...ordered].filter(model => model.name.toLowerCase().includes(query))
			if (!matches.length) {
				list.createDiv({ cls: 'bragi-settings-empty', text: query ? 'No matching models' : `No ${this.modelType} models added` })
				return
			}
			const head = list.createDiv({ cls: 'bragi-settings-table-head bragi-settings-model-row' })
			head.createSpan({ text: 'Model' })
			head.createSpan({ text: 'Runs on' })
			const expanded = this.expandedTypes.has(this.modelType)
			const shown = expanded || query ? matches : matches.slice(0, 5)
			for (const model of shown) this.renderModelRow(list, model, [...ordered])
			if (!query && matches.length > 5) {
				const more = list.createEl('button', {
					type: 'button', text: expanded ? 'Show fewer' : `Show ${matches.length - 5} more`,
					cls: 'bragi-settings-table-button bragi-settings-more', attr: { 'aria-expanded': String(expanded) },
				})
				more.addEventListener('click', () => {
					if (expanded) this.expandedTypes.delete(this.modelType)
					else this.expandedTypes.add(this.modelType)
					renderList()
					list.querySelector<HTMLElement>('.bragi-settings-more')?.focus({ preventScroll: true })
				})
			}
		}
		search.addEventListener('input', () => {
			this.modelQuery = search.value
			renderList()
		})
		renderList()
		if (focusModel) {
			const row = [...list.children].find(row => row.getAttribute('data-model-id') === focusModel.id)
			row?.querySelector('button')?.focus()
		}
	}

	private focusModel(model: ModelConfig): void {
		this.modelType = model.type
		this.modelQuery = ''
		this.expandedTypes.add(model.type)
		this.renderSettings(model)
	}

	private renderModelRow(list: HTMLElement, model: ModelConfig, order: ModelConfig[]): void {
		const settings = this.plugin.settings
		const pref = settings.modelPrefs[model.id]
		const connected = getConnectedConfiguredProviderIds(settings, model)
		const active = getActiveProvider(model, pref.selectedProvider, connected)
		const row = list.createDiv({ cls: 'bragi-settings-model-row', attr: { 'data-model-id': model.id } })
		const name = row.createDiv({ cls: 'bragi-settings-model-name' })
		const drag = name.createSpan({ cls: 'bragi-settings-drag', attr: { draggable: 'true', 'aria-hidden': 'true' } })
		setIcon(drag, 'grip-vertical')
		name.createSpan({ text: model.name })
		const connect = () => new AddModelModal(this.plugin, () => this.renderSettings(model), model.type, model).open()
		const addConnectAction = (menu: Menu) => menu.addItem(item =>
			item.setTitle('Connect another provider…').setIcon('plus').onClick(connect))
		const setDefault = async (providerId: string) => {
			if (!getConnectedConfiguredProviderIds(settings, model).includes(providerId)) return
			settings.modelPrefs[model.id] = { ...pref, selectedProvider: providerId }
			await this.plugin.saveSettings()
			this.renderSettings(model)
		}
		const runsOn = row.createDiv({ cls: 'bragi-settings-runs-on' })
		const selectedSpec = getProvider(pref.selectedProvider)
		const runsButton = runsOn.createEl('button', {
			type: 'button', text: active ? getProvider(active)?.name ?? active : 'Add key',
			cls: active ? 'bragi-settings-text-button' : 'bragi-settings-text-button bragi-settings-link',
			attr: active || !selectedSpec ? { 'aria-haspopup': 'menu' } : {},
		})
		const showProviders = (anchor: HTMLButtonElement) => {
			const menu = new Menu()
			for (const providerId of connected) menu.addItem(item =>
				item.setTitle(getProvider(providerId)?.name ?? providerId).setChecked(providerId === active)
					.onClick(() => { void setDefault(providerId).catch((error: unknown) => new Notice(errorMessage(error))) }))
			if (connected.length) menu.addSeparator()
			addConnectAction(menu)
			showAnchoredMenu(menu, anchor)
		}
		runsButton.addEventListener('click', () => {
			if (!active && selectedSpec) new AddProviderModal(this.plugin, selectedSpec, () => this.renderSettings(model)).open()
			else showProviders(runsButton)
		})
		if (active && connected.length > 1) runsOn.createSpan({ cls: 'bragi-settings-count-badge', text: `+${connected.length - 1}` })
		const linked = getConnectedProviderIds(settings, model)
		if (active && linked.some(id => settings.apiModelIdOverrides[id]?.[model.id])) {
			runsOn.createSpan({ cls: 'bragi-settings-count-badge', text: 'Custom ID' })
		}

		const more = settingsIconButton(row, 'more-horizontal', `${model.name} actions`)
		more.setAttribute('aria-haspopup', 'menu')
		more.addEventListener('click', () => {
			const menu = new Menu()
			addConnectAction(menu)
			if (!active && connected.length) menu.addItem(item => item.setTitle('Change default provider…').onClick(() => showProviders(more)))
			if (linked.some(id => isApiModelIdEditable(model, id))) menu.addItem(item =>
				item.setTitle('Model ID…').setIcon('pencil').onClick(() => {
					new ModelIdModal(this.plugin, model, () => this.renderSettings(model)).open()
				}))
			menu.addSeparator()
			menu.addItem(item => item.setTitle('Remove model').setIcon('trash-2').setWarning(true).onClick(() => this.confirmModelRemoval(model)))
			showAnchoredMenu(menu, more)
		})

		drag.addEventListener('dragstart', event => {
			event.dataTransfer?.setData('text/plain', model.id)
			row.addClass('is-dragging')
		})
		drag.addEventListener('dragend', () => row.removeClass('is-dragging'))
		row.addEventListener('dragover', event => {
			event.preventDefault()
			row.addClass('drag-over')
		})
		row.addEventListener('dragleave', () => row.removeClass('drag-over'))
		row.addEventListener('drop', event => {
			event.preventDefault()
			row.removeClass('drag-over')
			const id = event.dataTransfer?.getData('text/plain')
			const current = order.map(item => item.id)
			const from = current.findIndex(item => item === id)
			const to = current.indexOf(model.id)
			if (!id || from < 0 || from === to) return
			current.splice(from, 1)
			current.splice(to, 0, id)
			const orderType = model.type
			const remaining = settings.modelOrder[orderType].filter(item => !current.includes(item))
			settings.modelOrder[orderType] = [...current, ...remaining]
			void this.plugin.saveSettings().then(() => this.renderSettings()).catch((error: unknown) => new Notice(errorMessage(error)))
		})
	}

	private confirmModelRemoval(model: ModelConfig): void {
		const modal = new Modal(this.app)
		modal.modalEl.addClass('bragi-modal')
		modal.setTitle(`Remove ${model.name}?`)
		modal.contentEl.createEl('p', { text: `${model.name} will be removed from the generate bar. Its provider keys will stay saved.` })
		const actions = modal.contentEl.createDiv({ cls: 'modal-button-container' })
		actions.createEl('button', { type: 'button', text: 'Cancel' }).addEventListener('click', () => modal.close())
		const confirm = actions.createEl('button', { type: 'button', text: 'Remove model', cls: 'mod-warning' })
		confirm.addEventListener('click', () => {
			confirm.disabled = true
			disableModel(this.plugin.settings, model.id)
			void this.plugin.saveSettings().then(() => {
				modal.close()
				this.renderSettings()
			}).catch((error: unknown) => new Notice(errorMessage(error))).finally(() => { confirm.disabled = false })
		})
		modal.open()
	}

	/** Delete indexed files in _bragi/assets/ that are no longer referenced by the active canvas. */
	private async cleanUpUnusedAssets(): Promise<void> {
		const canvas = this.plugin.getActiveCanvas()
		const canvasPath = this.plugin.getActiveCanvasPath()
		if (!canvas || !canvasPath) {
			new Notice('Open a canvas first')
			return
		}

		const adapter = this.app.vault.adapter
		const assetDir = '_bragi/assets'

		if (!await adapter.exists(assetDir)) {
			new Notice('No generated files yet — nothing to clean')
			return
		}

		const referenced = new Set<string>()
		for (const node of canvas.getData().nodes || []) {
			if (node.file) referenced.add(node.file)
			if (node.background) referenced.add(node.background)
		}

		const listing = await adapter.list(assetDir)
		const existingAssetFiles = new Set(listing.files)
		const indexedForCanvas = this.plugin.settings.generatedAssets
			.filter(record => record.canvasPath === canvasPath)
			.filter(record => existingAssetFiles.has(record.path))

		const indexedExistingPaths = new Set(indexedForCanvas.map(record => record.path))
		if (indexedExistingPaths.size !== this.plugin.settings.generatedAssets.filter(record => record.canvasPath === canvasPath).length) {
			this.plugin.settings.generatedAssets = this.plugin.settings.generatedAssets
				.filter(record => record.canvasPath !== canvasPath || existingAssetFiles.has(record.path))
			void this.plugin.saveSettings()
		}

		const toDelete = [...indexedExistingPaths].filter(path => !referenced.has(path))

		if (toDelete.length === 0) {
			if (indexedForCanvas.length === 0) {
				new Notice('No indexed generated files for this canvas yet')
			} else {
				new Notice('Everything indexed for this canvas is in use')
			}
			return
		}

		const sizes = await Promise.all(toDelete.map(async p => {
			try {
				const stat = await adapter.stat(p)
				return stat?.size || 0
			} catch { return 0 }
		}))
		const totalSize = sizes.reduce((a, b) => a + b, 0)

		const sizeMB = (totalSize / 1024 / 1024).toFixed(1)

		const confirmModal = new Modal(this.app)
		confirmModal.modalEl.classList.add('bragi-modal')
		confirmModal.titleEl.setText('Clean up unused files')
		confirmModal.contentEl.createEl('p', {
			text: `${toDelete.length} indexed file${toDelete.length > 1 ? 's' : ''} (${sizeMB} MB) aren't used by the active canvas.`,
		})

		const listEl = confirmModal.contentEl.createEl('details')
		listEl.createEl('summary', { text: 'Show files' })
		const ul = listEl.createEl('ul')
		for (const p of toDelete.slice(0, 50)) {
			ul.createEl('li', { text: p.split('/').pop() || p, cls: 'mod-muted' })
		}
		if (toDelete.length > 50) {
			ul.createEl('li', { text: `… and ${toDelete.length - 50} more` })
		}

		confirmModal.contentEl.createEl('p', {
			text: "This can't be undone.",
			cls: 'mod-warning',
		})

		const btnContainer = confirmModal.contentEl.createDiv({ cls: 'modal-button-container' })

		const cancelBtn = btnContainer.createEl('button', { text: 'Cancel' })
		cancelBtn.addEventListener('click', () => confirmModal.close())

		const deleteBtn = btnContainer.createEl('button', { text: `Delete ${toDelete.length}`, cls: 'mod-destructive' })
		deleteBtn.classList.add('bragi-danger-button')
		deleteBtn.addEventListener('click', () => {
			void (async () => {
				confirmModal.close()
				let deleted = 0
				for (const p of toDelete) {
					try {
						await adapter.remove(p)
						deleted++
					} catch {
						// Skip files that disappear or fail to delete.
					}
				}
				this.plugin.settings.generatedAssets = this.plugin.settings.generatedAssets
					.filter(record => !toDelete.includes(record.path))
				void this.plugin.saveSettings()
				new Notice(`Deleted ${deleted} file${deleted === 1 ? '' : 's'} — ${sizeMB} MB freed`)
			})()
		})

		confirmModal.open()
	}
}

/* eslint-enable @typescript-eslint/no-unsafe-argument -- Resume strict linting after the runtime-shaped data boundary. */
