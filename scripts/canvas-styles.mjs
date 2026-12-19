import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Obsidian loads one stylesheet. Keep the feature isolated in source and
// preserve the split on both production builds and the dev sync round trip.
const source = fileURLToPath(new URL('../src/styles.css', import.meta.url))
const frameMedia = fileURLToPath(new URL('../src/canvas-frame-media.css', import.meta.url))
const output = fileURLToPath(new URL('../styles.css', import.meta.url))
const marker = '\n/* Bragi frame and media tools */\n'
export const styleSources = [source, frameMedia]

export function bundleStyles() {
	writeFileSync(output, styleSources.map(file => readFileSync(file, 'utf8')).join(marker))
}

export function unpackStyles(file) {
	const [base, tools] = readFileSync(file, 'utf8').split(marker)
	writeFileSync(source, base)
	if (tools !== undefined) writeFileSync(frameMedia, tools)
	bundleStyles()
}
