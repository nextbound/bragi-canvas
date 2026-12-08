import type { Magi2References } from './higgsfield'
import { HAPPYWAN_DASHSCOPE_MODES } from '../models/happywan'

export function validateDashScopeHappywanInputs(
	prompt: string, mode: string, { images, videos, audios, pdfs }: Magi2References,
): void {
	if (!HAPPYWAN_DASHSCOPE_MODES.some(supported => supported === mode)) {
		throw new Error('DashScope Happywan mode is not supported.')
	}
	if (pdfs.length) throw new Error('DashScope Happywan does not accept PDF references.')
	const total = images.length + videos.length + audios.length
	if (mode === 'text-to-video' && (total || !prompt.trim())) {
		throw new Error('DashScope Happywan text-to-video needs a prompt without connected media.')
	}
	if (mode === 'first-frame' && (images.length !== 1 || total !== 1)) {
		throw new Error('DashScope Happywan first-frame needs exactly one image and no other media.')
	}
	if (mode === 'first-last-frame' && (images.length !== 2 || total !== 2)) {
		throw new Error('DashScope Happywan first/last-frame needs exactly two images and no other media.')
	}
	if (mode === 'reference-to-video' && !total) {
		throw new Error('DashScope Happywan needs an image, video, or audio reference.')
	}
	if (images.length > 50 || videos.length > 10 || audios.length > 10) {
		throw new Error('DashScope Happywan supports up to 50 images, 10 videos, and 10 audio clips.')
	}
	if (Array.from(prompt).length > 25000) throw new Error('DashScope Happywan prompts must be at most 25000 characters.')
}

export function validateDashScopeHappywanDurations(videos: number[], audios: number[]): void {
	for (const [kind, values] of [['video', videos], ['audio', audios]] as const) {
		if (values.some(seconds => !Number.isFinite(seconds) || seconds < 1.999 || seconds > 45.001)
			|| values.reduce((total, seconds) => total + seconds, 0) > 45.001) {
			throw new Error(`DashScope Happywan ${kind} references must be at least 2 seconds each and at most 45 seconds total.`)
		}
	}
}
