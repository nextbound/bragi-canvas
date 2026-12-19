import type { CanvasSession } from '../mcp-canvas'

export interface ReviewAuthor {
	authorId: string
	name: string
}

export const owner: ReviewAuthor = { authorId: 'local', name: 'You' }

// Replace this adapter with the shared public participant identity when available.
// Neither transport credentials nor display names are identities or capabilities.
const agents = new WeakMap<CanvasSession, ReviewAuthor>()

export function agentAuthor(session?: CanvasSession): ReviewAuthor {
	if (!session) return { authorId: 'agent:stateless', name: 'Agent' }
	let author = agents.get(session)
	if (!author) {
		author = { authorId: `agent:${crypto.randomUUID()}`, name: 'Agent' }
		agents.set(session, author)
	}
	return author
}
