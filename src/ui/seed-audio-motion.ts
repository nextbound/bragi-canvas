import { CANVAS_POINTER_PATH } from '../icons/canvas-pointer'

type Action = 'dubbing' | 'separate'
type Attributes = Record<string, string | number>
interface Box { x: number; y: number; width: number; height: number }

// Geometry is in SVG user units and describes the final framing, which is also
// the reduced-motion frame. The CSS timeline starts the canvas layer shifted so
// the source video begins centred, then pans here while the results appear.
const VIEW = { width: 360, height: 200 }
const SOURCE: Box = { x: 18, y: 71, width: 104, height: 58 }
const OUTPUT_X = 158
const OUTPUT_WIDTH = 96
const TRACK_HEIGHT = 28
const LABEL_X = OUTPUT_X + OUTPUT_WIDTH + 8
let sceneCount = 0

function shape<K extends keyof SVGElementTagNameMap>(
	parent: Element, tag: K, attributes: Attributes = {},
): SVGElementTagNameMap[K] {
	const element = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', tag)
	for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
	parent.appendChild(element)
	return element
}

function group(parent: Element, cls: string): SVGGElement {
	return shape(parent, 'g', { class: cls })
}

function label(parent: Element, x: number, y: number, value: string, cls: string): void {
	shape(parent, 'text', { x, y, class: cls }).textContent = value
}

// A pixel-mosaic frame stands in for real footage, so the guide ships no image
// and never shows a specific video. Each cell samples a smooth colour field of
// warm orange, cream and lilac, which complements the violet backdrop.
type Rgb = [number, number, number]
const MOSAIC = { columns: 12, rows: 7 }
const MOSAIC_SOURCES: { u: number; v: number; color: Rgb }[] = [
	{ u: 0, v: .5, color: [240, 112, 52] },
	{ u: .62, v: .95, color: [243, 120, 60] },
	{ u: .2, v: .08, color: [246, 170, 128] },
	{ u: .5, v: .42, color: [252, 236, 222] },
	{ u: .74, v: .2, color: [247, 226, 214] },
	{ u: 1, v: .05, color: [205, 160, 238] },
	{ u: .98, v: .72, color: [220, 186, 242] },
	{ u: 0, v: 1, color: [214, 160, 228] },
]
let mosaicColors: string[] | undefined

function mosaic(): string[] {
	if (mosaicColors) return mosaicColors
	mosaicColors = []
	for (let row = 0; row < MOSAIC.rows; row++) {
		for (let column = 0; column < MOSAIC.columns; column++) {
			const u = (column + .5) / MOSAIC.columns
			const v = (row + .5) / MOSAIC.rows
			const mix: Rgb = [0, 0, 0]
			let total = 0
			for (const source of MOSAIC_SOURCES) {
				const weight = 1 / ((u - source.u) ** 2 + (v - source.v) ** 2 + .01) ** 1.6
				total += weight
				source.color.forEach((channel, i) => { mix[i] += channel * weight })
			}
			// A slight, fixed per-cell variation keeps the grid from reading as a gradient.
			const grain = 1 + ((row * 7 + column * 13) % 9 - 4) / 300
			mosaicColors.push(`rgb(${mix.map(channel => Math.min(255, Math.round(channel / total * grain))).join(', ')})`)
		}
	}
	return mosaicColors
}

function videoNode(parent: Element, box: Box, clipId: string): void {
	const { x, y, width, height } = box
	const clip = shape(parent, 'clipPath', { id: clipId })
	shape(clip, 'rect', { x, y, width, height, rx: 8 })
	const media = shape(parent, 'g', { 'clip-path': `url(#${clipId})` })
	const cellWidth = width / MOSAIC.columns
	const cellHeight = height / MOSAIC.rows
	mosaic().forEach((fill, i) => {
		const column = i % MOSAIC.columns
		const row = Math.floor(i / MOSAIC.columns)
		// Cells overlap by a fraction of a unit so anti-aliasing leaves no seams.
		shape(media, 'rect', {
			x: x + column * cellWidth, y: y + row * cellHeight,
			width: cellWidth + .4, height: cellHeight + .4, fill,
		})
	})
	const barY = y + height - 8
	shape(parent, 'path', { d: `M${x + 8} ${barY - 3.5}v7l6-3.5z`, class: 'bragi-demo-video-icon' })
	const bar = `M${x + 20} ${barY}H${x + width - 9}`
	shape(parent, 'path', { d: bar, class: 'bragi-demo-video-track' })
	shape(parent, 'path', { d: bar, class: 'bragi-demo-video-progress' })
}

