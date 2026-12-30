import { validateDashScopeHappywanDurations, validateDashScopeHappywanInputs } from './providers/dashscope-happywan'
import { HAPPYWAN_ID, happywanUsesModelStudio } from './models/happywan'
import { validateHappywanInputs, validateHappywanMedia, validatePikaReferenceDurations } from './providers/pika-additional-video'
import { validateMagi2Inputs, validateMagi2Media, type Magi2References } from './providers/higgsfield'
import { validateWandVegaRequest } from './providers/tokenhub'
import { allowsEmptyPrompt } from './generation-prompt'
import { validateSandAiInputs } from './providers/sandai'
import { validateMachGenInputs, validateMachGenDurations } from './providers/machgen'
import { needsMachGenMagi25PixelLimit, prepareMachGenMagi25ReferenceImage } from './providers/machgen-reference-image'
import { buildApimartSeedanceRequest, getApimartSeedanceModel } from './providers/apimart-seedance-payload'
import { buildApimartViduRequest } from './providers/apimart-vidu-payload'
import { buildApimartMuseImageRequest } from './providers/apimart-muse-image-payload'
import { buildApimartPixverseRequest, validatePixverseDurations } from './providers/apimart-pixverse-payload'
import { buildApimartMuseVideoRequest, buildApimartMuseVideo2Request } from './providers/apimart-muse-video-payload'
import { prepareMuseReferenceImages } from './muse-references'
import { MUSE_IMAGE_ID } from './models/muse-image'
import { nanoBanana3 } from './models/nano-banana'
import { getNanoBanana3ImageConfig } from './providers/gemini'
import { resolveWan30ApiModelId } from './providers/wan30-variant'
import type { CanvasEdgeData } from 'obsidian/canvas'
import { errorMessage, withTimeout } from './task-errors'
import type { CanvasView } from './types/canvas-internal'
/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access -- Obsidian Canvas internals and provider payloads are runtime-shaped data that this plugin narrows at use sites. */
import { Plugin, Notice, requestUrl, Menu, Modal, Setting, normalizePath, View } from 'obsidian'
import { BragiSettings, DEFAULT_SETTINGS, BragiSettingTab, type GeneratedAssetRecord } from './settings'
import { migrateSettings } from './settings-migrations'
import { uploadPreparedRef, uploadRef } from './providers/upload'
import { prepareReferenceUpload, sniffImageMime } from './providers/image-upload-prep'
import { getProvider } from './providers/registry'
import { generationRequest, completedFiles } from './generation-info'
import { estimateGenerationCost, seedanceCompletionRate, type CostInput } from './estimated-cost'
import { getConnectedConfiguredProviderIds, getRefDelivery, resolveApiModelId } from './provider-model-prefs'
import { TaskQueue, type TaskProvider, type TaskSnapshot } from './task-queue'
import { BeatApiProvider } from './providers/beatapi'
import { placeGeneratedResult, setGeneratingStatus, getCanvasFromNode, createPlaceholderNode, replacePlaceholderWithFiles, markNodeFailed, duplicateWithConnections, computeOutputSize, readAspectRatio, sweepInterruptedPlaceholders, rehydrateFailedPlaceholders, stopGeneratingTicker } from './canvas-ops'
import { patchCanvasMenu, unpatchCanvasMenu, removeToolbarButtons } from './toolbar'
import { CanvasChrome } from './ui/canvas-chrome'
import { McpPresence } from './mcp-presence'
import { patchPlaceholderContextMenu, unpatchPlaceholderContextMenu } from './placeholder-context-menu'
import { openPanoramaViewer } from './panorama'
import { composeSelectedImageNodes } from './canvas-image-compose'
import { registerBragiIcons } from './icons'
import { showGenerateBar, showBatchGenerateBar, hideGenerateBar } from './panel'
import { getUpstreamInputs } from './edge-parser'
import { readKling4MediaDuration, validateKling4Durations } from './kling4-media'
import { assertKeyframeBindings, kling4PromptOptional } from './kling-keyframes'
import { buildApimartKling4Request } from './providers/apimart-kling4-payload'
import { buildApimartKlingLongImageRequest } from './providers/apimart-kling-long-image-payload'
import { KLING_LONG_IMAGE_ID } from './models/kling-long-image'
import { refreshAllThumbnails, removeAllThumbnails, getOrderedImages, getAssetIds } from './ref-thumbnails'
import { refreshAllTextRefs, removeAllTextRefs, getOrderedPrompts } from './text-refs'
import { getOrderedAudios } from './audio-refs'
import { resolveReferencePrompt } from './reference-prompt'
import { startEdgeHighlight, stopEdgeHighlight } from './edge-highlight'
import { CanvasMedia } from './media-node-hover'
import { exportCanvas, importCanvas } from './import-export'
import type { PanelResult } from './panel'
import type { AudioProvider, VoiceCloneResult } from './providers/types'
import { BragiMcpServer } from './mcp-server'
import { ReviewStore } from './reviews/store'
import { ReviewUI } from './reviews/view'
import type { ReviewData } from './reviews/model'
import { checkMigration } from './migrate-assets'
import { startAttachmentRedirect } from './attachment-redirect'
import { openImageAnnotationTool } from './image-annotations'
import { openVideoEditTool } from './video-edit'
import { ensureBytePlusAsset, getBytePlusAssetCreds } from './byteplus-asset-flow'
import { ensureSvNewApiAsset, getSvNewApiAssetCreds, SvNewApiAssetUnsupportedError } from './svnewapi-asset-flow'
import { ensureTokenRouterModelArkAsset, getTokenRouterModelArkCreds } from './tokenrouter-asset-flow'
import { ensureToken360Asset, getToken360AssetCreds } from './token360-asset-flow'
import { splitImageNodeIntoTiles } from './grid-split-flow'
import { isSupportedLanguage, LanguageGateModal } from './ui/language-gate'
import { installAlwaysNewTab } from './always-new-tab'
import type { Canvas, CanvasNode } from './types/canvas-internal'
import type { AudioMode, VoiceSourceMode, RefModality, ModelConfig } from './models/types'
import { DubbingModal, THREE_STEM_PROMPT, VIDEO_AUDIO_ACTIONS, type VideoAudioAction } from './ui/seed-audio-actions'
import { hasSeenIntro, openWithFeatureIntro } from './ui/feature-intro'
import { extractVideoSoundtrack, validateDubbingSubtitles } from './seed-audio-media'
import { validateSeedAudioReferences } from './providers/seed-audio'
import { getActiveProvider, getModelById } from './models'
import { canFinalizeSeedanceDraft, getSeedanceDraft, isSeedanceDraftProvider, seedanceFinalResolutions, type SeedanceDraftMetadata, type SeedanceFinalResolution } from './seedance-draft'
import { validateTextInputs } from './models/text-input-capabilities'
import { prepareTextInputs } from './text-input-prep'
import { checkForPluginUpdate, markUpdatePrompted, shouldShowAutomaticUpdatePrompt, type AvailablePluginUpdate } from './update-check'
import { UpdateReminderModal } from './ui/update-modal'
import { dashScopeRegion } from './providers/dashscope'
import { getAssetIdsForFiles, getNodeAssetId, getNodeAssetIdMap, getSeedanceAssetMediaKind, SEEDANCE_ASSET_PROVIDER_LABELS, setNodeAssetId, type SeedanceAssetProviderId } from './asset-ids'
import { getSeedanceReferenceLimits } from './seedance-capabilities'

const ELEVENLABS_VOICE_CHANGER_MODEL_ID = 'eleven_multilingual_sts_v2'

export default class BragiCanvas extends Plugin {
	settings: BragiSettings = DEFAULT_SETTINGS
	private thumbInterval: number | null = null
	private readonly canvasMedia = new CanvasMedia()
	private readonly canvasChrome = new CanvasChrome()
	private readonly presence = new McpPresence(path => !!this.app.vault.getAbstractFileByPath(path))
	private attachmentRedirectStop: (() => void) | null = null
	taskQueue = new TaskQueue()
	private mcpServer: BragiMcpServer | null = null
	private unloaded = false
	private settingsWrite: Promise<void> = Promise.resolve()
	private savedReviews: unknown
	private readonly reviews = new ReviewStore(next => this.saveSettings(next))
	private readonly reviewUI = new ReviewUI(this.reviews)
	// Placeholder IDs for sync (image/text/audio) generations currently running in
	// this session. Ghost sweeper consults this alongside TaskQueue to avoid
	// flagging an in-flight placeholder as interrupted.
	private syncGenerating = new Set<string>()
	private draftSubmissions = new Set<string>()
	// Canvases we've already swept this session — avoid repeat sweeps on every
	// layout-change event.
	private sweptCanvasPaths = new Set<string>()
	private migrationCheckedCanvasPaths = new Set<string>()
	private migrationCheckInFlight = false
	private updateCheckInFlight = false
	private updateModalOpen = false
	private settingsTab?: BragiSettingTab

	async onload() {
		// Bragi relies on Obsidian running in English (our UI hooks match the
		// default aria-labels). If the user is on a different locale, refuse to
		// set anything up and show a prompt.
		if (!isSupportedLanguage()) {
			this.app.workspace.onLayoutReady(() => {
				new LanguageGateModal(this.app, this.manifest.id).open()
			})
			return
		}

		registerBragiIcons()
		await this.loadSettings()
		const moveReviews = (from: string, to?: string) => {
			void this.reviews.move(from, to).then(() => {
				if (!this.unloaded) this.reviewUI.sync(this.activeCanvasView())
			}).catch(() => new Notice('Could not move reviews and canvas notes. Check plugin data before continuing.'))
		}
		this.registerEvent(this.app.vault.on('rename', (file, from) => moveReviews(from, file.path)))
		this.registerEvent(this.app.vault.on('delete', file => moveReviews(file.path)))
		this.taskQueue.onChange = () => this.saveSettings()
		this.taskQueue.beforeResume = () => this.tryPatchCanvas()
		this.taskQueue.isCanvasLive = (canvas, path) => this.app.workspace.getLeavesOfType('canvas').some(leaf => {
			const view = leaf.view as unknown as { canvas?: Canvas; file?: { path: string } }
			return view.canvas === canvas && view.file?.path === path
		})
		this.taskQueue.onComplete = async (filePath, canvasPath) => {
			this.rememberGeneratedAsset(filePath, canvasPath)
			await this.saveSettings()
		}
		this.addCommand({
			id: 'resume-generation-checks', name: 'Resume pending generation checks',
			callback: () => { this.tryPatchCanvas(); this.taskQueue.resume() },
		})
		this.settingsTab = new BragiSettingTab(this.app, this)
		this.addSettingTab(this.settingsTab)
		this.registerInterval(window.setInterval(() => this.presence.sweep(), 5000))
		this.registerEvent(this.app.vault.on('rename', () => this.syncChrome()))
		this.registerEvent(this.app.vault.on('delete', file => {
			if (file.path.endsWith('.canvas')) this.syncChrome()
		}))

		// Force all file-opens into new tabs — protects in-flight generation placeholders
		// from getting swapped out when the user clicks another file.
		this.register(installAlwaysNewTab(this.app))

		// Right-click menu: Set Asset ID on image and audio nodes
		this.registerEvent(
			// @ts-ignore — internal API
			this.app.workspace.on('canvas:node-menu', (menu: Menu, node: CanvasNode) => {
				const nodeData = node.getData()
				if (this.taskQueue.getSnapshots().some(task => task.placeholderNodeId === node.id && task.canvasPath === this.getCanvasPath(node.canvas))) {
					menu.addItem(item => item.setTitle('Resume checking').setIcon('refresh-cw').onClick(() => {
						this.tryPatchCanvas(); this.taskQueue.resume(node.id, this.getCanvasPath(node.canvas) || undefined)
					}))
				}
				const legacy = timedOutApimartImage(nodeData)
				if (legacy) {
					menu.addItem(item => item.setTitle('Resume checking').setIcon('refresh-cw').onClick(() => {
						void this.resumeApimartImage(node, legacy.taskId).catch((error: unknown) => new Notice(errorMessage(error)))
					}))
				}
				if (nodeData.type !== 'file') return
				const filePath = (nodeData as { file?: string }).file || ''
				if (!getSeedanceAssetMediaKind(filePath)) return

				const assetIds = getNodeAssetIdMap(node)
				const scopedCount = Object.keys(assetIds).length
				menu.addItem((item) => {
					item.setTitle(scopedCount ? `Seedance asset IDs: ${scopedCount}` : 'Set Seedance asset ID')
						.setIcon('link')
						.onClick(() => this.showAssetIdModal(node))
				})
			})
		)

		// Patch canvas menu when a canvas view opens
		this.registerEvent(
			this.app.workspace.on('layout-change', () => {
				this.tryPatchCanvas()
				this.maybeCheckForUpdatesFromActiveCanvas()
			})
		)
		this.registerEvent(
			this.app.workspace.on('active-leaf-change', () => {
				this.refreshActiveCanvasSoon()
				this.maybeCheckForUpdatesFromActiveCanvas()
			})
		)
		this.registerEvent(
			this.app.workspace.on('file-open', (file) => {
				if (file?.path.endsWith('.canvas')) {
					this.refreshActiveCanvasSoon()
					this.maybeCheckForUpdatesFromActiveCanvas()
				}
			})
		)

		this.app.workspace.onLayoutReady(() => {
			this.tryPatchCanvas()
			this.maybeCheckForUpdatesFromActiveCanvas()
			this.checkScopedMigration()
			this.attachmentRedirectStop = startAttachmentRedirect(this.app)
		})

		// Import/export commands
		this.addCommand({
			id: 'bragi-export-canvas',
			name: 'Export canvas as .bragi package',
			checkCallback: (checking: boolean) => {
				const canvas = this.getActiveCanvas()
				if (!canvas) return false
				if (!checking) void exportCanvas(this.app, this.settings, canvas)
				return true
			},
		})

		this.addCommand({
			id: 'bragi-import-merge',
			name: 'Import .bragi package (merge into current canvas)',
			checkCallback: (checking: boolean) => {
				const canvas = this.getActiveCanvas()
				if (!canvas) return false
				if (!checking) void importCanvas(this.app, this.settings, canvas, 'merge')
				return true
			},
		})

		this.addCommand({
			id: 'bragi-import-new',
			name: 'Import .bragi package (as new canvas)',
			callback: () => {
				void importCanvas(this.app, this.settings, null, 'new')
			},
		})

		this.addCommand({
			id: 'bragi-check-for-updates',
			name: 'Check for updates',
			callback: () => {
				void this.checkForUpdatesManually()
			},
		})

		if (this.settings.mcpEnabled) this.startMcpServer()
	}

