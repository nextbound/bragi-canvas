import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
	export { default as BragiCanvas } from './src/main';
	export { createMcpToolRegistry } from './src/mcp-tool-registry';
	export { APIMartProvider } from './src/providers/apimart';
`)

const id = 'kling-v4-long-image'
const mode = 'image-ref-to-image'
const prompt = 'Create a product detail image for a canvas tote.'
const imageUrl = 'https://result.invalid/detail.png'
const relayUrls = [1, 2, 3].map(index => `https://temp.bragi.now/product-${index}.png`)
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1cAAAAASUVORK5CYII=', 'base64')).buffer

function makeCanvas() {
	const nodes = new Map()
	let edges = []
	const canvas = {
		nodes,
		getData: () => ({ nodes: [...nodes.values()].map(node => node.getData()), edges }),
		getEdgesForNode: node => edges.filter(edge => edge.toNode === node.id).map(edge => ({
			from: { node: nodes.get(edge.fromNode) }, to: { node }, getData: () => edge,
		})),
		createTextNode: ({ pos, size }) => addNode({ id: 'placeholder', type: 'text', ...pos, ...size }),
		removeNode: node => nodes.delete(node.id),
		importData: data => {
			edges = data.edges
			for (const node of data.nodes) if (!nodes.has(node.id)) addNode(node)
		},
		requestFrame: async () => {},
		requestSave: async () => {},
	}
	function addNode(data) {
		const node = { canvas, id: data.id, getData: () => data, setData: next => { data = next } }
		nodes.set(data.id, node)
		return node
	}
	const source = addNode({ id: 'prompt', type: 'text', text: prompt, x: 0, y: 0, width: 300, height: 200 })
	function connect(files, order) {
		edges = files.map((file, index) => {
			const node = addNode({ id: `ref-${index}`, type: 'file', file, x: -400, y: index * 210, width: 300, height: 200 })
			return { fromNode: node.id, toNode: source.id, toEnd: 'arrow' }
		})
		source.setData({ ...source.getData(), bragiImageOrder: order })
	}
	return { canvas, source, connect }
}

const originalWindow = globalThis.window
globalThis.window = { setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {} }

