// Generates the Seed Audio guide animation CSS (Dubbing, Separate tracks) and
// splices it into src/styles.css, replacing everything from MARK to the end of
// the file. Timelines are written in seconds and converted to keyframe
// percentages, with one easing per segment. Edit the timelines here, never the
// generated keyframes. See docs/feature-intro-motion.md for the rules.
//
// Usage: npm run generate:seed-audio-motion [-- path/to/styles.css]
// Then run npm run build (it copies src/styles.css to styles.css) and review
// the guides at desktop width and at 320px.
import fs from 'node:fs'
import path from 'node:path'

const file = path.resolve(process.argv[2] ?? 'src/styles.css')
const MARK = '/* The guide header accepts feature-specific artwork.'

const E = {
	out: 'cubic-bezier(.16, 1, .3, 1)',
	soft: 'cubic-bezier(.33, 1, .68, 1)',
	exit: 'cubic-bezier(.4, 0, .7, .2)',
	cam: 'cubic-bezier(.65, 0, .35, 1)',
	mx: 'cubic-bezier(.45, 0, .25, 1)',
	my: 'cubic-bezier(.6, 0, .3, 1)',
	press: 'cubic-bezier(.3, 0, .2, 1)',
	back: 'cubic-bezier(.34, 1.45, .64, 1)',
	linear: 'linear',
}

const pct = (t, T) => {
	const value = Math.round((t / T) * 10000) / 100
	return `${value}%`
}

// frames: [seconds, declarations, easing to the next frame]
function keyframes(name, T, frames) {
	const sorted = [...frames].sort((a, b) => a[0] - b[0])
	if (sorted[0][0] !== 0) sorted.unshift([0, sorted[0][1], sorted[0][2]])
	const last = sorted[sorted.length - 1]
	if (last[0] !== T) sorted.push([T, last[1]])
	const rows = []
	for (let i = 0; i < sorted.length; i++) {
		const [t, decl, ease] = sorted[i]
		const body = ease && i < sorted.length - 1 ? `${decl}; animation-timing-function: ${ease}` : decl
		const prev = rows[rows.length - 1]
		if (prev && prev.body === body) prev.stops.push(pct(t, T))
		else rows.push({ stops: [pct(t, T)], body })
	}
	return `@keyframes ${name} {\n${rows.map(r => `\t${r.stops.join(', ')} { ${r.body}; }`).join('\n')}\n}`
}

const op = v => `opacity: ${v}`
const tf = v => `transform: ${v}`
const both = (o, t) => `opacity: ${o}; transform: ${t}`

function clicks(times, from, to) {
	return times.flatMap(c => [[c - 0.1, from, E.press], [c, to, E.press], [c + 0.22, from, E.press]])
}
function ripples(times) {
	return times.flatMap(c => [
		[c - 0.01, both(0, 'scale(.3)')],
		[c, both(0.5, 'scale(.3)'), E.out],
		[c + 0.55, both(0, 'scale(1.7)')],
	])
}
function cursorAxis(points, axis, ease) {
	// points: [time, {x, y}, moving?]
	return points.map(([t, p, moving]) => [t, tf(`translate${axis.toUpperCase()}(${p[axis]}px)`), moving ? ease : undefined])
}

/* ------------------------------------------------------------------ */
/* Dubbing: 9.6s loop                                                    */
/* ------------------------------------------------------------------ */
const DUB = 9.6
const dubStart = { x: 300, y: 170 }
const dubButton = { x: 215, y: 72 }
const dubField = { x: 238, y: 104 }
const dubFrench = { x: 168, y: 153 }
const dubSubmit = { x: 238, y: 143 }
const dubLeave = { x: 248, y: 156 }
const dubPath = [
	[0.35, dubStart, true], [1.15, dubButton],
	[1.7, dubButton, true], [2.3, dubField],
	[2.75, dubField, true], [3.15, dubFrench],
	[3.6, dubFrench, true], [4.15, dubSubmit],
	[4.62, dubSubmit, true], [5.0, dubLeave],
	[5.05, dubStart],
]
const dubClicks = [1.4, 2.5, 3.35, 4.4]
const camStart = 'translate(110px, 19px)'