	onunload() {
		this.unloaded = true
		this.reviewUI.stop()
		this.canvasChrome.stop()
		this.stopMcpServer()
		unpatchCanvasMenu()
		unpatchPlaceholderContextMenu()
		removeToolbarButtons()
		hideGenerateBar()
		removeAllThumbnails()
		removeAllTextRefs()
		stopEdgeHighlight()
		this.canvasMedia.stop()
		this.taskQueue.stop()
		stopGeneratingTicker()
		if (this.thumbInterval) window.clearInterval(this.thumbInterval)
		this.attachmentRedirectStop?.()
		this.attachmentRedirectStop = null
	}

	// ── Canvas menu patching ────────────────────────────────────

	startMcpServer() {
		if (this.mcpServer) return
		this.mcpServer = new BragiMcpServer(
			() => this.getActiveCanvas(),
			this.app,
			(node, result) => this.executeGeneration(node, result),
			() => this.settings,
			this.taskQueue,
			() => this.getOutputDir(),
			(path, canvasPath) => this.rememberGeneratedAsset(path, canvasPath),
			path => this.rememberCanvasPath(path),
			(canvas, path) => this.resumePendingTasksForCanvas(canvas, path),
			this.reviews,
			this.presence,
		)
		const server = this.mcpServer
		void server.start(this.settings.mcpPort || 17775).catch(err => {
			if (this.mcpServer !== server) return
			console.error('Bragi MCP server start failed:', err)
			this.mcpServer = null
			new Notice('MCP server could not start. Check the port and restart the server.')
		})
	}

	stopMcpServer() {
		if (!this.mcpServer) return
		void this.mcpServer.stop().catch(err => console.error('Bragi MCP server stop failed:', err))
		this.mcpServer = null
	}

	// getLeaf(false) can activate a different tab if the current one is pinned.
	private activeCanvasView(): CanvasView | null {
		const view = this.app.workspace.getActiveViewOfType(View)
		return view?.getViewType() === 'canvas' ? view : null
	}

	getActiveCanvas(): Canvas | null {
		return this.activeCanvasView()?.canvas ?? null
	}

	getActiveCanvasPath(): string | null {
		const path = this.activeCanvasView()?.file?.path
		return typeof path === 'string' && path.endsWith('.canvas') ? path : null
	}

	private maybeCheckForUpdatesFromActiveCanvas(): void {
		if (!this.getActiveCanvasPath()) return
		void this.checkForUpdates({ manual: false }).catch(err => {
			console.error('Bragi Canvas: update check failed', err)
		})
	}

	private async checkForUpdatesManually(): Promise<void> {
		await this.checkForUpdates({ manual: true })
	}

	private async checkForUpdates(opts: { manual: boolean }): Promise<void> {
		if (this.updateCheckInFlight) {
			if (opts.manual) new Notice('Update check already running')
			return
		}
		this.updateCheckInFlight = true
		try {
			const result = await checkForPluginUpdate(this.manifest.version, this.settings.updatePrompt, {
				forceFetch: opts.manual,
			})
			if (result.fetched) await this.saveSettings()

			if (!result.update) {
				if (opts.manual) new Notice('Bragi canvas is up to date')
				return
			}

			if (!opts.manual && !shouldShowAutomaticUpdatePrompt(this.settings.updatePrompt, result.update.latestVersion)) {
				return
			}

			this.openUpdateModal(result.update)
		} catch (err) {
			console.error('Bragi Canvas: update check failed', err)
			if (opts.manual) new Notice(`Update check failed: ${err instanceof Error ? errorMessage(err) : String(err)}`)
		} finally {
			this.updateCheckInFlight = false
		}
	}

	private openUpdateModal(update: AvailablePluginUpdate): void {
		if (this.updateModalOpen) return
		this.updateModalOpen = true
		new UpdateReminderModal(this.app, {
			update,
			onSuppress: async () => {
				markUpdatePrompted(this.settings.updatePrompt, update.latestVersion)
				await this.saveSettings()
			},
			onClosed: () => {
				this.updateModalOpen = false
			},
		}).open()
	}

	rememberCanvasPath(path: string): void {
		if (!path.endsWith('.canvas')) return
		if (this.settings.knownCanvases.includes(path)) return
		this.settings.knownCanvases = [...this.settings.knownCanvases, path].sort((a, b) => a.localeCompare(b))
		void this.saveSettings()
	}

	rememberGeneratedAsset(path: string, canvasPath = this.getActiveCanvasPath() || ''): void {
		const outputDir = this.getOutputDir()
		if (!path.startsWith(`${outputDir}/`)) return
		const existing = this.settings.generatedAssets.find(record => record.path === path)
		const nextRecord: GeneratedAssetRecord = {
			path,
			canvasPath,
			createdAt: existing?.createdAt || Date.now(),
		}
		this.settings.generatedAssets = [
			nextRecord,
			...this.settings.generatedAssets.filter(record => record.path !== path),
		].slice(0, 1000)
		if (canvasPath && !this.settings.knownCanvases.includes(canvasPath)) {
			this.settings.knownCanvases = [...this.settings.knownCanvases, canvasPath].sort((a, b) => a.localeCompare(b))
		}
		void this.saveSettings()
	}

	private refreshCanvasRefsAfterMutation(canvas: Canvas): void {
		const refresh = () => {
			refreshAllThumbnails(canvas, this.app)
			refreshAllTextRefs(canvas, this.app)
		}
		window.requestAnimationFrame(() => {
			refresh()
			window.requestAnimationFrame(refresh)
			window.setTimeout(refresh, 150)
		})
	}

	private refreshActiveCanvasSoon(): void {
		this.tryPatchCanvas()
		window.requestAnimationFrame(() => this.tryPatchCanvas())
		window.setTimeout(() => this.tryPatchCanvas(), 150)
	}

	private syncChrome(): void {
		if (this.unloaded) return
		this.canvasChrome.sync({
			app: this.app, manifest: this.manifest, presence: this.presence, reviews: this.reviews,
			active: () => this.getActiveCanvas(),
			invite: () => this.settingsTab?.showMcp(),
		})
	}

	tryPatchCanvas() {
		if (this.unloaded) return
		this.canvasMedia.sync(this.app)
		this.syncChrome()
		const view = this.activeCanvasView()
		this.reviewUI.sync(view)
		if (!view?.canvas) {
			// Drop the previous view's polling closures when leaving Canvas.
			if (this.thumbInterval !== null) {
				window.clearInterval(this.thumbInterval)
				this.thumbInterval = null
				stopEdgeHighlight()
			}
			return
		}

		const canvas = view.canvas
		const canvasPath = (view)?.file?.path
		if (canvasPath) {
			this.rememberCanvasPath(canvasPath)
			this.checkScopedMigration()
			this.resumePendingTasksForCanvas(canvas, canvasPath)
			this.maybeCheckForUpdatesFromActiveCanvas()
		}

		// Sweep runs every canvas activation:
		//  - tracked placeholders get their overlay+shimmer re-attached (DOM is
		//    recreated each time the canvas view mounts)
		//  - untracked `bragiGenerating` nodes are ghosts → marked red
		// The Notice only shows on the first sweep of each canvas path per session.
		if (canvasPath) {
			const isFirstSweep = !this.sweptCanvasPaths.has(canvasPath)
			this.sweptCanvasPaths.add(canvasPath)
			const ghostCount = sweepInterruptedPlaceholders(canvas, (id) =>
				this.syncGenerating.has(id) ||
				this.taskQueue.getSnapshots().some(s => s.placeholderNodeId === id)
			)
			if (ghostCount > 0 && isFirstSweep) {
				new Notice(`Bragi: marked ${ghostCount} interrupted placeholder${ghostCount > 1 ? 's' : ''} red. Delete them when you're done reviewing.`)
				void canvas.requestSave()
			} else if (ghostCount > 0) {
				void canvas.requestSave()
			}
		}

		rehydrateFailedPlaceholders(canvas)

			patchCanvasMenu(
				canvas,
				(node) => this.openPanel('image', node),
				(node) => this.openPanel('video', node),
				(node) => this.openPanel('text', node),
				(node) => this.openPanel('audio', node),
				(node) => { void this.handleVoiceChanger(node) },
				(node) => this.canVoiceChanger(node),
				(node) => { void this.handleSTT(node) },
				(node) => { void this.handleAudioIsolation(node) },
			(node) => {
				const result = duplicateWithConnections(getCanvasFromNode(node), node)
				if (result) this.refreshCanvasRefsAfterMutation(result.canvas)
			},
			(type, nodes) => this.openBatchPanel(type, nodes),
			(node) => openPanoramaViewer(this.app, getCanvasFromNode(node), node, this.getOutputDir(), path => this.rememberGeneratedAsset(path)),
			(node) => void splitImageNodeIntoTiles(this, getCanvasFromNode(node), node).catch(err => {
				console.error('Bragi split grid error:', err)
				new Notice(`Split failed: ${errorMessage(err) || err}`)
			}),
			(nodes) => void composeSelectedImageNodes(this, getCanvasFromNode(nodes[0]), nodes).catch(err => {
				console.error('Bragi compose images error:', err)
				new Notice(`Collage failed: ${errorMessage(err) || err}`)
			}),
			(node, activeCanvas) => openImageAnnotationTool(this, activeCanvas, node, 'box'),
			(node, activeCanvas) => openVideoEditTool(this, activeCanvas, node),
			(node, resolution) => { void this.startSeedanceFinal(node, resolution) },
			(node) => this.finalResolutionsForDraftNode(node),
			{
				available: () => this.seedAudioAvailable(),
				unseen: action => !hasSeenIntro(this.app, VIDEO_AUDIO_ACTIONS[action]),
				run: (action, node) => openWithFeatureIntro(this.app, VIDEO_AUDIO_ACTIONS[action], () => this.openVideoAudioAction(action, node)),
			},
		)

		patchPlaceholderContextMenu(canvas)

		// Refresh thumbnails periodically to catch edge changes
		if (this.thumbInterval) window.clearInterval(this.thumbInterval)
		refreshAllThumbnails(canvas, this.app)
		refreshAllTextRefs(canvas, this.app)
		this.thumbInterval = window.setInterval(() => {
			refreshAllThumbnails(canvas, this.app)
			refreshAllTextRefs(canvas, this.app)
		}, 1000)

		// Highlight connected edges on node selection
		startEdgeHighlight(canvas)
	}

	// ── Generate Bar ────────────────────────────────────────────

	openPanel(type: 'image' | 'video' | 'text' | 'audio', node: CanvasNode) {
		showGenerateBar(
			node,
			type,
			this.settings,
			this.app,
			(result) => this.executeGeneration(node, result),
			() => { void this.saveSettings() },
			model => { hideGenerateBar(); this.settingsTab?.showModels(model) }
		)
	}

	openBatchPanel(type: 'image' | 'video' | 'text' | 'audio', nodes: CanvasNode[]) {
		showBatchGenerateBar(
			nodes,
			type,
			this.settings,
			this.app,
			(nodes, result) => { void this.executeBatchGeneration(nodes, result) },
			() => { void this.saveSettings() },
			model => { hideGenerateBar(); this.settingsTab?.showModels(model) }
		)
	}

	async executeBatchGeneration(nodes: CanvasNode[], result: PanelResult) {
		const promises = nodes.map(async (node) => {
			const nodeData = node.getData()
			let prompt = ''
			if (nodeData.type === 'text') {
				prompt = node.text?.trim() || nodeData.text?.trim() || ''
			} else if (nodeData.type === 'file' && /\.md$/i.test(nodeData.file || '')) {
				const file = this.app.vault.getFileByPath(nodeData.file)
				if (file) prompt = (await this.app.vault.read(file)).trim()
			}
			if (!prompt && !kling4PromptOptional(result.model.id, result.mode)) {
				const upstream = getUpstreamInputs(getCanvasFromNode(node), node)
				if (!allowsEmptyPrompt(result.model.id, result.mode, upstream.images.length, upstream.videos.length + upstream.audios.length, upstream.pdfs.length, result.activeProvider, upstream.audios.length)) return
			}
			await this.executeGeneration(node, { ...result, prompt })
		})
		const outcomes = await Promise.allSettled(promises)
		const rejected = outcomes.find(outcome => outcome.status === 'rejected')
		if (rejected) new Notice(`Generation failed: ${errorMessage(rejected.reason)}`)
	}

