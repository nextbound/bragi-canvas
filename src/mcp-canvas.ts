import { normalizePath, TFile, WorkspaceLeaf, type App } from 'obsidian'
import type { Canvas, CanvasView } from './types/canvas-internal'

export interface CanvasSession {
	path?: string
	selection: WeakMap<Canvas, { id: string; path?: string }>
}

export interface CanvasTarget {
	canvas: Canvas
	path?: string
	scoped: boolean
	assertLive: () => void
}

export function canvasPath(value: string): string {
	if (!value.endsWith('.canvas') || /^(?:[\\/]|[a-z]:)/i.test(value) ||
		value.includes('\\') || value.includes('\0') || value.split('/').some(part => !part || part === '.' || part === '..')) {
		throw new Error('Expected a vault-relative .canvas path')
	}
	return normalizePath(value)
}

function pathOf(leaf: WorkspaceLeaf): string | undefined {
	const path = (leaf.view as CanvasView).file?.path ?? leaf.getViewState().state?.file
	return typeof path === 'string' ? path : undefined
}

// getLeaf('tab') can activate the new tab before openFile sees active: false,
// or reuse the user's empty tab. Append a fresh leaf without changing focus.
// Keep the two desktop-only API details here and fail closed if unavailable.
function backgroundLeaf(app: App): WorkspaceLeaf {
	const tabs = app.workspace.getMostRecentLeaf()?.parent
	if (!tabs || !('insertChild' in tabs) || typeof tabs.insertChild !== 'function') {
		throw new Error('Background tabs unavailable. Open the canvas in Obsidian first.')
	}
	const Leaf = WorkspaceLeaf as unknown as new (app: App) => WorkspaceLeaf
	const leaf = new Leaf(app)
	tabs.insertChild(-1, leaf)
	return leaf
}

/** Shared across all clients of one vault. Never change the foreground view to route a call. */
export class McpCanvasRouter {
	private opening = new Map<string, Promise<Canvas>>()
	private tails = new WeakMap<Canvas, Promise<void>>()
	private uploads = Promise.resolve()

	constructor(
		private app: App,
		private active: () => Canvas | null,
		private onReady?: (canvas: Canvas, path: string) => void,
	) {}

	private leaves() {
		return this.app.workspace.getLeavesOfType('canvas')
	}

	list() {
		const active = this.active()
		const paths = new Map<string, boolean>()
		for (const leaf of this.leaves()) {
			const path = pathOf(leaf)
			if (path) paths.set(path, !!paths.get(path) || (!!active && (leaf.view as CanvasView).canvas === active))
		}
		return Array.from(paths, ([path, isActive]) => ({ path, basename: path.split('/').pop()?.slice(0, -7), isActive }))
	}

	private async load(path: string, open: boolean): Promise<Canvas> {
		let leaf = this.leaves().find(item => pathOf(item) === path)
		if (!leaf) {
			if (!open) throw new Error(`Canvas not open: ${path}. Use open_canvas first.`)
			const file = this.app.vault.getAbstractFileByPath(path)
			if (!(file instanceof TFile) || file.extension !== 'canvas') throw new Error(`Canvas not found: ${path}`)
			leaf = backgroundLeaf(this.app)
			try {
				await leaf.openFile(file, { active: false })
			} catch (error) {
				if (leaf.view.getViewType() === 'empty') leaf.detach()
				throw error
			}
		}
		if (leaf.isDeferred) await leaf.loadIfDeferred()
		const view = leaf.view as CanvasView
		if (!view.canvas || view.file?.path !== path || !this.leaves().includes(leaf)) {
			throw new Error(`Canvas no longer available: ${path}`)
		}
		return view.canvas
	}

	private locate(path: string, open: boolean): Promise<Canvas> {
		const pending = this.opening.get(path)
		if (pending) return pending
		if (!open) return this.load(path, false)
		const result = this.load(path, true).finally(() => this.opening.delete(path))
		this.opening.set(path, result)
		return result
	}

	async resolve(path?: string, open = false, notifyReady = true): Promise<CanvasTarget | null> {
		const canvas = path ? await this.locate(path, open) : this.active()
		if (!canvas) return null
		const owner = !path && this.app?.workspace?.getLeavesOfType('canvas')
			.find(leaf => (leaf.view as CanvasView).canvas === canvas)
		const source = path ?? canvas.view?.file?.path ?? (owner ? pathOf(owner) : undefined)
		const assertLive = () => {
			if (source && !this.leaves().some(leaf => {
				const view = leaf.view as CanvasView
				return view.canvas === canvas && view.file?.path === source
			})) throw new Error(`Canvas closed or changed: ${source}`)
		}
		assertLive()
		if (path && notifyReady) this.onReady?.(canvas, path)
		return { canvas, path: source, scoped: path !== undefined, assertLive }
	}

	// Hold the queue only through tool execution. Generation returns at placeholder creation.
	async run<T>(path: string | undefined, operation: (target: CanvasTarget) => T | Promise<T>, readOnly: boolean, notifyReady = true): Promise<T> {
		const target = await this.resolve(path, false, notifyReady)
		if (!target) throw new Error('No active canvas open in Obsidian')
		// Generation can inspect upstream nodes while holding the write queue.
		if (readOnly) {
			target.assertLive()
			return operation(target)
		}
		const { canvas } = target
		const previous = this.tails.get(canvas) ?? Promise.resolve()
		const result = previous.then(() => {
			target.assertLive()
			return operation(target)
		})
		const tail = result.then(() => {}, () => {})
		this.tails.set(canvas, tail)
		try {
			return await result
		} finally {
			if (this.tails.get(canvas) === tail) this.tails.delete(canvas)
		}
	}

	// Different canvases share the same asset directory and filename namespace.
	upload<T>(operation: () => Promise<T>): Promise<T> {
		const result = this.uploads.then(operation)
		this.uploads = result.then(() => {}, () => {})
		return result
	}
}