function edge(parent: Element, toY: number): void {
	const fromX = SOURCE.x + SOURCE.width
	const fromY = SOURCE.y + SOURCE.height / 2
	const bend = (fromX + OUTPUT_X) / 2
	shape(parent, 'path', {
		d: `M${fromX} ${fromY}C${bend} ${fromY} ${bend} ${toY} ${OUTPUT_X} ${toY}`,
		pathLength: 1, class: 'bragi-demo-edge',
	})
}

function audioTrack(parent: Element, y: number, name: string, color: string, amplitudes: number[]): void {
	const cy = y + TRACK_HEIGHT / 2
	edge(parent, cy)
	const pill = group(parent, 'bragi-demo-node')
	shape(pill, 'rect', { x: OUTPUT_X, y, width: OUTPUT_WIDTH, height: TRACK_HEIGHT, rx: TRACK_HEIGHT / 2, class: 'bragi-demo-surface' })
	shape(pill, 'circle', { cx: OUTPUT_X + 15, cy, r: 8.5, fill: color })
	shape(pill, 'path', { d: `M${OUTPUT_X + 12.5} ${cy - 3.5}v7l6-3.5z`, fill: 'white' })
	const bars = amplitudes.map((height, i) => `M${OUTPUT_X + 31 + i * 2.7} ${cy - height / 2}v${height}`).join('')
	shape(pill, 'path', { d: bars, stroke: color, class: 'bragi-demo-wave' })
	label(parent, LABEL_X, cy, name, 'bragi-demo-node-label')
}

function toolbar(parent: Element, text: string, iconUrl: string, width: number): void {
	const x = SOURCE.x + SOURCE.width / 2 - width / 2
	const y = SOURCE.y - 38
	const bar = group(parent, 'bragi-demo-toolbar')
	shape(bar, 'rect', { x, y, width, height: 28, rx: 9, class: 'bragi-demo-surface' })
	const button = group(bar, 'bragi-demo-tool')
	shape(button, 'rect', { x: x + 3, y: y + 3, width: width - 6, height: 22, rx: 6, class: 'bragi-demo-tool-hover' })
	shape(button, 'image', { href: iconUrl, x: x + 11, y: y + 6, width: 16, height: 16 })
	label(button, x + 33, y + 14, text, 'bragi-demo-tool-label')
}

function dubDialog(parent: Element): void {
	shape(parent, 'rect', { width: VIEW.width, height: VIEW.height, class: 'bragi-demo-scrim' })
	const dialog = group(parent, 'bragi-demo-dialog')
	shape(dialog, 'rect', { x: 95, y: 40, width: 170, height: 120, rx: 12, class: 'bragi-demo-surface' })
	label(dialog, 109, 60, 'Dub video', 'bragi-demo-dialog-title')
	label(dialog, 109, 81, 'Target language', 'bragi-demo-field-label')
	shape(dialog, 'rect', { x: 109, y: 91, width: 142, height: 24, rx: 6, class: 'bragi-demo-field' })
	shape(dialog, 'rect', { x: 109, y: 91, width: 142, height: 24, rx: 6, class: 'bragi-demo-field-focus' })
	label(dialog, 118, 103, 'English', 'bragi-demo-field-text bragi-demo-english')
	label(dialog, 118, 103, 'French', 'bragi-demo-field-text bragi-demo-french')
	shape(dialog, 'path', { d: 'm237 101.5 3.5 3.5 3.5-3.5', class: 'bragi-demo-chevron' })
	label(dialog, 154, 138, 'Cancel', 'bragi-demo-cancel')
	const submit = group(dialog, 'bragi-demo-cta')
	shape(submit, 'rect', { x: 180, y: 127, width: 71, height: 22, rx: 6, class: 'bragi-demo-cta-fill' })
	shape(submit, 'rect', { x: 180, y: 127, width: 71, height: 22, rx: 6, class: 'bragi-demo-cta-hover' })
	label(submit, 215.5, 138, 'Dub video', 'bragi-demo-cta-text')

	const menu = group(dialog, 'bragi-demo-menu')
	shape(menu, 'rect', { x: 109, y: 118, width: 142, height: 68, rx: 7, class: 'bragi-demo-surface' })
	shape(menu, 'rect', { x: 113, y: 142, width: 134, height: 20, rx: 4, class: 'bragi-demo-menu-hover' })
	label(menu, 118, 132, 'English', 'bragi-demo-menu-text')
	shape(menu, 'path', { d: 'm234 132 2.5 2.5 5-5', class: 'bragi-demo-check' })
	label(menu, 118, 152, 'French', 'bragi-demo-menu-text')
	label(menu, 118, 172, 'German', 'bragi-demo-menu-text')
}