	private canVoiceChanger(node: CanvasNode): boolean {
		if (!this.settings.providers.elevenlabs) return false
		return getUpstreamInputs(getCanvasFromNode(node), node).audios.length === 1
	}

	// ── Generation logic ────────────────────────────────────────

	isGenerationWriting(): boolean {
		return this.syncGenerating.size > 0 || this.taskQueue.isChecking
	}

	getOutputDir(): string {
		return '_bragi/assets'
	}

	async executeGeneration(node: CanvasNode, result: PanelResult): Promise<{ placeholderIds: string[]; expectedOutputType: 'image' | 'video' | 'text' | 'audio' }> {
		const batchCount = Math.max(1, result.batchCount || 1)

		const placeholderIds: string[] = []
		for (let i = 0; i < batchCount; i++) {
			const id = await this.startSingleGeneration(node, result)
			if (id) placeholderIds.push(id)
		}

		const seedVideo = result.model.id === 'seed-audio-1.5' && result.mode !== 'stem-separation'
			&& getUpstreamInputs(getCanvasFromNode(node), node).videos.length > 0
		return { placeholderIds, expectedOutputType: seedVideo ? 'video' : result.model.type }
	}

	/**
	 * Build prompts, create the placeholder node synchronously, then fire the provider
	 * work in the background. Returns the placeholder id so callers (MCP generate tool)
	 * can track the task without waiting for the actual generation to finish.
	 */
	async startSingleGeneration(node: CanvasNode, result: PanelResult, videoAction?: { path: string; subtitles?: File }): Promise<string | null> {
		const { prompt, model } = result

		const canvas = getCanvasFromNode(node)
		const canvasPath = this.getCanvasPath(canvas)
		const outputDir = this.getOutputDir()
		if (!canvasPath) throw new Error('Save the source canvas before generating.')

		// Read upstream inputs (reference images, additional prompts)
		const upstream = videoAction ? { videos: [videoAction.path], audios: [], images: [], pdfs: [], prompts: [] } : getUpstreamInputs(canvas, node)
		// Use ordered prompts (respects user's drag-reorder on the text ref strip)
		const upstreamPrompts = videoAction ? [] : await getOrderedPrompts(canvas, node, this.app)

		// Merge prompts: upstream prompts + panel prompt
		const voiceMode = selectedVoiceMode(result.params, model)
		const allPrompts = model.type === 'audio' && voiceMode === 'design'
			? [prompt].filter(Boolean)
			: [...upstreamPrompts, prompt].filter(Boolean)
		const writtenPrompt = allPrompts.join('\n')
		const finalPrompt = writtenPrompt.includes('@')
			? resolveReferencePrompt(writtenPrompt, upstream, model, result.activeProvider)
			: writtenPrompt

		const isHappywan = model.id === HAPPYWAN_ID
		const happywanDashScope = isHappywan && happywanUsesModelStudio(result.activeProvider)
		const isTokenHub = result.activeProvider === 'tokenhub'
		const specialVideoRefs = model.id === 'magi-2' || result.activeProvider === 'machgen' || isHappywan || isTokenHub ? {
			images: upstream.images,
			videos: upstream.videos,
			audios: upstream.audios,
			pdfs: [...new Set(upstream.pdfs)],
		} : undefined
		if (specialVideoRefs) {
			if (isTokenHub) {
				if (upstream.otherFiles?.length) throw new Error('Wand Vega accepts only connected images, videos, and audio files.')
				const { images, videos, audios, pdfs } = specialVideoRefs
				validateWandVegaRequest(model.id, finalPrompt, {
					...result.params, modelId: result.apiModelId, genMode: result.mode,
					refImages: images, refVideos: videos, refAudios: audios, refPdfs: pdfs,
				})
			} else if (isHappywan) {
				if (upstream.otherFiles?.length) throw new Error('Happywan accepts only image, video, and audio references.')
				if (happywanDashScope) validateDashScopeHappywanInputs(finalPrompt, result.mode ?? 'text-to-video', specialVideoRefs)
				else validateHappywanInputs(finalPrompt, result.mode ?? 'reference-to-video', specialVideoRefs)
			} else if (result.activeProvider === 'machgen') {
				if (upstream.otherFiles?.length) throw new Error('MachGen accepts only image, video, and audio references.')
				validateMachGenInputs(finalPrompt, { ...result.params, modelId: result.apiModelId, genMode: result.mode }, specialVideoRefs)
			} else if (result.activeProvider === 'sandai') {
				if (upstream.otherFiles?.length) throw new Error('Sand AI MAGI-2 accepts only image references.')
				validateSandAiInputs(finalPrompt, result.mode ?? 'text-to-video', specialVideoRefs)
			} else validateMagi2Inputs(finalPrompt, result.mode ?? 'text-to-video', specialVideoRefs)
		}

		let capturedImages: string[] | undefined
		if (model.id === 'pixverse-v7' && result.activeProvider === 'apimart') {
			if (upstream.otherFiles?.length) throw new Error('PixVerse V7 accepts only connected images, video, and audio.')
			capturedImages = upstream.images
			buildApimartPixverseRequest(finalPrompt, {
				...result.params, genMode: result.mode, refImages: capturedImages, refVideos: upstream.videos,
				refAudios: upstream.audios, refPdfs: upstream.pdfs,
			})
		}
		const isKlingLongImage = result.activeProvider === 'apimart' && model.id === KLING_LONG_IMAGE_ID
		const isMuseImage = result.activeProvider === 'apimart' && model.id === MUSE_IMAGE_ID
		if (isKlingLongImage || isMuseImage) {
			capturedImages = upstream.images
			if (isMuseImage && upstream.otherFiles?.length) throw new Error('Muse Image accepts only image references. Remove any unsupported connected files.')
			const validateImageRequest = isMuseImage ? buildApimartMuseImageRequest : buildApimartKlingLongImageRequest
			validateImageRequest(finalPrompt, {
				...result.params, refImages: capturedImages, refVideos: upstream.videos,
				refAudios: upstream.audios, refPdfs: upstream.pdfs,
			})
		}
		if (result.activeProvider === 'gemini' && model.id === nanoBanana3.id) {
			if (upstream.videos.length || upstream.audios.length || upstream.pdfs.length || upstream.otherFiles?.length) {
				throw new Error('Nano Banana 3 accepts only image references. Remove any unsupported connected files.')
			}
			capturedImages = upstream.images
			getNanoBanana3ImageConfig(result.params, capturedImages.length)
		}

		if (!specialVideoRefs && !finalPrompt.trim() && !kling4PromptOptional(model.id, result.mode) && !allowsEmptyPrompt(model.id, result.mode, upstream.images.length, upstream.videos.length + upstream.audios.length, upstream.pdfs.length, result.activeProvider, upstream.audios.length)) {
			new Notice('No prompt to generate from')
			return null
		}

		if (model.id === 'kling-4.0' && result.activeProvider === 'apimart') {
			const images = upstream.images
			capturedImages = [...images]
			if (result.mode === 'keyframes') assertKeyframeBindings(finalPrompt, images, node.getData().bragiKeyframeImages)
			buildApimartKling4Request(finalPrompt, { ...result.params, genMode: result.mode, refImages: images, refVideos: upstream.videos, refAudios: upstream.audios, refPdfs: upstream.pdfs })
			if (result.mode === 'keyframes' && !node.getData().bragiKeyframeImages) {
				node.setData({ ...node.getData(), bragiKeyframeImages: [...images] })
				await canvas.requestSave()
			}
		}

		if (this.getCanvasPath(canvas) !== canvasPath) throw new Error('Source canvas closed before generation started.')
		const ratioParams = model.id === 'fast-h3-omni' ? { ...result.params, aspectRatio: result.params.canvas } : result.params
		const outputType = model.id === 'seed-audio-1.5' && upstream.videos.length && result.mode !== 'stem-separation' ? 'video' : model.type
		const targetSize = computeOutputSize(outputType, isKlingLongImage ? undefined : readAspectRatio(ratioParams))
		const placeholder = createPlaceholderNode(canvas, model.name, node, targetSize, result.activeProvider)
		// Register as in-flight so the ghost sweeper doesn't flag it on reloads.
		this.syncGenerating.add(placeholder.id)
		const inputRefCount = upstream.images.length + upstream.videos.length + upstream.audios.length + upstream.pdfs.length
		const inputInfo = inputRefCount > 0
			? ` with ${inputRefCount} reference${inputRefCount > 1 ? 's' : ''}`
			: ''
		new Notice(`Generating ${model.name}${inputInfo}…`)

		// Fire the provider call in the background — placeholder id is returned immediately.
		void this.runSingleGeneration(node, result, canvas, placeholder, finalPrompt, upstream, upstreamPrompts, canvasPath, outputDir, capturedImages ?? upstream.images, specialVideoRefs, videoAction)
			.catch((err: unknown) => {
				console.error('Bragi Canvas generation error:', err)
				if (this.getCanvasPath(canvas) === canvasPath) markNodeFailed(placeholder, errorMessage(err))
				new Notice(`Generation failed: ${errorMessage(err)}`)
			})
			.finally(() => {
				// Async placeholders are tracked by TaskQueue, not syncGenerating, so
				// deleting here is safe either way.
				this.syncGenerating.delete(placeholder.id)
			})

		return placeholder.id
	}

	/**
	 * Convert a vault reference asset into the form the active provider expects,
	 * driven by the catalog `refDelivery` declaration:
	 * - relay / native_asset (when not handled by a provider-native asset flow) -> Bragi relay https URL
	 * - inline / passthrough -> a (PNG/JPEG-normalized for images) data URI the provider sends or encodes itself
	 */
	private async prepareReferenceMedia(
		activeProvider: string,
		model: ModelConfig,
		modality: RefModality,
		vaultPath: string,
	): Promise<string> {
		const { delivery } = getRefDelivery(model, activeProvider, modality)
		const read = this.app.vault.adapter.readBinary(vaultPath)
		const bounded = activeProvider === 'svnewapi' && model.type === 'video'
		const binary = await (bounded ? withTimeout(read, 60000, new Error('Could not read the reference within 60 seconds. Video generation has not started.')) : read)
		const mime = modality === 'image'
			? imageMimeType(vaultPath)
			: modality === 'video'
				? videoMimeType(vaultPath)
				: modality === 'audio'
					? audioMimeType(vaultPath)
					: 'application/pdf'
		const ext = getFileExtension(vaultPath, modality === 'image' ? 'png' : modality === 'video' ? 'mp4' : modality === 'audio' ? 'mp3' : 'pdf')

		// native_asset reaches here only when no provider-native asset flow ran
		// (e.g. credentials missing) — fall back to relay so generation still works.
		if (delivery === 'relay' || delivery === 'native_asset') {
			if (needsMachGenMagi25PixelLimit(activeProvider, model.id, modality)) {
				return uploadPreparedRef(await prepareMachGenMagi25ReferenceImage(binary, `ref.${ext}`, mime))
			}
			const upload = uploadRef(undefined, binary, `ref.${ext}`, mime)
			return bounded ? withTimeout(upload, 180000, new Error('Reference upload timed out after 3 minutes. Video generation has not started.')) : upload
		}

		// inline / passthrough: hand the provider a data URI; normalize images to PNG/JPEG.
		if (modality === 'image') {
			const prepared = await prepareReferenceUpload(binary, `ref.${ext}`, mime, 'inline reference')
			return `data:${prepared.contentType};base64,${arrayBufferToBase64(prepared.bytes)}`
		}
		return `data:${mime};base64,${arrayBufferToBase64(binary)}`
	}

