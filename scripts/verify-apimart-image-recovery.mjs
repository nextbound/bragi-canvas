import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module: { BragiCanvas, timedOutApimartImage, ALL_MODELS, getProvider, TaskQueue }, cleanup } = await testRuntime(`
	export { default as BragiCanvas, timedOutApimartImage } from './src/main'
	export { ALL_MODELS } from './src/models'
	export { getProvider } from './src/providers/registry'
	export { TaskQueue } from './src/task-queue'
`)
const now = Date.now
const originalWindow = globalThis.window
globalThis.window = { setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {} }
let clock = now()
const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10).buffer
const settings = { providers: { apimart: 'fixture' } }
const writes = []
const app = { vault: { adapter: { exists: async () => true, writeBinary: async path => writes.push(path) } } }
const plugin = new BragiCanvas()
Object.assign(plugin, { app, settings })
const outputDir = 'saved-folder'
const provider = getProvider('apimart').makeImage({ app, settings, outputDir })
const url = 'https://example.test/image.png'

try {
	Date.now = () => clock
	// Derive the test matrix from the live catalog so future APIMart images must also hand off accepted tasks.
	const models = ALL_MODELS.filter(m => m.type === 'image' && m.supportedProviders.apimart)
	assert.ok(models.length >= 9)
	for (const model of models) {
		const apiModelId = model.supportedProviders.apimart.apiModelId
		const taskId = 'task_' + model.id
		const start = clock
		const calls = []
		globalThis.__request = async request => {
			calls.push(request)
			if (request.method === 'POST') return { status: 200, json: { data: [{ task_id: taskId }] } }
			if (request.url === url) {
				assert.equal(request.headers?.Authorization, undefined)
				return { status: 200, arrayBuffer: png }
			}
			assert.equal(request.headers.Authorization, 'Bearer fixture')
			if (request.url === 'https://api.apimart.ai/v1/midjourney/' + taskId) {
				assert.equal(apiModelId, 'midjourney')
				return { status: 200, json: { image_urls: [url] } }
			}
			assert.equal(request.url, 'https://api.apimart.ai/v1/tasks/' + taskId)
			assert.equal(request.method, 'GET')
			return { status: 200, json: { data: clock < start + 741000
				? { status: 'processing' }
				: { status: 'completed', result: { images: [{ url }] } } } }
		}
		const submitted = await provider.generateImage('A vase', {
			modelId: apiModelId, refImages: model.id === 'kling-v4-long-image' ? ['https://temp.bragi.now/vase.png'] : [],
		})
		assert.deepEqual(submitted, { done: false, taskId })
		assert.equal(calls.length, 1)
		const sourceNode = { id: 'prompt' }
		const placeholder = { id: 'output' }
		let data = { nodes: [{ id: 'output', type: 'text', x: 0, y: 0, width: 300, height: 400 }],
			edges: [{ id: 'edge', fromNode: 'prompt', toNode: 'output' }] }
		const canvas = {
			nodes: new Map([['output', placeholder]]), getData: () => structuredClone(data),
			removeNode: node => canvas.nodes.delete(node.id), importData: next => { data = next }, requestSave: async () => {},
		}
		const snapshot = { taskId, providerName: 'apimart', apiModelId, modelName: model.name, canvasPath: 'Test.canvas',
			sourceNodeId: sourceNode.id, placeholderNodeId: placeholder.id, outputDir, startedAt: start, outputType: 'image' }
		let queue = new TaskQueue()
		let saved
		queue.onChange = () => { saved = JSON.stringify(queue.getSnapshots()) }
		await queue.addTask({ snapshot, provider: plugin.buildTaskProvider(snapshot), canvas, placeholder, sourceNode })
		assert.equal(JSON.parse(saved)[0].taskId, taskId)
		assert.equal(JSON.parse(saved)[0].checkDeadlineAt, start + 600000)
		clock = start + 350000
		await queue.pollAll()
		assert.equal(queue.getSnapshots()[0].state, 'polling')
		clock = start + 600000
		await queue.pollAll()
		assert.equal(JSON.parse(saved)[0].state, 'needs-attention')
		queue.stop()
		queue = new TaskQueue()
		queue.restore(JSON.parse(saved))
		queue.bindCanvas(canvas, 'Test.canvas', task => plugin.buildTaskProvider(task))
		clock = start + 741000
		await queue.pollAll()
		assert.equal(calls.length, 2)
		placeholder.presentation.onResume()
		assert.equal(queue.getSnapshots()[0].checkDeadlineAt, clock + 600000)
		await Promise.all([queue.pollAll(), queue.pollAll()])
		assert.equal(queue.activeCount, 0)
		assert.equal(calls.filter(c => c.method === 'POST').length, 1)
		assert.equal(calls.filter(c => c.url.includes('/tasks/')).length, 2)
		assert.equal(calls.filter(c => c.url === url).length, 1)
		assert.equal(data.nodes[0].file, writes.at(-1))
		assert.ok(data.nodes[0].file.startsWith(outputDir + '/'))
		assert.equal(data.nodes[0].bragiGenReceivedAt, clock)
		assert.equal(data.edges[0].toNode, data.nodes[0].id)
		queue.stop()
	}
	assert.equal(writes.length, models.length)
	const legacy = { type: 'text', bragiGenerationFailed: true, bragiGenError: 'APIMart Muse Image task task_123: APIMart: timed out after 300s' }
	assert.deepEqual(timedOutApimartImage(legacy), { apiModelId: 'muse-image-ext', taskId: 'task_123', modelName: 'Muse Image' })
	assert.equal(timedOutApimartImage({ ...legacy, bragiGenError: 'APIMart: timed out after 300s' }), undefined)
	for (const direct of [{ url }, { b64_json: Buffer.from(png).toString('base64') }]) {
		globalThis.__request = async request => {
			if (request.method === 'POST') return { status: 200, json: { data: [direct] } }
			assert.equal(request.url, url)
			return { status: 200, arrayBuffer: png }
		}
		const result = await provider.generateImage('A vase', { modelId: 'gpt-image-2-official' })
		assert.equal(result.filePath, writes.at(-1))
		assert.equal(result.taskId, undefined)
	}
	console.log(`Verified pause, restart and single-submit recovery for ${models.length} APIMart image entries and immediate results.`)
} finally {
	Date.now = now
	globalThis.window = originalWindow
	delete globalThis.__request
	await cleanup()
}
