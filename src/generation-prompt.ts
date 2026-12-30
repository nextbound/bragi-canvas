import { HAPPYWAN_ID, happywanUsesModelStudio } from './models/happywan'
import { PIXVERSE_V7_ID } from './models/pixverse'
import type { Mode } from './models/types'

/** Only modes documented to work without instructions may omit the prompt. */
export function allowsEmptyPrompt(modelId: string | undefined, mode: Mode | null, imageCount: number, audioVideoCount: number, pdfCount: number, provider?: string, audioCount = 0): boolean {
	if (pdfCount || provider === 'sandai') return false
	if (provider === 'machgen') return audioVideoCount === 0 && ((mode === 'first-frame' && imageCount === 1) || (mode === 'first-last-frame' && imageCount === 2))
	if (modelId === PIXVERSE_V7_ID && provider === 'apimart') {
		return (mode === 'first-frame' && imageCount === 1 && audioVideoCount === 0)
			|| (mode === 'reference-to-video' && imageCount === 0 && audioCount > 0 && audioCount === audioVideoCount)
	}
	if (modelId === 'seed-audio-1.5' && mode === 'video-dubbing') return imageCount === 0 && audioVideoCount === 1
	const happywanDashScope = modelId === HAPPYWAN_ID && happywanUsesModelStudio(provider)
	const wandVega = provider === 'tokenhub'
	if (modelId === 'magi-2' || happywanDashScope || wandVega) {
		if (mode === 'reference-to-video') return imageCount + audioVideoCount > 0
		if (mode === 'first-last-frame') return imageCount === 2 && audioVideoCount === 0
	}
	return (modelId === 'vidu-q4-preview' || modelId === 'magi-2' || happywanDashScope || wandVega) && mode === 'first-frame' && imageCount === 1 && audioVideoCount === 0
}