const dub = [
	keyframes('bragi-demo-dub-camera', DUB, [
		[0, tf(camStart)], [4.95, tf(camStart), E.cam], [5.85, tf('none')],
		[8.85, tf('none'), E.cam], [9.6, tf(camStart)],
	]),
	keyframes('bragi-demo-dub-toolbar', DUB, [
		[0.15, both(0, 'translateY(6px)'), E.out], [0.55, both(1, 'none')],
		[4.72, both(1, 'none'), E.exit], [4.95, both(0, 'none')], [5, both(0, 'translateY(6px)')],
	]),
	keyframes('bragi-demo-dub-selection', DUB, [
		[0.15, op(0), E.soft], [0.45, op(1)], [4.72, op(1), E.exit], [4.95, op(0)],
	]),
	keyframes('bragi-demo-dub-tool-hover', DUB, [
		[1.0, op(0), E.soft], [1.15, op(1)], [1.72, op(1), E.soft], [1.95, op(0)],
	]),
	keyframes('bragi-demo-dub-tool-press', DUB, [[0, tf('none')], ...clicks([1.4], tf('none'), tf('scale(.95)'))]),
	keyframes('bragi-demo-dub-scrim', DUB, [
		[1.5, op(0), E.soft], [1.85, op(1)], [4.6, op(1), E.soft], [4.9, op(0)],
	]),
	keyframes('bragi-demo-dub-dialog', DUB, [
		[1.55, both(0, 'translateY(8px) scale(.94)'), E.out], [1.95, both(1, 'none')],
		[4.6, both(1, 'none'), E.exit], [4.82, both(0, 'scale(.97)')], [4.9, both(0, 'translateY(8px) scale(.94)')],
	]),
	keyframes('bragi-demo-dub-field-focus', DUB, [
		[2.2, op(0), E.soft], [2.35, op(1)], [3.45, op(1), E.soft], [3.7, op(0)],
	]),
	keyframes('bragi-demo-dub-menu', DUB, [
		[2.55, both(0, 'translateY(-4px) scaleY(.94)'), E.out], [2.78, both(1, 'none')],
		[3.42, both(1, 'none'), E.exit], [3.56, both(0, 'none')], [3.6, both(0, 'translateY(-4px) scaleY(.94)')],
	]),
	keyframes('bragi-demo-dub-menu-hover', DUB, [
		[3.0, op(0), E.soft], [3.12, op(1)], [3.42, op(1)], [3.56, op(0)],
	]),
	keyframes('bragi-demo-dub-english', DUB, [
		[3.42, both(1, 'none'), E.exit], [3.54, both(0, 'translateY(-4px)')], [4.95, both(0, 'translateY(-4px)')], [5, both(1, 'none')],
	]),
	keyframes('bragi-demo-dub-french', DUB, [
		[3.46, both(0, 'translateY(4px)'), E.out], [3.68, both(1, 'none')], [4.95, both(1, 'none')], [5, both(0, 'translateY(4px)')],
	]),
	keyframes('bragi-demo-dub-cta-hover', DUB, [
		[4.0, op(0), E.soft], [4.15, op(1)], [4.6, op(1), E.soft], [4.8, op(0)],
	]),
	keyframes('bragi-demo-dub-cta-press', DUB, [[0, tf('none')], ...clicks([4.4], tf('none'), tf('scale(.95)'))]),
	keyframes('bragi-demo-dub-cursor', DUB, [
		[0.1, op(0), E.soft], [0.35, op(1)], [4.65, op(1), E.soft], [4.98, op(0)],
	]),
	keyframes('bragi-demo-dub-cursor-x', DUB, [[0, tf(`translateX(${dubStart.x}px)`)], ...cursorAxis(dubPath, 'x', E.mx)]),
	keyframes('bragi-demo-dub-cursor-y', DUB, [[0, tf(`translateY(${dubStart.y}px)`)], ...cursorAxis(dubPath, 'y', E.my)]),
	keyframes('bragi-demo-dub-press', DUB, [[0, tf('none')], ...clicks(dubClicks, tf('none'), tf('scale(.82)'))]),
	keyframes('bragi-demo-dub-ripple', DUB, [[0, both(0, 'scale(.3)')], ...ripples(dubClicks)]),
	// Results: the dubbed video first, then its separate audio track.
	keyframes('bragi-demo-dub-edge-1', DUB, [
		[5.44, 'opacity: 0; stroke-dashoffset: 1'], [5.45, 'opacity: 1; stroke-dashoffset: 1', E.out],
		[5.95, 'opacity: 1; stroke-dashoffset: 0'], [8.6, 'opacity: 1; stroke-dashoffset: 0', E.soft],
		[8.9, 'opacity: 0; stroke-dashoffset: 0'], [8.95, 'opacity: 0; stroke-dashoffset: 1'],
	]),
	keyframes('bragi-demo-dub-edge-2', DUB, [
		[5.56, 'opacity: 0; stroke-dashoffset: 1'], [5.57, 'opacity: 1; stroke-dashoffset: 1', E.out],
		[6.07, 'opacity: 1; stroke-dashoffset: 0'], [8.6, 'opacity: 1; stroke-dashoffset: 0', E.soft],
		[8.9, 'opacity: 0; stroke-dashoffset: 0'], [8.95, 'opacity: 0; stroke-dashoffset: 1'],
	]),
	keyframes('bragi-demo-dub-node-1', DUB, [
		[5.6, both(0, 'translateX(-10px) scale(.96)'), E.out], [6.1, both(1, 'none')],
		[8.6, both(1, 'none'), E.soft], [8.9, both(0, 'none')], [8.95, both(0, 'translateX(-10px) scale(.96)')],
	]),
	keyframes('bragi-demo-dub-label-1', DUB, [
		[5.78, both(0, 'translateX(-4px)'), E.out], [6.18, both(1, 'none')],
		[8.6, both(1, 'none'), E.soft], [8.9, both(0, 'none')], [8.95, both(0, 'translateX(-4px)')],
	]),
	keyframes('bragi-demo-dub-progress', DUB, [
		[6.05, tf('scaleX(.06)'), E.linear], [8.9, tf('scaleX(.7)')], [8.95, tf('scaleX(.06)')],
	]),
	keyframes('bragi-demo-dub-node-2', DUB, [
		[5.74, both(0, 'translateX(-10px) scale(.96)'), E.out], [6.24, both(1, 'none')],
		[8.6, both(1, 'none'), E.soft], [8.9, both(0, 'none')], [8.95, both(0, 'translateX(-10px) scale(.96)')],
	]),
	keyframes('bragi-demo-dub-wave-2', DUB, [
		[5.86, tf('scaleY(.2)'), E.back], [6.42, tf('none')], [8.9, tf('none')], [8.95, tf('scaleY(.2)')],
	]),
	keyframes('bragi-demo-dub-label-2', DUB, [
		[5.92, both(0, 'translateX(-4px)'), E.out], [6.32, both(1, 'none')],
		[8.6, both(1, 'none'), E.soft], [8.9, both(0, 'none')], [8.95, both(0, 'translateX(-4px)')],
	]),
]