	private async runSingleGeneration(
		node: CanvasNode,
		result: PanelResult,
		canvas: Canvas,
		placeholder: CanvasNode,
		finalPrompt: string,
		upstream: ReturnType<typeof getUpstreamInputs>,
		upstreamPrompts: string[],
		canvasPath: string,
		outputDir: string,
		capturedImages?: string[],
		specialVideoRefs?: Magi2References,
		videoAction?: { path: string; subtitles?: File },
	): Promise<void> {
		const { model, activeProvider, apiModelId, mode, params } = result
		try {
			if (model.id === 'seedance-2.5' && params.resolution === 'draft' && !isSeedanceDraftProvider(activeProvider)) {
				throw new Error('Draft resolution is only supported by Seedance 2.5 on BytePlus or SVRouter.')
			}

			// Keep the submission snapshot stable while preparing references.
			const showStage = (label: string) => {
				if (this.getCanvasPath(canvas) === canvasPath) setGeneratingStatus(placeholder, { label })
			}
			showStage('Preparing inputs')
			const uniqueImages = videoAction ? [] : capturedImages || getOrderedImages(canvas, node)
			const uniqueVideos = [...new Set(upstream.videos)]
			const isReactorModel = activeProvider === 'svnewapi' && model.id === 'fast-h3-omni'
			const uniqueAudios = videoAction ? [] : upstream.mediaRefs ? upstream.audios : getOrderedAudios(canvas, node)
			const uniquePdfs = [...new Set(upstream.pdfs)]
			if (model.id === 'kling-4.0' && activeProvider === 'apimart') {
				const videos = await Promise.all(uniqueVideos.map(path => readKling4MediaDuration(this.app, path, 'video')))
				const audios = await Promise.all(uniqueAudios.map(path => readKling4MediaDuration(this.app, path, 'audio')))
				validateKling4Durations(mode, videos, audios)
			}
			if (activeProvider === 'svnewapi' && model.id === 'gpt-image-2.5' && uniqueImages.length > 16) {
				throw new Error('SVRouter GPT Image 2.5 supports up to 16 reference images.')
			}
			if (model.id === 'sonilo-music' && mode === 'video-to-music' && uniqueVideos.length !== 1) {
				throw new Error('Sonilo video music needs exactly one upstream video.')
			}

			let refImages: string[] = []
			let refAudios: string[] = []
			let refVideos: string[] = []
			let refPdfs: string[] = []
			let subtitleUrl: string | undefined

			if (model.type === 'text') {
				validateTextInputs(model.id, activeProvider, {
					images: uniqueImages.length,
					pdfs: uniquePdfs.length,
					videos: uniqueVideos.length,
					audios: uniqueAudios.length,
				}, apiModelId)
				const prepared = await prepareTextInputs(this.app, canvas, node, model.id, activeProvider, upstream, apiModelId)
				refImages = prepared.refImages
				refVideos = prepared.refVideos
				refAudios = prepared.refAudios
				refPdfs = prepared.refPdfs
			} else if (specialVideoRefs) {
				const happywanModelStudio = model.id === HAPPYWAN_ID && happywanUsesModelStudio(activeProvider)
				if (model.id === HAPPYWAN_ID) await validateHappywanMedia(this.app, specialVideoRefs, happywanModelStudio ? 200 : 100)
				else if (model.id === 'magi-2' || activeProvider === 'machgen') await validateMagi2Media(this.app, specialVideoRefs)
				if (activeProvider === 'machgen' && (specialVideoRefs.videos.length || specialVideoRefs.audios.length)) {
					const videos = await Promise.all(specialVideoRefs.videos.map(path => readKling4MediaDuration(this.app, path, 'video')))
					const audios = await Promise.all(specialVideoRefs.audios.map(path => readKling4MediaDuration(this.app, path, 'audio')))
					validateMachGenDurations(apiModelId, videos, audios)
				}
				if ((activeProvider === 'pika' || happywanModelStudio) && (specialVideoRefs.videos.length || specialVideoRefs.audios.length)) {
					const videos = await Promise.all(specialVideoRefs.videos.map(path => readKling4MediaDuration(this.app, path, 'video')))
					const audios = await Promise.all(specialVideoRefs.audios.map(path => readKling4MediaDuration(this.app, path, 'audio')))
					if (happywanModelStudio) validateDashScopeHappywanDurations(videos, audios)
					else validatePikaReferenceDurations(model.id === HAPPYWAN_ID ? 45 : 30, videos, audios)
				}
				for (const path of specialVideoRefs.images) refImages.push(await this.prepareReferenceMedia(activeProvider, model, 'image', path))
				for (const path of specialVideoRefs.videos) refVideos.push(await this.prepareReferenceMedia(activeProvider, model, 'video', path))
				for (const path of specialVideoRefs.audios) refAudios.push(await this.prepareReferenceMedia(activeProvider, model, 'audio', path))
			} else if (model.type === 'image' && activeProvider === 'apimart' && model.id === MUSE_IMAGE_ID) {
				refImages = await prepareMuseReferenceImages(this.app, uniqueImages, 'Muse Image')
			} else if (model.id === 'pixverse-v7' && activeProvider === 'apimart') {
				const videos = await Promise.all(uniqueVideos.map(path => readKling4MediaDuration(this.app, path, 'video')))
				const audios = await Promise.all(uniqueAudios.map(path => readKling4MediaDuration(this.app, path, 'audio')))
				validatePixverseDurations(videos, 'video')
				validatePixverseDurations(audios, 'audio')
				const uploads = []
				for (const [paths, urls, kind, mimeType, extensions, maxMiB] of [
					[uniqueImages, refImages, 'image', imageMimeType, /\.(?:jpe?g|png|webp)$/i, 20],
					[uniqueVideos, refVideos, 'video', videoMimeType, /\.(?:mp4|mov)$/i, 50],
					[uniqueAudios, refAudios, 'audio', audioMimeType, /\.(?:mp3|m4a|wav|aac)$/i, 15],
				] as const) {
					for (const path of paths) {
						if (!extensions.test(path)) throw new Error('Unsupported PixVerse V7 reference ' + kind + ' format.')
						const bytes = await this.app.vault.adapter.readBinary(normalizePath(path))
						if (!bytes.byteLength || bytes.byteLength > maxMiB * 1024 * 1024) throw new Error('PixVerse V7 ' + kind + ' references must be nonempty and no larger than ' + maxMiB + ' MiB.')
						const mime = kind === 'image' ? sniffImageMime(bytes) : /\.aac$/i.test(path) ? 'audio/aac' : mimeType(path)
						if (!mime || (kind === 'image' && !['image/jpeg', 'image/png', 'image/webp'].includes(mime))) throw new Error('PixVerse V7 image references must be JPEG, PNG, or WebP.')
						const upload = await prepareReferenceUpload(bytes, 'ref.' + getFileExtension(path, 'png'), mime, 'PixVerse V7 reference')
						uploads.push({ upload, urls })
					}
				}
				for (const { upload, urls } of uploads) urls.push(await uploadPreparedRef(upload))
			} else if (model.id === 'muse-video-2-ext' && activeProvider === 'apimart') {
				if (apiModelId !== model.id) throw new Error('Muse Video 2.0 requires the matching APIMart model ID.')
				if (upstream.otherFiles?.length) throw new Error('Muse Video 2.0 accepts only image inputs in Bragi.')
				buildApimartMuseVideo2Request(finalPrompt, { ...params, genMode: mode, refImages: uniqueImages, refAudios: uniqueAudios, refVideos: uniqueVideos, refPdfs: uniquePdfs })
				refImages = await prepareMuseReferenceImages(this.app, uniqueImages, 'Muse Video 2.0')
			} else if (model.id === 'muse-video-ext' && activeProvider === 'apimart') {
				if (upstream.otherFiles?.length) throw new Error('Muse Video accepts only image references. Remove any unsupported connected files.')
				buildApimartMuseVideoRequest(finalPrompt, { ...params, genMode: mode, refImages: uniqueImages, refAudios: uniqueAudios, refVideos: uniqueVideos, refPdfs: uniquePdfs })
				refImages = await prepareMuseReferenceImages(this.app, uniqueImages, 'Muse Video')
			} else if (activeProvider === 'apimart' && model.id.startsWith('seedance-')) {
				const apimartSeedance = getApimartSeedanceModel(apiModelId)
				if (apimartSeedance?.id !== model.id) throw new Error('APIMart Seedance model does not match the selected catalog model.')
				if (upstream.otherFiles?.length) throw new Error('APIMart Seedance accepts only image, video, and audio references.')
				buildApimartSeedanceRequest(apimartSeedance, finalPrompt, {
					...params, genMode: mode, refImages: uniqueImages, refVideos: uniqueVideos, refAudios: uniqueAudios, refPdfs: uniquePdfs,
				})
				const uploads = []
				for (const [paths, urls, kind, mimeType] of [
					[uniqueImages, refImages, 'image', imageMimeType],
					[uniqueVideos, refVideos, 'video', videoMimeType],
					[uniqueAudios, refAudios, 'audio', audioMimeType],
				] as const) {
					for (const path of paths) {
						const bytes = await this.app.vault.adapter.readBinary(normalizePath(path))
						const imageMime = sniffImageMime(bytes)
						const header = new TextDecoder().decode(bytes.slice(0, 12))
						const knownAudio = header.startsWith('ID3') || (header.startsWith('RIFF') && header.endsWith('WAVE'))
						if (!bytes.byteLength || header.startsWith('%PDF-') || (kind === 'image' ? !imageMime : imageMime || (kind === 'video' && knownAudio))) {
							throw new Error(`An APIMart Seedance reference could not be recognized as ${kind} media.`)
						}
						const extension = getFileExtension(path, kind === 'image' ? 'png' : kind === 'video' ? 'mp4' : 'mp3')
						const upload = await prepareReferenceUpload(bytes, `ref.${extension}`, imageMime ?? mimeType(path), 'APIMart Seedance reference')
						uploads.push({ upload, urls })
					}
				}
				// Prepare the complete set before uploading so invalid local media cannot trigger a partial upload.
				for (const { upload, urls } of uploads) urls.push(await uploadPreparedRef(upload))
			} else if (model.id === 'seed-audio-1.5') {
				const splitVideo = mode === 'stem-separation' && uniqueVideos.length === 1 && !uniqueAudios.length
				if (mode === 'stem-separation' && uniqueVideos.length && !splitVideo) throw new Error('Connect one video or one audio file for stem separation.')
				if (mode === 'video-dubbing' && finalPrompt.trim()) throw new Error('Leave the dubbing prompt empty.')
				validateSeedAudioReferences(mode, { images: uniqueImages, videos: splitVideo ? [] : uniqueVideos, audios: splitVideo ? uniqueVideos : uniqueAudios, pdfs: uniquePdfs })
				if (videoAction?.subtitles) {
					const subtitle = videoAction.subtitles
					if (!/\.srt$/i.test(subtitle.name)) throw new Error('Choose an SRT subtitle file.')
					const bytes = await subtitle.arrayBuffer()
					validateDubbingSubtitles(bytes, await readKling4MediaDuration(this.app, videoAction.path, 'video'))
					subtitleUrl = await uploadRef(undefined, bytes, 'translation.srt', 'application/x-subrip')
				}
				if (splitVideo) {
					showStage('Extracting soundtrack')
					const bytes = await this.app.vault.adapter.readBinary(uniqueVideos[0])
					refAudios.push(await uploadRef(undefined, await extractVideoSoundtrack(bytes), 'soundtrack.wav', 'audio/wav'))
				} else {
					for (const path of uniqueVideos) {
						if (!/\.(mp4|mov)$/i.test(path)) throw new Error('Choose an MP4 or MOV video for Seed Audio dubbing.')
						refVideos.push(await this.prepareReferenceMedia(activeProvider, model, 'video', path))
					}
					for (const path of uniqueAudios) refAudios.push(await this.prepareReferenceMedia(activeProvider, model, 'audio', path))
				}
				for (const path of uniqueImages) refImages.push(await this.prepareReferenceMedia(activeProvider, model, 'image', path))
			} else {
			// Seedance can consume provider-specific asset:// IDs.
			const isSeedanceModel = model.id.startsWith('seedance')
			const isMuleRouterWan = activeProvider === 'mulerouter' && model.id === 'wan-2.7'
			const isDashScopeWan3 = activeProvider === 'dashscope' && model.id === 'wan-3.0'
			const isDashScopeWan = activeProvider === 'dashscope' && (model.id === 'wan-2.7' || isDashScopeWan3)
			const supportsKling4Refs = activeProvider === 'apimart' && model.id === 'kling-4.0'
			const supportsApimartVideoRef = activeProvider === 'apimart' && model.id === 'omni-flash-ext'
			if (isReactorModel) {
				if (uniqueImages.length > 9) throw new Error('Reactor supports up to 9 reference images.')
				if (uniqueAudios.length > 3) throw new Error('Reactor supports up to 3 reference audio files.')
				if (uniqueVideos.length) throw new Error('Reactor does not support reference videos or continuation between jobs.')
				if (uniqueAudios.length && !uniqueImages.length) throw new Error('Reactor audio references require a reference image.')
			}
			const isViduQ4 = activeProvider === 'apimart' && model.id === 'vidu-q4-preview'
			if (isViduQ4) {
				buildApimartViduRequest(finalPrompt, { ...params, genMode: mode, refImages: uniqueImages, refAudios: uniqueAudios, refVideos: uniqueVideos, refPdfs: uniquePdfs })
				for (const audioPath of uniqueAudios) {
					if (!/\.mp3$/i.test(audioPath)) throw new Error('Vidu Q4 Preview reference audio must be MP3, 3 to 12 seconds per clip.')
				}
				for (const filePath of [...uniqueImages, ...uniqueAudios]) {
					const stat = await this.app.vault.adapter.stat(filePath)
					if (stat && stat.size > 50 * 1024 * 1024) throw new Error('Vidu Q4 Preview references must be at most 50 MB each.')
				}
			}
			const supportsMinimaxH3Refs = (activeProvider === 'apimart' || activeProvider === 'pika') && model.id === 'minimax-h3'
			if (supportsMinimaxH3Refs && uniqueVideos.length > 0 && mode !== 'video-ref') {
				throw new Error('MiniMax-H3 reference videos require video-ref mode.')
			}
			const supportsKlingOmniVideoRef = model.id === 'kling-3.0-omni' && (activeProvider === 'kling' || activeProvider === 'apimart')
			const isNativeSeedance = (activeProvider === 'bytedance' || activeProvider === 'byteplus') && isSeedanceModel
			const hasSeedanceMediaRefs = uniqueImages.length > 0 || uniqueAudios.length > 0 || uniqueVideos.length > 0
			const seedanceReferenceLimits = isSeedanceModel ? getSeedanceReferenceLimits(model.id) : null
			if (seedanceReferenceLimits && uniqueImages.length > seedanceReferenceLimits.images) {
				throw new Error(`${model.name} supports up to ${seedanceReferenceLimits.images} reference images.`)
			}
			if (seedanceReferenceLimits && uniqueAudios.length > seedanceReferenceLimits.audios) {
				throw new Error(`${model.name} supports up to ${seedanceReferenceLimits.audios} reference audio files.`)
			}
			if (seedanceReferenceLimits && uniqueVideos.length > seedanceReferenceLimits.videos) {
				throw new Error(`${model.name} supports up to ${seedanceReferenceLimits.videos} reference videos.`)
			}
			// BytePlus asset library: run when Seedance has reference media and AK/SK configured.
			const bytePlusCreds = (activeProvider === 'byteplus' && isNativeSeedance && hasSeedanceMediaRefs)
				? getBytePlusAssetCreds(this)
				: null
			const tokenRouterModelArkCreds = (activeProvider === 'tokenrouter' && isSeedanceModel && hasSeedanceMediaRefs)
				? getTokenRouterModelArkCreds(this)
				: null
			const supportsSeedanceAssetRefs = isNativeSeedance || !!tokenRouterModelArkCreds
			const supportsSeedanceUrlRefs = supportsSeedanceAssetRefs
				|| (activeProvider === 'tokenrouter' && isSeedanceModel)
				|| (activeProvider === 'token360' && isSeedanceModel)
				// svnewapi seedance (byteplus-seedance-2 / Ark) accepts public ref URLs for
				// image/audio/video, which the gateway turns into Ark content[] roles.
				|| (activeProvider === 'svnewapi' && isSeedanceModel)
				|| (activeProvider === 'beatapi' && isSeedanceModel)
			const assetIdMap = supportsSeedanceAssetRefs ? getAssetIds(canvas, node, activeProvider) : {}
			const audioAssetIdMap = supportsSeedanceAssetRefs
				? getAssetIdsForFiles(canvas, uniqueAudios, activeProvider)
				: {}
			const token360AssetCreds = (activeProvider === 'token360' && isSeedanceModel && uniqueImages.length > 0)
				? getToken360AssetCreds(this)
				: null
			// svnewapi seedance: register face-bearing refs (image/video) through the
			// gateway asset library so real-person/live-action refs are reviewed at
			// registration and referenced as asset:// during generation.
			const svNewApiAssetCreds = (activeProvider === 'svnewapi' && isSeedanceModel && hasSeedanceMediaRefs)
				? getSvNewApiAssetCreds(this)
				: null
			for (const imgPath of uniqueImages) {
				if (bytePlusCreds) {
					// Run through BytePlus asset library so faces can be reviewed+approved
					refImages.push(await ensureBytePlusAsset(this, canvas, imgPath, bytePlusCreds))
				} else if (tokenRouterModelArkCreds) {
					refImages.push(await ensureTokenRouterModelArkAsset(this, canvas, imgPath, tokenRouterModelArkCreds))
				} else if (token360AssetCreds) {
					refImages.push(await ensureToken360Asset(this, canvas, imgPath, token360AssetCreds))
				} else if (assetIdMap[imgPath]) {
					refImages.push(`asset://${assetIdMap[imgPath]}`)
				} else if (svNewApiAssetCreds) {
					try {
						refImages.push(await ensureSvNewApiAsset(this, canvas, imgPath, apiModelId, svNewApiAssetCreds, showStage))
					} catch (e) {
						if (e instanceof SvNewApiAssetUnsupportedError) {
							refImages.push(await this.prepareReferenceMedia(activeProvider, model, 'image', imgPath))
						} else {
							throw e
						}
					}
				} else {
					// Delivery (relay vs inline/passthrough) is declared per provider×model in the catalog.
					refImages.push(await this.prepareReferenceMedia(activeProvider, model, 'image', imgPath))
				}
			}

			// Upload reference audios for providers/models that need public media URLs.
			if ((supportsSeedanceUrlRefs || isMuleRouterWan || isDashScopeWan || supportsMinimaxH3Refs || supportsKling4Refs || isReactorModel || isViduQ4) && uniqueAudios.length > 0) {
				const audioRefs = isMuleRouterWan ? uniqueAudios.slice(0, 1) : uniqueAudios
				for (const audioPath of audioRefs) {
					if (bytePlusCreds) {
						// Route audio through asset library for content review
						refAudios.push(await ensureBytePlusAsset(this, canvas, audioPath, bytePlusCreds))
					} else if (tokenRouterModelArkCreds) {
						refAudios.push(await ensureTokenRouterModelArkAsset(this, canvas, audioPath, tokenRouterModelArkCreds))
					} else if (audioAssetIdMap[audioPath]) {
						refAudios.push(`asset://${audioAssetIdMap[audioPath]}`)
					} else {
						refAudios.push(await this.prepareReferenceMedia(activeProvider, model, 'audio', audioPath))
					}
				}
			}

			// Prepare reference videos for models/providers that can consume upstream video inputs.
			// BytePlus uses asset:// when native asset credentials are configured; otherwise
			// the declarative delivery path falls back to a temporary HTTPS relay URL.
			if ((model.type === 'video' || (model.id === 'sonilo-music' && mode === 'video-to-music')) && uniqueVideos.length > 0) {
				if (mode === 'video-ref' && !supportsSeedanceUrlRefs && !supportsApimartVideoRef && !supportsMinimaxH3Refs && !supportsKlingOmniVideoRef && !supportsKling4Refs && !isDashScopeWan) {
					throw new Error('Reference video is not available for the active model and provider.')
				}
				if (supportsApimartVideoRef && uniqueVideos.length > 1) {
					throw new Error('APIMart Omni-Flash-Ext supports at most 1 reference video.')
				}
				if (supportsKlingOmniVideoRef && uniqueVideos.length > 1) {
					throw new Error('Kling 3.0 Omni supports at most 1 reference video.')
				}
				const shouldUseVideos = model.id === 'sonilo-music' || supportsSeedanceUrlRefs || isDashScopeWan || mode === 'video-extend' || mode === 'video-edit' || mode === 'video-ref' || mode === 'motion-control'
				if (shouldUseVideos) {
					for (const videoPath of uniqueVideos) {
						if (isNativeSeedance && bytePlusCreds) {
							refVideos.push(await ensureBytePlusAsset(this, canvas, videoPath, bytePlusCreds))
						} else if (tokenRouterModelArkCreds) {
							refVideos.push(await ensureTokenRouterModelArkAsset(this, canvas, videoPath, tokenRouterModelArkCreds))
						} else if (svNewApiAssetCreds) {
							try {
								refVideos.push(await ensureSvNewApiAsset(this, canvas, videoPath, apiModelId, svNewApiAssetCreds, showStage))
							} catch (e) {
								if (e instanceof SvNewApiAssetUnsupportedError) {
									refVideos.push(await this.prepareReferenceMedia(activeProvider, model, 'video', videoPath))
								} else {
									throw e
								}
							}
						} else {
							refVideos.push(await this.prepareReferenceMedia(activeProvider, model, 'video', videoPath))
						}
					}
				}
			}

			if (isDashScopeWan3 && uniquePdfs.length > 0) {
				if (uniquePdfs.length > 1) throw new Error('Wan 3.0 supports at most 1 reference file.')
				refPdfs.push(await this.prepareReferenceMedia(activeProvider, model, 'pdf', uniquePdfs[0]))
			}
			}

			// A pricing failure must not block generation. Measure only references
			// needed by a supported estimate, never upload anything extra.
			let inputVideoSeconds: number | undefined
			if (refVideos.length && ['apimart', 'machgen', 'dashscope', 'sonilo'].includes(activeProvider)) {
				const paths = specialVideoRefs?.videos ?? uniqueVideos
				if (paths.length === refVideos.length) {
					try {
						const durations = await Promise.all(paths.map(path => readKling4MediaDuration(this.app, path, 'video')))
						if (durations.every(seconds => Number.isFinite(seconds) && seconds > 0)) inputVideoSeconds = durations.reduce((a, b) => a + b, 0)
					} catch { /* No reliable estimate for this request. */ }
				}
			}
			const costInput: CostInput = {
				model, provider: activeProvider, apiModelId, mode, params,
				imageCount: refImages.length, videoCount: refVideos.length, audioCount: refAudios.length,
				inputVideoSeconds, dashscopeBaseUrl: this.settings?.providers?.dashscopeBaseUrl,
			}
			const estimate = estimateGenerationCost(costInput)
			const recordRequest = () => generationRequest(model.name, activeProvider, this.manifest?.version, estimate)

			if (activeProvider === 'beatapi' && (model.type === 'image' || model.type === 'video')) {
				const spec = getProvider(activeProvider)
				const ctx = { settings: this.settings, app: this.app, outputDir }
				const provider = model.type === 'image' ? spec?.makeImage?.(ctx) : spec?.makeVideo?.(ctx)
				if (!(provider instanceof BeatApiProvider)) throw new Error('Restore the BeatAPI connection.')
				showStage('Preparing submission')
				const request = recordRequest()
				const submission = model.type === 'image'
					? await provider.prepareImage(finalPrompt, { ...params, modelId: apiModelId, refImages })
					: await provider.prepareVideo(finalPrompt, { ...params, modelId: apiModelId, genMode: mode, refImages, refAudios, refVideos }, { catalogModelId: model.id, providerId: activeProvider })
				const snapshot: TaskSnapshot = {
					taskId: submission.key, beatapiSubmission: submission, providerName: activeProvider,
					apiModelId, modelName: model.name, ...request, canvasPath, sourceNodeId: node.id,
					placeholderNodeId: placeholder.id, outputDir, startedAt: Date.now(), outputType: model.type,
				}
				await this.taskQueue.addTask({ snapshot, provider: this.buildTaskProvider(snapshot) ?? undefined, canvas, placeholder, sourceNode: node })
				return
			}

			if (model.type === 'image') {
				const spec = getProvider(activeProvider)
				const provider = spec?.makeImage?.({ settings: this.settings, app: this.app, outputDir })
				if (!provider) {
					if (this.getCanvasPath(canvas) === canvasPath) markNodeFailed(placeholder, `${activeProvider} doesn't support image generation`)
					return
				}
				const imgParams = { ...params, modelId: apiModelId, refImages }
				showStage('Generating image')
				const request = recordRequest()
				const genResult = await provider.generateImage(finalPrompt, imgParams, model.id)
				if ('taskId' in genResult) {
					await this.taskQueue.addTask({
						snapshot: {
							taskId: genResult.taskId, providerName: activeProvider, apiModelId, modelName: model.name,
							bragiGenSentAt: request.bragiGenSentAt, bragiGenVersion: request.bragiGenVersion, bragiGenEstimatedCost: request.bragiGenEstimatedCost,
							canvasPath: canvasPath || '', sourceNodeId: node.id, placeholderNodeId: placeholder.id,
							outputDir, startedAt: Date.now(), outputType: 'image',
						},
						provider: { checkStatus: provider.checkImageStatus?.bind(provider, apiModelId) },
						canvas, placeholder, sourceNode: node,
					})
					return
				}
				const files = [genResult, ...(genResult.additionalImages ?? [])].map(({ filePath, receivedAt }) => ({
					file: filePath, ...request, ...(genResult.estimatedCost ? { bragiGenEstimatedCost: genResult.estimatedCost } : {}), bragiGenReceivedAt: receivedAt,
				}))
				for (const { file } of files) this.rememberGeneratedAsset(file, canvasPath)
				if (this.getCanvasPath(canvas) === canvasPath) replacePlaceholderWithFiles(canvas, placeholder, files, node)
				new Notice(genResult.warning ?? (files.length === 1 ? 'Image ready' : `Images ready (${files.length})`))

			} else if (model.type === 'video') {
				const spec = getProvider(activeProvider)
				const provider = spec?.makeVideo?.({ settings: this.settings, app: this.app, outputDir })
				if (!provider) {
					if (this.getCanvasPath(canvas) === canvasPath) markNodeFailed(placeholder, `${activeProvider} doesn't support video generation`)
					return
				}
				showStage('Submitting video')
				const request = recordRequest()
				const videoResult = await provider.generateVideo(
					finalPrompt,
					{ ...params, modelId: apiModelId, genMode: mode, refImages, refAudios, refVideos, refPdfs },
					{ catalogModelId: model.id, providerId: activeProvider },
				)

				if (videoResult.done && videoResult.filePath) {
					// Rare: synchronous completion
					this.rememberGeneratedAsset(videoResult.filePath, canvasPath)
					if (this.getCanvasPath(canvas) === canvasPath) replacePlaceholderWithFiles(canvas, placeholder, completedFiles([videoResult.filePath], { ...request, ...(videoResult.estimatedCost ? { bragiGenEstimatedCost: videoResult.estimatedCost } : {}) }), node)
					new Notice('Video ready')
				} else if (videoResult.taskId) {
					const seedanceDraft: SeedanceDraftMetadata | undefined = model.id === 'seedance-2.5' && isSeedanceDraftProvider(activeProvider) && params.resolution === 'draft'
						? { providerId: activeProvider, modelId: 'seedance-2.5', taskId: videoResult.taskId, apiModelId, createdAt: Date.now(), outputFormat: params.output_format === 'mov' ? 'mov' : 'mp4' }
						: undefined
					// Queue for async polling
					await this.taskQueue.addTask({
						snapshot: {
							taskId: videoResult.taskId,
							providerName: activeProvider,
							apiModelId: activeProvider === 'dashscope' && model.id === 'wan-3.0' ? resolveWan30ApiModelId(params.variant) : apiModelId,
							modelName: model.name,
							bragiGenSentAt: request.bragiGenSentAt,
							bragiGenVersion: request.bragiGenVersion, bragiGenEstimatedCost: request.bragiGenEstimatedCost,
							bragiGenCompletionRate: seedanceCompletionRate(costInput),
							canvasPath: canvasPath || '',
							sourceNodeId: node.id,
							placeholderNodeId: placeholder.id,
							outputDir,
							startedAt: Date.now(),
							outputType: 'video',
							...(seedanceDraft ? { seedanceDraft } : {}),
						},
						provider,
						canvas,
						placeholder,
						sourceNode: node,
					})
					new Notice(`Video queued — you'll get a notice when it's ready`)
				}

			} else if (model.type === 'text') {
				const spec = getProvider(activeProvider)
				const provider = spec?.makeText?.({ settings: this.settings, app: this.app, outputDir })
				if (!provider) {
					if (this.getCanvasPath(canvas) === canvasPath) markNodeFailed(placeholder, `${activeProvider} doesn't support text generation`)
					return
				}
				showStage('Generating text')
				const request = recordRequest()
				const { text: textResult, estimatedCost } = await provider.generateText(finalPrompt, { modelId: apiModelId, refImages, refVideos, refAudios, refPdfs })
				const record = { ...request, ...(estimatedCost ? { bragiGenEstimatedCost: estimatedCost } : {}), bragiGenReceivedAt: Date.now() }

				if (this.getCanvasPath(canvas) !== canvasPath) {
					const path = `${outputDir}/text_${Date.now()}.md`
					if (!await this.app.vault.adapter.exists(outputDir)) await this.app.vault.adapter.mkdir(outputDir)
					await this.app.vault.adapter.write(path, textResult)
					this.rememberGeneratedAsset(path, canvasPath)
					new Notice(`Source canvas closed. Text saved to ${path}`)
					return
				}
				// Split result into multiple nodes if ---SPLIT--- is present
				const live = canvas.nodes.get(placeholder.id) ?? placeholder
				const position = live.getData()
				canvas.removeNode(live)
				const segments = textResult.split(/\n?---SPLIT---\n?/).map((s: string) => s.trim()).filter(Boolean)
				const currentData = canvas.getData()
				const sourceData = node.getData()
				const nodeWidth = Math.max(300, sourceData.width)
				let nodes = currentData.nodes
				const newEdges: CanvasEdgeData[] = []

				for (let i = 0; i < segments.length; i++) {
					const nodeId = Math.random().toString(36).substring(2, 18)
					const edgeId = Math.random().toString(36).substring(2, 18)
					const placement = placeGeneratedResult(
						{ ...currentData, nodes }, node, position.x, position.y + i * 220, nodeWidth, 200,
					)
					nodes = [...placement.nodes, {
						id: nodeId,
						type: 'text',
						text: segments[i],
						...record,
						x: placement.x,
						y: placement.y,
						width: nodeWidth,
						height: 200,
					}]
					newEdges.push({
						id: edgeId,
						fromNode: node.id,
						fromSide: 'right',
						toNode: nodeId,
						toSide: 'left',
						toEnd: 'none',
					})
				}

				canvas.importData({
					nodes,
					edges: [...currentData.edges, ...newEdges],
				})

				void canvas.requestSave()
				const countMsg = segments.length > 1 ? ` (${segments.length} nodes)` : ''
				new Notice(`Text ready${countMsg}`)

			} else if (model.type === 'audio') {
				const spec = getProvider(activeProvider)
				const provider = spec?.makeAudio?.({ settings: this.settings, app: this.app, outputDir })
				if (!provider) {
					if (this.getCanvasPath(canvas) === canvasPath) markNodeFailed(placeholder, `${activeProvider} doesn't support audio generation`)
					return
				}
				const audioParams: Record<string, unknown> = { ...params }
				if (subtitleUrl) audioParams.subtitleUrl = subtitleUrl
				if (videoAction && mode === 'stem-separation') audioParams.threeStems = true
				const voiceMode = selectedVoiceMode(audioParams, model)
				const audioModelId = modelIdForVoiceMode(model, apiModelId, voiceMode)
				if (mode === 'tts' && voiceMode === 'design' && provider.generateVoicePreviews) {
					const promptIndex = readVoiceDesignTextIndex(audioParams.voiceDesignTextIndex)
					const voicePrompt = upstreamPrompts[promptIndex]?.trim()
					if (!voicePrompt) throw new Error('Connect an upstream text node with a voice description.')
					showStage('Generating voice previews')
					const request = recordRequest()
					const { filePaths } = await provider.generateVoicePreviews({
						modelId: audioModelId,
						voicePrompt,
						previewText: finalPrompt,
						previewCount: typeof audioParams.preview_count === 'string' || typeof audioParams.preview_count === 'number' ? audioParams.preview_count : undefined,
					})
					if (!filePaths.length) throw new Error('Voice design returned no audio candidates.')
					for (const filePath of filePaths) this.rememberGeneratedAsset(filePath, canvasPath)
					if (this.getCanvasPath(canvas) === canvasPath) replacePlaceholderWithFiles(canvas, placeholder, completedFiles(filePaths, request), node)
					new Notice(`Audio ready (${filePaths.length} ${filePaths.length === 1 ? 'candidate' : 'candidates'})`)
					return
				}
				let customVoiceRecord: CustomVoiceRecord | null = null
				if (mode === 'tts' && voiceMode === 'reference') {
					const refIndex = readVoiceRefAudioIndex(audioParams.voiceRefAudioIndex)
					customVoiceRecord = await applyUpstreamVoiceReference(this.app, canvas, provider, activeProvider, this.settings, audioModelId, uniqueAudios, refIndex, audioParams)
				} else if (mode === 'tts' && voiceMode === 'design') {
					const promptIndex = readVoiceDesignTextIndex(audioParams.voiceDesignTextIndex)
					customVoiceRecord = await applyVoiceDesign(provider, activeProvider, this.settings, audioModelId, upstreamPrompts, promptIndex, finalPrompt, audioParams)
				}
				delete audioParams.voiceMode
				delete audioParams.voiceRefAudioIndex
				delete audioParams.voiceDesignTextIndex
				delete audioParams.voiceLabel
				showStage('Generating audio')
				const request = recordRequest()
				const audioResult = await provider.generateAudio(finalPrompt, {
					...audioParams,
					mode: mode as AudioMode,
					modelId: audioModelId,
					upstreamPrompts,
					nodePrompt: result.prompt,
					refImages,
					refAudios,
					refVideos,
				})
				if (audioResult.filePaths) {
					for (const filePath of audioResult.filePaths) this.rememberGeneratedAsset(filePath, canvasPath)
					if (this.getCanvasPath(canvas) === canvasPath) replacePlaceholderWithFiles(canvas, placeholder, completedFiles(audioResult.filePaths, { ...request, ...(audioResult.estimatedCost ? { bragiGenEstimatedCost: audioResult.estimatedCost } : {}) }), node)
					new Notice(audioResult.warning ?? 'Audio ready')
				} else if (audioResult.filePath) {
					this.rememberGeneratedAsset(audioResult.filePath, canvasPath)
					if (this.getCanvasPath(canvas) === canvasPath) replacePlaceholderWithFiles(canvas, placeholder, completedFiles([audioResult.filePath], { ...request, ...(audioResult.estimatedCost ? { bragiGenEstimatedCost: audioResult.estimatedCost } : {}) }), node)
					if (customVoiceRecord) {
						const outputNode = findFileNodeByPath(canvas, audioResult.filePath)
						if (outputNode) {
							upsertCustomVoiceRecord(outputNode, await customVoiceRecordForOutput(this.app, audioResult.filePath, customVoiceRecord))
							await canvas.requestSave?.()
						}
					}
					new Notice('Audio ready')
				} else if (audioResult.taskId && provider.checkStatus) {
					await this.taskQueue.addTask({
						snapshot: {
							taskId: audioResult.taskId,
							providerName: activeProvider,
							apiModelId: audioModelId,
							modelName: model.name,
							bragiGenSentAt: request.bragiGenSentAt,
							bragiGenVersion: request.bragiGenVersion, bragiGenEstimatedCost: request.bragiGenEstimatedCost,
							canvasPath: canvasPath || '',
							sourceNodeId: node.id,
							placeholderNodeId: placeholder.id,
							outputDir,
							startedAt: Date.now(),
							outputType: 'audio',
						},
						provider,
						canvas,
						placeholder,
						sourceNode: node,
					})
					new Notice(`Audio queued — you'll get a notice when it's ready`)
				} else {
					throw new Error(`${model.name} returned neither an audio file nor a task ID`)
				}
			}
		} catch (err: unknown) {
			console.error('Bragi Canvas generation error:', err)
			if (this.getCanvasPath(canvas) === canvasPath) markNodeFailed(placeholder, errorMessage(err) || 'Unknown error')
			new Notice(`Generation failed: ${errorMessage(err)}`)
		}
	}

