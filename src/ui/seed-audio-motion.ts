import videoPoster from './media/tutorial-video.webp'
import { CANVAS_POINTER_PATH } from '../icons/canvas-pointer'

type Action = 'dubbing' | 'separate'
type Attributes = Record<string, string | number>
const outputX = 208

function shape<K extends keyof SVGElementTagNameMap>(
	parent: Element, tag: K, attributes: Attributes = {},
): SVGElementTagNameMap[K] {
	const element = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', tag)
	for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
	parent.appendChild(element)
	return element
}

function label(parent: Element, x: number, y: number, value: string, cls = ''): void {
	shape(parent, 'text', { x, y, class: cls }).textContent = value
}

function videoCard(parent: Element, x: number, y: number, caption: string): void {
	const card = shape(parent, 'g', { transform: `translate(${x} ${y})` })
	shape(card, 'image', { href: videoPoster, width: 138, height: 78, preserveAspectRatio: 'xMidYMid slice', class: 'bragi-demo-frame' })
	shape(card, 'path', { d: 'M9 60v10l8-5z', fill: 'white' })
	shape(card, 'path', { d: 'M22 66h106', stroke: '#ffffff80', 'stroke-width': 2 })
	shape(card, 'path', { d: 'M22 66h31', stroke: 'white', 'stroke-width': 2 })
	label(card, 0, 96, caption, 'bragi-demo-caption')
}

function connection(parent: Element, endY: number): void {
	shape(parent, 'path', {
		d: `M164 120 C188 120 184 ${endY} ${outputX} ${endY}`,
		fill: 'none', stroke: '#7794ba', 'stroke-width': 1.6,
	})
}

function audioCard(parent: Element, y: number, name: string, color: string, amplitudes: number[]): void {
	const row = shape(parent, 'g', { transform: `translate(${outputX} ${y})` })
	const player = shape(row, 'g', { class: 'bragi-demo-audio-player' })
	shape(player, 'rect', { y: 6, width: 97, height: 28, rx: 14, class: 'bragi-demo-card' })
	shape(player, 'path', { d: 'm11 15 8 5-8 5z', fill: '#354559' })
	const bars = amplitudes.map((height, i) => `M${27 + i * 3} ${20 - height / 2}v${height}`).join(' ')
	shape(player, 'path', { d: bars, stroke: color, 'stroke-width': 1.7, 'stroke-linecap': 'round' })
	label(row, 105, 24, name, 'bragi-demo-audio-name')
}

function languageDialog(parent: Element): void {
	const dialog = shape(parent, 'g', { class: 'bragi-demo-dialog' })
	shape(dialog, 'rect', { x: 208, y: 28, width: 158, height: 137, rx: 10, class: 'bragi-demo-card' })
	label(dialog, 220, 50, 'Dub video', 'bragi-demo-dialog-title')
	label(dialog, 220, 71, 'Target language', 'bragi-demo-small')
	shape(dialog, 'rect', { x: 219, y: 77, width: 136, height: 23, rx: 5, fill: '#edf1f6' })
	label(dialog, 228, 93, 'English', 'bragi-demo-english')
	label(dialog, 228, 93, 'French', 'bragi-demo-french')
	shape(dialog, 'path', { d: 'm341 86 3 3 3-3', fill: 'none', stroke: '#425369', 'stroke-width': 1.6 })
	shape(dialog, 'rect', { x: 278, y: 130, width: 77, height: 24, rx: 6, fill: '#5854bb' })
	label(dialog, 316.5, 146, 'Dub video', 'bragi-demo-submit')
	const menu = shape(dialog, 'g', { class: 'bragi-demo-language-menu' })
	shape(menu, 'rect', { x: 220, y: 101, width: 135, height: 41, rx: 5, class: 'bragi-demo-card' })
	label(menu, 228, 115, 'English')
	shape(menu, 'rect', { x: 222, y: 121, width: 131, height: 18, rx: 3, fill: '#e2e5ff' })
	label(menu, 228, 134, 'French')
}

const voice = [3, 4, 9, 5, 3, 8, 13, 7, 4, 2, 5, 12, 9, 4, 2, 4, 10, 8, 5, 2, 4]
const effects = [2, 2, 11, 7, 3, 2, 2, 3, 2, 2, 13, 8, 3, 2, 2, 7, 4, 2, 2, 2, 2]
const music = [4, 7, 10, 7, 4, 7, 11, 7, 4, 8, 12, 8, 5, 8, 11, 7, 4, 7, 10, 7, 4]

export function renderSeedAudioMotion(container: HTMLElement, action: Action, iconUrl: string): void {
	const isDub = action === 'dubbing'
	const scene = container.ownerDocument.createElement('div')
	scene.className = `bragi-audio-demo bragi-demo-${action}`
	container.appendChild(scene)
	const svg = shape(scene, 'svg', {
		viewBox: '0 0 400 208', role: 'img',
		'aria-label': isDub
			? 'Select Dubbing above the video, choose French, and create a French video and audio track.'
			: 'Select Separate tracks above the video to create Voice, Sound effects and BGM tracks.',
	})
	const sequence = shape(svg, 'g', { class: 'bragi-demo-sequence' })
	if (isDub) {
		const result = shape(sequence, 'g', { class: 'bragi-demo-dub-result' })
		connection(result, 66)
		connection(result, 153)
		videoCard(result, outputX, 27, 'French dub')
		audioCard(result, 133, 'French audio', '#525cae', voice)
	} else {
		const tracks = [
			{ name: 'Voice', color: '#4b67ae', bars: voice },
			{ name: 'Sound effects', color: '#a95536', bars: effects },
			{ name: 'BGM', color: '#2f806c', bars: music },
		]
		tracks.forEach((track, i) => {
			const row = shape(sequence, 'g', { class: `bragi-demo-track bragi-demo-track-${i + 1}` })
			const y = 28 + i * 54
			connection(row, y + 20)
			audioCard(row, y, track.name, track.color, track.bars)
		})
	}

	const source = shape(sequence, 'g', { class: 'bragi-demo-source' })
	videoCard(source, 131, 81, 'Original video')
	const toolbar = shape(source, 'g', { class: 'bragi-demo-toolbar' })
	const toolbarWidth = isDub ? 98 : 142
	const toolbarLeft = 200 - toolbarWidth / 2
	shape(toolbar, 'rect', { x: toolbarLeft, y: 43, width: toolbarWidth, height: 28, rx: 7, class: 'bragi-demo-card' })
	shape(toolbar, 'image', { x: toolbarLeft + 11, y: 49, width: 16, height: 16, href: iconUrl })
	label(toolbar, toolbarLeft + 34, 61, isDub ? 'Dubbing' : 'Separate tracks')
	if (isDub) languageDialog(sequence)

	const cursor = shape(sequence, 'g', { class: 'bragi-demo-cursor' })
	shape(cursor, 'circle', { r: 10, fill: 'none', stroke: '#625cc0', 'stroke-width': 2, class: 'bragi-demo-click' })
	shape(cursor, 'path', {
		d: CANVAS_POINTER_PATH, transform: 'scale(.53) translate(-8 -8)',
		fill: '#342f2b', stroke: 'white', 'stroke-width': 2.4, 'stroke-linejoin': 'round',
	})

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
