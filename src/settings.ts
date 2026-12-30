/* eslint-disable @typescript-eslint/no-unsafe-argument -- Obsidian Canvas internals and provider payloads are runtime-shaped data that this plugin narrows at use sites. */
import { App, Menu, Modal, Notice, PluginSettingTab, Setting, setIcon, type ButtonComponent } from 'obsidian'
import { promises as fs } from 'fs'
import { dirname, join } from 'path'
import type BragiCanvas from './main'
import { ALL_MODELS, getActiveProvider, isApiModelIdEditable, type GenerationType, type ModelConfig } from './models'
import { disableModel, getConnectedConfiguredProviderIds, getConnectedProviderIds, isAddedModel } from './provider-model-prefs'
import { getProvider, PROVIDERS } from './providers/registry'
import { AddProviderModal } from './ui/add-provider-modal'
import { AddModelModal, MODEL_TYPES } from './ui/add-model-modal'
import { ModelIdModal } from './ui/model-id-modal'
import { renderInvitation } from './ui/mcp-invitation'
import { settingsIconButton, settingsSearch, settingsTabs, showAnchoredMenu } from './ui/settings-controls'
import { exportProviderCredentials, readProviderCredentials } from './provider-credentials'
import { cleanUnusedAssets, findUnusedAssets, formatAssetSize, unusedAssetSummary, type UnusedAsset } from './unused-assets'
import { getSaveDialog } from './import-export'
import { BYTEPLUS_SEEDANCE_ENDPOINT } from './providers/seedance-endpoints'
import { errorMessage } from './task-errors'

