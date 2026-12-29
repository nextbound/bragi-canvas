import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module: { APIMartProvider, buildApimartMidjourneyRequest, TaskQueue, BragiCanvas, timedOutApimartImage }, cleanup } = await testRuntime(`
	export { APIMartProvider } from './src/providers/apimart';
	export { buildApimartMidjourneyRequest } from './src/providers/apimart-midjourney';
	export { TaskQueue } from './src/task-queue';
	export { default as BragiCanvas, timedOutApimartImage } from './src/main';
`)
globalThis.window = { setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {} }
const styleImage = 'https://temp.bragi.now/style.png'
const niji7 = buildApimartMidjourneyRequest('Test', { version: 'niji-7', speed: 'turbo' }, [])
assert.deepEqual(niji7, { model: 'midjourney', prompt: 'Test', version: '7', niji: true, size: '1:1', speed: 'turbo' })
assert.deepEqual(buildApimartMidjourneyRequest('Test', { version: 'niji-8', speed: 'turbo', resolution: 'hd' }, [styleImage]), {
	model: 'midjourney', prompt: 'Test', version: '8', niji: true, size: '1:1', speed: 'fast', hd: true, image_urls: [styleImage],
})
assert.deepEqual(buildApimartMidjourneyRequest('Test', { version: 'v9' }, []), {
	model: 'midjourney', prompt: 'Test', version: '9', size: '1:1', speed: 'fast',
})
assert.deepEqual(buildApimartMidjourneyRequest('Test', { version: 'v9', resolution: 'hd', thinking: 'on', reference_kind: 'style' }, [styleImage]), {
	model: 'midjourney', prompt: 'Test', version: '9', size: '1:1', speed: 'fast', hd: true, thinking: true, sref: [styleImage],
})
assert.throws(() => buildApimartMidjourneyRequest('Test', { version: 'v9', speed: 'relax' }, []), /only supports Fast/)
assert.equal(buildApimartMidjourneyRequest('Test', { version: 'v8.2', thinking: 'on' }, []).thinking, undefined)
assert.throws(() => buildApimartMidjourneyRequest('Test --repeat 2', {}, []), /Bragi count control/)
assert.throws(() => buildApimartMidjourneyRequest('Test --r 2', {}, []), /Bragi count control/)

const paths = []
const start = Date.now()
let clock = start
const app = { vault: { adapter: {
	exists: async () => true,
	writeBinary: async path => { paths.push(path); clock += 500 },
} } }
const provider = new APIMartProvider('test-key', app, 'assets')
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]).buffer
const jpeg = new Uint8Array([255, 216, 255, 224]).buffer
const url = name => `https://example.com/${name}`
const response = (status, json = {}, arrayBuffer) => ({ status, json, arrayBuffer, headers: {} })
let submissions = 0
let statusReads = 0
let detailAvailable = true
let secondDownloadWorks = true
let pending = false
let failed = false
let fourImages = false
globalThis.__request = async options => {
	if (options.method === 'POST') {
		assert.equal(options.url, 'https://api.apimart.ai/v1/midjourney/generations')
		assert.equal(options.headers.Authorization, 'Bearer test-key')
		assert.deepEqual(JSON.parse(options.body), {
			model: 'midjourney', prompt: 'Clay fox', version: '8.2', size: '16:9', speed: 'fast', raw: true, sref: [styleImage], stylize: 250,
		})
		return response(200, { data: ++submissions === 1 ? [{ task_id: 'task_test' }] : { task_id: 'task_test' } })
	}
	if (options.url.endsWith('/tasks/task_test')) {
		clock += 1000
		if (++statusReads === 1) return response(503)
		if (pending) return response(200, { data: { status: 'queued' } })
		if (failed) return response(200, { data: { status: 'failed', message: 'Rejected' } })
		return response(200, { data: { status: 'completed', result: { images: [{ url: [url('grid')] }] } } })
	}
	if (options.url.endsWith('/midjourney/task_test')) return detailAvailable
		? response(200, { image_urls: fourImages ? ['first', 'second', 'third', 'fourth'].map(url) : [url('first'), url('second')], grid_image_url: url('grid') })
		: response(502)
	assert.equal(options.headers, undefined)
	if (options.url === url('second') && !secondDownloadWorks) return response(403)
	// The first URL finishes last. Keep the timestamp paired with its own file.
	if (options.url === url('first')) await new Promise(resolve => setImmediate(resolve))
	clock += 100
	return response(200, {}, options.url === url('second') ? jpeg : png)
}

const options = { modelId: 'midjourney', version: 'v8.2', refImages: [styleImage], reference_kind: 'style', style: 'raw', speed: 'fast', ar: '16:9', stylize: '250' }
const now = Date.now
let result
try {
	Date.now = () => clock
	const submitted = await provider.generateImage('Clay fox', options)
	assert.deepEqual(submitted, { done: false, taskId: 'task_test' })
	await assert.rejects(provider.checkImageStatus('midjourney', submitted.taskId), error => error.kind === 'retryable')
	result = await provider.checkImageStatus('midjourney', submitted.taskId)
} finally {
	Date.now = now
}
const outputs = [result, ...result.additionalImages]
assert.deepEqual(outputs.map(image => image.filePath), ['assets/mj_task_test_1.png', 'assets/mj_task_test_2.jpg'])
assert.deepEqual(paths, outputs.map(image => image.filePath).reverse())
assert.deepEqual(outputs.map(image => image.receivedAt - start), [2700, 2100])
assert.equal(submissions, 1)
assert.equal(statusReads, 2)