	/** The provider the video audio actions use: the model's active provider, when it is a Seed Audio route. */
	private seedAudioProvider(): string | null {
		const model = getModelById('seed-audio-1.5')
		const pref = model ? this.settings.modelPrefs[model.id] : undefined
		if (!model || pref?.enabled !== true) return null
		const provider = getActiveProvider(model, pref.selectedProvider, getConnectedConfiguredProviderIds(this.settings, model))
		return provider === 'byteplus' || provider === 'svnewapi' ? provider : null
	}

	private seedAudioAvailable(): boolean {
		return this.seedAudioProvider() !== null
	}

	private openVideoAudioAction(action: VideoAudioAction, node: CanvasNode): void {
		const model = getModelById('seed-audio-1.5')
		const path = node.getData().file
		const provider = this.seedAudioProvider()
		if (!model || !path || !provider) return
		const run = (language?: string, subtitles?: File) => {
			const result: PanelResult = {
				model, activeProvider: provider, apiModelId: resolveApiModelId(this.settings, provider, model),
				mode: action === 'dubbing' ? 'video-dubbing' : 'stem-separation',
				prompt: action === 'dubbing' ? '' : THREE_STEM_PROMPT,
				params: language ? { target_language: language } : {}, batchCount: 1,
			}
			void this.startSingleGeneration(node, result, { path, subtitles }).catch((error: unknown) => new Notice(errorMessage(error)))
		}
		if (action === 'dubbing') new DubbingModal(this.app, run).open()
		else run()
	}