try {
	const { APIMartProvider, BragiCanvas, createMcpToolRegistry } = runtime.module
	const writes = []
	const reads = []
	const { canvas, source, connect } = makeCanvas()
	const app = {
		workspace: { getLeavesOfType: () => [{ view: { canvas, file: { path: 'test.canvas' } } }] },
		vault: { adapter: {
			exists: async () => true,
			readBinary: async path => { reads.push(path); return png },
			writeBinary: async (path, bytes) => writes.push({ path, bytes }),
		} },
	}
	const plugin = new BragiCanvas()
	plugin.app = app
	plugin.saveData = async () => {}
	plugin.settings = {
		providers: { apimart: 'test-only' }, modelPrefs: {}, providerModelPrefs: {}, modelOrder: {},
		apiModelIdOverrides: {}, generatedAssets: [], knownCanvases: [],
	}
	const tools = createMcpToolRegistry({
		getCanvas: () => canvas, app, getSettings: () => plugin.settings,
		runGeneration: (node, result) => plugin.executeGeneration(node, result),
	})
	const listModels = tools.find(tool => tool.name === 'list_models').handler
	const generate = tools.find(tool => tool.name === 'generate').handler
	const payload = result => JSON.parse(result.content[0].text)
	const listed = () => payload(listModels({ type: 'image' })).find(model => model.id === id)
	assert.equal(listed(), undefined)
	plugin.settings.modelPrefs[id] = { enabled: true, selectedProvider: 'apimart' }
	assert.equal(listed(), undefined, 'The APIMart model connection must also be explicit')
	plugin.settings.providerModelPrefs.apimart = { [id]: true }
	plugin.settings.providers.apimart = ''
	assert.equal(listed(), undefined, 'APIMart must be configured')
	plugin.settings.providers.apimart = 'test-only'
	assert.deepEqual(listed().modes, [mode])
	assert.equal(listed().provider, 'apimart')
	assert.deepEqual(listed().params.map(param => [param.id, param.default, param.options.map(option => option.value)]), [
		['length', 'medium', ['short', 'medium', 'long']], ['resolution', '1K', ['1K', '2K']],
	])
	const args = { nodeId: source.id, modelId: id, batchCount: 1 }
	const files = ['front.png', 'side.png', 'label.png', 'extra.png']
	globalThis.__request = async () => assert.fail('Invalid inputs must not upload or submit')
	for (const count of [0, 4]) {
		connect(files.slice(0, count))
		await assert.rejects(generate(args), /1 to 3 product reference images/)
	}
	for (const media of ['video.mp4', 'sound.mp3', 'spec.pdf']) {
		connect([files[0], media])
		await assert.rejects(generate(args), /only product images/)
	}
	connect(files.slice(0, 1))
	await assert.rejects(generate({ ...args, mode: 'text-to-image' }), /not supported/)
	await assert.rejects(generate({ ...args, params: { length: 'extra-long' } }), /length must be/)
	await assert.rejects(generate({ ...args, params: { resolution: '4K' } }), /resolution must be/)
	assert.equal(canvas.nodes.has('placeholder'), false)
	assert.deepEqual(reads, [])

	const provider = new APIMartProvider('test-only', app, 'assets')
	await assert.rejects(provider.generateImage(' \n ', { modelId: id, refImages: relayUrls }), /requires a product prompt/)
	for (const refImages of [[], [...relayUrls, relayUrls[0]], [relayUrls[0], ' ']]) {
		await assert.rejects(provider.generateImage(prompt, { modelId: id, refImages }), /1 to 3 product reference images/)
	}

	const submissions = []
	let pollCount = 0
	let uploadCount = 0
	globalThis.__request = async request => {
		if (request.url.startsWith('https://temp.bragi.now/upload')) {
			assert.equal(request.method, 'POST')
			assert.ok(uploadCount < relayUrls.length)
			return { status: 200, json: { url: relayUrls[uploadCount++] } }
		}
		if (request.url === 'https://api.apimart.ai/v1/images/generations') {
			assert.equal(request.method, 'POST')
			submissions.push(JSON.parse(request.body))
			pollCount = 0
			return { status: 200, json: { data: [{ task_id: 'image-task' }] } }
		}
		if (request.url === 'https://api.apimart.ai/v1/tasks/image-task') {
			assert.equal(request.method, 'GET')
			return { status: 200, json: { data: pollCount++ === 0 ? { status: 'pending' } : {
				status: 'completed', result: { images: [{ url: [imageUrl, 'https://result.invalid/extra.png'] }] },
			} } }
		}
		assert.equal(request.url, imageUrl)
		assert.equal(request.headers?.Authorization, undefined)
		return { status: 200, arrayBuffer: png }
	}
	function expectedBody(image_urls, length = 'medium', resolution = '1K') {
		return { model: id, skill: 'ecommerce', prompt, image_urls, length, resolution }
	}
	async function completeImage(text, params) {
		const pending = await provider.generateImage(text, params)
		assert.deepEqual(pending, { done: false, taskId: 'image-task' })
		assert.equal(pollCount, 0)
		assert.deepEqual(await provider.checkImageStatus(params.modelId, pending.taskId), pending)
		return provider.checkImageStatus(params.modelId, pending.taskId)
	}
	const orderedUrls = [relayUrls[2], relayUrls[0], relayUrls[1]]
	for (const length of ['short', 'medium', 'long']) {
		for (const resolution of ['1K', '2K']) {
			const { filePath } = await completeImage(`  ${prompt}\n`, {
				modelId: id, refImages: orderedUrls, length, resolution,
				aspectRatio: '16:9', webpage_url: 'https://example.invalid/product', skill: 'webpage',
				image_with_roles: 'ignored', n: 4,
			})
			assert.deepEqual(submissions.at(-1), expectedBody(orderedUrls, length, resolution))
			assert.equal(pollCount, 2)
			assert.equal(filePath, 'assets/apimart_img_image-task.png')
		}
	}
	await completeImage(prompt, { modelId: id, refImages: relayUrls.slice(0, 2) })
	assert.deepEqual(submissions.at(-1), expectedBody(relayUrls.slice(0, 2)))

	let completion
	const runSingle = plugin.runSingleGeneration.bind(plugin)
	plugin.runSingleGeneration = (...input) => { completion = runSingle(...input); return completion }
	for (const count of [1, 3]) {
		const orderedFiles = files.slice(0, count).reverse()
		connect(files.slice(0, count), orderedFiles)
		reads.length = 0
		uploadCount = 0
		const before = new Set(canvas.nodes.keys())
		const started = payload(await generate(args))
		assert.equal(started.mode, mode)
		assert.equal(started.expectedOutputType, 'image')
		assert.deepEqual(started.placeholderIds, ['placeholder'])
		await completion
		assert.equal(plugin.taskQueue.activeCount, 1)
		await plugin.taskQueue.pollAll()
		await plugin.taskQueue.pollAll()
		assert.equal(plugin.taskQueue.activeCount, 0)
		assert.deepEqual(reads, orderedFiles)
		assert.equal(uploadCount, count)
		assert.deepEqual(submissions.at(-1), expectedBody(relayUrls.slice(0, count)))
		const [output] = canvas.getData().nodes.filter(node => !before.has(node.id))
		assert.equal(output.file, writes.at(-1).path)
		assert.ok(canvas.getData().edges.some(edge => edge.fromNode === source.id && edge.toNode === output.id))
		assert.equal(output.id, 'placeholder')
		canvas.removeNode(canvas.nodes.get(output.id))
	}

	await completeImage(prompt, { modelId: 'gpt-image-2-official', aspectRatio: '4:3', imageSize: '2K', quality: 'high', refImages: [relayUrls[0]] })
	assert.deepEqual(submissions.at(-1), {
		model: 'gpt-image-2-official', prompt, size: '4:3', resolution: '2k', n: 1, quality: 'high', image_urls: [relayUrls[0]],
	})
	assert.equal(submissions.length, 10)
	assert.equal(writes.length, submissions.length)
	assert.ok(writes.every(({ bytes }) => Buffer.from(bytes).equals(Buffer.from(png))))
	console.log('APIMart Kling long image passed: opt-in MCP, ordered Relay uploads, 0/4 rejected, 1/2/3 accepted, all six controls, async PNG, and GPT Image 2 regression.')
} finally {
	globalThis.window = originalWindow
	delete globalThis.__request
	await runtime.cleanup()
}
