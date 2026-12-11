import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
export { default as BragiCanvas } from './src/main';
export { getModelById, getProviderModes, isApiModelIdEditable } from './src/models';
export { connectProviderToModel } from './src/provider-model-prefs';
export { getProvider } from './src/providers/registry';
export { createMcpToolRegistry } from './src/mcp-tool-registry';
`)

const modelPairs = [
	['seedance-2.5', 'seedance-2.5', 30, true, [30, 10, 10]],
	['seedance-2.0', 'seedance-2.0', 15, true, [9, 3, 3]],
	['seedance-2.0-fast', 'seedance-2.0-fast', 15, false, [9, 3, 3]],
	['seedance-2.0-mini', 'seedance-2.0-mini', 15, false, [9, 3, 3]],
	['seedance-2.5-flash', 'seedance-2-5-flash', 30, false, [10, 5, 5]],
]
const modes = ['text-to-video', 'first-frame', 'first-last-frame', 'image-ref', 'video-ref']
const baseParams = { duration: 4, resolution: '480p' }
const prompt = 'Animate the synthetic shapes.'
const providerKey = 'synthetic-apimart-key'
const providerHost = 'https://api.apimart.ai/v1'
const submitUrl = `${providerHost}/videos/generations`
const resultUrl = 'https://example.test/synthetic-result.mp4'
const relayUrl = name => `https://cdn.bragi.now/test/${name}`
const taskId = 'seedance/test-task'
const testResult = Uint8Array.of(1, 2, 3).buffer
const writes = [], requests = [], queued = [], reads = []
const files = new Map()
const bytes = (header, marker) => Uint8Array.from([...header, marker]).buffer
const ascii = text => new TextEncoder().encode(text)
files.set('first.png', bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 1))
files.set('last.jpg', bytes([0xff, 0xd8, 0xff], 2))
files.set('clip.mp4', bytes(ascii('\0\0\0\x18ftypisom'), 3))
files.set('first.wav', bytes(ascii('RIFF\0\0\0\0WAVE'), 4))
files.set('second.wav', bytes(ascii('RIFF\0\0\0\0WAVE'), 5))
files.set('fake.png', ascii('%PDF-1.7 disguised synthetic file').buffer)
files.set('fake.mp4', files.get('first.wav'))
const media = new Map([
	[1, ['first.png', 'image/png']], [2, ['last.jpg', 'image/jpeg']], [3, ['clip.mp4', 'video/mp4']],
	[4, ['first.wav', 'audio/wav']], [5, ['second.wav', 'audio/wav']],
])
const app = { vault: { adapter: {
	exists: async () => true,
	writeBinary: async (path, value) => writes.push([path, value]),
	readBinary: async path => {
		reads.push(path)
		assert.ok(files.has(path), `Unexpected synthetic file read: ${path}`)
		return files.get(path)
	},
} } }
const settings = {
	providers: { apimart: providerKey, byteplus: 'synthetic-byteplus-key', svnewapi: 'synthetic-svrouter-key' },
	modelPrefs: {}, providerModelPrefs: {}, modelOrder: { video: [], image: [], audio: [], text: [] },
}
const canvas = {
	nodes: new Map(),
	edges: [],
	upstream: [],
	getEdgesForNode: node => node.id === 'prompt' ? canvas.upstream : [],
	getData: () => ({ nodes: [...canvas.nodes.values()].map(node => node.getData()), edges: canvas.edges }),
	importData: ({ edges }) => { canvas.edges = edges },
	requestFrame: async () => {},
	requestSave: async () => {},
	createTextNode: ({ pos, size }) => makeNode({ id: `placeholder-${canvas.nodes.size}`, type: 'text', ...pos, ...size }),
}
function makeNode(data) {
	const node = {
		id: data.id, canvas, text: data.text, getData: () => data,
		setData: value => { data = value },
		setText: text => { node.text = text },
	}
	canvas.nodes.set(node.id, node)
	return node
}
const source = makeNode({
	id: 'prompt', type: 'text', text: prompt, x: 0, y: 0, width: 200, height: 100,
	bragiImageOrder: ['last.jpg', 'first.png'], bragiAudioOrder: ['second.wav', 'first.wav'],
})
function connectFiles(...paths) {
	canvas.upstream = paths.map(file => {
		const node = canvas.nodes.get(file) ?? makeNode({ id: file, type: 'file', file })
		return { from: { node }, to: { node: source }, getData: () => ({ toEnd: 'arrow' }) }
	})
}
const { BragiCanvas, getModelById, getProviderModes, isApiModelIdEditable, connectProviderToModel, getProvider, createMcpToolRegistry } = runtime.module
const plugin = new BragiCanvas()
Object.assign(plugin, { app, settings, getCanvasPath: () => 'synthetic.canvas', taskQueue: { addTask: async task => queued.push(task) } })
const registry = createMcpToolRegistry({
	app, getCanvas: () => canvas, getSettings: () => settings, runGeneration: (node, result) => plugin.executeGeneration(node, result),
})
const tool = name => registry.find(tool => tool.name === name).handler
const list = () => JSON.parse(tool('list_models')({ type: 'video' }).content[0].text)

