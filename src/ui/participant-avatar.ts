import { setIcon } from 'obsidian'
import type { SessionIdentity } from '../mcp-presence'
import local from '../icons/canvas-you.svg'
import claude from '../icons/agent-claude.svg'
import codex from '../icons/agent-codex.svg'
import grok from '../icons/agent-grok.svg'
import chatgpt from '../icons/agent-chatgpt.svg'

type Kind = SessionIdentity['kind'] | 'local'
const marks: Record<Kind, string | undefined> = { local, claude, codex, grok, chatgpt, other: undefined }

/** Use bundled artwork only, including when rendering historical comments. */
export function avatar(parent: HTMLElement, kind: Kind): HTMLSpanElement {
	const face = parent.ownerDocument.createElement('span')
	face.className = 'bragi-avatar'
	face.dataset.agent = kind
	const src = marks[kind]
	if (src) {
		const img = face.ownerDocument.createElement('img')
		img.alt = ''
		img.src = src
		face.appendChild(img)
	} else {
		setIcon(face, 'bot')
	}
	parent.appendChild(face)
	return face
}