const SETTINGS_TABS = [
	{ value: 'general', label: 'General' },
	{ value: 'models', label: 'Models' },
	{ value: 'keys', label: 'Credentials' },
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
			sandai: string
			machgen: string
		minimax: string
		mureka: string
		sonilo: string
		breezeblue: string
		elevenlabs: string
		legnext: string
		tokenhub: string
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
		beatapi: string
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
			sandai: '',
			machgen: '',
		minimax: '',
		mureka: '',
		sonilo: '',
		breezeblue: '',
		elevenlabs: '',
		legnext: '',
		tokenhub: '',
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
		beatapi: '',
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

	showMcp(): void {
		this.activeTab = 'mcp'
		this.app.setting.open()
		this.app.setting.openTabById(this.plugin.manifest.id)
		this.renderSettings()
		this.containerEl.scrollTop = 0
	}

	showModels(model?: ModelConfig): void {
		this.activeTab = 'models'
		if (model) {
			this.modelType = model.type
			this.modelQuery = ''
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
			content.toggleClass('bragi-settings-native-rows', this.activeTab === 'general' || this.activeTab === 'mcp')
			content.toggleClass('bragi-mcp-settings', this.activeTab === 'mcp')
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
		const cleanup = new Setting(containerEl)
			.setName('Free up space')
		cleanup.descEl.setAttribute('role', 'status')
		cleanup.addButton(button => {
			button.setButtonText('Clean up').setDisabled(true)
				.onClick(() => { void this.openCleanup(cleanup, button) })
			void this.refreshUnusedAssets(cleanup, button)
		})

		const credentials = new Setting(containerEl)
			.setName('Import and export credentials')
			.setDesc('All provider credentials in one JSON file.')
		const importInput = credentials.controlEl.createEl('input', {
			type: 'file',
			cls: 'bragi-hidden',
		})
		importInput.accept = '.json,application/json'
		importInput.addEventListener('change', () => {
			const file = importInput.files?.[0]
			importInput.value = ''
			if (file) void this.handleCredentialFile(file)
		})

		credentials
			.addButton(button => button.setButtonText('Import').onClick(() => importInput.click()))
			.addButton(button => button.setButtonText('Export').onClick(() => this.confirmCredentialExport()))

		this.renderCloudStorageSection(containerEl)
	}

	private renderMcp(containerEl: HTMLElement): void {
		new Setting(containerEl)
			.setName('Enable MCP server')
			.setDesc('Let trusted local agents read and edit your canvases.')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.mcpEnabled)
				.onChange((v) => {
					void (async () => {
						this.plugin.settings.mcpEnabled = v
						update(this.plugin.settings.mcpPort, v)
						await this.plugin.saveSettings()
						if (this.plugin.settings.mcpEnabled !== v) return
						if (v) this.plugin.startMcpServer()
						else this.plugin.stopMcpServer()
					})()
				}))

		new Setting(containerEl)
			.setName('MCP port')
			.setDesc('Restart the server after changing the port.')
			.addText(text => text
				.setValue(String(this.plugin.settings.mcpPort))
				.onChange((v) => {
					const port = Number(v)
					const valid = /^\d+$/.test(v) && port > 0 && port < 65536
					text.inputEl.setAttribute('aria-invalid', String(!valid))
					if (!valid) return
					this.plugin.settings.mcpPort = port
					update(port, this.plugin.settings.mcpEnabled)
					void this.plugin.saveSettings()
				}))

		new Setting(containerEl)
			.setName('MCP access token')
			.setDesc('Optional. Configure it separately in your agent. The prompt never includes it. Without a token, any local client can connect.')
			.addText(text => {
				text.inputEl.type = 'password'
				const eye = text.inputEl.parentElement?.createEl('button', { cls: 'clickable-icon', attr: { type: 'button' } })
				if (eye) {
					const sync = () => {
						const hidden = text.inputEl.type === 'password'
						setIcon(eye, hidden ? 'eye-off' : 'eye')
						eye.setAttribute('aria-label', hidden ? 'Show token' : 'Hide token')
					}
					sync()
					eye.addEventListener('click', () => {
						text.inputEl.type = text.inputEl.type === 'password' ? 'text' : 'password'
						sync()
					})
				}
				text.setPlaceholder('Leave blank to disable auth')
					.setValue(this.plugin.settings.mcpToken)
					.onChange((v) => {
						void (async () => {
							this.plugin.settings.mcpToken = v.trim()
							await this.plugin.saveSettings()
						})()
					})
			})
		const update = renderInvitation(containerEl)
		update(this.plugin.settings.mcpPort, this.plugin.settings.mcpEnabled)
	}

	private renderCloudStorageSection(containerEl: HTMLElement): void {
		new Setting(containerEl)
			.setName('Temporary cloud')
			.setDesc('Bragi hosts your files for 24 hours so models can fetch them.')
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

	private async handleCredentialFile(file: File): Promise<void> {
		let credentials: ReturnType<typeof readProviderCredentials>
		try {
			const data: unknown = JSON.parse(await file.text())
			credentials = readProviderCredentials(data)
		} catch (error: unknown) {
			const modal = new Modal(this.app)
			modal.modalEl.addClass('bragi-modal')
			modal.setTitle("Can't import credentials")
			modal.contentEl.createEl('p', {
				text: error instanceof SyntaxError ? 'Choose a Bragi credentials export or a plugin data.json file.' : errorMessage(error),
			})
			modal.contentEl.createDiv({ cls: 'modal-button-container' })
				.createEl('button', { text: 'Close' }).addEventListener('click', () => modal.close())
			modal.open()
			return
		}

		const modal = new Modal(this.app)
		modal.modalEl.addClass('bragi-modal')
		modal.setTitle('Import credentials?')
		modal.contentEl.createEl('p', { text: `Replace the credentials for these providers using "${file.name}".` })
		const list = modal.contentEl.createEl('ul')
		for (const name of credentials.names) list.createEl('li', { text: name })
		modal.contentEl.createEl('p', { text: 'Only import credentials from a source you trust.' })
		const actions = modal.contentEl.createDiv({ cls: 'modal-button-container' })
		actions.createEl('button', { text: 'Cancel' }).addEventListener('click', () => modal.close())
		const confirm = actions.createEl('button', { text: 'Import', cls: 'bragi-settings-primary' })
		confirm.addEventListener('click', () => {
			confirm.disabled = true
			const settings = this.plugin.settings
			const previous = settings.providers
			const next = { ...previous, ...credentials.values }
			settings.providers = next
			void this.plugin.saveSettings().then(() => {
				modal.close()
				new Notice('Provider credentials imported')
			}).catch(() => {
				if (settings.providers === next) settings.providers = previous
				new Notice('Could not save the imported credentials.')
			}).finally(() => { confirm.disabled = false })
		})
		modal.open()
	}

	private confirmCredentialExport(): void {
		const modal = new Modal(this.app)
		modal.modalEl.addClass('bragi-modal')
		modal.setTitle('Export credentials?')
		modal.contentEl.createEl('p', {
			text: 'This JSON file stores your provider credentials in plain text. Save it somewhere private.',
		})
		const actions = modal.contentEl.createDiv({ cls: 'modal-button-container' })
		actions.createEl('button', { text: 'Cancel' }).addEventListener('click', () => modal.close())
		const confirm = actions.createEl('button', { text: 'Export', cls: 'bragi-settings-primary' })
		confirm.addEventListener('click', () => {
			confirm.disabled = true
			void this.saveCredentialExport(modal.contentEl.ownerDocument).then(saved => {
				if (saved) modal.close()
			}).catch(() => new Notice('Could not export provider credentials.')).finally(() => { confirm.disabled = false })
		})
		modal.open()
	}

	private async saveCredentialExport(document: Document): Promise<boolean> {
		const fileName = 'bragi-provider-credentials.json'
		const dialog = getSaveDialog()
		if (dialog) {
			const path = dialog.showSaveDialogSync({ defaultPath: fileName, filters: [{ name: 'JSON', extensions: ['json'] }] })
			if (!path) return false
			const temporary = await fs.mkdtemp(join(dirname(path), '.bragi-credentials-'))
			try {
				const staging = join(temporary, fileName)
				await fs.writeFile(staging, exportProviderCredentials(this.plugin.settings.providers), { mode: 0o600 })
				await fs.rename(staging, path)
			} finally {
				await fs.rm(temporary, { recursive: true, force: true })
			}
			new Notice('Provider credentials exported')
			return true
		}

		const url = URL.createObjectURL(new Blob([exportProviderCredentials(this.plugin.settings.providers)], { type: 'application/json' }))
		const link = document.body.createEl('a', { cls: 'bragi-hidden' })
		link.href = url
		link.download = fileName
		link.click()
		link.remove()
		window.setTimeout(() => URL.revokeObjectURL(url), 1000)
		return true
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
			const ordered = [...new Set([
				...settings.modelOrder[this.modelType].flatMap(id => enabledById.get(id) ?? []),
				...enabled,
			])]
			const matches = ordered.filter(model => model.name.toLowerCase().includes(query))
			if (!matches.length) {
				list.createDiv({ cls: 'bragi-settings-empty', text: query ? 'No matching models' : `No ${this.modelType} models added` })
				return
			}
			const head = list.createDiv({ cls: 'bragi-settings-table-head bragi-settings-model-row' })
			head.createSpan({ text: 'Model' })
			head.createSpan({ text: 'Runs on' })
			for (const model of matches) this.renderModelRow(list, model, ordered)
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

	private scanUnusedAssets(): Promise<UnusedAsset[]> {
		return findUnusedAssets(this.app, this.plugin.getOutputDir(), () =>
			this.plugin.taskQueue.getSnapshots().flatMap(task => task.filePath ? [task.filePath] : []))
	}

	private async refreshUnusedAssets(setting: Setting, button: ButtonComponent): Promise<UnusedAsset[]> {
		button.setDisabled(true)
		const waitForGeneration = (): UnusedAsset[] => {
			setting.setDesc('Waiting for generation to finish…')
			window.setTimeout(() => {
				if (setting.settingEl.isConnected) void this.refreshUnusedAssets(setting, button)
			}, 750)
			return []
		}
		if (this.plugin.isGenerationWriting()) return waitForGeneration()
		setting.setDesc('Checking for unused files…')
		try {
			const assets = await this.scanUnusedAssets()
			if (this.plugin.isGenerationWriting()) return waitForGeneration()
			setting.setDesc(unusedAssetSummary(assets))
			button.setDisabled(assets.length === 0)
			return assets
		} catch (error: unknown) {
			setting.setDesc(errorMessage(error))
			button.setDisabled(false)
			return []
		}
	}

	private async openCleanup(setting: Setting, button: ButtonComponent): Promise<void> {
		const assets = await this.refreshUnusedAssets(setting, button)
		if (!assets.length || !setting.settingEl.isConnected) return
		button.setDisabled(true)

		const modal = new Modal(this.app)
		modal.modalEl.addClass('bragi-modal')
		modal.setTitle('Clean up unused files')
		modal.contentEl.createEl('p', { text: unusedAssetSummary(assets) })
		const details = modal.contentEl.createEl('details', { cls: 'bragi-cleanup-files' })
		details.createEl('summary', { text: 'Show files' })
		const list = details.createEl('ul')
		for (const file of assets) list.createEl('li', { text: file.path })
		modal.contentEl.createEl('p', { text: 'Files will be removed from this vault using your Obsidian deletion preference.' })
		const actions = modal.contentEl.createDiv({ cls: 'modal-button-container' })
		const cancel = actions.createEl('button', { text: 'Cancel' })
		cancel.addEventListener('click', () => modal.close())
		const confirm = actions.createEl('button', { text: `Delete ${assets.length}`, cls: 'mod-warning bragi-danger-button' })
		let running = false
		modal.onClose = () => {
			if (!running) button.setDisabled(false)
			modal.contentEl.empty()
		}
		confirm.addEventListener('click', () => {
			if (running) return
			running = true
			confirm.disabled = true
			cancel.disabled = true
			void this.applyCleanup(assets).then(() => modal.close())
				.catch((error: unknown) => new Notice(errorMessage(error)))
				.finally(() => {
					running = false
					confirm.disabled = false
					cancel.disabled = false
					void this.refreshUnusedAssets(setting, button)
				})
		})
		modal.open()
	}

	private async applyCleanup(assets: UnusedAsset[]): Promise<void> {
		const result = await cleanUnusedAssets(this.app, assets, () => this.scanUnusedAssets(), () => this.plugin.isGenerationWriting())
		if (result.removed.length) {
			const paths = new Set(result.removed.map(file => file.path))
			this.plugin.settings.generatedAssets = this.plugin.settings.generatedAssets.filter(record => !paths.has(record.path))
			await this.plugin.saveSettings()
			const size = formatAssetSize(result.removed.reduce((total, file) => total + file.size, 0))
			new Notice(`Removed ${result.removed.length} file${result.removed.length === 1 ? '' : 's'} (${size})`)
		}
		if (result.interrupted) new Notice('Cleanup paused because vault references or generation activity changed.')
		else if (result.failed) new Notice(`Could not remove ${result.failed} file${result.failed === 1 ? '' : 's'}.`)
		else if (!result.removed.length) new Notice('None of the selected files are still unused.')
	}
}

/* eslint-enable @typescript-eslint/no-unsafe-argument -- Resume strict linting after the runtime-shaped data boundary. */