let taskResponse = { status: 200, json: { data: { status: 'pending' } } }
let submitResponse = { status: 200, json: { data: [{ task_id: taskId }] } }
const taskUrl = `${providerHost}/tasks/${encodeURIComponent(taskId)}`
globalThis.__request = async ({ url, method, headers, body }) => {
	requests.push({ url, method, body })
	if (url === submitUrl || url === taskUrl) {
		assert.equal(headers?.Authorization, `Bearer ${providerKey}`)
		return url === submitUrl ? submitResponse : taskResponse
	}
	if (url === resultUrl) {
		assert.equal(headers?.Authorization, undefined)
		return { status: 200, arrayBuffer: testResult }
	}
	if (method === 'POST' && new URL(url).pathname === '/upload') {
		assert.notEqual(headers?.Authorization, `Bearer ${providerKey}`)
		const [file, mime] = media.get(new Uint8Array(body).at(-1))
		assert.equal(headers['Content-Type'], mime)
		assert.deepEqual(body, files.get(file))
		return { status: 200, json: { url: relayUrl(file) } }
	}
	assert.fail(`Unexpected mocked request: ${url}`)
}
const originalConsoleError = console.error
console.error = () => {}

async function generate(modelId, mode, params = baseParams) {
	const response = await tool('generate')({ nodeId: source.id, modelId, mode, params })
	const { placeholderIds } = JSON.parse(response.content[0].text)
	assert.equal(placeholderIds.length, 1)
	// The real generator returns its placeholder before the background submit completes.
	await new Promise(resolve => setImmediate(resolve))
	return canvas.nodes.get(placeholderIds[0]).getData()
}