	private canFinalizeDraftNode(node: CanvasNode): boolean {
		const model = getModelById('seedance-2.5')
		const data = node.getData()
		const draft = getSeedanceDraft(data)
		if (!model || !draft || !this.settings.modelPrefs[model.id]?.enabled) return false
		const connected = getConnectedConfiguredProviderIds(this.settings, model)
		return connected.includes(draft.providerId) && canFinalizeSeedanceDraft(data, draft.providerId)
	}

	private finalResolutionsForDraftNode(node: CanvasNode): readonly SeedanceFinalResolution[] {
		const draft = getSeedanceDraft(node.getData())
		return draft && this.canFinalizeDraftNode(node) ? seedanceFinalResolutions(draft.providerId) : []
	}

	/** Submit a final from the saved draft identity, without collecting current upstream inputs. */
	startSeedanceFinal(node: CanvasNode, resolution: SeedanceFinalResolution = '1080p'): string | null {
		const canvas = getCanvasFromNode(node)
		const canvasPath = this.getCanvasPath(canvas)
		const outputDir = this.getOutputDir()
		const key = JSON.stringify([canvasPath, node.id])
		const data = node.getData()
		const draft = getSeedanceDraft(data)
		if (this.draftSubmissions.has(key) || this.taskQueue.getSnapshots().some(task =>
			task.canvasPath === canvasPath && task.sourceNodeId === node.id && task.providerName === draft?.providerId && task.outputType === 'video')) {
			new Notice('A final video is already being generated for this draft.')
			return null
		}
		const placeholder = createPlaceholderNode(canvas, 'Seedance 2.5', node, { w: data.width, h: data.height }, draft?.providerId)
		this.syncGenerating.add(placeholder.id)
		this.draftSubmissions.add(key)
		void (async () => {
			if (!canvasPath) throw new Error('Save the source canvas before generating.')
			const providerName = draft ? getProvider(draft.providerId)?.name ?? draft.providerId : 'the draft provider'
			if (!draft || !this.canFinalizeDraftNode(node)) throw new Error(`Connect Seedance 2.5 to ${providerName} to generate a final from this draft.`)
			if (!seedanceFinalResolutions(draft.providerId).includes(resolution)) throw new Error(`${providerName} does not support that draft output resolution.`)
			const provider = getProvider(draft.providerId)?.makeVideo?.({ settings: this.settings, app: this.app, outputDir })
			if (!provider?.generateVideoFromDraft) throw new Error(`${providerName} draft generation is unavailable.`)
			setGeneratingStatus(placeholder, { label: `Submitting ${resolution === '4k' ? '4K' : resolution} video` })
			const request = generationRequest('Seedance 2.5', draft.providerId, this.manifest?.version)
			const result = await provider.generateVideoFromDraft(draft, resolution)
			if (!result.taskId) throw new Error('Seedance: no task ID returned for the final video.')
			await this.taskQueue.addTask({
				snapshot: {
					taskId: result.taskId, providerName: draft.providerId, apiModelId: draft.apiModelId,
					modelName: 'Seedance 2.5', canvasPath, sourceNodeId: node.id,
					bragiGenSentAt: request.bragiGenSentAt, bragiGenVersion: request.bragiGenVersion,
					placeholderNodeId: placeholder.id, outputDir, startedAt: Date.now(), outputType: 'video',
				},
				provider, canvas, placeholder, sourceNode: node,
			})
		})().catch((error: unknown) => {
			if (this.getCanvasPath(canvas) === canvasPath) markNodeFailed(placeholder, errorMessage(error))
			new Notice(`Generation failed: ${errorMessage(error)}`)
		}).finally(() => {
			this.syncGenerating.delete(placeholder.id)
			this.draftSubmissions.delete(key)
		})
		return placeholder.id
	}