/* ------------------------------------------------------------------ */
/* Separate tracks: 6.8s loop; tracks 2 and 3 reuse track 1 with delays  */
/* ------------------------------------------------------------------ */
const SEP = 6.8
const sepStart = { x: 300, y: 170 }
const sepButton = { x: 232, y: 72 }
const sepLeave = { x: 244, y: 98 }
const sepPath = [
	[0.35, sepStart, true], [1.15, sepButton],
	[1.62, sepButton, true], [1.95, sepLeave],
	[2.0, sepStart],
]

const sep = [
	keyframes('bragi-demo-split-camera', SEP, [
		[0, tf(camStart)], [1.7, tf(camStart), E.cam], [2.6, tf('none')],
		[5.85, tf('none'), E.cam], [6.6, tf(camStart)],
	]),
	keyframes('bragi-demo-split-toolbar', SEP, [
		[0.15, both(0, 'translateY(6px)'), E.out], [0.55, both(1, 'none')],
		[1.62, both(1, 'none'), E.exit], [1.85, both(0, 'none')], [1.9, both(0, 'translateY(6px)')],
	]),
	keyframes('bragi-demo-split-selection', SEP, [
		[0.15, op(0), E.soft], [0.45, op(1)], [1.62, op(1), E.exit], [1.85, op(0)],
	]),
	keyframes('bragi-demo-split-tool-hover', SEP, [
		[1.0, op(0), E.soft], [1.15, op(1)], [1.62, op(1), E.exit], [1.8, op(0)],
	]),
	keyframes('bragi-demo-split-tool-press', SEP, [[0, tf('none')], ...clicks([1.4], tf('none'), tf('scale(.95)'))]),
	keyframes('bragi-demo-split-cursor', SEP, [
		[0.1, op(0), E.soft], [0.35, op(1)], [1.6, op(1), E.soft], [1.92, op(0)],
	]),
	keyframes('bragi-demo-split-cursor-x', SEP, [[0, tf(`translateX(${sepStart.x}px)`)], ...cursorAxis(sepPath, 'x', E.mx)]),
	keyframes('bragi-demo-split-cursor-y', SEP, [[0, tf(`translateY(${sepStart.y}px)`)], ...cursorAxis(sepPath, 'y', E.my)]),
	keyframes('bragi-demo-split-press', SEP, [[0, tf('none')], ...clicks([1.4], tf('none'), tf('scale(.82)'))]),
	keyframes('bragi-demo-split-ripple', SEP, [[0, both(0, 'scale(.3)')], ...ripples([1.4])]),
	keyframes('bragi-demo-split-edge', SEP, [
		[2.2, 'opacity: 0; stroke-dashoffset: 1'], [2.21, 'opacity: 1; stroke-dashoffset: 1', E.out],
		[2.7, 'opacity: 1; stroke-dashoffset: 0'], [5.6, 'opacity: 1; stroke-dashoffset: 0', E.soft],
		[5.88, 'opacity: 0; stroke-dashoffset: 0'], [5.92, 'opacity: 0; stroke-dashoffset: 1'],
	]),
	keyframes('bragi-demo-split-node', SEP, [
		[2.34, both(0, 'translateX(-10px) scale(.96)'), E.out], [2.84, both(1, 'none')],
		[5.6, both(1, 'none'), E.soft], [5.88, both(0, 'none')], [5.92, both(0, 'translateX(-10px) scale(.96)')],
	]),
	keyframes('bragi-demo-split-wave', SEP, [
		[2.46, tf('scaleY(.2)'), E.back], [3.02, tf('none')], [5.88, tf('none')], [5.92, tf('scaleY(.2)')],
	]),
	keyframes('bragi-demo-split-label', SEP, [
		[2.52, both(0, 'translateX(-4px)'), E.out], [2.92, both(1, 'none')],
		[5.6, both(1, 'none'), E.soft], [5.88, both(0, 'none')], [5.92, both(0, 'translateX(-4px)')],
	]),
]

