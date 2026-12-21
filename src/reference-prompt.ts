import type { GenerationType } from './models/types'
import type { UpstreamInputs } from './edge-parser'

const kinds = { img: 'Image', vid: 'Video', aud: 'Audio' } as const
type Alias = keyof typeof kinds

/** Expand explicit Bragi labels only in the submitted copy. Never infer ordinals from prose. */
export function resolveReferencePrompt(
	text: string,
	inputs: Pick<UpstreamInputs, 'images' | 'videos' | 'audios'>,
	model: { id: string; type: GenerationType },
	provider: string,
): string {
	// Voice scripts are literal. Seed Audio accepts numbered voice markers.
	if (model.type === 'audio' && model.id !== 'seed-audio-1.5') return text
	const files = { img: inputs.images, vid: inputs.videos, aud: inputs.audios }
	return text.replace(/(^|[^A-Za-z0-9_@\\])@(img|vid|aud)([0-9]+)(?![A-Za-z0-9_]|\.[A-Za-z]{2,}\b)/gi,
		(_match, before: string, token: string, digits: string) => {
			const alias = token.toLowerCase() as Alias
			const kind = kinds[alias]
			const index = Number(digits)
			if (digits.startsWith('0') || index > files[alias].length) {
				throw new Error('@' + token + digits + ' has no matching ' + kind.toLowerCase() + ' input. Check the labels on the prompt node.')
			}
			if (model.id === 'fast-h3-omni' && provider === 'svnewapi') {
				return before + '<' + (kind === 'Image' ? 'Picture' : kind) + ' ' + digits + '>'
			}
			if (model.id === 'seed-audio-1.5' && alias === 'aud') return before + '@audio' + digits
			if (model.id === 'kling-4.0' || model.id === 'minimax-h3' || model.id === 'pixverse-v7' || model.id === 'magi-2'
				|| (model.id === 'muse-video-2-ext' && provider === 'beatapi')) {
				return before + '@' + kind + digits
			}
			return before + kind + ' ' + digits
		})
}
