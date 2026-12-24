import type { AllCanvasNodeData } from 'obsidian/canvas'

interface Box { x: number; y: number; width: number; height: number }
interface Point { x: number; y: number }
interface Placement extends Point { frame?: { id: string; width: number; height: number } }

const GAP = 20

function contains(outer: Box, inner: Box): boolean {
	return inner.x >= outer.x && inner.y >= outer.y &&
		inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height
}

function overlaps(a: Box, b: Box): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width &&
		a.y < b.y + b.height && b.y < a.y + a.height
}

function clamp(value: number, from: number, to: number): number {
	return Math.max(from, Math.min(to, value))
}

function findSlot(region: Box, obstacles: readonly Box[], preferred: Point, width: number, height: number): Point | null {
	const right = region.x + region.width - width
	const bottom = region.y + region.height - height
	if (right < region.x || bottom < region.y) return null
	const overlapsRegion = obstacles.filter(node => overlaps(node, region))
	const xs = new Set([clamp(preferred.x, region.x, right), region.x, right])
	for (const node of overlapsRegion) {
		xs.add(clamp(node.x - width - GAP, region.x, right))
		xs.add(clamp(node.x + node.width + GAP, region.x, right))
	}
	let closest: Point | null = null
	let bestDistance = Infinity
	for (const x of [...xs].sort((a, b) => Math.abs(a - preferred.x) - Math.abs(b - preferred.x) || b - a)) {
		const dx = x - preferred.x
		if (dx * dx >= bestDistance) break
		// Each intersecting obstacle excludes an open interval of valid top-left Y values.
		const blocked = overlapsRegion
			.filter(node => x < node.x + node.width + GAP && x + width + GAP > node.x)
			.map(node => ({ from: node.y - height - GAP, to: node.y + node.height + GAP }))
			.sort((a, b) => a.from - b.from)
		const idealY = clamp(preferred.y, region.y, bottom)
		let start = region.y
		const consider = (end: number) => {
			if (end < start) return
			const y = clamp(idealY, start, end)
			const distance = dx * dx + (y - preferred.y) ** 2
			if (distance >= bestDistance) return
			closest = { x, y }
			bestDistance = distance
		}
		for (const interval of blocked) {
			if (interval.to <= start) continue
			if (interval.from >= bottom) break
			consider(interval.from)
			start = Math.max(start, interval.to)
			if (start > bottom) break
		}
		consider(bottom)
	}
	return closest
}

/**
 * The canvas stores frames as geometric groups, not parent IDs. The smallest
 * containing group owns placement; its ancestors are not collision obstacles.
 */
export function planFramedGeneration(
	nodes: readonly AllCanvasNodeData[], source: AllCanvasNodeData,
	preferred: Point, width: number, height: number,
): { placement: Placement | null; framed: boolean } {
	const frame = nodes
		.filter(node => node.type === 'group' && node.id !== source.id && contains(node, source))
		.sort((a, b) => a.width * a.height - b.width * b.height)[0]
	if (!frame) return { placement: null, framed: false }
	const ancestors = nodes.filter(node => node.type === 'group' && node.id !== frame.id && contains(node, frame))
	const obstacles = nodes.filter(node => node.id !== frame.id && !ancestors.includes(node))
	const interior = (box: Box) => ({ x: box.x + GAP, y: box.y + GAP, width: box.width - GAP * 2, height: box.height - GAP * 2 })
	const fit = findSlot(interior(frame), obstacles, preferred, width, height)
	if (fit) return { placement: fit, framed: true }

	// Prefer to grow only one side, and never absorb a neighboring node or
	// grow outside an enclosing frame. A too-small frame may need both sides.
	const wide = frame.width + width + GAP * 2
	const tall = frame.height + height + GAP * 2
	const candidates = [
		{ ...frame, width: wide },
		{ ...frame, height: tall },
		{ ...frame, width: wide, height: tall },
	].sort((a, b) => a.width * a.height - b.width * b.height)
	for (const grown of candidates) {
		if (ancestors.some(parent => !contains(parent, grown))) continue
		const strips = [
			{ x: frame.x + frame.width, y: frame.y, width: grown.width - frame.width, height: grown.height },
			{ x: frame.x, y: frame.y + frame.height, width: frame.width, height: grown.height - frame.height },
		].filter(strip => strip.width && strip.height)
		if (obstacles.some(node => strips.some(strip => overlaps(strip, node)))) continue
		const slot = findSlot(interior(grown), obstacles, preferred, width, height)
		if (slot) return { placement: { ...slot, frame: { id: frame.id, width: grown.width, height: grown.height } }, framed: true }
	}
	return { placement: null, framed: true }
}

export function applyGenerationFramePlacement(nodes: AllCanvasNodeData[], placement: Placement): AllCanvasNodeData[] {
	const frame = placement.frame
	return frame ? nodes.map(node => node.id === frame.id ? { ...node, width: frame.width, height: frame.height } : node) : nodes
}