function pointer(parent: Element): void {
	const cursor = group(parent, 'bragi-demo-cursor')
	const x = group(cursor, 'bragi-demo-cursor-x')
	const y = group(x, 'bragi-demo-cursor-y')
	shape(y, 'circle', { r: 11, class: 'bragi-demo-ripple' })
	const press = group(y, 'bragi-demo-pointer')
	shape(press, 'path', { d: CANVAS_POINTER_PATH, transform: 'scale(.5) translate(-8 -8)', class: 'bragi-demo-pointer-shape' })
}

const voice = [3, 4, 9, 5, 3, 8, 13, 7, 4, 2, 5, 12, 9, 4, 2, 4, 10, 8, 5, 2, 4]
const effects = [2, 2, 11, 7, 3, 2, 2, 3, 2, 2, 13, 8, 3, 2, 2, 7, 4, 2, 2, 2, 2]
const music = [4, 7, 10, 7, 4, 7, 11, 7, 4, 8, 12, 8, 5, 8, 11, 7, 4, 7, 10, 7, 4]

export function renderSeedAudioMotion(container: HTMLElement, action: Action, iconUrl: string): void {
	const isDub = action === 'dubbing'
	const id = `bragi-demo-${++sceneCount}`
	const scene = container.ownerDocument.createElement('div')
	scene.className = `bragi-audio-demo bragi-demo-${action}`
	container.appendChild(scene)
	const svg = shape(scene, 'svg', {
		viewBox: `0 0 ${VIEW.width} ${VIEW.height}`, role: 'img',
		'aria-label': isDub
			? 'Select Dubbing above the video, choose French, and get a French video with its own audio track.'
			: 'Select Separate tracks above the video to get Voice, Sound effects and BGM tracks.',
	})
	const sequence = group(svg, 'bragi-demo-sequence')
	const camera = group(sequence, 'bragi-demo-camera')

	if (isDub) {
		const video = group(camera, 'bragi-demo-out bragi-demo-out-1')
		edge(video, 78)
		videoNode(group(video, 'bragi-demo-node'), { x: OUTPUT_X, y: 51, width: OUTPUT_WIDTH, height: 54 }, `${id}-dub`)
		label(video, LABEL_X, 78, 'French video', 'bragi-demo-node-label')
		audioTrack(group(camera, 'bragi-demo-out bragi-demo-out-2'), 123, 'French audio', '#6a59e4', voice)
	} else {
		const tracks = [
			{ name: 'Voice', color: '#6a59e4', bars: voice },
			{ name: 'Sound effects', color: '#e0664a', bars: effects },
			{ name: 'BGM', color: '#1f9a86', bars: music },
		]
		tracks.forEach((track, i) => {
			audioTrack(group(camera, `bragi-demo-out bragi-demo-out-${i + 1}`), 44 + i * 42, track.name, track.color, track.bars)
		})
	}

	const source = group(camera, 'bragi-demo-source')
	shape(source, 'rect', {
		x: SOURCE.x - 3, y: SOURCE.y - 3, width: SOURCE.width + 6, height: SOURCE.height + 6, rx: 10,
		class: 'bragi-demo-selection',
	})
	videoNode(source, SOURCE, `${id}-source`)
	toolbar(source, isDub ? 'Dubbing' : 'Separate tracks', iconUrl, isDub ? 92 : 134)
	if (isDub) dubDialog(sequence)
	pointer(sequence)

	const pause = scene.ownerDocument.createElement('button')
	pause.type = 'button'
	pause.className = 'bragi-demo-pause'
	pause.setAttribute('aria-label', 'Pause animation')
	pause.title = 'Pause animation'
	pause.onclick = () => {
		const paused = scene.classList.toggle('bragi-demo-paused')
		pause.title = paused ? 'Play animation' : 'Pause animation'
		pause.setAttribute('aria-label', pause.title)
	}
	scene.appendChild(pause)
}