	/**
	 * Voice Changer: selected audio supplies content/timing; exactly one incoming
	 * audio supplies the target voice reference.
	 */
	async handleVoiceChanger(node: CanvasNode): Promise<void> {
		const canvas = getCanvasFromNode(node)
		const incomingAudios = getUpstreamInputs(canvas, node).audios
		if (!this.settings.providers.elevenlabs || incomingAudios.length !== 1) {
			new Notice('Set up voice changer and connect one incoming audio')
			return
		}

		const nodeData = node.getData() as { file?: string }
		const sourcePath = nodeData.file || ''
		if (!sourcePath) {
			new Notice('Voice changer could not find the source audio file')
			return
		}

		const spec = getProvider('elevenlabs')
		const provider = spec?.makeAudio?.({
			settings: this.settings,
			app: this.app,
			outputDir: this.getOutputDir(),
		})
		if (!provider || !providerSupportsVoiceChange(provider)) {
			new Notice('Voice changer is not available')
			return
		}

		const placeholder = createPlaceholderNode(canvas, 'Voice changer', node, computeOutputSize('audio'))
		this.syncGenerating.add(placeholder.id)

		try {
			const voiceParams: Record<string, unknown> = {}
			const voiceRecord = await applyUpstreamVoiceReference(
				this.app,
				canvas,
				provider,
				'elevenlabs',
				this.settings,
				ELEVENLABS_VOICE_CHANGER_MODEL_ID,
				incomingAudios,
				0,
				voiceParams,
			)
			const voiceId = typeof voiceParams.voice === 'string' ? voiceParams.voice : voiceRecord.voiceId
			const sourceBytes = await this.app.vault.adapter.readBinary(sourcePath)
			const extension = getFileExtension(sourcePath, 'mp3')
			const request = generationRequest('ElevenLabs Voice Changer', 'elevenlabs', this.manifest?.version)
			const result = await provider.changeVoice({
				voiceId,
				modelId: ELEVENLABS_VOICE_CHANGER_MODEL_ID,
				audioBytes: sourceBytes,
				filename: `source.${extension}`,
				mimeType: audioMimeType(sourcePath),
			})

			if (!result.filePath) throw new Error('Voice change did not return an audio file.')
			this.rememberGeneratedAsset(result.filePath)
			replacePlaceholderWithFiles(canvas, placeholder, completedFiles([result.filePath], request), node)
			const outputNode = findFileNodeByPath(canvas, result.filePath)
			if (outputNode) {
				upsertCustomVoiceRecord(outputNode, await customVoiceRecordForOutput(this.app, result.filePath, voiceRecord))
				await canvas.requestSave?.()
			}
			new Notice('Voice changed')
		} catch (err: unknown) {
			console.error('Bragi Canvas voice changer error:', err)
			const message = err instanceof Error ? errorMessage(err) : String(err)
			markNodeFailed(placeholder, message || 'Voice changer failed')
			new Notice(`Voice changer failed: ${message}`)
		} finally {
			this.syncGenerating.delete(placeholder.id)
		}
	}

	/**
	 * Speech to Text: audio file node → text node
	 */
	async handleSTT(node: CanvasNode) {
		const falKey = this.settings.providers.fal
		if (!falKey) {
			new Notice('Add your fal.ai key in settings to use this')
			return
		}

		const nodeData = node.getData()
		const filePath = nodeData.file
		if (!filePath) return

		const canvas = getCanvasFromNode(node)
		const placeholder = createPlaceholderNode(canvas, 'Transcribing…', node, computeOutputSize('text'))
		new Notice('Transcribing audio…')

		try {
			// Read and upload audio file
			const binary = await this.app.vault.adapter.readBinary(filePath)
			const ext = filePath.split('.').pop()?.toLowerCase() || 'mp3'
			const mime = ext === 'wav' ? 'audio/wav' : ext === 'flac' ? 'audio/flac' : 'audio/mpeg'
			const audioUrl = await uploadRef(undefined, binary, `audio.${ext}`, mime)

			const request = generationRequest('Scribe v2', 'fal', this.manifest?.version)
			const response = await requestUrl({
				url: 'https://fal.run/fal-ai/elevenlabs/speech-to-text/scribe-v2',
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'Authorization': `Key ${falKey}`,
				},
				body: JSON.stringify({ audio_url: audioUrl }),
			})

			const text = response.json.text?.trim()
			if (!text) throw new Error('No text in STT response')

			// Replace placeholder with text node
			canvas.removeNode(placeholder)
			const currentData = canvas.getData()
			const nodeId = Math.random().toString(36).substring(2, 18)
			const edgeId = Math.random().toString(36).substring(2, 18)

			canvas.importData({
				nodes: [...currentData.nodes, {
					id: nodeId,
					type: 'text',
					text,
					...request, bragiGenReceivedAt: Date.now(),
					x: nodeData.x + nodeData.width + 50,
					y: nodeData.y,
					width: Math.max(300, nodeData.width),
					height: 200,
				}],
				edges: [...currentData.edges, {
					id: edgeId,
					fromNode: node.id,
					fromSide: 'right',
					toNode: nodeId,
					toSide: 'left',
					toEnd: 'none',
				}],
			})

			new Notice('Transcription ready')
		} catch (err: unknown) {
			console.error('Bragi Canvas STT error:', err)
			markNodeFailed(placeholder, errorMessage(err) || 'Transcription failed')
			new Notice(`Transcription failed: ${errorMessage(err)}`)
		}
	}

	/**
	 * Audio Isolation: audio file node → cleaned audio file node
	 */
	async handleAudioIsolation(node: CanvasNode) {
		const falKey = this.settings.providers.fal
		if (!falKey) {
			new Notice('Add your fal.ai key in settings to use this')
			return
		}

		const nodeData = node.getData()
		const filePath = nodeData.file
		if (!filePath) return

		const canvas = getCanvasFromNode(node)
		const placeholder = createPlaceholderNode(canvas, 'Removing background…', node, computeOutputSize('audio'))
		new Notice('Removing background noise…')

		try {
			// Read and upload audio file
			const binary = await this.app.vault.adapter.readBinary(filePath)
			const ext = filePath.split('.').pop()?.toLowerCase() || 'mp3'
			const mime = ext === 'wav' ? 'audio/wav' : ext === 'flac' ? 'audio/flac' : 'audio/mpeg'
			const audioUrl = await uploadRef(undefined, binary, `audio.${ext}`, mime)

			const request = generationRequest('ElevenLabs Audio Isolation', 'fal', this.manifest?.version)
			const response = await requestUrl({
				url: 'https://fal.run/fal-ai/elevenlabs/audio-isolation',
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'Authorization': `Key ${falKey}`,
				},
				body: JSON.stringify({ audio_url: audioUrl }),
			})

			const resultUrl = response.json.audio?.url
			if (!resultUrl) throw new Error('No audio in isolation response')

			// Download result
			const outputDir = this.getOutputDir()
			const audioResponse = await requestUrl({ url: resultUrl })
			const timestamp = Date.now()
			const fileName = `isolated_${timestamp}.mp3`
			const outPath = `${outputDir}/${fileName}`
			const adapter = this.app.vault.adapter
			if (!await adapter.exists(outputDir)) await adapter.mkdir(outputDir)
			await adapter.writeBinary(outPath, audioResponse.arrayBuffer)

			this.rememberGeneratedAsset(outPath)
			replacePlaceholderWithFiles(canvas, placeholder, completedFiles([outPath], request), node)
			new Notice('Voice isolated')
		} catch (err: unknown) {
			console.error('Bragi Canvas isolation error:', err)
			markNodeFailed(placeholder, errorMessage(err) || 'Voice isolation failed')
			new Notice(`Voice isolation failed: ${errorMessage(err)}`)
		}
	}

	showAssetIdModal(node: CanvasNode): void {
		const data = node.getData() as { bragiAssetId?: string; bragiAssetIds?: Record<string, string> }
		let providerId: SeedanceAssetProviderId = data.bragiAssetIds?.tokenrouter
			? 'tokenrouter'
			: data.bragiAssetIds?.byteplus
				? 'byteplus'
				: (data.bragiAssetIds?.bytedance || data.bragiAssetId)
					? 'bytedance'
					: 'tokenrouter'
		let currentId = getNodeAssetId(node, providerId)

		const modal = new Modal(this.app)
		modal.modalEl.classList.add('bragi-modal')
		modal.titleEl.setText('Set seedance asset ID')
		modal.contentEl.createEl('p', {
			text: 'Asset ids are provider-specific. The same file can have separate tokenrouter, byteplus, and volcengine ids.',
			cls: 'setting-item-description',
		})

		let inputValue = currentId
		let inputEl: HTMLInputElement | null = null

		new Setting(modal.contentEl)
			.setName('Provider')
			.addDropdown(dropdown => {
				for (const [value, label] of Object.entries(SEEDANCE_ASSET_PROVIDER_LABELS)) {
					dropdown.addOption(value, label)
				}
				dropdown
					.setValue(providerId)
					.onChange(value => {
						providerId = value as SeedanceAssetProviderId
						currentId = getNodeAssetId(node, providerId)
						inputValue = currentId
						if (inputEl) inputEl.value = currentId
					})
			})

		new Setting(modal.contentEl)
			.setName('Asset ID')
			.addText(text => {
				text.setPlaceholder('Asset-20260401123823-6d4x2')
					.setValue(currentId)
					.onChange(v => { inputValue = v })
				inputEl = text.inputEl
				text.inputEl.classList.add('bragi-full-width')
			})

		const btnContainer = modal.contentEl.createDiv({ cls: 'modal-button-container' })

		const clearBtn = btnContainer.createEl('button', { text: 'Clear' })
		clearBtn.addEventListener('click', () => {
			setNodeAssetId(node, providerId, '')
			new Notice(`${SEEDANCE_ASSET_PROVIDER_LABELS[providerId]} asset ID cleared`)
			modal.close()
		})

		const cancelBtn = btnContainer.createEl('button', { text: 'Cancel' })
		cancelBtn.addEventListener('click', () => modal.close())

		const saveBtn = btnContainer.createEl('button', { text: 'Save', cls: 'mod-cta' })
		saveBtn.addEventListener('click', () => {
			const val = inputValue.trim()
			if (val) {
				setNodeAssetId(node, providerId, val)
				new Notice(`${SEEDANCE_ASSET_PROVIDER_LABELS[providerId]} asset ID saved`)
			} else {
				setNodeAssetId(node, providerId, '')
			}
			modal.close()
		})

		modal.open()
	}

	async loadSettings() {
		const raw = (await this.loadData()) || {}
		const { _pendingTasks, _reviews, ...settingsData } = raw
		this.savedReviews = _reviews
		this.reviews.restore(_reviews)
		const result = migrateSettings(settingsData, DEFAULT_SETTINGS)
		this.settings = result.settings
		this.taskQueue.restore(_pendingTasks)
		if (result.changed) await this.saveSettings()
	}

	async saveSettings(reviews?: ReviewData): Promise<void> {
		const data = structuredClone({ ...this.settings, _pendingTasks: this.taskQueue.getSnapshots() })
		// Capture settings at call time but join the last durable review snapshot
		// inside the queue: a concurrent settings save must not undo a decision.
		const write = this.settingsWrite.catch(() => {}).then(async () => {
			await this.saveData({ ...data, _reviews: reviews ?? this.savedReviews })
			if (reviews) this.savedReviews = reviews
		})
		this.settingsWrite = write
		await write
	}

	private getCanvasPath(canvas: Canvas): string | null {
		if (this.unloaded) return null
		for (const leaf of this.app.workspace.getLeavesOfType('canvas')) {
			const view = leaf.view as unknown as { canvas?: Canvas; file?: { path: string } }
			if (view.canvas === canvas && view.file?.path) return view.file.path
		}
		return null
	}

	private checkScopedMigration(): void {
		if (this.migrationCheckInFlight || this.settings.migrationPrompted) return
		const canvasPath = this.getActiveCanvasPath()
		if (!canvasPath || this.migrationCheckedCanvasPaths.has(canvasPath)) return
		this.migrationCheckedCanvasPaths.add(canvasPath)
		this.migrationCheckInFlight = true
		void checkMigration(this)
			.catch(err => console.error('Bragi: migration check failed', err))
			.finally(() => {
				this.migrationCheckInFlight = false
			})
	}

	private async resumeApimartImage(node: CanvasNode, taskId: string): Promise<void> {
		const canvas = node.canvas
		const canvasPath = this.getCanvasPath(canvas)
		const legacy = timedOutApimartImage(node.getData())
		if (!canvasPath || !legacy || legacy.taskId !== taskId) return
		if (this.taskQueue.hasTask(taskId, 'apimart')) {
			new Notice('This task is already in the queue.')
			return
		}
		const edge = canvas.getData().edges.find(item => item.toNode === node.id)
		const sourceNode = edge && canvas.nodes.get(edge.fromNode)
		const snapshot: TaskSnapshot = {
			...legacy, providerName: 'apimart',
			canvasPath, sourceNodeId: sourceNode?.id ?? '', placeholderNodeId: node.id,
			outputDir: this.getOutputDir(), startedAt: Date.now(), outputType: 'image',
		}
		await this.taskQueue.addTask({ snapshot, provider: this.buildTaskProvider(snapshot) ?? undefined, canvas, placeholder: node, sourceNode: sourceNode ?? node })
	}

	// Rebuild the correct async provider from a persisted snapshot.
	private buildTaskProvider(snapshot: TaskSnapshot): TaskProvider | null {
		const spec = getProvider(snapshot.providerName)
		const ctx = { settings: this.settings, app: this.app, outputDir: snapshot.outputDir }
		if (snapshot.outputType === 'image') {
			const provider = spec?.makeImage?.(ctx)
			return provider?.checkImageStatus ? {
				checkStatus: provider.checkImageStatus.bind(provider, snapshot.apiModelId),
				...(provider instanceof BeatApiProvider ? { submitBeatApi: provider.submitBeatApi.bind(provider) } : {}),
			} : null
		}
		return snapshot.outputType === 'audio'
			? spec?.makeAudio?.(ctx) ?? null
			: spec?.makeVideo?.(ctx) ?? null
	}

	// Bind runtime views to durable records; unopened canvases remain in the queue.
	private resumePendingTasksForCanvas(canvas: Canvas, canvasPath: string): void {
		this.taskQueue.bindCanvas(canvas, canvasPath, snapshot => this.buildTaskProvider(snapshot))
	}

}

