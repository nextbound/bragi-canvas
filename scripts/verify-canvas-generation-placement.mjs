import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module, cleanup } = await testRuntime(`
	export { planFramedGeneration, applyGenerationFramePlacement } from './src/canvas-generation-placement'
	export { computeOutputSize, createPlaceholderNode, findFreePosition, replacePlaceholderWithFiles } from './src/canvas-ops'
`)
const { planFramedGeneration, applyGenerationFramePlacement, createPlaceholderNode, findFreePosition, replacePlaceholderWithFiles } = module
const group = (id, x, y, width, height) => ({ id, type: 'group', x, y, width, height, label: id })
const box = (id, x, y, width, height) => ({ id, type: 'text', x, y, width, height, text: id })
const source = box('prompt', 40, 40, 220, 100)
const plan = (nodes, desired = { x: 310, y: 40 }, w = 400, h = 300) => planFramedGeneration(nodes, source, desired, w, h)
const outer = group('outer', 0, 0, 1600, 1200)
const frame = group('inner', 20, 20, 1000, 700)
const small = { ...frame, width: 480, height: 400 }
const rightObstacle = box('right', 525, 40, 500, 300)
const bottomObstacle = box('bottom', 40, 450, 450, 320)

try {
	assert.deepEqual(plan([source]), { placement: null, framed: false })
	assert.deepEqual(plan([outer, source, frame]), { placement: { x: 310, y: 40 }, framed: true })
	const obstacle = box('other', 320, 40, 300, 200)
	const nearest = plan([frame, source, obstacle]).placement
	assert.ok(nearest.y >= 260 || nearest.x >= 640, 'Do not overlap a real card')
	assert.ok(nearest.x >= frame.x && nearest.x + 400 <= frame.x + frame.width)
	assert.deepEqual(plan([outer, small, source, rightObstacle, bottomObstacle]), { placement: null, framed: true })
	const grown = plan([outer, small, source]).placement
	assert.equal(grown.frame.id, small.id)
	const resized = applyGenerationFramePlacement([outer, small, source], grown)
	assert.equal(resized[0], outer, 'Do not resize the enclosing frame')
	assert.equal(resized[2], source, 'Do not move source')
	assert.equal(resized[1].label, small.label, 'Preserve group fields')
	assert.equal(plan([small, source, rightObstacle]).placement.frame.width, small.width, 'Grow down if the right side is obstructed')
	const tiny = { ...frame, width: 270, height: 150 }
	const expandedTiny = plan([tiny, source]).placement.frame
	assert.ok(expandedTiny.width > tiny.width && expandedTiny.height > tiny.height)
	const nested = group('different frame', 350, 30, 370, 330)
	const avoidNested = plan([frame, nested, source]).placement
	assert.ok(avoidNested.x >= 740 || avoidNested.y >= 380, 'A different inner frame is not available space')

	function canvasFixture(initial) {
		const nodes = new Map()
		let edges = []
		let seq = 0
		const canvas = {
			nodes, getData: () => ({ nodes: [...nodes.values()].map(node => node.getData()), edges }),
			createTextNode: ({ text, pos, size }) => add({ id: 'new-' + ++seq, type: 'text', ...pos, ...size, text }),
			removeNode: node => nodes.delete(node.id),
			importData: data => { edges = data.edges; for (const item of data.nodes) add(item) },
			requestSave: async () => {}, requestFrame: async () => {},
		}
		function add(data) {
			let node = nodes.get(data.id)
			if (!node) {
				let value
				node = { id: data.id, canvas, getData: () => value, setData: data => { value = data } }
				nodes.set(data.id, node)
			}
			node.setData(data)
			return node
		}
		initial.forEach(add)
		return canvas
	}

	const audioSize = module.computeOutputSize('audio', '16:9')
	assert.deepEqual(audioSize, { w: 400, h: 144 })
	const audioBoard = canvasFixture([outer, frame, source])
	const audioPrompt = audioBoard.nodes.get(source.id)
	const placeholder = createPlaceholderNode(audioBoard, 'Audio', audioPrompt, audioSize)
	assert.equal(placeholder.getData().height, 144)
	replacePlaceholderWithFiles(audioBoard, placeholder, ['one.wav', 'two.wav'], audioPrompt)
	const tracks = audioBoard.getData().nodes.filter(n => n.type === 'file')
	assert.deepEqual(tracks.map(n => [n.width, n.height]), [[400, 144], [400, 144]])
	assert.ok(Math.abs(tracks[0].x - tracks[1].x) >= 400 || Math.abs(tracks[0].y - tracks[1].y) >= 144)

	let canvas = canvasFixture([outer, small, source])
	let prompt = canvas.nodes.get(source.id)
	let pending = createPlaceholderNode(canvas, 'Test', prompt)
	assert.deepEqual({ x: pending.getData().x, y: pending.getData().y }, { x: grown.x, y: grown.y })
	const first = pending.getData()
	replacePlaceholderWithFiles(canvas, pending, ['one.png', 'two.png'], prompt)
	const state = canvas.getData()
	const groupData = canvas.nodes.get(small.id).getData()
	const files = state.nodes.filter(node => node.type === 'file')
	assert.equal(files.length, 2)
	assert.deepEqual([files[0].x, files[0].y], [first.x, first.y])
	for (const node of files) {
		assert.ok(node.x >= groupData.x && node.y >= groupData.y)
		assert.ok(node.x + node.width <= groupData.x + groupData.width)
		assert.ok(node.y + node.height <= groupData.y + groupData.height)
	}
	assert.equal(state.edges.filter(e => files.some(node => node.id === e.toNode && e.fromNode === source.id)).length, 2)

	canvas = canvasFixture([outer, small, source, rightObstacle, bottomObstacle])
	prompt = canvas.nodes.get(source.id)
	assert.throws(() => createPlaceholderNode(canvas, 'Test', prompt), /no room in this frame/)
	assert.equal(canvas.getData().nodes.length, 5, 'Blocked preflight leaves the canvas untouched')

	canvas = canvasFixture([source])
	prompt = canvas.nodes.get(source.id)
	const normal = findFreePosition(canvas, 310, 40, 400, 300)
	pending = createPlaceholderNode(canvas, 'Test', prompt)
	assert.deepEqual([pending.getData().x, pending.getData().y], [normal.x, normal.y])
} finally {
	cleanup()
}
