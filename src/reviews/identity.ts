import type { CanvasSession } from '../mcp-canvas'
import { getSessionIdentity, type SessionIdentity } from '../mcp-presence'

export interface ReviewAuthor {
	authorId: string
	name: string
	agentKind?: SessionIdentity['kind']
}

export const owner: ReviewAuthor = { authorId: 'local', name: 'You' }

// Persist only the same public identity that is shown in the participant list.
// Stateless calls share a neutral attribution, never an online participant.
export function agentAuthor(session?: CanvasSession): ReviewAuthor {
	const identity = getSessionIdentity(session)
	return identity
		? { authorId: identity.id, name: identity.name, agentKind: identity.kind }
		: { authorId: 'agent:stateless', name: 'Agent', agentKind: 'other' }
}