const base = `/* The guide header accepts feature-specific artwork. These timelines belong to
   the Seed Audio demonstration and never dispatch real canvas actions. */
.bragi-audio-demo {
	position: relative;
	isolation: isolate;
	overflow: hidden;
	/* A soft violet field with fine grain, flat like the canvas itself. */
	--bragi-demo-grain: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 .8'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E");
	--bragi-demo-deep: #8a70ee;
	--bragi-demo-mid: #b9a3f7;
	--bragi-demo-haze: #f5d2ee;
	--bragi-demo-base: linear-gradient(160deg, #eee8ff, #d8cbfb 52%, #ebdff8);
	--bragi-demo-duration: ${DUB}s;
	background-color: #dcd0fb;
	background-image: var(--bragi-demo-grain),
		radial-gradient(58% 80% at 24% 62%, var(--bragi-demo-deep), transparent 72%),
		radial-gradient(44% 62% at 56% 28%, var(--bragi-demo-mid), transparent 72%),
		radial-gradient(48% 70% at 94% 6%, var(--bragi-demo-haze), transparent 72%),
		radial-gradient(52% 70% at 86% 102%, #fff, transparent 72%),
		var(--bragi-demo-base);
	background-size: 160px 160px, auto, auto, auto, auto, auto;
	background-blend-mode: soft-light, normal, normal, normal, normal, normal;
}
.bragi-audio-demo.bragi-demo-separate {
	--bragi-demo-deep: #7f7aef;
	--bragi-demo-mid: #ada9f8;
	--bragi-demo-haze: #d9e2ff;
	--bragi-demo-base: linear-gradient(160deg, #ebe9ff, #d3d1fb 52%, #e2e4fb);
	--bragi-demo-duration: ${SEP}s;
	background-color: #d3d1fb;
}
.bragi-audio-demo > svg { display: block; width: 100%; height: auto; }
.bragi-audio-demo text {
	font-family: var(--font-interface, system-ui), sans-serif;
	font-size: 12px;
	font-weight: 400;
	letter-spacing: 0;
	fill: #221c45;
	dominant-baseline: central;
}
.bragi-audio-demo .bragi-demo-dialog-title { font-size: 13px; font-weight: 500; fill: #18132f; }
.bragi-audio-demo .bragi-demo-field-label { font-size: 10px; fill: #6b6585; }
.bragi-audio-demo :is(.bragi-demo-field-text, .bragi-demo-menu-text) { font-size: 11px; }
.bragi-audio-demo :is(.bragi-demo-cancel, .bragi-demo-cta-text) { font-size: 11px; text-anchor: middle; }
.bragi-audio-demo .bragi-demo-cancel { fill: #4f4870; }
.bragi-audio-demo .bragi-demo-cta-text { fill: #fff; font-weight: 500; }
@media (max-width: 480px) {
	.bragi-audio-demo :is(.bragi-demo-node-label, .bragi-demo-tool-label) { font-size: 13px; }
	.bragi-audio-demo .bragi-demo-dialog-title { font-size: 14px; }
	.bragi-audio-demo .bragi-demo-field-label { font-size: 11px; }
	.bragi-audio-demo :is(.bragi-demo-field-text, .bragi-demo-menu-text, .bragi-demo-cancel, .bragi-demo-cta-text) { font-size: 12px; }
}

/* Canvas parts are flat, like real canvas nodes: no shadows or outlines. */
.bragi-demo-surface { fill: #fff; }
.bragi-demo-menu .bragi-demo-surface { stroke: #e2ddf5; }
.bragi-demo-video-icon { fill: #fff; }
.bragi-demo-video-track, .bragi-demo-video-progress { fill: none; stroke-width: 2; stroke-linecap: round; }
.bragi-demo-video-track { stroke: #ffffff66; }
.bragi-demo-video-progress { stroke: #fff; transform-box: fill-box; transform-origin: left center; transform: scaleX(.3); }
.bragi-demo-out .bragi-demo-video-progress { transform: scaleX(.45); }
.bragi-demo-selection { fill: none; stroke: #fff; stroke-width: 2; opacity: 0; }
.bragi-demo-edge {
	fill: none;
	stroke: #ffffffd9;
	stroke-width: 1.6;
	stroke-linecap: round;
	stroke-dasharray: 1;
	stroke-dashoffset: 0;
}
.bragi-demo-wave {
	fill: none;
	stroke-width: 1.6;
	stroke-linecap: round;
	transform-box: fill-box;
	transform-origin: center;
}
.bragi-demo-node, .bragi-demo-node-label, .bragi-demo-tool, .bragi-demo-dialog, .bragi-demo-menu, .bragi-demo-cta {
	transform-box: fill-box;
}
.bragi-demo-node { transform-origin: left center; }
.bragi-demo-tool, .bragi-demo-dialog, .bragi-demo-cta { transform-origin: center; }
.bragi-demo-menu { transform-origin: top; }
.bragi-demo-tool-hover { fill: #efebff; }
.bragi-demo-scrim { fill: #1c1340; fill-opacity: .2; }
.bragi-demo-field { fill: #f6f4fd; stroke: #ddd7f1; }
.bragi-demo-field-focus { fill: none; stroke: #6a59e4; stroke-width: 1.5; }
.bragi-demo-chevron, .bragi-demo-check { fill: none; stroke: #4f4870; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.bragi-demo-check { stroke: #5b4bd8; }
.bragi-demo-menu-hover { fill: #efebff; }
.bragi-demo-cta-fill { fill: #5b4bd8; }
.bragi-demo-cta-hover { fill: #0b0a1a26; }
.bragi-demo-pointer-shape { fill: #1b1730; stroke: #fff; stroke-width: 2.6; stroke-linejoin: round; }
.bragi-demo-ripple { fill: #6a59e41f; stroke: #6a59e4; stroke-width: 1.5; transform-box: fill-box; transform-origin: center; }

/* The resting illustration is the final frame and also the reduced-motion frame. */
.bragi-demo-toolbar, .bragi-demo-tool-hover, .bragi-demo-scrim, .bragi-demo-dialog,
.bragi-demo-field-focus, .bragi-demo-menu, .bragi-demo-menu-hover, .bragi-demo-cta-hover,
.bragi-demo-french, .bragi-demo-cursor, .bragi-demo-ripple { opacity: 0; }
.bragi-audio-demo button.bragi-demo-pause {
	position: absolute;
	bottom: 8px;
	right: 8px;
	width: 26px;
	height: 26px;
	padding: 0;
	display: grid;
	place-items: center;
	border: 0;
	border-radius: 50%;
	background: #ffffffb8;
	color: #2b2453;
	box-shadow: none;
	opacity: .85;
	transition: opacity .15s ease-out;
}
.bragi-audio-demo button.bragi-demo-pause:hover,
.bragi-audio-demo button.bragi-demo-pause:focus-visible { opacity: 1; }
.bragi-demo-pause::before {
	content: '';
	box-sizing: border-box;
	width: 8px;
	height: 9px;
	border-inline: 2.5px solid currentColor;
}
.bragi-demo-paused .bragi-demo-pause::before {
	width: 0;
	height: 0;
	border: 0;
	border-block: 5px solid transparent;
	border-inline-start: 8px solid currentColor;
	margin-inline-start: 2px;
}
@media (prefers-reduced-motion: reduce) {
	.bragi-audio-demo button.bragi-demo-pause { display: none; }
}
@media (prefers-reduced-motion: no-preference) {
	.bragi-demo-sequence * {
		animation-duration: var(--bragi-demo-duration);
		animation-delay: var(--bragi-demo-delay, 0s);
		animation-iteration-count: infinite;
		animation-fill-mode: both;
	}
	.bragi-demo-paused .bragi-demo-sequence * { animation-play-state: paused; }
	.bragi-demo-out-2 { --bragi-demo-delay: .14s; }
	.bragi-demo-out-3 { --bragi-demo-delay: .28s; }

	.bragi-demo-dubbing .bragi-demo-camera { animation-name: bragi-demo-dub-camera; }
	.bragi-demo-dubbing .bragi-demo-toolbar { animation-name: bragi-demo-dub-toolbar; }
	.bragi-demo-dubbing .bragi-demo-selection { animation-name: bragi-demo-dub-selection; }
	.bragi-demo-dubbing .bragi-demo-tool-hover { animation-name: bragi-demo-dub-tool-hover; }
	.bragi-demo-dubbing .bragi-demo-tool { animation-name: bragi-demo-dub-tool-press; }
	.bragi-demo-dubbing .bragi-demo-scrim { animation-name: bragi-demo-dub-scrim; }
	.bragi-demo-dubbing .bragi-demo-dialog { animation-name: bragi-demo-dub-dialog; }
	.bragi-demo-dubbing .bragi-demo-field-focus { animation-name: bragi-demo-dub-field-focus; }
	.bragi-demo-dubbing .bragi-demo-menu { animation-name: bragi-demo-dub-menu; }
	.bragi-demo-dubbing .bragi-demo-menu-hover { animation-name: bragi-demo-dub-menu-hover; }
	.bragi-demo-dubbing .bragi-demo-english { animation-name: bragi-demo-dub-english; }
	.bragi-demo-dubbing .bragi-demo-french { animation-name: bragi-demo-dub-french; }
	.bragi-demo-dubbing .bragi-demo-cta-hover { animation-name: bragi-demo-dub-cta-hover; }
	.bragi-demo-dubbing .bragi-demo-cta { animation-name: bragi-demo-dub-cta-press; }
	.bragi-demo-dubbing .bragi-demo-cursor { animation-name: bragi-demo-dub-cursor; }
	.bragi-demo-dubbing .bragi-demo-cursor-x { animation-name: bragi-demo-dub-cursor-x; }
	.bragi-demo-dubbing .bragi-demo-cursor-y { animation-name: bragi-demo-dub-cursor-y; }
	.bragi-demo-dubbing .bragi-demo-pointer { animation-name: bragi-demo-dub-press; }
	.bragi-demo-dubbing .bragi-demo-ripple { animation-name: bragi-demo-dub-ripple; }
	.bragi-demo-dubbing .bragi-demo-out-1 .bragi-demo-edge { animation-name: bragi-demo-dub-edge-1; }
	.bragi-demo-dubbing .bragi-demo-out-1 .bragi-demo-node { animation-name: bragi-demo-dub-node-1; }
	.bragi-demo-dubbing .bragi-demo-out-1 .bragi-demo-node-label { animation-name: bragi-demo-dub-label-1; }
	.bragi-demo-dubbing .bragi-demo-out-1 .bragi-demo-video-progress { animation-name: bragi-demo-dub-progress; }
	.bragi-demo-dubbing .bragi-demo-out-2 { --bragi-demo-delay: 0s; }
	.bragi-demo-dubbing .bragi-demo-out-2 .bragi-demo-edge { animation-name: bragi-demo-dub-edge-2; }
	.bragi-demo-dubbing .bragi-demo-out-2 .bragi-demo-node { animation-name: bragi-demo-dub-node-2; }
	.bragi-demo-dubbing .bragi-demo-out-2 .bragi-demo-wave { animation-name: bragi-demo-dub-wave-2; }
	.bragi-demo-dubbing .bragi-demo-out-2 .bragi-demo-node-label { animation-name: bragi-demo-dub-label-2; }

	.bragi-demo-separate .bragi-demo-camera { animation-name: bragi-demo-split-camera; }
	.bragi-demo-separate .bragi-demo-toolbar { animation-name: bragi-demo-split-toolbar; }
	.bragi-demo-separate .bragi-demo-selection { animation-name: bragi-demo-split-selection; }
	.bragi-demo-separate .bragi-demo-tool-hover { animation-name: bragi-demo-split-tool-hover; }
	.bragi-demo-separate .bragi-demo-tool { animation-name: bragi-demo-split-tool-press; }
	.bragi-demo-separate .bragi-demo-cursor { animation-name: bragi-demo-split-cursor; }
	.bragi-demo-separate .bragi-demo-cursor-x { animation-name: bragi-demo-split-cursor-x; }
	.bragi-demo-separate .bragi-demo-cursor-y { animation-name: bragi-demo-split-cursor-y; }
	.bragi-demo-separate .bragi-demo-pointer { animation-name: bragi-demo-split-press; }
	.bragi-demo-separate .bragi-demo-ripple { animation-name: bragi-demo-split-ripple; }
	.bragi-demo-separate .bragi-demo-edge { animation-name: bragi-demo-split-edge; }
	.bragi-demo-separate .bragi-demo-node { animation-name: bragi-demo-split-node; }
	.bragi-demo-separate .bragi-demo-wave { animation-name: bragi-demo-split-wave; }
	.bragi-demo-separate .bragi-demo-node-label { animation-name: bragi-demo-split-label; }
}

/* Dubbing, ${DUB}s: toolbar appears (0.15s), click Dubbing (1.4s), open the language
   menu (2.5s), choose French (3.35s), submit (4.4s), pan to the results (4.95s). */
${dub.join('\n')}

/* Separate tracks, ${SEP}s: toolbar appears (0.15s), click Separate tracks (1.4s), pan
   (1.7s), then three tracks arrive 0.14s apart through --bragi-demo-delay. */
${sep.join('\n')}
`

const css = fs.readFileSync(file, 'utf8')
const at = css.indexOf(MARK)
if (at < 0) throw new Error('marker not found')
fs.writeFileSync(file, css.slice(0, at) + base)
console.log('wrote', base.split('\n').length, 'lines')