secondDownloadWorks = false
const partial = await provider.checkImageStatus('midjourney', 'task_test')
assert.deepEqual(partial.additionalImages, [])
assert.match(partial.warning, /Saved 1 of 2 Midjourney images \(task task_test\)/)

detailAvailable = false
const fallback = await provider.checkImageStatus('midjourney', 'task_test')
assert.match(fallback.filePath, /mj_task_test_1\.png$/)
assert.deepEqual(fallback.additionalImages, [])

const legacy = { type: 'text', bragiGenerationFailed: true, bragiGenError: 'APIMart Midjourney task task_test: APIMart: timed out after 600s' }
assert.deepEqual(timedOutApimartImage(legacy), { taskId: 'task_test', apiModelId: 'midjourney', modelName: 'Midjourney' })
assert.equal(timedOutApimartImage({ ...legacy, bragiGenError: legacy.bragiGenError.replace('timed out after 600s', 'task failed') }), undefined)
assert.equal(timedOutApimartImage({ ...legacy, bragiGenerationFailed: false }), undefined)

const plugin = new BragiCanvas()
Object.assign(plugin, { app, settings: { providers: { apimart: 'test-key' } } })
const source = { id: 'prompt', type: 'text', x: 0, y: 0, width: 250, height: 200 }
const placeholder = { ...source, id: 'result', x: 300 }
let data = { nodes: [source, placeholder], edges: [{ id: 'one', fromNode: 'prompt', toNode: 'result' }] }
const canvas = {
	nodes: new Map([['prompt', source], ['result', placeholder]]), getData: () => structuredClone(data),
	removeNode: node => canvas.nodes.delete(node.id), importData: next => { data = next }, requestSave: async () => {},
}
let queue = new TaskQueue()
try {
	Date.now = () => clock
	const sent = clock
	const snapshot = {
		taskId: 'task_test', providerName: 'apimart', apiModelId: 'midjourney', modelName: 'Midjourney',
		canvasPath: 'Test.canvas', outputDir: 'assets', sourceNodeId: source.id, placeholderNodeId: placeholder.id,
		startedAt: sent, bragiGenSentAt: sent, bragiGenVersion: '1.76.1', outputType: 'image',
	}
	pending = true
	await queue.addTask({ snapshot, canvas, placeholder, sourceNode: source, provider: plugin.buildTaskProvider(snapshot) })
	await queue.pollAll()
	assert.equal(queue.getSnapshots()[0].state, 'polling')
	clock = sent + 600000
	await queue.pollAll()
	assert.equal(queue.getSnapshots()[0].state, 'needs-attention')
	assert.match(placeholder.presentation.detail, /10 minutes/)
	const saved = JSON.parse(JSON.stringify(queue.getSnapshots()))
	queue.stop()
	queue = new TaskQueue()
	queue.restore(saved)
	queue.bindCanvas(canvas, 'Test.canvas', task => plugin.buildTaskProvider(task))
	clock = sent + 741000
	pending = false
	detailAvailable = secondDownloadWorks = fourImages = true
	const reads = statusReads
	await queue.pollAll()
	assert.equal(statusReads, reads)
	placeholder.presentation.onResume()
	let downloaded
	queue.onChange = () => {
		if (queue.getSnapshots()[0]?.filePath) downloaded = JSON.parse(JSON.stringify(queue.getSnapshots()))
	}
	await queue.pollAll()
	assert.equal(statusReads, reads + 1)
	assert.equal(queue.activeCount, 0)
	assert.equal(downloaded[0].additionalImages.length, 3)
	assert.equal(data.edges.length, 4)
	assert.deepEqual(data.nodes.slice(1).map(n => n.file), [1, 2, 3, 4].map(i => `assets/mj_task_test_${i}.${i === 2 ? 'jpg' : 'png'}`))
	assert.ok(data.nodes.slice(1).every(n => n.bragiGenSentAt === sent && n.bragiGenReceivedAt > sent + 741000))
	assert.equal(new Set(data.nodes.map(n => [n.x, n.y].join(','))).size, 5)
	queue.restore(downloaded)
	queue.bindCanvas(canvas, 'Test.canvas', () => null)
	await queue.pollAll()
	assert.equal(data.edges.length, 4)
	assert.equal(data.nodes.length, 5)
	assert.equal(statusReads, reads + 1)
	failed = true
	await assert.rejects(provider.checkImageStatus('midjourney', 'task_test'), error => error.kind === 'terminal' && /task_test.*Rejected/.test(error.message))
	assert.equal(submissions, 1)
} finally {
	Date.now = now
	queue.stop()
	await cleanup()
}
console.log('APIMart Midjourney submission, pause, restart, resume and candidate checks passed.')
