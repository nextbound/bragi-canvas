import type { ModelConfig, Mode, ParamOption } from './types'

export const WAND_VEGA_10_LITE = 'wand-vega-video-1.0-lite'
export const WAND_VEGA_10_PRO = 'wand-vega-video-1.0-pro'
export const WAND_VEGA_10_MAX = 'wand-vega-video-1.0-max'

const STANDARD_MODES: Mode[] = ['text-to-video', 'first-frame', 'first-last-frame', 'reference-to-video']
const RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16', 'adaptive']
const AUTO: ParamOption = { value: '-1', label: 'Auto' }

function wandVegaModel(id: string, name: string, min: number, max: number, wideRatio = true): ModelConfig {
	const lite10 = id === WAND_VEGA_10_LITE
	const defaultResolution = lite10 ? '768P' : '720P'
	const durations = Array.from({ length: max - min + 1 }, (_, index) => {
		const seconds = min + index
		return { value: String(seconds), label: `${seconds} s` }
	})
	return {
		id,
		name,
		type: 'video',
		supportedProviders: { tokenhub: { apiModelId: id } },
		modes: id === WAND_VEGA_10_MAX ? ['text-to-video', 'reference-to-video'] : STANDARD_MODES,
		params: [
			{
				id: 'resolution', label: 'Resolution', type: 'select', default: defaultResolution,
				options: ['480P', defaultResolution, '1080P', '2K', '4K'].map(value => ({ value, label: value })),
			},
			{
				id: 'ratio', label: 'Aspect ratio', type: 'select', default: 'adaptive',
				options: RATIOS.filter(value => wideRatio || value !== '21:9').map(value => ({
					value, label: value === 'adaptive' ? 'Adaptive' : value,
				})),
			},
			{
				id: 'duration', label: 'Duration', type: 'select', default: '5',
				options: lite10 ? durations : [AUTO, ...durations],
			},
		],
	}
}

export const wandVegaModels = [
	wandVegaModel(WAND_VEGA_10_LITE, 'Wand Vega 1.0 Lite', 4, 15),
	wandVegaModel(WAND_VEGA_10_PRO, 'Wand Vega 1.0 Pro', 4, 15),
	wandVegaModel('wand-vega-video-1.5-lite', 'Wand Vega 1.5 Lite', 2, 30, false),
	wandVegaModel('wand-vega-video-1.5-pro', 'Wand Vega 1.5 Pro', 4, 30),
	wandVegaModel(WAND_VEGA_10_MAX, 'Wand Vega 1.0 Max', 4, 15),
]

export function getWandVegaModel(id: unknown): ModelConfig | undefined {
	return wandVegaModels.find(model => model.id === id)
}

export function wandVegaMediaIssue(
	modelId: string,
	mode: Mode | null,
	{ images, videos, audios, unsupported = 0 }: { images: number; videos: number; audios: number; unsupported?: number },
): string | undefined {
	if (unsupported) return 'Wand Vega accepts only connected images, videos, and audio files.'
	if (modelId === WAND_VEGA_10_MAX && (images || videos)) {
		return 'Wand Vega 1.0 Max accepts audio references only. Remove connected images and videos.'
	}
	const total = images + videos + audios
	if (mode === 'text-to-video' && total) return 'Wand Vega text-to-video requires a prompt and no attached media.'
	if (mode === 'first-frame' && (images !== 1 || total !== 1)) {
		return 'Wand Vega first frame requires exactly one image and no video or audio.'
	}
	if (mode === 'first-last-frame' && (images !== 2 || total !== 2)) {
		return 'Wand Vega first and last frames require exactly two ordered images and no video or audio.'
	}
	if (mode === 'reference-to-video') {
		if (!total) return 'Connect at least one Wand Vega reference file.'
		if (images > 9 || videos > 3 || audios > 3 || total > 12) {
			return 'Wand Vega accepts up to 9 reference images, 3 videos, 3 audio files, and 12 files total.'
		}
		if (modelId === WAND_VEGA_10_PRO && !images && !videos) {
			return 'Wand Vega 1.0 Pro needs at least one image or video with audio references.'
		}
	}
	return undefined
}