export function timedOutApimartImage(data: ReturnType<CanvasNode['getData']>): Pick<TaskSnapshot, 'taskId' | 'apiModelId' | 'modelName'> | undefined {
	if (data.type !== 'text' || !data.bragiGenerationFailed || typeof data.bragiGenError !== 'string') return
	const midjourney = /^APIMart Midjourney task (task_[a-zA-Z0-9_-]+): APIMart: timed out after 600s$/.exec(data.bragiGenError)
	if (midjourney) return { taskId: midjourney[1], apiModelId: 'midjourney', modelName: 'Midjourney' }
	const muse = /^APIMart Muse Image task ([a-zA-Z0-9_-]+): APIMart: timed out after 300s$/.exec(data.bragiGenError)
	if (muse) return { taskId: muse[1], apiModelId: MUSE_IMAGE_ID, modelName: 'Muse Image' }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer)
	let binary = ''
	for (let i = 0; i < bytes.byteLength; i++) {
		binary += String.fromCharCode(bytes[i])
	}
	return btoa(binary)
}

interface CustomVoiceRecord {
	kind: 'clone' | 'design'
	provider: string
	region: string
	modelId: string
	voiceId: string
	name?: string
	previewUrl?: string
	requiresVerification?: boolean
	sourceHash?: string
	sourcePath?: string
	promptHash?: string
	voicePrompt?: string
	createdAt: number
}

function isCustomVoiceRecord(value: unknown): value is CustomVoiceRecord {
	if (!value || typeof value !== 'object') return false
	const record = value as Record<string, unknown>
	if (record.kind !== 'clone' && record.kind !== 'design') return false
	const baseValid = typeof record.provider === 'string'
		&& typeof record.region === 'string'
		&& typeof record.modelId === 'string'
		&& typeof record.voiceId === 'string'
		&& typeof record.createdAt === 'number'
	if (!baseValid) return false
	if (record.kind === 'clone') {
		return typeof record.sourceHash === 'string' && typeof record.sourcePath === 'string'
	}
	if (record.kind === 'design') {
		return typeof record.promptHash === 'string' && typeof record.voicePrompt === 'string'
	}
	return false
}

function providerSupportsVoiceClone(provider: AudioProvider): provider is AudioProvider & { cloneVoice: NonNullable<AudioProvider['cloneVoice']> } {
	return typeof provider.cloneVoice === 'function'
}

function providerSupportsVoiceDesign(provider: AudioProvider): provider is AudioProvider & { designVoice: NonNullable<AudioProvider['designVoice']> } {
	return typeof provider.designVoice === 'function'
}

function providerSupportsVoiceChange(provider: AudioProvider): provider is AudioProvider & { changeVoice: NonNullable<AudioProvider['changeVoice']> } {
	return typeof provider.changeVoice === 'function'
}

function findFileNodeByPath(canvas: Canvas, filePath: string): CanvasNode | null {
	for (const node of canvas.nodes.values()) {
		const data = node.getData() as Record<string, unknown>
		if (data.type === 'file' && data.file === filePath) return node
	}
	return null
}

function getCustomVoiceRecords(node: CanvasNode): CustomVoiceRecord[] {
	const data = node.getData() as Record<string, unknown>
	const raw = Array.isArray(data.bragiCustomVoices) ? data.bragiCustomVoices : []
	return raw.filter(isCustomVoiceRecord)
}

function upsertCustomVoiceRecord(node: CanvasNode, record: CustomVoiceRecord): void {
	const data = node.getData() as Record<string, unknown>
	const records = getCustomVoiceRecords(node)
	const next = [
		record,
		...records.filter(item =>
			item.provider !== record.provider
			|| item.region !== record.region
			|| item.modelId !== record.modelId
			|| item.kind !== record.kind
			|| item.sourceHash !== record.sourceHash
			|| item.promptHash !== record.promptHash
		),
	]
	node.setData({ ...data, bragiCustomVoices: next })
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', buffer)
	return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

async function sha256Text(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
	return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

function selectedVoiceMode(params: Record<string, unknown>, model?: ModelConfig): VoiceSourceMode {
	// Seed Audio consumes ordered voice samples directly in the generation request.
	if (model?.id === 'seed-audio-1.5') return 'builtin'
	if (params.voiceMode === 'reference') return 'reference'
	if (params.voiceMode === 'design') return 'design'
	if (params.voiceMode === undefined && model?.voiceConfig?.design && !model.voiceConfig.builtin && !model.voiceConfig.clone) return 'design'
	return 'builtin'
}

function modelIdForVoiceMode(model: PanelResult['model'], defaultModelId: string, voiceMode: VoiceSourceMode): string {
	return model.voiceConfig?.modelIds?.[voiceMode] || defaultModelId
}

function voiceCloneRegionForProvider(activeProvider: string, settings: BragiSettings): string {
	return activeProvider === 'dashscope' ? dashScopeRegion(settings.providers.dashscopeBaseUrl) : 'global'
}

function reusableVoiceRecord(
	node: CanvasNode,
	activeProvider: string,
	region: string,
	modelId: string,
	sourceHash: string,
): CustomVoiceRecord | null {
	return getCustomVoiceRecords(node).find(record =>
		record.kind === 'clone'
		&& record.provider === activeProvider
		&& record.region === region
		&& (activeProvider === 'elevenlabs' || record.modelId === modelId)
		&& record.sourceHash === sourceHash
	) || null
}

const voiceCloneInFlight = new Map<string, Promise<VoiceCloneResult>>()

async function customVoiceRecordForOutput(
	app: BragiCanvas['app'],
	filePath: string,
	record: CustomVoiceRecord,
): Promise<CustomVoiceRecord> {
	if (record.kind !== 'clone') return record
	const binary = await app.vault.adapter.readBinary(filePath)
	return {
		...record,
		sourcePath: filePath,
		sourceHash: await sha256Hex(binary),
		createdAt: Date.now(),
	}
}

async function applyUpstreamVoiceReference(
	app: BragiCanvas['app'],
	canvas: Canvas,
	provider: AudioProvider,
	activeProvider: string,
	settings: BragiSettings,
	modelId: string,
	upstreamAudios: string[],
	voiceRefAudioIndex: number,
	audioParams: Record<string, unknown>,
): Promise<CustomVoiceRecord> {
	const audioPaths = [...new Set(upstreamAudios)]
	if (audioPaths.length === 0) {
		throw new Error('Voice reference needs an upstream audio file.')
	}
	if (!providerSupportsVoiceClone(provider)) {
		throw new Error(`Voice reference is not available with ${activeProvider}.`)
	}

	if (voiceRefAudioIndex < 0 || voiceRefAudioIndex >= audioPaths.length) {
		throw new Error('Selected voice reference audio is no longer connected.')
	}

	const sourcePath = audioPaths[voiceRefAudioIndex]
	const audioNode = findFileNodeByPath(canvas, sourcePath)
	if (!audioNode) throw new Error('Voice cloning could not find the upstream audio node.')

	const binary = await app.vault.adapter.readBinary(sourcePath)
	const sourceHash = await sha256Hex(binary)
	const region = voiceCloneRegionForProvider(activeProvider, settings)
	const existing = reusableVoiceRecord(audioNode, activeProvider, region, modelId, sourceHash)

	if (existing) {
		audioParams.voice = existing.voiceId
		audioParams.voiceLabel = existing.name || existing.voiceId
		return existing
	}

	const cloneKey = [
		activeProvider,
		region,
		activeProvider === 'elevenlabs' ? 'global-voice' : modelId,
		sourceHash,
	].join(':')
	let clonePromise = voiceCloneInFlight.get(cloneKey)
	if (!clonePromise) {
		new Notice('Creating voice reference...')
		clonePromise = (async () => {
			const ext = getFileExtension(sourcePath, 'mp3')
			const mimeType = audioMimeType(sourcePath)
			const filename = `voice.${ext}`
			const audioUrl = activeProvider === 'dashscope'
				? await uploadRef(undefined, binary, filename, mimeType)
				: undefined
			return provider.cloneVoice({
				modelId,
				audioUrl,
				audioBytes: binary,
				filename,
				mimeType,
				sourceHash,
				sourcePath,
			})
		})()
		voiceCloneInFlight.set(cloneKey, clonePromise)
	}

	let clone: VoiceCloneResult
	try {
		clone = await clonePromise
	} finally {
		if (voiceCloneInFlight.get(cloneKey) === clonePromise) voiceCloneInFlight.delete(cloneKey)
	}

	const record: CustomVoiceRecord = {
		kind: 'clone',
		provider: activeProvider,
		region,
		modelId,
		sourceHash,
		sourcePath,
		voiceId: clone.voiceId,
		name: clone.name,
		previewUrl: clone.previewUrl,
		requiresVerification: clone.requiresVerification,
		createdAt: Date.now(),
	}
	upsertCustomVoiceRecord(audioNode, record)
	await canvas.requestSave?.()
	audioParams.voice = clone.voiceId
	audioParams.voiceLabel = clone.name || clone.voiceId
	return record
}

async function applyVoiceDesign(
	provider: AudioProvider,
	activeProvider: string,
	settings: BragiSettings,
	modelId: string,
	upstreamPrompts: string[],
	voiceDesignTextIndex: number,
	previewText: string,
	audioParams: Record<string, unknown>,
): Promise<CustomVoiceRecord> {
	if (activeProvider !== 'dashscope' || !providerSupportsVoiceDesign(provider)) {
		throw new Error('Voice design is currently available with DashScope TTS models.')
	}
	if (!previewText.trim()) {
		throw new Error('Voice design needs text to read from the current node.')
	}
	if (voiceDesignTextIndex < 0 || voiceDesignTextIndex >= upstreamPrompts.length) {
		throw new Error('Selected voice design prompt is no longer connected.')
	}
	const voicePrompt = upstreamPrompts[voiceDesignTextIndex]?.trim()
	if (!voicePrompt) throw new Error('Voice design prompt is empty.')

	new Notice('Designing voice...')
	const promptHash = await sha256Text(voicePrompt)
	const design = await provider.designVoice({
		modelId,
		voicePrompt,
		previewText,
		promptHash,
	})
	const record: CustomVoiceRecord = {
		kind: 'design',
		provider: activeProvider,
		region: voiceCloneRegionForProvider(activeProvider, settings),
		modelId,
		promptHash,
		voicePrompt,
		voiceId: design.voiceId,
		name: design.name,
		previewUrl: design.previewUrl,
		createdAt: Date.now(),
	}
	audioParams.voice = design.voiceId
	audioParams.voiceLabel = design.name || design.voiceId
	return record
}

function readVoiceRefAudioIndex(value: unknown): number {
	const parsed = typeof value === 'number'
		? value
		: typeof value === 'string'
			? parseInt(value, 10)
			: 0
	return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0
}

function readVoiceDesignTextIndex(value: unknown): number {
	const parsed = typeof value === 'number'
		? value
		: typeof value === 'string'
			? parseInt(value, 10)
			: 0
	return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0
}

function getFileExtension(filePath: string, fallback: string): string {
	return filePath.split('.').pop()?.toLowerCase() || fallback
}

function audioMimeType(filePath: string): string {
	const ext = getFileExtension(filePath, 'mp3')
	if (ext === 'wav') return 'audio/wav'
	if (ext === 'm4a' || ext === 'mp4') return 'audio/mp4'
	if (ext === 'aac') return 'audio/aac'
	if (ext === 'flac') return 'audio/flac'
	if (ext === 'ogg') return 'audio/ogg'
	if (ext === 'opus') return 'audio/opus'
	return 'audio/mpeg'
}

function imageMimeType(filePath: string): string {
	const ext = getFileExtension(filePath, 'png')
	if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
	if (ext === 'webp') return 'image/webp'
	if (ext === 'bmp') return 'image/bmp'
	return 'image/png'
}

function videoMimeType(filePath: string): string {
	const ext = getFileExtension(filePath, 'mp4')
	if (ext === 'mov') return 'video/quicktime'
	if (ext === 'webm') return 'video/webm'
	return 'video/mp4'
}

/* eslint-enable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access -- Resume strict linting after the runtime-shaped data boundary. */
