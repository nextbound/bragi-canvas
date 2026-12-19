import type { Canvas } from '../types/canvas-internal'
import type { Option } from './model'

export const editing = 'input, textarea, select, [contenteditable]:not([contenteditable=false]), .cm-editor, [role=textbox], .is-editing'
const controls = [
	editing, 'button', 'a', '[role=button]', '[role=slider]', 'audio', 'summary',
	'.canvas-node-resizer', '.canvas-node-connection-point', '.canvas-edges', '.canvas-node-label',
	'.canvas-card-menu', '.canvas-controls', '.bragi-canvas-menu', '.bragi-review-layer', '.bragi-chrome',
	'[data-bragi-control]', '[class*="resize"]', '[class*="handle"]', '[class*="player"]',
	'[class*="waveform"]', '[class*="playback"]', '[class*="scrub"]', '[class*="controls"]',
].join(',')

export function isControl(target: Element, y: number): boolean {
	if (target.closest(controls)) return true
	// Native video controls are shadow DOM; the event target is the video.
	const video = target.closest('video')
	return !!video && video.controls && y >= video.getBoundingClientRect().bottom - 56
}

export function clamp(value: number, low: number, high: number) {
	return Math.max(low, Math.min(value, high))
}

// Derive presentation only; never derive choice identity from row, order or text.
export function optionGrid(canvas: Canvas, options: Option[]) {
	const located = options.map(option => ({ option, node: canvas.nodes.get(option.nodeId) }))
	if (located.some(o => !o.node)) return { columns: 2, ordered: options }
	const centers = located.map(({ option, node }) => ({
		option, x: node!.x + node!.width / 2, y: node!.y + node!.height / 2,
	}))
	const span = (axis: 'x' | 'y') => {
		const values = centers.map(c => c[axis])
		return Math.max(...values) - Math.min(...values)
	}
	const columns = options.length === 2 && span('y') > span('x') ? 1 : 2
	centers.sort((a, b) => a.y - b.y)
	const ordered: Option[] = []
	for (let i = 0; i < centers.length; i += columns) {
		ordered.push(...centers.slice(i, i + columns).sort((a, b) => a.x - b.x).map(c => c.option))
	}
	return { columns, ordered }
}

export interface Rect { x: number; y: number; width: number; height: number }
export interface Point { x: number; y: number }
type Camera = Point & { scale: number }

/** Background pins use world coordinates, not screen offsets or placeholder nodes. */
export function canvasPoint(screen: Point, view: Pick<Rect, 'width' | 'height'>, camera: Camera): Point {
	return {
		x: camera.x + (screen.x - view.width / 2) / camera.scale,
		y: camera.y + (screen.y - view.height / 2) / camera.scale,
	}
}

export function screenPoint(world: Point, view: Pick<Rect, 'width' | 'height'>, camera: Camera): Point {
	return {
		x: view.width / 2 + (world.x - camera.x) * camera.scale,
		y: view.height / 2 + (world.y - camera.y) * camera.scale,
	}
}

// Same 16 px inset, 46 px rows and 8 px vertical gaps as the canvas chrome.
export function topClearance(width: number, following = false) {
	return 16 + (46 + 8) * (1 + Number(width < 460) + Number(width < 670 && following))
}

// Prefer beside the marker. Near an edge, minimize coverage of actual candidates,
// including a single large frame. Reserve room for canvas chrome at both ends.
export function threadPosition(view: Rect, panel: Rect, anchor: Point, avoid: Rect[], clearance = topClearance(view.width)) {
	const { width, height } = panel
	const fits = view.height >= height + clearance + 78
	const top = fits ? clearance : 6
	const bottom = view.height - height - (fits ? 78 : 6)
	const positions = [
		{ x: anchor.x + 30, y: anchor.y - 18 }, { x: anchor.x - width - 30, y: anchor.y - 18 },
		{ x: anchor.x - width / 2, y: anchor.y + 30 }, { x: anchor.x - width / 2, y: anchor.y - height - 30 },
		{ x: view.width - width - 12, y: top }, { x: 12, y: top },
	].map((p, index) => {
		const x = clamp(p.x, 6, view.width - width - 6)
		const y = clamp(p.y, top, bottom)
		let score = Math.abs(x - p.x) + Math.abs(y - p.y)
		// Parking a conversation in a viewport corner is a last resort, not
		// preferable to shifting a nearby bubble a few pixels vertically.
		if (index >= 4) score += view.width + view.height
		if (anchor.x > x - 20 && anchor.x < x + width + 20 &&
			anchor.y > y - 20 && anchor.y < y + height + 20) score += width * height * 2
		for (const r of avoid) {
			score += Math.max(0, Math.min(x + width, r.x + r.width) - Math.max(x, r.x)) *
				Math.max(0, Math.min(y + height, r.y + r.height) - Math.max(y, r.y))
		}
		return { x, y, score }
	})
	return positions.sort((a, b) => a.score - b.score)[0]
}
