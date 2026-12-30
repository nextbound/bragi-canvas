import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
export { generationRequest } from './src/generation-info';
export { estimateGenerationCost, seedanceCompletionRate } from './src/estimated-cost';
export { buildApimartMuseVideoRequest, buildApimartMuseVideo2Request } from './src/providers/apimart-muse-video-payload';
export { MUSE_VIDEO_ID, MUSE_VIDEO_2_ID } from './src/models/muse-video';
export { getModelById, getProviderModes } from './src/models';
export { getProvider } from './src/providers/registry';
export { inferMode } from './src/generation-mode';
export { prepareMuseReferenceImages } from './src/muse-references';
export { getUpstreamInputs } from './src/edge-parser';
export { getOrderedImages } from './src/ref-thumbnails';
export { getOrderedAudios } from './src/audio-refs';
export { createMcpToolRegistry } from './src/mcp-tool-registry';
export { errorMessage } from './src/task-errors';
`)

try {
	const {
		buildApimartMuseVideoRequest: buildRequest, buildApimartMuseVideo2Request: buildV2, MUSE_VIDEO_2_ID, MUSE_VIDEO_ID, getModelById, getProviderModes, getProvider, inferMode,
		prepareMuseReferenceImages, getUpstreamInputs, getOrderedImages, getOrderedAudios, createMcpToolRegistry, errorMessage,
	} = runtime.module
	assert.equal(MUSE_VIDEO_ID, 'muse-video-ext')
	const model = getModelById(MUSE_VIDEO_ID)
	const modes = getProviderModes(model, 'apimart')
	assert.deepEqual(Object.keys(model.supportedProviders), ['apimart'])
	assert.deepEqual(modes, ['text-to-video', 'image-ref'])

	const relayBase = 'https://temp.bragi.now'
	const relayPublicBase = 'https://cdn.bragi.now'
	const submitUrl = 'https://api.apimart.ai/v1/videos/generations'
	const referenceUrls = Array.from({ length: 10 }, (_, i) => `${relayPublicBase}/test-image-${i + 1}.png`)
	const defaultBody = { model: MUSE_VIDEO_ID, prompt: 'Make a scene', duration: 10, resolution: '720p' }
	assert.deepEqual(buildRequest('  Make a scene \n'), defaultBody)
	assert.deepEqual(buildRequest('Make a scene', { aspect_ratio: 'auto', audio: 'false', watermark: true, seed: 5 }), defaultBody)
	for (const duration of [2, 3, 4, 5, 6, 7, 8, 9, 10]) assert.equal(buildRequest('Make a scene', { duration }).duration, duration)
	assert.equal(buildRequest('Make a scene', { duration: '2' }).duration, 2)
	const ratios = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']
	for (const aspect_ratio of ratios) {
		assert.deepEqual(buildRequest('Make a scene', { aspect_ratio, resolution: '720p' }), { ...defaultBody, aspect_ratio })
	}
	for (const count of [0, 1, 2, 9]) {
		const refImages = referenceUrls.slice(0, count).reverse()
		const genMode = count ? 'image-ref' : 'text-to-video'
		assert.equal(inferMode(modes, count, 0), genMode, 'Canvas should infer a reference mode for any positive image count')
		const expected = count ? { ...defaultBody, image_urls: refImages } : defaultBody
		assert.deepEqual(buildRequest('Make a scene', { genMode, refImages }), expected)
		assert.deepEqual(buildRequest('Make a scene', { refImages }), expected)
	}
	const invalid = [
		[' ', {}, /requires a prompt/],
		['x', { genMode: 'image-ref' }, /1 to 9/],
		['x', { genMode: 'image-ref', refImages: referenceUrls }, /1 to 9/],
		['x', { genMode: 'text-to-video', refImages: referenceUrls.slice(0, 1) }, /zero reference images/],
		['x', { genMode: 'first-frame', refImages: referenceUrls.slice(0, 1) }, /supports only/],
		['x', { genMode: 'first-last-frame', refImages: referenceUrls.slice(0, 2) }, /supports only/],
		...['refAudios', 'refPdfs', 'refVideos'].map(key => ['x', { [key]: ['https://example.test/unsupported'] }, /only image references/]),
		['x', { refImages: [123] }, /valid image references/],
		...[-1, 1, 11, 2.5, '2 seconds', ' ', true].map(duration => ['x', { duration }, /whole number/]),
		['x', { resolution: '1080p' }, /720p/],
		['x', { aspect_ratio: '21:9' }, /ratio must be/],
	]
	for (const [prompt, params, error] of invalid) assert.throws(() => buildRequest(prompt, params), error)

	const testFiles = new Map()
	const reads = [], writes = [], requests = [], queued = []
	const app = { vault: {
		getFileByPath: path => testFiles.get(path),
		readBinary: async file => {
			reads.push(file.path)
			return file.bytes
		},
		adapter: {
			exists: async () => true,
			writeBinary: async (path, bytes) => writes.push({ path, bytes }),
		},
	} }
	const settings = { providers: { apimart: 'mock-key' }, modelPrefs: {}, providerModelPrefs: {}, modelOrder: { video: [], image: [], text: [], audio: [] } }
	const provider = getProvider('apimart').makeVideo({ settings, app, outputDir: 'assets' })
	let submitResponse = { status: 200, json: { data: [{ task_id: 'muse-task' }] } }
	let taskResponse = { status: 200, json: { data: { status: 'pending' } } }
	const taskUrl = 'https://api.apimart.ai/v1/tasks/muse-task'
	const resultUrl = 'https://example.test/result.mp4'
	const resultBytes = new Uint8Array([1, 2, 3]).buffer
	globalThis.__request = async ({ url, method, body, headers }) => {
		requests.push({ url, method, body, contentType: headers?.['Content-Type'], idempotency: headers?.['Idempotency-Key'] })
		if (url.startsWith(`${relayBase}/upload?`)) {
			const index = new Uint8Array(body).at(-1)
			return { status: 200, json: { url: referenceUrls[index] } }
		}
		if (url === submitUrl) return submitResponse
		if (url === taskUrl) return taskResponse
		if (url === resultUrl) return { status: 200, arrayBuffer: resultBytes }
		assert.fail(`Unexpected mocked request to ${url}`)
	}

	for (const [prompt, params, error] of invalid) {
		await assert.rejects(() => provider.generateVideo(prompt, { ...params, modelId: MUSE_VIDEO_ID }), error)
	}
	await assert.rejects(() => provider.generateVideo('x', { modelId: MUSE_VIDEO_ID, refImages: ['data:image/png;base64,AAAA'] }), /Bragi Relay URLs/)
	assert.deepEqual(requests, [], 'Invalid request fields must fail before any request')

	// Execute the production generation dispatcher with real reference prep and mocked I/O.
	const main = ts.createSourceFile('main.ts', await readFile('src/main.ts', 'utf8'), ts.ScriptTarget.Latest, true)
	const pluginClass = main.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'BragiCanvas')
	const dispatch = pluginClass.members.find(member => member.name?.getText(main) === 'runSingleGeneration').getText(main)
	const { outputText } = ts.transpileModule(`class Subject { ${dispatch} }`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } })
	const deps = {
		generationRequest: runtime.module.generationRequest, estimateGenerationCost: runtime.module.estimateGenerationCost, seedanceCompletionRate: runtime.module.seedanceCompletionRate,
		buildApimartMuseVideoRequest: buildRequest, buildApimartMuseVideo2Request: buildV2, prepareMuseReferenceImages, getProvider, getOrderedImages, getOrderedAudios, errorMessage,
		setGeneratingStatus: () => {}, markNodeFailed: (node, message) => { node.error = message }, Notice: class {}, console: { error() {} },
	}
	const Subject = new Function(...Object.keys(deps), `${outputText}\nreturn Subject`)(...Object.values(deps))
	const subject = new Subject()
	Object.assign(subject, { app, settings, getCanvasPath: () => 'test.canvas', taskQueue: { addTask: async task => queued.push(task) } })

	const source = { id: 'source', text: 'Make a scene', getData: () => ({ id: 'source', type: 'text', text: source.text, bragiImageOrder: imageOrder }) }
	const fileNode = (id, file) => ({ id, getData: () => ({ id, type: 'file', file }) })
	const imageNodes = referenceUrls.map((_, i) => fileNode(`image-${i}`, `refs/image-${i}.${i === 1 ? 'jpg' : 'png'}`))
	const pathOf = node => node.getData().file
	const connect = from => ({ from: { node: from }, to: { node: source }, getData: () => ({ toEnd: 'arrow' }) })
	let edges = [], imageOrder = []
	const canvas = { nodes: new Map([[source.id, source]]), getEdgesForNode: () => edges, requestFrame: async () => {} }
	const setImages = count => {
		const nodes = imageNodes.slice(0, count)
		edges = nodes.map(connect)
		imageOrder = nodes.map(pathOf).reverse()
	}
	const addImage = (index, size = 32, reportedSize = size) => {
		const bytes = new Uint8Array(size)
		bytes.set(index === 1 ? [0xff, 0xd8, 0xff] : [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
		bytes[size - 1] = index
		const path = pathOf(imageNodes[index])
		testFiles.set(path, { path, bytes: bytes.buffer, stat: { size: reportedSize } })
	}
	imageNodes.forEach((_, i) => addImage(i))

	let dispatchMode, placeholder
	const registry = createMcpToolRegistry({ app, getCanvas: () => canvas, getSettings: () => settings, runGeneration: async (node, result) => {
		dispatchMode = result.mode
		placeholder = { id: 'result' }
		await subject.runSingleGeneration(node, result, canvas, placeholder, node.text, getUpstreamInputs(canvas, node), [], 'test.canvas', 'assets')
		return { placeholderIds: [placeholder.id], expectedOutputType: 'video' }
	} })
	const generate = registry.find(tool => tool.name === 'generate').handler
	const list = () => JSON.parse(registry.find(tool => tool.name === 'list_models').handler({ type: 'video' }).content[0].text)
	const run = (args = {}) => generate({ nodeId: source.id, modelId: MUSE_VIDEO_ID, ...args })
	assert.equal(list().some(entry => entry.id === MUSE_VIDEO_ID), false)
	await assert.rejects(() => run(), /not enabled/)
	settings.modelPrefs[MUSE_VIDEO_ID] = { enabled: true, selectedProvider: 'apimart' }
	assert.equal(list().some(entry => entry.id === MUSE_VIDEO_ID), false, 'Opt-in also requires an explicit provider connection')
	settings.providerModelPrefs.apimart = { [MUSE_VIDEO_ID]: true }
	const advertised = list().find(entry => entry.id === MUSE_VIDEO_ID)
	assert.deepEqual(advertised.modes, modes)
	assert.deepEqual(advertised.params.map(param => [param.id, param.default]), [['duration', 10], ['resolution', '720p'], ['aspect_ratio', 'auto']])
	assert.deepEqual(advertised.params[2].options.map(option => option.value), ['auto', ...ratios])

	for (const count of [0, 1, 2, 9]) {
		setImages(count)
		const from = requests.length
		await run()
		assert.equal(placeholder.error, undefined)
		assert.equal(dispatchMode, count ? 'image-ref' : 'text-to-video')
		const calls = requests.slice(from)
		const submit = calls.pop()
		assert.equal(submit.method, 'POST')
		assert.equal(submit.url, submitUrl)
		assert.equal(calls.length, count)
		assert.ok(calls.every(call => call.url.startsWith(`${relayBase}/upload?`)))
		// PNG and JPEG retain their original bytes and precede submission in the saved order.
		assert.deepEqual(calls.map(call => call.body), imageOrder.map(path => testFiles.get(path).bytes))
		assert.deepEqual(calls.map(call => call.contentType), imageOrder.map(path => path.endsWith('.jpg') ? 'image/jpeg' : 'image/png'))
		const expected = count ? { ...defaultBody, image_urls: referenceUrls.slice(0, count).reverse() } : defaultBody
		assert.deepEqual(JSON.parse(submit.body), expected)
		assert.equal(queued.at(-1).snapshot.taskId, 'muse-task')
		assert.equal(queued.at(-1).snapshot.apiModelId, MUSE_VIDEO_ID)
		assert.equal(queued.at(-1).snapshot.providerName, 'apimart')
	}

	async function assertNoExternalWork(args, error) {
		const before = requests.length
		const pending = queued.length
		await run(args)
		assert.match(placeholder.error, error)
		assert.equal(requests.length, before, 'Invalid inputs must fail before relay and submission')
		assert.equal(queued.length, pending)
	}
	setImages(10)
	await assertNoExternalWork({}, /1 to 9/)
	setImages(0)
	await assertNoExternalWork({ mode: 'image-ref' }, /1 to 9/)
	setImages(1)
	await assertNoExternalWork({ mode: 'text-to-video' }, /zero reference images/)
	await assert.rejects(() => run({ mode: 'first-frame' }), /not supported/)
	await assert.rejects(() => run({ mode: 'first-last-frame' }), /not supported/)
	for (const [params, error] of [
		[{ duration: 2.5 }, /whole number/], [{ duration: 11 }, /whole number/], [{ duration: '2s' }, /whole number/],
		[{ aspect_ratio: '21:9' }, /ratio must be/], [{ resolution: '1080p' }, /720p/],
	]) await assertNoExternalWork({ params }, error)
	for (const file of ['refs/sound.wav', 'refs/clip.mp4', 'refs/brief.pdf', 'refs/clip.mkv']) {
		setImages(1)
		edges.push(connect(fileNode(file, file)))
		await assertNoExternalWork({}, /only image references/)
	}
	const maxBytes = 11 * 1024 * 1024
	setImages(2)
	addImage(1, maxBytes - 32)
	await run()
	assert.equal(placeholder.error, undefined, 'Exactly 11 MiB is allowed')
	addImage(0, 33)
	const beforeStatCheck = reads.length
	await assertNoExternalWork({}, /11 MiB/)
	assert.deepEqual(reads.slice(beforeStatCheck), [pathOf(imageNodes[1])], 'A known oversized file should be rejected before reading it')
	addImage(0, 33, 32)
	const beforeByteCheck = reads.length
	await assertNoExternalWork({}, /11 MiB/)
	assert.deepEqual(reads.slice(beforeByteCheck), imageOrder, 'The actual bytes must also satisfy the limit when size metadata is stale')
	addImage(1)
	testFiles.get(pathOf(imageNodes[0])).bytes = new TextEncoder().encode('%PDF-1.7').buffer
	await assertNoExternalWork({}, /could not be recognized as an image/)

	// Failures at submission do not queue a task or replay the POST.
	setImages(0)
	submitResponse = { status: 503, json: { error: { message: 'Temporarily unavailable' } } }
	let from = requests.length
	const pending = queued.length
	await run()
	assert.match(placeholder.error, /Temporarily unavailable/)
	assert.equal(queued.length, pending)
	assert.deepEqual(requests.slice(from).map(call => [call.method, call.url]), [['POST', submitUrl]])
	submitResponse = { status: 200, json: { data: [{ id: 'unexpected-id' }] } }
	await assert.rejects(() => provider.generateVideo('x', { modelId: MUSE_VIDEO_ID }), /no task_id/)

	// An accepted task uses the same APIMart poll, retry classification and download path.
	const task = queued.at(-1)
	const recoveredProvider = getProvider(task.snapshot.providerName).makeVideo({ settings, app, outputDir: task.snapshot.outputDir })
	from = requests.length
	assert.deepEqual(await recoveredProvider.checkStatus(task.snapshot.taskId), { done: false, taskId: 'muse-task' })
	taskResponse = { status: 503, headers: {} }
	await assert.rejects(() => recoveredProvider.checkStatus(task.snapshot.taskId), error => error.kind === 'retryable')
	taskResponse = { status: 200, json: { data: { status: 'completed', result: { videos: [{ url: [resultUrl] }] } } } }
	const result = await recoveredProvider.checkStatus(task.snapshot.taskId)
	assert.equal(result.done, true)
	assert.match(result.filePath, /^assets\/apimart_video_\d+\.mp4$/)
	assert.deepEqual(writes, [{ path: result.filePath, bytes: resultBytes }])
	assert.deepEqual(requests.slice(from).map(call => call.url), [taskUrl, taskUrl, taskUrl, resultUrl])
	assert.ok(requests.slice(from).every(call => call.method !== 'POST'))

	const model2 = getModelById(MUSE_VIDEO_2_ID)
	assert.equal(model2.supportedProviders.apimart.apiModelId, 'muse-video-2-ext')
	assert.deepEqual(getProviderModes(model2, 'apimart'), ['text-to-video', 'first-frame', 'first-last-frame', 'image-ref'])
	const v2Default = { ...defaultBody, model: MUSE_VIDEO_2_ID, generation_type: 'text_to_video', generate_audio: true }
	assert.deepEqual(buildV2(' Make a scene '), v2Default)
	assert.deepEqual(buildV2('Make a scene', { duration: 30, aspect_ratio: '21:9', generate_audio: 'false' }), {
		...v2Default, duration: 30, aspect_ratio: '21:9', generate_audio: false,
	})
	for (const [genMode, generation_type, count] of [['first-frame', 'first_frame', 1], ['first-last-frame', 'first_last', 2], ['image-ref', 'reference', 10]]) {
		const refImages = referenceUrls.slice(0, count).reverse()
		assert.deepEqual(buildV2('Make a scene', { genMode, refImages }), { ...v2Default, generation_type, image_urls: refImages })
	}
	for (const params of [
		{ duration: 3 }, { duration: 31 }, { duration: 4.5 }, { generate_audio: 'false-ish' },
		{ genMode: 'first-frame', refImages: referenceUrls.slice(0, 2) }, { genMode: 'first-last-frame' },
		{ genMode: 'image-ref', refImages: [...referenceUrls, referenceUrls[0]] },
		{ refAudios: ['https://example.test/audio.mp3'] }, { refVideos: ['https://example.test/video.mp4'] },
		{ refPdfs: ['https://example.test/brief.pdf'] }, { genMode: 'video-edit' },
	]) assert.throws(() => buildV2('x', params))
	submitResponse = { status: 200, json: { data: [{ task_id: 'muse-2-task' }] } }
	for (const duration of [4, 30]) {
		assert.deepEqual(await provider.generateVideo('Make a scene', { modelId: MUSE_VIDEO_2_ID, duration }), { done: false, taskId: 'muse-2-task' })
		assert.deepEqual(JSON.parse(requests.at(-1).body), { ...v2Default, duration })
		assert.match(requests.at(-1).idempotency, /^[0-9a-f-]{36}$/)
	}
	assert.notEqual(requests.at(-1).idempotency, requests.at(-2).idempotency)
	assert.equal(requests.find(call => call.url === submitUrl).idempotency, undefined)
	console.log('Muse Video passed offline payload, mode, parameter, ordered reference, 11 MiB limit, opt-in, submission and task recovery checks.')
} finally {
	delete globalThis.__request
	await runtime.cleanup()
}
