import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
	export { default as BragiCanvas } from './src/main';
	export { createMcpToolRegistry } from './src/mcp-tool-registry';
	export { getEnabledModels, getModelById, isApiModelIdEditable } from './src/models';
	export { getConnectedConfiguredProviderIds } from './src/provider-model-prefs';
	export { APIMartProvider } from './src/providers/apimart';
`)

const modelId = 'muse-image-ext'
const prompt = 'Paint a quiet harbor.'
const submitUrl = 'https://api.apimart.ai/v1/images/generations'
const relayUpload = 'https://temp.bragi.now/upload'
const publicUrls = Array.from({ length: 10 }, (_, index) => `https://cdn.bragi.now/ref-${index}`)
const resultUrl = 'https://fixture.invalid/result?download=1'
const webp = Uint8Array.from(Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==', 'base64')).buffer
const pngHeader = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const jpegHeader = [0xff, 0xd8, 0xff]
const ratios = ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']
const defaultBody = { model: modelId, prompt, n: 1 }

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
		const node = {
			canvas, id: data.id, getData: () => data, setData: next => { data = next },
			setText: text => { data = { ...data, text } },
		}
		nodes.set(data.id, node)
		return node
	}
	const source = addNode({ id: 'source', type: 'text', text: `  ${prompt}\n`, x: 0, y: 0, width: 300, height: 200 })
	function connect(files, order = [...files].reverse()) {
		edges = files.map((file, index) => {
			const node = addNode({ id: `ref-${index}`, type: 'file', file, x: -400, y: index * 210, width: 300, height: 200 })
			return { fromNode: node.id, toNode: source.id, toEnd: 'arrow' }
		})
		source.setData({ ...source.getData(), bragiImageOrder: order })
	}
	return { canvas, source, connect }
}

const restore = { window: globalThis.window, Image: globalThis.Image, createEl: globalThis.createEl }
const originalConsoleError = console.error
globalThis.window = { setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {} }

