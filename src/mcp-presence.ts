import { randomUUID } from 'crypto'
import type { CanvasSession, CanvasTarget } from './mcp-canvas'

const clients = {
	codex: 'Codex', claude: 'Claude Code', grok: 'Grok Build', chatgpt: 'ChatGPT', other: 'Agent',
} as const

export type SessionIdentity = Readonly<{ id: string; name: string; kind: keyof typeof clients }>
export type AgentFocus = { nodeId: string } | { edgeId: string }
export type Participant = SessionIdentity & {
	sequence: number
	focus?: AgentFocus
}

const identities = new WeakMap<CanvasSession, SessionIdentity>()

/** Display attribution only. Neither the protocol key nor client-supplied free text is public. */
export function getSessionIdentity(session?: CanvasSession): SessionIdentity | undefined {
	return session && identities.get(session)
}

function identify(hint: unknown): SessionIdentity {
	const name = typeof hint === 'string' ? hint.toLowerCase().slice(0, 100) : ''
	const kind = /codex/.test(name) ? 'codex' : /claude[-_ ]?code/.test(name) ? 'claude'
		: /grok[-_ ]?build/.test(name) ? 'grok' : /chatgpt/.test(name) ? 'chatgpt' : 'other'
	return Object.freeze({ id: randomUUID(), name: clients[kind], kind })
}

const IDLE_MS = 60_000
const OFFLINE_MS = 5 * 60_000

interface Activity {
	person: Participant
	target: CanvasTarget
	seen: number
	pointed: number
}

/** One in-memory stream per plugin. Presence expiration never changes BC-40 routing. */
export class McpPresence {
	private readonly records = new Map<CanvasSession, Map<string, Activity>>()
	private readonly listeners = new Set<(path: string) => void>()
	private sequence = 0

	constructor(private readonly exists: (path: string) => boolean = () => true) {}

	private live(target: CanvasTarget): boolean {
		try {
			target.assertLive()
			return !!target.path && this.exists(target.path)
		} catch { return false }
	}

	initialize(session: CanvasSession, clientName: unknown): void {
		identities.set(session, identify(clientName))
		this.records.set(session, new Map())
	}

	subscribe(listener: (path: string) => void): () => void {
		this.listeners.add(listener)
		return () => this.listeners.delete(listener)
	}

	private notify(path: string): void {
		for (const listener of this.listeners) {
			// A detached view must never turn a successful write into a retry.
			try { listener(path) } catch (error) { console.error('Canvas presence view failed', error) }
		}
	}

	list(path: string): Participant[] {
		const people: Participant[] = []
		for (const activities of this.records.values()) {
			const record = activities.get(path)
			if (record) people.push(record.person)
		}
		return people
	}

	// Reserve before awaiting the router. Older completions, even across an unbind
	// or DELETE, must not put a cursor back on the board.
	begin(session?: CanvasSession) {
		const boards = session && this.records.get(session)
		const identity = getSessionIdentity(session)
		if (!session || !boards || !identity) return
		const sequence = ++this.sequence
		return (target: CanvasTarget, focus?: AgentFocus) => {
			const { path } = target
			if (!path || this.records.get(session) !== boards || !this.live(target)) return
			const previous = boards.get(path)
			if (previous && previous.person.sequence >= sequence) return
			const now = Date.now()
			const same = previous?.target.canvas === target.canvas ? previous : undefined
			boards.set(path, {
				target, seen: now, pointed: focus ? now : same?.pointed ?? 0,
				person: { ...identity, sequence, focus: focus ?? same?.person.focus },
			})
			this.notify(path)
		}
	}

	bind(session: CanvasSession, target: CanvasTarget | null): void {
		const old = this.records.get(session)
		if (!old) return
		this.records.set(session, new Map())
		if (target) this.begin(session)?.(target)
		for (const path of old.keys()) if (path !== target?.path) this.notify(path)
	}

	close(session: CanvasSession): void {
		const boards = this.records.get(session)
		this.records.delete(session)
		identities.delete(session)
		if (boards) for (const path of boards.keys()) this.notify(path)
	}

	sweep(now = Date.now()): void {
		for (const boards of this.records.values()) {
			for (const [path, record] of boards) {
				if (now - record.seen >= OFFLINE_MS || !this.live(record.target)) boards.delete(path)
				else if (record.person.focus && now - record.pointed >= IDLE_MS) {
					record.person = { ...record.person, focus: undefined }
				} else continue
				this.notify(path)
			}
		}
	}
}
