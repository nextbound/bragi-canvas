import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module: { BragiCanvas, ALL_MODELS, getProvider, TaskQueue, applyProviderOverride }, cleanup } = await testRuntime(`
	export { default as BragiCanvas } from './src/main'
	export { applyProviderOverride } from './src/models/params'
	export { ALL_MODELS } from './src/models'
	export { getProvider } from './src/providers/registry'
	export { TaskQueue } from './src/task-queue'
`)
const now = Date.now
const originalWindow = globalThis.window
globalThis.window = { setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {} }
let clock = now()
const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10).buffer
const settings = { providers: { svnewapi: 'fixture' } }
const writes = []
const app = { vault: { adapter: { exists: async () => true, writeBinary: async path => writes.push(path) } } }
const plugin = new BragiCanvas()
Object.assign(plugin, { app, settings })
const outputDir = 'saved-folder'
const provider = getProvider('svnewapi').makeImage({ app, settings, outputDir })
const url = 'https://example.test/image.png'

try {
	Date.now = () => clock
	// Both newly introduced SVRouter Nano Banana routes must hand off accepted tasks.
	const models = ALL_MODELS.filter(m => ['nano-banana-2', 'nano-banana-3'].includes(m.id) && m.supportedProviders.svnewapi)
	assert.equal(models.length, 2)
	for (const model of models) {
		const apiModelId = model.supportedProviders.svnewapi.apiModelId
		const taskId = 'task_' + model.id
		const start = clock
		const calls = []
		const ref = 'https://temp.bragi.now/vase.png'
		globalThis.__request = async request => {
			calls.push(request)
			if (request.method === 'POST') {
				assert.equal(request.url, 'https://gateway.one-take-ai.com/v1/images/tasks')
				assert.deepEqual(JSON.parse(request.body), { model: apiModelId, prompt: 'A vase', n: 1, size: '16:9', resolution: model.id.endsWith('2') ? '512' : '1k', image: [ref], image_urls: [ref] })
				return { status: 200, json: { id: taskId, status: 'queued' } }
			}
			if (request.url === url) {
				assert.equal(request.headers?.Authorization, undefined)
				return { status: 200, arrayBuffer: png }
			}
			assert.equal(request.headers.Authorization, 'Bearer fixture')
			assert.equal(request.url, 'https://gateway.one-take-ai.com/v1/images/tasks/' + taskId)
			assert.equal(request.method, 'GET')
			return { status: 200, json: clock < start + 741000
				? { status: 'processing' }
				: { status: 'completed', data: [{ url }] } }
		}
		const submitted = await provider.generateImage('A vase', {
			modelId: apiModelId, aspectRatio: '16:9', imageSize: model.id.endsWith('2') ? '512' : '1K', refImages: [ref],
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
		const snapshot = { taskId, providerName: 'svnewapi', apiModelId, modelName: model.name, canvasPath: 'Test.canvas',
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
	const background = models.find(m => m.id === 'nano-banana-3').params.find(p => p.id === 'background')
	assert.equal(applyProviderOverride(background, 'svnewapi').hidden, true)
	assert.deepEqual(applyProviderOverride(background, 'gemini').options.map(o => o.value), ['auto', 'transparent'])
	let count = 0
	globalThis.__request = async () => { count++; return { status: 404, json: { error: 'not found' } } }
	await assert.rejects(() => provider.generateImage('x', { modelId: 'sv-nano-banana-3', background: 'transparent' }), /Transparent background/)
	await assert.rejects(() => provider.generateImage('x', { modelId: 'sv-nano-banana-2', refImages: Array(15).fill(url) }), /14 reference images/)
	assert.equal(count, 0)
	await assert.rejects(() => provider.generateImage('x', { modelId: 'sv-nano-banana-3' }))
	assert.equal(count, 1, 'Async-only route must not submit a second request')
	for (const [status, kind] of [['failed', 'terminal'], ['unrecognized', 'attention']]) {
		globalThis.__request = async () => ({ status: 200, json: { status, error: 'fixture' } })
		await assert.rejects(() => provider.checkImageStatus('sv-nano-banana-2', 'existing'), error => error.kind === kind)
	}
	console.log('Verified SVRouter Nano Banana 2 and 3 payloads, provider-only background, pause, restart and single-submit recovery.')
} finally {
	Date.now = now
	globalThis.window = originalWindow
	delete globalThis.__request
	await cleanup()
}