try {
	const { BragiCanvas, APIMartProvider, createMcpToolRegistry, getEnabledModels, getModelById,
		isApiModelIdEditable, getConnectedConfiguredProviderIds } = runtime.module
	const { canvas, source, connect } = makeCanvas()
	const requests = [], reads = [], writes = [], expectedErrors = []
	const files = new Map()
	const paths = publicUrls.map((_, index) => `refs/image-${index}.${index === 1 ? 'jpg' : 'png'}`)
	function setImage(index, size = 32, reportedSize = size) {
		const bytes = new Uint8Array(size)
		if (size) bytes.set(index === 1 ? jpegHeader : pngHeader)
		const path = paths[index]
		files.set(path, { path, bytes: bytes.buffer, stat: { size: reportedSize } })
	}
	paths.forEach((_, index) => setImage(index))
	const app = {
		workspace: { getLeavesOfType: () => [{ view: { canvas, file: { path: 'fixture.canvas' } } }] },
		vault: {
			getFileByPath: path => files.get(path),
			readBinary: async file => { reads.push(file.path); return file.bytes },
			adapter: {
				exists: async () => true,
				writeBinary: async (path, bytes) => writes.push({ path, bytes }),
			},
		},
	}
	const plugin = new BragiCanvas()
	const existingModelId = 'gpt-image-2'
	const settings = {
		providers: { apimart: 'fixture', openai: 'fixture' },
		modelPrefs: { [existingModelId]: { enabled: true, selectedProvider: 'openai' } },
		providerModelPrefs: { openai: { [existingModelId]: true } }, modelOrder: {},
		apiModelIdOverrides: {}, generatedAssets: [], knownCanvases: [],
	}
	Object.assign(plugin, { app, settings, saveData: async () => {} })
	let completion
	const runSingle = plugin.runSingleGeneration.bind(plugin)
	plugin.runSingleGeneration = (...input) => { completion = runSingle(...input); return completion }
	const tools = createMcpToolRegistry({
		getCanvas: () => canvas, app, getSettings: () => settings,
		runGeneration: (node, result) => plugin.executeGeneration(node, result),
	})
	const decode = response => JSON.parse(response.content[0].text)
	const list = () => decode(tools.find(tool => tool.name === 'list_models').handler({ type: 'image' }))
	const enabled = () => getEnabledModels('image', [], settings.modelPrefs, model => getConnectedConfiguredProviderIds(settings, model))
	const generate = tools.find(tool => tool.name === 'generate').handler
	const args = { nodeId: source.id, modelId }
	const baseline = list()
	assert.deepEqual(baseline.map(model => [model.id, model.provider]), [[existingModelId, 'openai']])
	assert.deepEqual(enabled().map(model => model.id), [existingModelId])
	const model = getModelById(modelId)
	assert.deepEqual(model.supportedProviders, { apimart: { apiModelId: modelId } })
	assert.equal(isApiModelIdEditable(model, 'apimart'), false)
	await assert.rejects(() => generate(args), /not enabled/)
	settings.modelPrefs[modelId] = { enabled: true, selectedProvider: 'apimart' }
	assert.deepEqual(list(), baseline)
	assert.deepEqual(enabled().map(model => model.id), [existingModelId])
	await assert.rejects(() => generate(args), /No configured provider/)
	settings.providerModelPrefs.apimart = { [modelId]: true }
	settings.providers.apimart = ''
	assert.deepEqual(list(), baseline)
	assert.deepEqual(enabled().map(model => model.id), [existingModelId])
	settings.providers.apimart = 'fixture'
	const listed = list().find(entry => entry.id === modelId)
	assert.equal(listed.provider, 'apimart')
	assert.deepEqual(listed.modes, ['text-to-image'])
	assert.deepEqual(listed.params.map(param => [param.id, param.default, param.options.map(option => option.value)]), [
		['aspectRatio', 'auto', ratios],
	])
	assert.equal(enabled().some(model => model.id === modelId), true)
	assert.deepEqual(list().filter(entry => entry.id !== modelId), baseline)

	let nextTask = 0
	let activeTask
	let taskModel
	let pollCount
	let failTask = false
	let missingId = false
	globalThis.__request = async request => {
		const { url, method, body } = request
		requests.push({ url, method, body, contentType: request.headers?.['Content-Type'] })
		if (url.startsWith(`${relayUpload}?`)) {
			assert.equal(method, 'POST')
			const upload = requests.filter(call => call.url.startsWith(relayUpload)).length - 1
			return { status: 200, json: { url: publicUrls[upload] } }
		}
		if (url === submitUrl) {
			assert.equal(method, 'POST')
			if (missingId) return { status: 200, json: { data: [{ id: 'ignored', url: resultUrl }] } }
			activeTask = `task-${++nextTask}`
			taskModel = JSON.parse(body).model
			pollCount = 0
			return { status: 200, json: { data: [{ task_id: activeTask }] } }
		}
		if (url === `https://api.apimart.ai/v1/tasks/${activeTask}`) {
			assert.equal(method, 'GET')
			if (failTask) return { status: 200, json: { data: { status: 'failed', error: 'Fixture failure' } } }
			pollCount++
			if (taskModel === modelId && pollCount === 1) return { status: 503, headers: {} }
			if (pollCount === 2) return { status: 200, json: { data: { status: 'pending' } } }
			return { status: 200, json: { data: { status: 'completed', result: { images: [{ url: [resultUrl, 'https://fixture.invalid/extra'] }] } } } }
		}
		assert.equal(url, resultUrl)
		assert.equal(request.headers?.Authorization, undefined, 'Download the result without provider authorization')
		return { status: 200, headers: { 'Content-Type': 'application/octet-stream' }, arrayBuffer: webp }
	}
	const provider = new APIMartProvider('fixture', app, 'assets')
	const ignoredParams = {
		resolution: '2K', imageSize: '4K', format: 'png', duration: 10, audio: true, video: 'ignored', pdf: 'ignored',
		size: '21:9', quality: 'high', output_format: 'png', n: 4, seed: 3,
	}
	for (const aspectRatio of ratios) {
		requests.length = 0
		const pending = await provider.generateImage(`  ${prompt}\n`, { ...ignoredParams, modelId, aspectRatio })
		assert.deepEqual(JSON.parse(requests[0].body), {
			...defaultBody, ...(aspectRatio === 'auto' ? {} : { aspect_ratio: aspectRatio }),
		})
		assert.equal(requests.length, 1)
		await assert.rejects(provider.checkImageStatus(modelId, pending.taskId), error => error.kind === 'retryable')
		assert.deepEqual(await provider.checkImageStatus(modelId, pending.taskId), pending)
		const { filePath } = await provider.checkImageStatus(modelId, pending.taskId)
		const taskUrl = `https://api.apimart.ai/v1/tasks/${activeTask}`
		assert.deepEqual(requests.map(call => call.url), [submitUrl, taskUrl, taskUrl, taskUrl, resultUrl])
		assert.match(filePath, /^assets\/apimart_muse_task-\d+\.webp$/)
		assert.deepEqual(writes.at(-1), { path: filePath, bytes: webp })
	}
	requests.length = 0
	for (const refImages of [publicUrls, [' '], [42], 'malformed', null]) {
		await assert.rejects(() => provider.generateImage(prompt, { modelId, refImages }), /up to 9 valid/)
	}
	for (const ref of ['data:image/png;base64,AAAA', relayUpload, `${relayUpload}?ext=png`, 'https://cdn.bragi.now.evil.invalid/image.png']) {
		await assert.rejects(() => provider.generateImage(prompt, { modelId, refImages: [ref] }), /Bragi Relay asset URLs/)
	}
	for (const key of ['refVideos', 'refAudios', 'refPdfs']) {
		await assert.rejects(() => provider.generateImage(prompt, { modelId, [key]: [publicUrls[0]] }), /only image references/)
	}
	await assert.rejects(() => provider.generateImage(' \n ', { modelId }), /requires a prompt/)
	assert.equal(requests.length, 0)

	async function runCanvas(count, params) {
		const ordered = paths.slice(0, count).reverse()
		connect(paths.slice(0, count), ordered)
		requests.length = 0
		reads.length = 0
		const priorNodes = new Set(canvas.nodes.keys())
		const started = decode(await generate({ ...args, params }))
		assert.equal(started.mode, 'text-to-image')
		assert.equal(started.expectedOutputType, 'image')
		assert.deepEqual(started.placeholderIds, ['placeholder'])
		await completion
		assert.equal(plugin.taskQueue.activeCount, 1)
		await plugin.taskQueue.pollAll()
		const [retry] = plugin.taskQueue.getSnapshots()
		assert.equal(retry.state, 'retrying')
		plugin.taskQueue.resume('placeholder', 'fixture.canvas')
		await plugin.taskQueue.pollAll()
		await plugin.taskQueue.pollAll()
		assert.equal(plugin.taskQueue.activeCount, 0)
		assert.deepEqual(reads, ordered)
		assert.deepEqual(requests.slice(0, count).map(call => call.body), ordered.map(path => files.get(path).bytes))
		assert.deepEqual(requests.slice(0, count).map(call => call.contentType), ordered.map(path => path.endsWith('.jpg') ? 'image/jpeg' : 'image/png'))
		assert.equal(requests[count].url, submitUrl)
		assert.deepEqual(JSON.parse(requests[count].body), {
			...defaultBody, ...(params?.aspectRatio ? { aspect_ratio: params.aspectRatio } : {}),
			...(count ? { image_urls: publicUrls.slice(0, count) } : {}),
		})
		const [output, ...extra] = canvas.getData().nodes.filter(node => !priorNodes.has(node.id))
		assert.equal(extra.length, 0)
		assert.equal(output.file, writes.at(-1).path)
		assert.match(output.file, /\.webp$/)
		assert.ok(canvas.getData().edges.some(edge => edge.fromNode === source.id && edge.toNode === output.id))
		assert.equal(output.id, 'placeholder')
		canvas.removeNode(canvas.nodes.get(output.id))
	}
	await runCanvas(0)
	await runCanvas(1, { aspectRatio: '3:2', resolution: 'ignored' })
	await runCanvas(9)
	const maxBytes = 11 * 1024 * 1024
	setImage(1, maxBytes - 32)
	await runCanvas(2)

	requests.length = 0
	reads.length = 0
	connect(paths)
	await assert.rejects(() => generate(args), /up to 9 valid/)
	for (const file of ['clip.mp4', 'sound.wav', 'spec.pdf', 'unknown.mkv']) {
		connect([paths[0], file])
		await assert.rejects(() => generate(args), /only image references/)
	}
	connect([paths[0]])
	await assert.rejects(() => generate({ ...args, mode: 'image-ref-to-image' }), /not supported/)
	for (const aspectRatio of ['21:9', 'Auto', 1]) {
		await assert.rejects(() => generate({ ...args, params: { aspectRatio } }), /ratio must be/)
	}
	source.setData({ ...source.getData(), text: '   ' })
	await assert.rejects(() => generate(args), /no prompt text/)
	source.setData({ ...source.getData(), text: prompt })
	assert.equal(canvas.nodes.has('placeholder'), false)
	assert.deepEqual(reads, [])
	assert.deepEqual(requests, [])

	console.error = (label, error) => expectedErrors.push({ label, error })
	async function assertNoUpload(error, expectedReads) {
		reads.length = 0
		await generate(args)
		await completion
		const placeholder = canvas.nodes.get('placeholder')
		assert.match(placeholder.getData().bragiGenError, error)
		assert.match(expectedErrors.at(-1).error.message, error)
		assert.deepEqual(reads, expectedReads)
		assert.deepEqual(requests, [])
		canvas.removeNode(placeholder)
	}
	connect(paths.slice(0, 2))
	setImage(0, 33)
	await assertNoUpload(/11 MiB/, [paths[1]])
	setImage(0, 33, 32)
	await assertNoUpload(/11 MiB/, [paths[1], paths[0]])
	setImage(0)
	setImage(1)
	files.get(paths[0]).bytes = new TextEncoder().encode('%PDF-1.7').buffer
	await assertNoUpload(/could not be recognized as an image/, [paths[1], paths[0]])
	setImage(0, 0)
	await assertNoUpload(/missing or empty/, [paths[1]])
	files.delete(paths[0])
	await assertNoUpload(/missing or empty/, [paths[1]])
	console.error = originalConsoleError

	// A non-PNG/JPEG reference is normalized by the shared helper before relay upload.
	const sourceWebp = 'refs/input.webp'
	const normalized = Uint8Array.from(pngHeader).buffer
	files.set(sourceWebp, { path: sourceWebp, bytes: webp, stat: { size: webp.byteLength } })
	globalThis.Image = class {
		naturalWidth = 1
		naturalHeight = 1
		set src(_) { queueMicrotask(() => this.onload()) }
	}
	globalThis.createEl = tag => {
		assert.equal(tag, 'canvas')
		return { getContext: () => ({ drawImage() {} }), toBlob: callback => callback(new Blob([normalized], { type: 'image/png' })) }
	}
	connect([sourceWebp])
	await generate(args)
	await completion
	assert.equal(requests[0].url, `${relayUpload}?ext=png`)
	assert.equal(requests[0].contentType, 'image/png')
	assert.deepEqual(requests[0].body, normalized)
	assert.deepEqual(JSON.parse(requests[1].body), { ...defaultBody, image_urls: [publicUrls[0]] })

	requests.length = 0
	missingId = true
	await assert.rejects(() => provider.generateImage(prompt, { modelId }), /no task_id/)
	assert.deepEqual(requests.map(call => call.url), [submitUrl])
	missingId = false

	requests.length = 0
	failTask = true
	const failed = await provider.generateImage(prompt, { modelId })
	await assert.rejects(() => provider.checkImageStatus(modelId, failed.taskId), /Muse Image task task-\d+: .*Fixture failure/)
	assert.deepEqual(requests.map(call => call.method), ['POST', 'GET'])
	failTask = false

	requests.length = 0
	const gpt = await provider.generateImage(prompt, { modelId: 'gpt-image-2-official', aspectRatio: '4:3', imageSize: '2K', quality: 'high' })
	assert.deepEqual(JSON.parse(requests[0].body), {
		model: 'gpt-image-2-official', prompt, size: '4:3', resolution: '2k', n: 1, quality: 'high',
	})
	await provider.checkImageStatus('gpt-image-2-official', gpt.taskId)
	assert.equal(writes.at(-1).path, `assets/apimart_img_${gpt.taskId}.webp`)
	console.log('Muse Image passed offline opt-in, Canvas ordering, original-byte limits, media guards, payload, task polling, and WebP persistence checks.')
} finally {
	delete globalThis.__request
	Object.assign(globalThis, restore)
	console.error = originalConsoleError
	await runtime.cleanup()
}
