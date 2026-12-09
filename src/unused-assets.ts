import { MarkdownView, getLinkpath, normalizePath, type App, type TFile } from 'obsidian'
import type { CanvasView } from './types/canvas-internal'

export interface UnusedAsset {
	path: string
	size: number
	mtime: number
	ctime: number
}

export function sameAsset(first: UnusedAsset, second: UnusedAsset): boolean {
	return first.path === second.path && first.size === second.size && first.mtime === second.mtime && first.ctime === second.ctime
}

function readCanvasNodes(data: unknown): unknown[] {
	if (typeof data === 'object' && data !== null && 'nodes' in data && Array.isArray(data.nodes)) return data.nodes
	throw new Error('Invalid canvas data.')
}

function isReferenceFile(file: { path: string }): boolean {
	return /\.(?:canvas|md)$/i.test(file.path)
}

export async function findUnusedAssets(app: App, outputDir: string, getProtectedPaths: () => string[]): Promise<UnusedAsset[]> {
	const { vault, metadataCache, workspace } = app
	const files = vault.getFiles()
	const prefix = `${normalizePath(outputDir)}/`
	const candidates = files.filter(file => file.path.startsWith(prefix))
		.map(file => ({ path: file.path, ...file.stat }))
	if (!candidates.length) return []
	const fileNames = candidates.map(file => file.path.slice(file.path.lastIndexOf('/') + 1).toLowerCase())

	const referenced = new Set<string>()
	const protect = (path: string) => referenced.add(normalizePath(path))
	const protectText = (text: string) => {
		// Live and unindexed text can contain links that the cache has not resolved yet.
		const plain = text.toLowerCase()
		let decoded = plain
		try { decoded = decodeURIComponent(plain) } catch { /* Keep checking literal text. */ }
		for (const [index, fileName] of fileNames.entries()) {
			if (plain.includes(fileName) || decoded.includes(fileName)) protect(candidates[index].path)
		}
	}
	const protectCanvas = (data: unknown) => {
		for (const node of readCanvasNodes(data)) {
			if (typeof node !== 'object' || node === null) continue
			if ('file' in node && typeof node.file === 'string') protect(node.file)
			if ('background' in node && typeof node.background === 'string') protect(node.background)
			if ('text' in node && typeof node.text === 'string') protectText(node.text)
		}
	}
	const inspectReferenceFile = async (file: TFile): Promise<void> => {
		try {
			if (file.extension.toLowerCase() === 'canvas') {
				protectCanvas(JSON.parse(await vault.cachedRead(file)))
				return
			}
			const cache = metadataCache.getFileCache(file)
			if (!cache) {
				protectText(await vault.cachedRead(file))
				return
			}
			for (const path of Object.keys(metadataCache.resolvedLinks[file.path] ?? {})) protect(path)
			for (const { link } of [...(cache.links ?? []), ...(cache.embeds ?? []), ...(cache.frontmatterLinks ?? [])]) {
				const target = metadataCache.getFirstLinkpathDest(getLinkpath(link), file.path)
				if (target) protect(target.path)
			}
		} catch {
			throw new Error(`Could not check references in "${file.path}".`)
		}
	}

	const referenceFiles = files.filter(isReferenceFile)
	for (let start = 0; start < referenceFiles.length; start += 24) {
		await Promise.all(referenceFiles.slice(start, start + 24).map(inspectReferenceFile))
	}
	for (const leaf of workspace.getLeavesOfType('canvas')) {
		const view = leaf.view as CanvasView
		if (view.canvas) protectCanvas(view.canvas.getData())
	}
	for (const { view } of workspace.getLeavesOfType('markdown')) {
		if (view instanceof MarkdownView) protectText(view.editor.getValue())
	}
	for (const path of getProtectedPaths()) protect(path)
	return candidates.filter(file => !referenced.has(file.path)).sort((a, b) => a.path.localeCompare(b.path))
}

export async function cleanUnusedAssets(
	app: App,
	confirmed: UnusedAsset[],
	scan: () => Promise<UnusedAsset[]>,
	isGenerationWriting: () => boolean,
): Promise<{ removed: UnusedAsset[]; failed: number; interrupted: boolean }> {
	const { vault, workspace } = app
	let interrupted = false
	const interrupt = (file: { path: string }) => { if (isReferenceFile(file)) interrupted = true }
	const vaultEvents = [
		vault.on('create', interrupt),
		vault.on('modify', interrupt),
		vault.on('rename', (file, oldPath) => { interrupt(file); interrupt({ path: oldPath }) }),
	]
	const editorEvent = workspace.on('editor-change', () => { interrupted = true })
	const removed: UnusedAsset[] = []
	let failed = 0
	try {
		if (isGenerationWriting()) return { removed, failed, interrupted: true }
		const latest = new Map((await scan()).map(file => [file.path, file]))
		for (const original of confirmed) {
			// Stop if a note/canvas changed or a generation began after the scan.
			if (interrupted || isGenerationWriting()) return { removed, failed, interrupted: true }
			const checked = latest.get(original.path)
			const file = vault.getFileByPath(original.path)
			if (!checked || !file || !sameAsset(original, checked) || !sameAsset(checked, { path: file.path, ...file.stat })) continue
			try {
				await app.fileManager.trashFile(file)
				removed.push(original)
			} catch {
				failed++
			}
		}
		return { removed, failed, interrupted }
	} finally {
		for (const ref of vaultEvents) vault.offref(ref)
		workspace.offref(editorEvent)
	}
}

export function formatAssetSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`
	let value = bytes
	for (const unit of ['KB', 'MB', 'GB', 'TB']) {
		value /= 1024
		if (value < 1024 || unit === 'TB') {
			return `${new Intl.NumberFormat('en', { maximumFractionDigits: value >= 10 ? 0 : 1 }).format(value)} ${unit}`
		}
	}
	return `${bytes} B`
}

export function unusedAssetSummary(assets: UnusedAsset[]): string {
	return `${assets.length} unused file${assets.length === 1 ? '' : 's'} · ${formatAssetSize(assets.reduce((total, file) => total + file.size, 0))}`
}
