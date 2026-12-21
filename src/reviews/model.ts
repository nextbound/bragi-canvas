import { z } from 'zod/v3'
import { getMediaKind } from '../canvas-media-kind'
import type { Canvas, CanvasNode } from '../types/canvas-internal'
import { owner, type ReviewAuthor } from './identity'

export const identifier = z.string().trim().min(1).max(256)
export const body = z.string().trim().min(1).max(12000)
export const captionText = z.string().trim().max(512).regex(/^[^\r\n]*$/, 'Use one line for a caption.')
export const anchor = z.union([
	z.object({ nodeId: identifier, u: z.number().min(0).max(1), v: z.number().min(0).max(1) }).strict(),
	z.object({ x: z.number().finite(), y: z.number().finite() }).strict(),
])
export const candidate = z.object({ nodeId: identifier, label: captionText.optional() })
export const options = z.array(candidate).min(2).max(4)
export const revision = z.number().int().nonnegative()

const message = z.object({
	authorId: identifier, name: identifier, createdAt: z.number(), text: body,
	agentKind: z.enum(['claude', 'codex', 'grok', 'chatgpt', 'other']).optional(),
	choice: z.object({ optionId: identifier, nodeId: identifier, labelSnapshot: body }).optional(),
})
const stamp = { revision, sequence: revision, updatedAt: z.number() }
const thread = z.object({
	...stamp, threadId: identifier, anchor, messages: z.array(message).min(1),
	options: z.array(z.object({ id: identifier, nodeId: identifier, labelSnapshot: body })),
	selectedOptionId: identifier.nullable(),
})
const caption = z.object({ ...stamp, nodeId: identifier, text: captionText, authorId: identifier })
const deleted = z.object({ ...stamp, threadId: identifier })
const notes = z.object({ markdown: z.string(), notesVersion: z.string().uuid() })
export type CanvasNotes = { markdown: string; notesVersion: string | null }

const board = z.object({
	notes: notes.optional(),
	path: z.string(), epoch: identifier, sequence: revision,
	threads: z.array(thread), captions: z.array(caption), deleted: z.array(deleted),
	receipts: z.array(z.object({ key: identifier, digest: identifier, id: identifier })),
})
export const reviewData = z.object({ version: z.literal(1), boards: z.array(board) })
export type ReviewData = z.infer<typeof reviewData>
export type Board = z.infer<typeof board>
export type Thread = z.infer<typeof thread>
export type Anchor = z.infer<typeof anchor>
export type Option = Thread['options'][number]
export type Caption = z.infer<typeof caption>

export function missingAnchor(canvas: Canvas, point: Anchor): boolean {
	return 'nodeId' in point && !canvas.nodes.has(point.nodeId)
}

export type AgentWrite =
	| { kind: 'create'; anchor: Anchor; text: string; options?: z.infer<typeof options> }
	| { kind: 'reply'; threadId: string; expectedRevision: number; text: string }
	| { kind: 'caption'; nodeId: string; expectedRevision: number; text: string }

export type ReviewWrite = AgentWrite
	| { kind: 'choose'; threadId: string; expectedRevision: number; optionId: string }
	| { kind: 'delete'; threadId: string; expectedRevision: number }

export function newBoard(path: string): Board {
	return { path, epoch: crypto.randomUUID(), sequence: 0, threads: [], captions: [], deleted: [], receipts: [] }
}

export function mediaKind(node?: CanvasNode) {
	const data = node?.getData()
	return data?.type === 'file' ? getMediaKind(data.file) : null
}

export function optionLabel(board: Board, option: Option) {
	return board.captions.find(c => c.nodeId === option.nodeId)?.text || option.labelSnapshot
}

export function participants(threads: Thread[]) {
	const distinct = new Map<string, ReviewAuthor>()
	for (const t of threads) for (const { authorId, name, agentKind } of t.messages) {
		distinct.set(authorId, { authorId, name, agentKind })
	}
	if (distinct.size === 1 && distinct.has(owner.authorId)) return []
	return [...distinct.values()]
}

function checkRevision(actual: number, expected: number) {
	if (actual !== expected) throw new Error(`Revision conflict (current: ${actual}). Read the latest record and retry with a new key.`)
}

function requireNode(canvas: Canvas, id: string) {
	if (!canvas.nodes.has(id)) throw new Error(`Node unavailable: ${id}`)
}

