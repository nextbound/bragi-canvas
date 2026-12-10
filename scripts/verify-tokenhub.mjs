import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module: runtime, cleanup } = await testRuntime(`
	export * from './src/providers/tokenhub'
	export { getProvider } from './src/providers/registry'
	export { ALL_MODELS, isApiModelIdEditable } from './src/models'
	export { connectProviderToModel, getRefDelivery } from './src/provider-model-prefs'
	export { createMcpToolRegistry } from './src/mcp-tool-registry'
	export { migrateSettings } from './src/settings-migrations'
	export { readProviderCredentials } from './src/provider-credentials'
	export { TaskQueue } from './src/task-queue'
	export { default as BragiCanvas } from './src/main'
`)
const { ALL_MODELS, BragiCanvas, TaskQueue, buildWandVegaRequest, connectProviderToModel, createMcpToolRegistry, getProvider, getRefDelivery,
	isApiModelIdEditable, migrateSettings, readProviderCredentials, validateWandVegaRequest } = runtime

const ids = ['wand-vega-video-1.0-lite', 'wand-vega-video-1.0-pro', 'wand-vega-video-1.5-lite', 'wand-vega-video-1.5-pro', 'wand-vega-video-1.0-max']
const [lite10, pro10, lite15, pro15, max10] = ids
const standardModes = ['text-to-video', 'first-frame', 'first-last-frame', 'reference-to-video']
const origin = 'https://tokenhub-intl.tencentcloudmaas.com'
const tasks = `${origin}/v1/wand/vega-videos/tasks`
const key = 'fixture-tokenhub-key'
const auth = { Authorization: `Bearer ${key}` }
const image = 'https://relay.example.com/frame.png'
const otherImage = 'https://relay.example.com/next.jpg'
const video = 'https://relay.example.com/clip.mp4'
const audio = 'https://relay.example.com/clip.wav'
const outputUrl = 'https://video.example.com/result.mp4?signature=fixture'
const outputDir = '_bragi/assets'
const files = new Map()
const adapter = {
	exists: async path => files.has(path),
	mkdir: async path => { files.set(path, null) },
	writeBinary: async (path, bytes) => { files.set(path, bytes) },
}
const app = { vault: { adapter } }
const spec = getProvider('tokenhub')
const requests = []
let respond
globalThis.__request = async options => {
	requests.push(options)
	assert.ok(respond, 'Unexpected request')
	return respond(options)
}
globalThis.window.setInterval = () => 1
globalThis.window.clearInterval = () => {}

function body(id, params = {}, prompt = '  A camera pan  ') {
	return buildWandVegaRequest(id, prompt, { modelId: id, ...params })
}

function makeCanvas(nodes, refs = []) {
	let data = { nodes, edges: [] }
	const canvas = {
		nodes: new Map(),
		getEdgesForNode: node => node.id === 'source' ? refs.map(id => ({
			from: { node: canvas.nodes.get(id) }, to: { node }, toEnd: 'arrow',
		})) : [],
		getData: () => structuredClone(data),
		requestFrame: async () => {},
		requestSave: async () => {},
		removeNode: node => canvas.nodes.delete(node.id),
		importData: next => { data = next },
		createTextNode: ({ text, pos, size }) => {
			const node = { id: 'placeholder', type: 'text', text, ...pos, ...size }
			data.nodes.push(node)
			return addRuntimeNode(node)
		},
	}
	function addRuntimeNode(node) {
		const runtimeNode = { id: node.id, text: node.text, canvas, getData: () => node, setData: next => Object.assign(node, next) }
		canvas.nodes.set(node.id, runtimeNode)
		return runtimeNode
	}
	nodes.forEach(addRuntimeNode)
	return canvas
}

