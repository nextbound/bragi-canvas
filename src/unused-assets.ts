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

// Obsidian indexes saved Markdown. Use a lightweight link scan for Canvas text,
// unindexed notes, and unsaved editors, where index data may be missing.
const INLINE_LINK = /\[\[([^\]\n]+)\]\]|\]\(\s*(<[^>\n]+>|(?:\\.|[^\s()\\]|\([^()\n]*\))+)|\b(?:src|href)\s*=\s*["']([^"']+)["']/gi

function linkFileName(link: string): string {
	const path = getLinkpath(link.trim().replace(/^<|>$/g, '').split('|', 1)[0]).replace(/\\([ ()])/g, '$1')
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return ''
	const base = path.slice(path.lastIndexOf('/') + 1)
	try { return decodeURIComponent(base).toLowerCase() } catch { return base.toLowerCase() }
}

export async function findUnusedAssets(app: App, outputDir: string, getProtectedPaths: () => string[]): Promise<UnusedAsset[]> {
	const { vault, metadataCache, workspace } = app
	const files = vault.getFiles()
	const prefix = `${normalizePath(outputDir)}/`
	const candidates = files.filter(file => file.path.startsWith(prefix))
		.map(file => ({ path: file.path, ...file.stat }))
	if (!candidates.length) return []
	const candidatesByName = new Map<string, string[]>()
	for (const { path } of candidates) {
		const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
		const stem = name.replace(/\.[^.]+$/, '')
		for (const key of new Set([name, stem])) {
			const paths = candidatesByName.get(key) ?? []
			paths.push(path)
			candidatesByName.set(key, paths)
		}
	}

	const referenced = new Set<string>()
	const protect = (path: string) => referenced.add(normalizePath(path))
	const protectLink = (link: string, sourcePath: string) => {
		const paths = candidatesByName.get(linkFileName(link))
		if (!paths) return
		const target = metadataCache.getFirstLinkpathDest(getLinkpath(link), sourcePath)
		if (target) protect(target.path)
		else for (const path of paths) protect(path)
	}
	const protectText = (text: string, sourcePath: string) => {
		for (const [, wiki, markdown, html] of text.matchAll(INLINE_LINK)) protectLink(wiki ?? markdown ?? html, sourcePath)
	}
	const protectCanvas = (data: unknown, sourcePath: string) => {
		for (const node of readCanvasNodes(data)) {
			if (typeof node !== 'object' || node === null) continue
			if ('file' in node && typeof node.file === 'string') protect(node.file)
			if ('background' in node && typeof node.background === 'string') protect(node.background)
			if ('text' in node && typeof node.text === 'string') protectText(node.text, sourcePath)
		}
	}
	const inspectReferenceFile = async (file: TFile): Promise<void> => {
		try {
			if (file.extension.toLowerCase() === 'canvas') {
				protectCanvas(JSON.parse(await vault.cachedRead(file)), file.path)
				return
			}
			const cache = metadataCache.getFileCache(file)
			if (!cache) {
				protectText(await vault.cachedRead(file), file.path)
				return
			}
			for (const path of Object.keys(metadataCache.resolvedLinks[file.path] ?? {})) protect(path)
			for (const { link } of [...(cache.links ?? []), ...(cache.embeds ?? []), ...(cache.frontmatterLinks ?? [])]) {
				protectLink(link, file.path)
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
		if (view.canvas) protectCanvas(view.canvas.getData(), view.file?.path ?? '')
	}
	for (const { view } of workspace.getLeavesOfType('markdown')) {
		if (view instanceof MarkdownView) protectText(view.editor.getValue(), view.file?.path ?? '')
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