// The store supplies a shallow draft. Replace only the touched collection and
// record: published snapshots must stay unchanged even if persistence fails.
export function applyWrite(b: Board, canvas: Canvas, action: ReviewWrite, author: ReviewAuthor): string {
	const now = Date.now()
	const next = { sequence: ++b.sequence, updatedAt: now }
	const post = (text: string) => ({ ...author, createdAt: now, text: body.parse(text) })
	if (action.kind === 'caption') {
		const { nodeId } = action
		if (!mediaKind(canvas.nodes.get(nodeId))) throw new Error('Caption requires an image, video or audio node.')
		const index = b.captions.findIndex(c => c.nodeId === nodeId)
		checkRevision(b.captions[index]?.revision ?? 0, action.expectedRevision)
		const value = { ...next, nodeId, authorId: author.authorId, text: captionText.parse(action.text), revision: action.expectedRevision + 1 }
		b.captions = b.captions.slice()
		b.captions[index < 0 ? b.captions.length : index] = value
		return nodeId
	}
	if (action.kind === 'create') {
		const target = anchor.parse(action.anchor)
		if ('nodeId' in target) requireNode(canvas, target.nodeId)
		const candidates = action.options ? options.parse(action.options) : []
		if (new Set(candidates.map(c => c.nodeId)).size !== candidates.length) throw new Error('Use distinct candidate nodes.')
		const threadId = crypto.randomUUID()
		b.threads = [...b.threads, {
			...next, threadId, revision: 1, anchor: target, messages: [post(action.text)], selectedOptionId: null,
			options: candidates.map(({ nodeId, label }) => {
				requireNode(canvas, nodeId)
				const labelSnapshot = b.captions.find(c => c.nodeId === nodeId)?.text || label
				if (!labelSnapshot) throw new Error(`Supply a label or set a caption for ${nodeId}.`)
				return { id: crypto.randomUUID(), nodeId, labelSnapshot }
			}),
		}]
		return threadId
	}
	const index = b.threads.findIndex(t => t.threadId === action.threadId)
	const previous = b.threads[index]
	if (!previous) throw new Error('Thread unavailable. Read the latest changes.')
	checkRevision(previous.revision, action.expectedRevision)
	const t = { ...previous, ...next, revision: previous.revision + 1 }
	b.threads = b.threads.slice()
	if (action.kind === 'delete') {
		b.threads.splice(index, 1)
		b.deleted = [...b.deleted, { ...next, revision: t.revision, threadId: t.threadId }]
		return t.threadId
	}
	b.threads[index] = t
	if (action.kind === 'reply') {
		t.messages = [...t.messages, post(action.text)]
	} else {
		if ('nodeId' in t.anchor) requireNode(canvas, t.anchor.nodeId)
		const option = t.options.find(o => o.id === action.optionId)
		if (!option) throw new Error('Option unavailable.')
		requireNode(canvas, option.nodeId)
		const labelSnapshot = optionLabel(b, option)
		t.selectedOptionId = option.id
		t.messages = [...t.messages, {
			...post(labelSnapshot),
			choice: { optionId: option.id, nodeId: option.nodeId, labelSnapshot },
		}]
	}
	return t.threadId
}

export function readThread(b: Board, canvas: Canvas, id: string) {
	const t = b.threads.find(t => t.threadId === id)
	if (!t) {
		const tombstone = b.deleted.find(d => d.threadId === id)
		if (!tombstone) throw new Error('Thread not found.')
		return { kind: 'deleted' as const, ...tombstone }
	}
	return {
		kind: 'thread' as const, ...t, authorId: t.messages[0].authorId, createdAt: t.messages[0].createdAt,
		status: !t.options.length ? 'comment' : t.selectedOptionId ? 'reviewed' : 'pending',
		anchor: { ...t.anchor, missing: missingAnchor(canvas, t.anchor) },
		options: t.options.map(o => ({ ...o, label: optionLabel(b, o), missing: !canvas.nodes.has(o.nodeId) })),
	}
}

export function readCaption(b: Board, canvas: Canvas, nodeId: string) {
	const value = b.captions.find(c => c.nodeId === nodeId)
	const missing = !mediaKind(canvas.nodes.get(nodeId))
	if (!value && missing) throw new Error('Media node not found.')
	return { kind: 'caption' as const, nodeId, missing, text: '', revision: 0, sequence: 0, ...value }
}

// Compact by entity, not by message: replies and earlier decisions are part of the
// thread. Sorting by last mutation makes pagination safe even as records move.
export function changes(b: Board, canvas: Canvas, cursor: string | undefined, limit: number) {
	const parts = cursor?.split(':')
	const since = parts ? Number(parts[1]) : 0
	const reset = !!parts && (parts.length !== 2 || parts[0] !== b.epoch || !/^\d+$/.test(parts[1]) ||
		!Number.isSafeInteger(since) || since > b.sequence)
	const records = [...b.threads, ...b.deleted, ...b.captions]
		.filter(r => r.sequence > (reset ? 0 : since)).sort((a, b) => a.sequence - b.sequence)
	const page = records.slice(0, limit)
	return {
		reset, hasMore: records.length > limit,
		nextCursor: b.sequence ? `${b.epoch}:${page[page.length - 1]?.sequence ?? b.sequence}` : null,
		changes: page.map(r => 'threadId' in r ? readThread(b, canvas, r.threadId) : readCaption(b, canvas, r.nodeId)),
	}
}