try {
	// Keep the full catalog available for opt-in without changing prior settings.
	const previous = {
		settingsSchemaVersion: 18,
		migrationProviders_1_9: true,
		providers: { gemini: 'fixture-gemini', pika: 'fixture-pika' },
		modelPrefs: { 'magi-2': { enabled: true, selectedProvider: 'pika' } },
		providerModelPrefs: { pika: { 'magi-2': true } },
	}
	const { settings } = migrateSettings(previous, undefined, { strict: true })
	assert.equal(settings.settingsSchemaVersion, 19)
	assert.equal(settings.providers.tokenhub, '')
	for (const [name, value] of Object.entries(previous.providers)) assert.equal(settings.providers[name], value)
	assert.deepEqual(settings.modelPrefs, previous.modelPrefs)
	assert.deepEqual(settings.providerModelPrefs, previous.providerModelPrefs)
	assert.equal(spec.isConfigured(settings), false)
	const unconfigured = spec.makeVideo({ settings, app, outputDir })
	await assert.rejects(() => unconfigured.generateVideo('A camera pan', { modelId: lite10 }, { catalogModelId: lite10 }), /Configure a TokenHub API key/)
	await assert.rejects(() => unconfigured.checkStatus('fixture-task'), error => error.kind === 'attention' && /Restore the TokenHub API key/.test(error.message))
	assert.equal(requests.length, 0)
	assert.equal(migrateSettings({ providers: { tokenhub: 123 } }, undefined, { strict: true }).valid, false)
	const parsed = readProviderCredentials({ providers: { tokenhub: key } })
	assert.deepEqual(parsed, { names: ['TokenHub'], values: { tokenhub: key } })

	const models = ALL_MODELS.filter(model => model.supportedProviders.tokenhub)
	assert.deepEqual(models.map(model => model.id), ids)
	const oldImport = migrateSettings({ providers: { tokenhub: key } }).settings
	assert.ok(models.every(model => !oldImport.modelPrefs[model.id] && !oldImport.providerModelPrefs.tokenhub?.[model.id]))
	settings.providers.tokenhub = key
	assert.equal(spec.isConfigured(settings), true)
	const provider = spec.makeVideo({ settings, app, outputDir })
	for (const model of models) {
		assert.equal(model.supportedProviders.tokenhub.apiModelId, model.id)
		assert.equal(isApiModelIdEditable(model, 'tokenhub'), false)
		assert.deepEqual(model.modes, model.id === max10 ? ['text-to-video', 'reference-to-video'] : standardModes)
		for (const modality of ['image', 'video', 'audio']) assert.equal(getRefDelivery(model, 'tokenhub', modality).delivery, 'relay')
		respond = async options => {
			assert.equal(options.url, tasks)
			assert.equal(options.method, 'POST')
			assert.deepEqual(options.headers, { ...auth, 'Content-Type': 'application/json' })
			assert.deepEqual(JSON.parse(options.body), {
				model: model.id, content: [{ type: 'text', text: 'A camera pan' }],
				resolution: model.id === lite10 ? '768P' : '720P', ratio: 'adaptive', duration: 5,
			})
			return { status: 201, json: { id: model.id, status: 'queued' } }
		}
		assert.deepEqual(await provider.generateVideo('A camera pan', { modelId: model.id }, { catalogModelId: model.id }),
			{ done: false, taskId: model.id })
	}
	assert.equal(requests.length, 5)

	for (const [id, min, max] of [[lite10, 4, 15], [pro10, 4, 15], [lite15, 2, 30], [pro15, 4, 30], [max10, 4, 15]]) {
		for (const duration of [min, max]) assert.equal(body(id, { duration }).duration, duration)
		for (const duration of [min - 1, max + 1, 4.5, '5 seconds', '05', null, true, Infinity]) {
			assert.throws(() => body(id, { duration }), /duration/)
		}
		if (id === lite10) assert.throws(() => body(id, { duration: -1 }), /duration/)
		else assert.equal(body(id, { duration: '-1' }).duration, -1)
		const expected = ['480P', id === lite10 ? '768P' : '720P', '1080P', '2K', '4K']
		for (const resolution of expected) assert.equal(body(id, { resolution }).resolution, resolution)
		for (const resolution of [id === lite10 ? '720P' : '768P', '720p', 'draft', '8K', null]) {
			assert.throws(() => body(id, { resolution }), /resolution/)
		}
		const ratios = ['16:9', '4:3', '1:1', '3:4', '9:16', 'adaptive', ...(id === lite15 ? [] : ['21:9'])]
		for (const ratio of ratios) assert.equal(body(id, { ratio }).ratio, ratio)
		assert.throws(() => body(id, { ratio: '3:2' }), /ratio/)
	}
	assert.throws(() => body(lite15, { ratio: '21:9' }), /ratio/)
	assert.throws(() => body('wand-vega-video-1.0-previs'), /model/)
	assert.throws(() => body(lite10, { modelId: pro10 }), /model/)
	assert.throws(() => body(pro15, { options: { draft: true } }), /unsupported/)
	assert.throws(() => body(max10, { conversation_id: 'fixture' }), /unsupported/)

	const first = { type: 'image_url', image_url: { url: image }, role: 'first_frame' }
	const last = { type: 'image_url', image_url: { url: otherImage }, role: 'last_frame' }
	assert.deepEqual(body(lite10, { genMode: 'first-frame', refImages: [image] }, '').content, [first])
	assert.deepEqual(body(lite10, { genMode: 'first-last-frame', refImages: [image, otherImage] }, '').content, [first, last])
	const ref = { genMode: 'reference-to-video', refImages: [image], refVideos: [video], refAudios: [audio] }
	const audioContent = { type: 'audio_url', audio_url: { url: audio }, role: 'reference_audio' }
	assert.deepEqual(body(lite15, ref).content, [
		{ type: 'text', text: 'A camera pan' },
		{ type: 'image_url', image_url: { url: image }, role: 'reference_image' },
		{ type: 'video_url', video_url: { url: video }, role: 'reference_video' },
		audioContent,
	])
	assert.deepEqual(body(max10, { genMode: ref.genMode, refAudios: [audio] }, '').content, [audioContent])
	assert.throws(() => body(max10, { genMode: 'first-frame', refImages: [image] }), /mode/)
	assert.throws(() => body(max10, { genMode: ref.genMode, refImages: [image] }), /audio references only/)
	assert.throws(() => body(max10, { genMode: ref.genMode, refVideos: [video] }), /audio references only/)
	assert.throws(() => body(pro10, { genMode: ref.genMode, refAudios: [audio] }), /needs at least one image or video/)
	assert.equal(body(pro10, { genMode: ref.genMode, refVideos: [video], refAudios: [audio] }).content.length, 3)
	assert.throws(() => body(pro15, { genMode: 'last-frame', refImages: [image] }), /mode/)
	assert.throws(() => body(pro15, { genMode: 'first-last-frame', refImages: [otherImage] }), /two ordered images/)
	assert.throws(() => body(pro15, { genMode: 'first-frame', refImages: [image], refAudios: [audio] }), /exactly one image/)
	assert.throws(() => body(pro15, { refImages: [image] }), /no attached media/)
	assert.throws(() => body(pro15, {}, '  '), /requires a prompt/)
	assert.throws(() => body(lite15, { genMode: ref.genMode }), /at least one/)
	assert.throws(() => body(lite15, { ...ref, refPdfs: ['some.pdf'] }), /only connected/)
	assert.throws(() => body(lite15, { ...ref, refAudios: [audio, 1] }), /lists of nonempty strings/)
	assert.throws(() => body(lite15, { ...ref, refImages: Array(10).fill(image) }), /up to 9/)
	assert.throws(() => body(lite15, { ...ref, refVideos: Array(4).fill(video) }), /up to 9/)
	assert.throws(() => body(lite15, { ...ref, refAudios: Array(4).fill(audio) }), /up to 9/)
	assert.throws(() => body(lite15, { ...ref, refImages: Array(9).fill(image), refVideos: Array(3).fill(video) }), /12 files total/)
	assert.equal(body(lite15, { genMode: ref.genMode, refImages: Array(9).fill(image), refVideos: Array(3).fill(video) }, '').content.length, 12)
	assert.throws(() => body(lite15, { ...ref, refImages: ['assets/internal.png'] }), /public HTTPS/)

	// MCP requires model and pairing opt-in, uses the same defaults and infers the frame role.
	const source = { id: 'source', type: 'text', text: '', x: 0, y: 0, width: 100, height: 100, bragiImageOrder: ['second.jpg', 'first.png'] }
	const firstFile = { id: 'first', type: 'file', file: 'first.png' }
	const secondFile = { id: 'second', type: 'file', file: 'second.jpg' }
	const canvas = makeCanvas([source, firstFile, secondFile], ['first', 'second'])
	const tools = createMcpToolRegistry({
		app, getCanvas: () => canvas, getSettings: () => settings,
		runGeneration: async (_, result) => {
			const inputs = tools.find(tool => tool.name === 'get_upstream')
			const upstream = JSON.parse((await inputs.handler({ id: 'source' })).content[0].text)
			validateWandVegaRequest(result.model.id, result.prompt, {
				...result.params, modelId: result.apiModelId, genMode: result.mode, refImages: upstream.images,
			})
			assert.deepEqual(upstream.images, ['second.jpg', 'first.png'])
			return { placeholderIds: ['output'], expectedOutputType: 'video' }
		},
	})
	const list = tools.find(tool => tool.name === 'list_models')
	const generate = tools.find(tool => tool.name === 'generate')
	const listed = async () => JSON.parse((await list.handler({ type: 'video', provider: 'tokenhub' })).content[0].text)
	const args = { nodeId: 'source', modelId: lite10, provider: 'tokenhub', batchCount: 1 }
	assert.deepEqual(await listed(), [])
	await assert.rejects(() => generate.handler(args), /Model not enabled/)
	for (const model of models) {
		settings.modelPrefs[model.id] = { enabled: true, selectedProvider: 'tokenhub' }
		connectProviderToModel(settings, 'tokenhub', model.id)
	}
	assert.deepEqual((await listed()).map(model => model.id), ids)
	assert.equal((await listed()).find(model => model.id === lite10).params.find(param => param.id === 'resolution').default, '768P')
	assert.deepEqual((await listed()).find(model => model.id === max10).modes, ['text-to-video', 'reference-to-video'])
	let result = JSON.parse((await generate.handler(args)).content[0].text)
	assert.equal(result.mode, 'first-last-frame')
	result = JSON.parse((await generate.handler({ ...args, mode: 'reference-to-video' })).content[0].text)
	assert.equal(result.mode, 'reference-to-video')
	await assert.rejects(() => generate.handler({ ...args, params: { duration: 16 } }), /duration/)
	await assert.rejects(() => generate.handler({ ...args, params: { draft: 1 } }), /unsupported/)
	await assert.rejects(() => generate.handler({ ...args, modelId: max10, mode: 'first-frame' }), /not supported/)

	// The real canvas entry point validates before preparing media and queues the resulting task.
	const plugin = new BragiCanvas()
	const canvasPath = 'Synthetic.canvas'
	plugin.app = { ...app, workspace: { getLeavesOfType: () => [{ view: { canvas, file: { path: canvasPath } } }] } }
	plugin.settings = settings
	const preparedPaths = []
	plugin.prepareReferenceMedia = async (providerId, model, modality, path) => {
		assert.equal(providerId, 'tokenhub')
		assert.equal(getRefDelivery(model, providerId, modality).delivery, 'relay')
		preparedPaths.push(path)
		return path === 'second.jpg' ? otherImage : image
	}
	const panelResult = {
		model: models[0], activeProvider: 'tokenhub', apiModelId: lite10, mode: 'first-frame',
		params: {}, prompt: '', batchCount: 1,
	}
	await assert.rejects(() => plugin.executeGeneration(canvas.nodes.get('source'), panelResult), /exactly one image/)
	assert.deepEqual(preparedPaths, [])
	respond = async options => {
		assert.equal(options.url, tasks)
		assert.deepEqual(JSON.parse(options.body).content, [
			{ ...first, image_url: { url: otherImage } },
			{ ...last, image_url: { url: image } },
		])
		return { status: 201, json: { id: 'canvas-task', status: 'queued' } }
	}
	const taskSaved = new Promise(resolve => { plugin.taskQueue.onChange = resolve })
	try {
		const started = await plugin.executeGeneration(canvas.nodes.get('source'), { ...panelResult, mode: 'first-last-frame' })
		assert.deepEqual(started, { placeholderIds: ['placeholder'], expectedOutputType: 'video' })
		await taskSaved
		assert.deepEqual(preparedPaths, ['second.jpg', 'first.png'])
		const [snapshot] = plugin.taskQueue.getSnapshots()
		assert.equal(snapshot.taskId, 'canvas-task')
		assert.equal(snapshot.providerName, 'tokenhub')
		assert.equal(snapshot.canvasPath, canvasPath)
		assert.equal(snapshot.outputDir, outputDir)
	} finally {
		plugin.taskQueue.stop()
	}

	// A catalog without the Vega models is still a successful connection check.
	respond = async options => {
		assert.equal(options.url, `${origin}/v1/models`)
		assert.equal(options.method, 'GET')
		assert.deepEqual(options.headers, auth)
		return { status: 200, json: { data: [] } }
	}
	assert.equal((await spec.testConnection({ tokenhub: key })).ok, true)
	const taskId = 'fixture/task?#'
	const statusUrl = `${tasks}/fixture%2Ftask%3F%23`
	const submit = () => provider.generateVideo('A camera pan', { modelId: pro15 }, { catalogModelId: pro15 })
	for (const response of [
		new Error('transport connection dropped'),
		{ status: 503 },
		{ status: 201, get json() { throw new SyntaxError('Invalid JSON') } },
		{ status: 201, json: { id: '..' } },
		{ status: 200, json: { id: taskId, status: 'queued' } },
	]) {
		const before = requests.length
		respond = async () => { if (response instanceof Error) throw response; return response }
		await assert.rejects(submit, /could not be confirmed/)
		assert.equal(requests.length, before + 1, 'Ambiguous submission must not replay POST')
	}

	// Restore a real queue snapshot and resume the same provider task after transient, auth, and malformed responses.
	const fileBytes = Uint8Array.of(
		0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0,
		0, 0, 0, 12, 0x6d, 0x64, 0x61, 0x74, 0, 0, 0, 0,
	).buffer
	const queueStart = requests.length
	const statusResponses = [
		{ status: 200, json: { id: taskId, status: 'queued' } },
		{ status: 429, headers: { 'Retry-After': '9' } },
		{ status: 200, json: { id: taskId, status: 'running' } },
		{ status: 401 },
		{ status: 200, get json() { throw new SyntaxError('Invalid JSON') } },
		{ status: 200, json: { status: 'succeeded', content: { video_url: outputUrl } } },
	]
	respond = async options => {
		if (options.method === 'POST') return { status: 201, json: { id: taskId, status: 'queued' } }
		if (options.url === outputUrl) {
			assert.equal(options.headers, undefined)
			return { status: 200, arrayBuffer: fileBytes }
		}
		assert.equal(options.url, statusUrl)
		assert.deepEqual(options.headers, auth)
		assert.equal(options.method, 'GET')
		return statusResponses.shift()
	}
	assert.deepEqual(await submit(), { done: false, taskId })
	let now = Date.now()
	const originalNow = Date.now
	Date.now = () => now
	const placeholder = { id: 'result', type: 'text', x: 10, y: 0, width: 100, height: 70 }
	const taskCanvas = makeCanvas([source, placeholder])
	const queue = new TaskQueue()
	try {
		queue.restore([{ taskId, providerName: 'tokenhub', apiModelId: pro15, modelName: 'Wand Vega 1.5 Pro',
			canvasPath: 'Synthetic.canvas', sourceNodeId: 'source', placeholderNodeId: 'result', outputDir, startedAt: now }])
		queue.bindCanvas(taskCanvas, 'Synthetic.canvas', () => provider)
		let savedPath
		queue.onChange = () => { savedPath ||= queue.getSnapshots()[0]?.filePath }
		taskCanvas.requestSave = async () => {
			assert.ok(savedPath, 'Persist the downloaded file path before updating the canvas')
			assert.equal(files.get(savedPath), fileBytes)
		}
		await queue.pollAll()
		assert.equal(queue.getSnapshots()[0].state, 'polling')
		await queue.pollAll()
		assert.equal(queue.getSnapshots()[0].state, 'retrying')
		assert.equal(queue.getSnapshots()[0].nextRetryAt, now + 9000)
		now += 9000
		await queue.pollAll()
		assert.equal(queue.getSnapshots()[0].state, 'polling')
		await queue.pollAll()
		assert.equal(queue.getSnapshots()[0].state, 'needs-attention')
		queue.resume()
		await queue.pollAll()
		assert.equal(queue.getSnapshots()[0].state, 'needs-attention')
		queue.resume()
		await queue.pollAll()
		assert.equal(queue.activeCount, 0)
		assert.match(savedPath, /^_bragi\/assets\/tokenhub_video_[a-f0-9]+\.mp4$/)
		assert.equal(taskCanvas.getData().nodes.find(node => node.id === 'result').file, savedPath)
		assert.equal(requests.slice(queueStart).filter(request => request.method === 'POST').length, 1)
		assert.equal(statusResponses.length, 0)
	} finally {
		queue.stop()
		Date.now = originalNow
	}

	respond = async () => ({ status: 200, json: {
		status: 'failed', error: { code: 'BadInput', message: `Invalid clip <video>\nBearer ${key} at ${outputUrl}` },
	} })
	await assert.rejects(() => provider.checkStatus(taskId), error => {
		assert.equal(error.kind, 'terminal')
		assert.match(error.message, /BadInput.*Invalid clip/)
		assert.doesNotMatch(error.message, /fixture|https:\/\/|[<>\n]/)
		return true
	})
	for (const videoUrl of [undefined, 'http://video.example.com/a.mp4', 'file:///tmp/a.mp4', 'https://user@video.example.com/a.mp4',
		'https://localhost/a.mp4', 'https://127.0.0.1/a.mp4', 'https://10.0.0.1/a.mp4', 'https://video.example.com:8080/a.mp4']) {
		const before = requests.length
		respond = async () => ({ status: 200, json: { status: 'succeeded', content: { video_url: videoUrl } } })
		await assert.rejects(() => provider.checkStatus(taskId), error => error.kind === 'attention' && /usable HTTPS/.test(error.message))
		assert.equal(requests.length, before + 1, 'Unsafe result must not be requested')
	}
	respond = async () => ({ status: 200, json: { id: 'different-task', status: 'running' } })
	await assert.rejects(() => provider.checkStatus(taskId), error => error.kind === 'attention' && /different task ID/.test(error.message))
	for (const arrayBuffer of [new ArrayBuffer(0), fileBytes.slice(0, 16), new TextEncoder().encode('<html>expired</html>').buffer]) {
		respond = async options => options.url === statusUrl
			? { status: 200, json: { status: 'succeeded', content: { video_url: outputUrl } } }
			: { status: 200, arrayBuffer }
		await assert.rejects(() => provider.checkStatus(taskId), /invalid or empty MP4/)
	}
	console.log('TokenHub: five exact routes, opt-in settings and MCP, strict controls and roles, and resumable downloads passed.')
} finally {
	delete globalThis.__request
	await cleanup()
}
