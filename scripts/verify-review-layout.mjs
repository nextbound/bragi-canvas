import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { testRuntime } from './test-runtime.mjs'

const { module: { ReviewUI, newBoard, applyWrite }, cleanup } = await testRuntime(`
	export { ReviewUI } from './src/reviews/view'
	export { newBoard, applyWrite } from './src/reviews/model'
`)

// Exercise the real observer and layout code. Gate on deterministic work,
// not wall time: happy-dom does not measure browser paint or desktop FPS.
async function probe(count) {
	const win = new Window()
	const doc = win.document
	const frames = new Map()
	let serial = 0
	win.requestAnimationFrame = fn => { frames.set(++serial, fn); return serial }
	win.cancelAnimationFrame = id => frames.delete(id)
	win.IntersectionObserver = class {
		constructor(cb) { this.cb = cb }
		observe(target) { this.cb([{ target, isIntersecting: true }]) }
		unobserve() {}
		disconnect() {}
	}
	const flush = async () => {
		await new Promise(resolve => setImmediate(resolve))
		const batch = [...frames.values()]
		frames.clear()
		const start = performance.now()
		for (const f of batch) f()
		return performance.now() - start
	}
	const el = (parent, cls) => {
		const child = parent.appendChild(doc.createElement('div'))
		child.className = cls
		return child
	}
	const wrapper = el(doc.body, 'canvas-wrapper')
	const canvasEl = el(wrapper, 'canvas')
	const menu = el(wrapper, 'canvas-card-menu')
	el(menu, 'canvas-card-menu-button').dataset.bragiTool = 'hand'
	wrapper.getBoundingClientRect = () => new win.DOMRect(0, 0, 1440, 900)
	const canvas = { wrapperEl: wrapper, canvasEl, nodes: new Map(), selection: new Set(), x: 720, y: 450, zoom: 0, scale: 1 }
	const owner = { authorId: 'local', name: 'You' }
	const board = newBoard('Tests/Performance.canvas')
	let reads = 0, dataReads = 0, shifts = 0, pan = 0
	for (let i = 0; i < count; i++) {
		const id = String(i)
		const nodeEl = el(canvasEl, 'canvas-node')
		const node = {
			id, nodeEl, x: 10 + i % 20 * 70, y: 10 + Math.floor(i / 20) * 55, width: 60, height: 36,
			getData() { dataReads++; return { id, type: 'file', file: 'shot.png' } },
		}
		nodeEl.getBoundingClientRect = () => {
			reads++
			return new win.DOMRect(node.x * canvas.scale + pan, node.y * canvas.scale, node.width * canvas.scale, node.height * canvas.scale)
		}
		canvas.nodes.set(id, node)
		applyWrite(board, canvas, { kind: 'create', text: 'Example', anchor: { nodeId: id, u: 1, v: 0.3 } }, owner)
		applyWrite(board, canvas, { kind: 'caption', nodeId: id, text: 'Take', expectedRevision: 0 }, owner)
	}
	const ui = new ReviewUI({ board: () => board, subscribe: () => () => {} })
	const monitor = new win.MutationObserver(records => { shifts += records.length })
	try {
		ui.sync({ canvas, file: { path: board.path } })
		await flush()
		await flush()
		assert.equal(frames.size, 0)
		for (const key of ['marker', 'caption']) assert.equal(wrapper.querySelectorAll(`.bragi-review-${key}`).length, count)
		const scene = wrapper.querySelector('.bragi-review-scene')
		monitor.observe(scene, { attributes: true, subtree: true, attributeFilter: ['style'] })
		const times = []
		reads = dataReads = 0
		for (let step = 1; step <= 75; step++) {
			pan = step / 10
			canvas.x = 720 - pan
			canvasEl.style.transform = `translate(${pan}px, 0)`
			const ms = await flush()
			if (step > 15) times.push(ms)
		}
		await flush()
		assert.equal(frames.size, 0)
		assert.equal(reads, count ? 75 : 0)
		assert.equal(dataReads, 0)
		assert.equal(shifts, count ? 75 : 0)
		if (count) {
			assert.equal(scene.style.transform, 'translate(7.5px, 0px)')
			canvas.scale = 2
			canvasEl.style.transform = `scale(${canvas.scale})`
			await flush()
			assert.equal(scene.style.transform, 'translate(0px, 0px)')
			assert.equal(scene.querySelector('.bragi-review-caption'), null)
			const node = canvas.nodes.get('0')
			const label = node.nodeEl.querySelector(':scope > .bragi-review-caption')
			assert.ok(label)
			// Change the native node before any animation frame is processed.
			node.x += 45
			node.y += 62
			node.nodeEl.style.transform = `translate(${node.x}px, ${node.y}px)`
			assert.equal(label.parentElement, node.nodeEl)
			assert.equal(label.style.transform, '')
			const offset = scene.querySelector('.bragi-review-marker').style.transform.match(/-?\d+(?:\.\d+)?/g).map(Number)
			assert.equal(offset[0], 129.5)
			assert.ok(Math.abs(offset[1] - 23.6) < 0.001)
		}
		times.sort((a, b) => a - b)
		console.log(`${count} visible pairs: layout p95 ${times[57].toFixed(3)}ms (simulated DOM)`)
	} finally {
		monitor.disconnect()
		ui.stop()
		assert.equal(wrapper.querySelector('.bragi-review-caption'), null)
		await win.happyDOM.close()
	}
}

try {
	for (const count of [0, 10, 100, 300]) await probe(count)
} finally {
	await cleanup()
}
