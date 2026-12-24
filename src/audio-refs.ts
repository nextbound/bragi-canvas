import type { Canvas, CanvasNode } from './types/canvas-internal'
import { getUpstreamInputs } from './edge-parser'

export function getOrderedAudios(canvas: Canvas, node: CanvasNode): string[] {
	return getUpstreamInputs(canvas, node).audios
}
