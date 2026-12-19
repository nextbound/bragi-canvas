import type { CanvasTarget } from '../mcp-canvas'
import { owner, type ReviewAuthor } from './identity'
import {
	applyWrite, identifier, newBoard, readCaption, readThread, reviewData,
	type AgentWrite, type Board, type ReviewData, type ReviewWrite,
} from './model'

async function fingerprint(action: AgentWrite) {
	const bytes = new TextEncoder().encode(JSON.stringify(action))
	const digest = await crypto.subtle.digest('SHA-256', bytes)
	return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** One serialized writer for the shared plugin data file, including vault moves.
 * Publish only after persistence succeeds. Failed writes never reach readers. */
export class ReviewStore {
	private data: ReviewData = { version: 1, boards: [] }
	private tail = Promise.resolve()
	private listeners = new Set<(path: string) => void>()
	private blocked = false

	constructor(private persist: (next: ReviewData) => Promise<void>) {}

	restore(raw: unknown) {
		if (raw === undefined) return
		const parsed = reviewData.safeParse(raw)
		if (parsed.success) this.data = parsed.data
		else this.blocked = true
	}

	subscribe(listener: (path: string) => void) {
		this.listeners.add(listener)
		return () => this.listeners.delete(listener)
	}

	board(path: string): Board {
		if (this.blocked) throw new Error('Reviews unavailable. Check plugin data before continuing.')
		return this.data.boards.find(b => b.path === path) ?? newBoard(path)
	}

	private enqueue<T>(run: () => Promise<T>) {
		const result = this.tail.then(run)
		this.tail = result.then(() => {}, () => {})
		return result
	}

	async read<T>(target: CanvasTarget, read: (b: Board) => T) {
		await this.tail
		target.assertLive()
		if (!target.path) throw new Error('No review target.')
		return read(this.board(target.path))
	}

	local(target: CanvasTarget, action: ReviewWrite) {
		return this.write(target, action, owner)
	}

	agent(target: CanvasTarget, action: AgentWrite, author: ReviewAuthor, key: string) {
		return this.write(target, action, author, identifier.parse(key))
	}

	private write(target: CanvasTarget, action: ReviewWrite, author: ReviewAuthor, key?: string) {
		return this.enqueue(async () => {
			const { path, canvas } = target
			if (!path) throw new Error('No review target.')
			const digest = key && action.kind !== 'choose' && action.kind !== 'delete' ? await fingerprint(action) : ''
			target.assertLive()
			const base = this.board(path)
			const receipt = key && base.receipts.find(r => r.key === key)
			const result = (b: Board, id: string) => action.kind === 'caption' ? readCaption(b, canvas, id) : readThread(b, canvas, id)
			if (receipt) {
				if (receipt.digest !== digest) throw new Error('Idempotency key already used for a different request.')
				return result(base, receipt.id)
			}
			const b = { ...base }
			const id = applyWrite(b, canvas, action, author)
			if (key) b.receipts = [...base.receipts, { key, digest, id }]
			const data = { ...this.data, boards: [...this.data.boards.filter(old => old.path !== path), b] }
			await this.persist(data)
			this.data = data
			for (const notify of this.listeners) notify(path)
			return result(b, id)
		})
	}

	// Obsidian emits a single rename for a moved folder. Never attach an
	// unrelated old board to its replacement or merge by basename.
	move(from: string, to?: string) {
		return this.enqueue(async () => {
			if (this.blocked) return
			const affected = (b: Board) => b.path === from || b.path.startsWith(`${from}/`)
			const moving = this.data.boards.filter(affected)
			if (!moving.length) return
			const boards = this.data.boards.filter(b => !affected(b))
			try {
				if (to) for (const b of moving) {
					const path = to + b.path.slice(from.length)
					if (boards.some(other => other.path === path)) throw new Error('Review destination already exists.')
					boards.push({ ...b, path })
				}
				const data = { ...this.data, boards }
				await this.persist(data)
				this.data = data
			} catch (error) {
				this.blocked = true
				throw error
			}
			for (const b of moving) for (const notify of this.listeners) {
				notify(b.path)
				if (to) notify(to + b.path.slice(from.length))
			}
		})
	}
}