try {
	assert.deepEqual(list(), [])
	for (const [id, apiModelId, maxDuration, fullResolutions, limits] of modelPairs) {
		const model = getModelById(id)
		assert.equal(model.supportedProviders.apimart.apiModelId, apiModelId)
		assert.equal(isApiModelIdEditable(model, 'apimart'), false)
		await assert.rejects(() => generate(id), /not enabled/)
		settings.modelPrefs[id] = { enabled: true, selectedProvider: 'apimart' }
		assert.ok(!list().some(entry => entry.id === id))
		assert.equal(connectProviderToModel(settings, 'apimart', id), true)
		const listed = list().find(entry => entry.id === id)
		assert.deepEqual(listed.modes, modes)
		const resolutions = fullResolutions ? ['480p', '720p', '1080p', '4k'] : ['480p', '720p']
		assert.deepEqual(listed.params.map(({ id }) => id), ['duration', 'ratio', 'resolution', 'generate_audio'])
		assert.deepEqual(listed.params.find(param => param.id === 'resolution').options.map(({ value }) => value), resolutions)
		assert.deepEqual(listed.params.find(param => param.id === 'duration').options.map(({ value }) => Number(value)),
			Array.from({ length: maxDuration - 3 }, (_, index) => index + 4))
		const is25 = maxDuration === 30
		const expected = { model: apiModelId, prompt, ...baseParams, size: is25 ? 'adaptive' : '16:9', generate_audio: true }
		for (const [mode, refs, fields] of [
			['text-to-video', [], {}],
			['first-frame', ['first.png'], { image_with_roles: [{ url: relayUrl('first.png'), role: 'first_frame' }] }],
			['first-last-frame', ['first.png', 'last.jpg'], { image_with_roles: [
				{ url: relayUrl('last.jpg'), role: 'first_frame' }, { url: relayUrl('first.png'), role: 'last_frame' },
			] }],
			['image-ref', ['first.png'], { image_urls: [relayUrl('first.png')], ...(is25 ? { omni_reference_task_type: 'reference' } : {}) }],
			['video-ref', ['first.png', 'last.jpg', 'clip.mp4', 'first.wav', 'second.wav'], {
				image_urls: ['last.jpg', 'first.png'].map(relayUrl), video_urls: [relayUrl('clip.mp4')],
				audio_urls: ['second.wav', 'first.wav'].map(relayUrl), ...(is25 ? { omni_reference_task_type: 'reference' } : {}),
			}],
		]) {
			connectFiles(...refs)
			const from = requests.length
			const placeholder = await generate(id, mode)
			assert.equal(placeholder.bragiGenError, undefined)
			const calls = requests.slice(from)
			const post = calls.pop()
			assert.equal(calls.length, refs.length, 'Each local reference is relayed once')
			assert.equal(post.url, submitUrl)
			assert.equal(post.method, 'POST')
			assert.deepEqual(JSON.parse(post.body), { ...expected, ...fields })
			assert.equal(queued.at(-1).snapshot.providerName, 'apimart')
			assert.equal(queued.at(-1).snapshot.apiModelId, apiModelId)
			assert.equal(queued.at(-1).snapshot.taskId, taskId)
			assert.equal(queued.at(-1).snapshot.seedanceDraft, undefined)
		}

		connectFiles()
		const highestResolution = resolutions.at(-1)
		assert.equal((await generate(id, 'text-to-video', { resolution: highestResolution, duration: maxDuration, generate_audio: 'false' })).bragiGenError, undefined)
		assert.deepEqual(JSON.parse(requests.at(-1).body), { ...expected, duration: maxDuration, resolution: highestResolution, generate_audio: false })
		for (const params of [{ duration: maxDuration + 1 }, { duration: -1 }, { duration: 4.5 }, { resolution: 'draft' }, { resolution: fullResolutions ? '8k' : '1080p' }]) {
			const from = requests.length
			assert.match((await generate(id, 'text-to-video', { ...baseParams, ...params })).bragiGenError, /must be one of|Draft resolution is only supported/)
			assert.equal(requests.length, from)
		}
		for (const mode of ['video-edit', 'video-extend']) await assert.rejects(() => generate(id, mode), /not supported/)
		const from = requests.length
		const provider = getProvider('apimart').makeVideo({ settings, app, outputDir: 'synthetic' })
		for (const [index, key] of ['refImages', 'refVideos', 'refAudios'].entries()) {
			const refs = Array.from({ length: limits[index] }, (_, n) => relayUrl(`${key}-${n}.asset`))
			const params = { ...baseParams, modelId: apiModelId, genMode: 'video-ref', refVideos: [relayUrl('clip.mp4')], [key]: refs }
			assert.deepEqual(await provider.generateVideo(prompt, params), { done: false, taskId })
			await assert.rejects(() => provider.generateVideo(prompt, { ...params, [key]: [...refs, refs[0]] }), /supports up to/)
		}
		assert.equal(requests.length - from, 3, 'Reference counts above the limit fail without submitting')
	}

	const invalid = [
		['first-last-frame', ['first.png'], /exactly 2 images/],
		['first-frame', ['first.png', 'clip.mp4'], /no video or audio/],
		['first-last-frame', ['first.png', 'last.jpg', 'first.wav'], /no video or audio/],
		['image-ref', ['first.png', 'clip.mp4'], /Use video-ref/],
		['video-ref', ['first.png', 'clip.mp4', 'file.pdf'], /PDF references/],
		['video-ref', ['first.png', 'clip.mp4', 'unknown.txt'], /only image, video, and audio/],
		['video-ref', ['first.png', 'fake.png', 'clip.mp4'], /recognized as image/],
		['video-ref', ['first.png', 'fake.mp4'], /recognized as video/],
		['text-to-video', ['first.png'], /does not accept reference media/],
	]
	for (const [mode, refs, error] of invalid) {
		connectFiles(...refs)
		const from = requests.length
		const pending = queued.length
		const readCount = reads.length
		assert.match((await generate('seedance-2.5', mode)).bragiGenError, error)
		assert.equal(requests.length, from)
		assert.equal(queued.length, pending)
		if (!refs.some(path => path.startsWith('fake.'))) assert.equal(reads.length, readCount)
	}

	const provider = getProvider('apimart').makeVideo({ settings, app, outputDir: 'synthetic' })
	const from = requests.length
	for (const ref of ['https://example.test/first.png', 'asset://synthetic-id', 'http://cdn.bragi.now/first.png', relayUrl('file.pdf')]) {
		await assert.rejects(() => provider.generateVideo(prompt, { modelId: 'seedance-2.5', genMode: 'first-frame', refImages: [ref] }), /Relay media asset URLs/)
	}
	await assert.rejects(() => provider.generateVideo(prompt, { modelId: 'seedance-2.5-flash' }), /API model ID/)
	await assert.rejects(() => provider.generateVideo(prompt, { modelId: 'Omni-Flash-Ext' }, { catalogModelId: 'seedance-2.5-flash' }), /API model ID/)
	assert.equal(requests.length, from)
	submitResponse = { status: 200, json: { data: [{}] } }
	await assert.rejects(() => provider.generateVideo(prompt, { modelId: 'seedance-2.5' }), /no task_id/)
	assert.equal(requests.length, from + 1, 'A malformed submission response must not trigger another POST')

	const task = queued.at(-1)
	const pollFrom = requests.length
	assert.deepEqual(await task.provider.checkStatus(taskId), { done: false, taskId })
	taskResponse = { status: 503 }
	await assert.rejects(() => task.provider.checkStatus(taskId), error => error.kind === 'retryable')
	taskResponse = { status: 200, json: { data: { status: 'completed', result: { videos: [{ url: [resultUrl] }] } } } }
	const result = await task.provider.checkStatus(taskId)
	assert.match(result.filePath, /^_bragi\/assets\/apimart_video_\d+\.mp4$/)
	assert.deepEqual(writes, [[result.filePath, testResult]])
	assert.deepEqual(requests.slice(pollFrom).map(call => call.url), [taskUrl, taskUrl, taskUrl, resultUrl])

	for (const id of ['seedance-2.0', 'seedance-2.0-fast']) {
		const model = getModelById(id)
		for (const name of Object.keys(model.supportedProviders).filter(name => name !== 'apimart')) {
			assert.deepEqual(getProviderModes(model, name), modes.filter(mode => mode !== 'first-last-frame'))
		}
	}
	for (const name of ['byteplus', 'svnewapi']) {
		const id = 'seedance-2.5'
		delete settings.providerModelPrefs.apimart[id]
		settings.modelPrefs[id].selectedProvider = name
		assert.equal(connectProviderToModel(settings, name, id), true)
		assert.equal(connectProviderToModel(settings, 'apimart', id), true)
		const listed = list().find(entry => entry.id === id)
		assert.equal(listed.provider, name, 'An APIMart connection must preserve the selected provider')
		assert.deepEqual(listed.modes, [...modes, 'video-extend', 'video-edit'])
		assert.equal(listed.params.find(param => param.id === 'duration').default, '-1')
		assert.deepEqual(listed.params.find(param => param.id === 'resolution').options.map(({ value }) => value), ['draft', '480p', '720p', '1080p', ...(name === 'byteplus' ? ['4k'] : [])])
		assert.ok(listed.params.some(param => param.id === 'output_format'))
	}
	console.log('APIMart Seedance passed offline MCP, canvas generation, relay, submission, polling, and native catalog regression checks.')
} finally {
	console.error = originalConsoleError
	delete globalThis.__request
	await runtime.cleanup()
}
