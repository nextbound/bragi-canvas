import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

// Happywan through SVRouter (sv-happywan on the gateway's Model Studio channel): catalog
// opt-in, shared Model Studio prompt rules, and the exact gateway bodies. No network calls.
const runtime = await testRuntime(`
export { SvNewApiVideoProvider } from './src/providers/svnewapi';
export { ALL_MODELS, getEnabledModels, getProviderModes } from './src/models';
export { getConnectedConfiguredProviderIds, enableModelWithProvider } from './src/provider-model-prefs';
export { allowsEmptyPrompt } from './src/generation-prompt';
export { getModelVersionParam, applyProviderOverride, applyVersionOptions } from './src/models/params';
export { TaskQueue } from './src/task-queue';
export { default as BragiCanvas } from './src/main';
`)
const previousWindow = globalThis.window
globalThis.window = { setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {} }
let requests = []
globalThis.__request = async request => {
	requests.push(request)
	return { status: 200, headers: {}, json: { id: 'task_happywan', status: 'queued' } }
}
const gateway = 'https://gateway.example.test'
const writes = []
const app = { vault: { adapter: { exists: async () => true, writeBinary: async (path, bytes) => writes.push({ path, bytes }) } } }

try {
	const { SvNewApiVideoProvider, ALL_MODELS, getEnabledModels, getProviderModes, getConnectedConfiguredProviderIds, enableModelWithProvider, allowsEmptyPrompt, getModelVersionParam, applyProviderOverride, applyVersionOptions, TaskQueue, BragiCanvas } = runtime.module

	// Catalog: SVRouter offers all four Model Studio modes and is never enabled by default.
	const model = ALL_MODELS.find(model => model.id === 'happywan')
	assert.equal(model.supportedProviders.svnewapi?.apiModelId, 'sv-happywan')
	assert.equal(model.supportedProviders.svnewapi.taskCheckWindowMs, 600000)
	assert.deepEqual(getModelVersionParam(model, 'svnewapi').options.map(o => o.value), ['standard'])
	assert.deepEqual(getModelVersionParam(model, 'dashscope').options.map(o => o.value), ['standard', 'prime'])
	const res = model.params.find(p => p.id === 'resolution')
	assert.deepEqual(applyVersionOptions(applyProviderOverride(res, 'svnewapi'), 'standard').options.map(o => o.value), ['480p', '720p', '1080p'])
	assert.ok(applyVersionOptions(applyProviderOverride(res, 'dashscope'), 'prime').options.some(o => o.value === '4k-hdr'))
	assert.deepEqual(getProviderModes(model, 'svnewapi'), ['text-to-video', 'first-frame', 'first-last-frame', 'reference-to-video'])
	const settings = { providers: { svnewapi: 'gateway-token', dashscope: 'dashscope-token' }, modelPrefs: {}, providerModelPrefs: {} }
	const connected = candidate => getConnectedConfiguredProviderIds(settings, candidate)
	assert.deepEqual(getEnabledModels('video', [], settings.modelPrefs, connected).filter(candidate => candidate.id === 'happywan'), [], 'Adding provider support must not enable models')
	enableModelWithProvider(settings, 'happywan', 'dashscope')
	enableModelWithProvider(settings, 'happywan', 'svnewapi')
	assert.equal(settings.modelPrefs.happywan.selectedProvider, 'dashscope', 'Connecting SVRouter must preserve the selected provider')

	// SVRouter follows the DashScope prompt rules: frames and references may omit the prompt.
	assert.equal(allowsEmptyPrompt('happywan', 'first-frame', 1, 0, 0, 'svnewapi'), true)
	assert.equal(allowsEmptyPrompt('happywan', 'first-last-frame', 2, 0, 0, 'svnewapi'), true)
	assert.equal(allowsEmptyPrompt('happywan', 'reference-to-video', 0, 1, 0, 'svnewapi'), true)
	assert.equal(allowsEmptyPrompt('happywan', 'text-to-video', 0, 0, 0, 'svnewapi'), false)

	const video = new SvNewApiVideoProvider('gateway-token', app, 'assets', gateway)
	const submit = async (prompt, params) => {
		requests = []
		const result = await video.generateVideo(prompt, { modelId: 'sv-happywan', ...params }, { catalogModelId: 'happywan' })
		assert.deepEqual(result, { done: false, taskId: 'task_happywan' })
		assert.equal(requests.length, 1)
		assert.equal(requests[0].url, `${gateway}/v1/videos`)
		return JSON.parse(requests[0].body)
	}
	const image = n => `https://temp.bragi.now/image-${n}.png`

	// Text: Auto duration is -1, defaults match the Bragi catalog.
	assert.deepEqual(await submit('Waves at sunset', { genMode: 'text-to-video', duration: 'auto', resolution: '720p', aspect_ratio: '16:9', generate_audio: 'true', watermark: 'false' }), {
		model: 'sv-happywan', mode: 'text-to-video', duration: -1, prompt: 'Waves at sunset',
		metadata: { resolution: '720p', ratio: '16:9', audio: true, watermark: false },
	})

	// First/last frame: ordered images, adaptive ratio, empty prompt omitted.
	assert.deepEqual(await submit('', { genMode: 'first-last-frame', duration: '6', resolution: '480p', aspect_ratio: '16:9', generate_audio: 'false', refImages: [image(1), image(2)] }), {
		model: 'sv-happywan', mode: 'first-last-frame', duration: 6, images: [image(1), image(2)],
		metadata: { resolution: '480p', ratio: 'adaptive', audio: false, watermark: false },
	})

	// Reference: images, videos and audio keep their order; the ratio is passed through.
	const ref = { video: 'https://temp.bragi.now/clip.mp4', audio: 'https://temp.bragi.now/voice.mp3' }
	assert.deepEqual(await submit('Image 1 dances to Audio 1', { genMode: 'reference-to-video', duration: '10', resolution: '1080p', aspect_ratio: '9:16', watermark: 'true', refImages: [image(1)], refVideos: [ref.video], refAudios: [ref.audio] }), {
		model: 'sv-happywan', mode: 'reference-to-video', duration: 10, prompt: 'Image 1 dances to Audio 1',
		images: [image(1)], videos: [ref.video], audios: [ref.audio],
		metadata: { resolution: '1080p', ratio: '9:16', audio: true, watermark: true },
	})

	// First frame with the catalog defaults.
	assert.deepEqual(await submit('She smiles', { genMode: 'first-frame', refImages: [image(1)] }), {
		model: 'sv-happywan', mode: 'first-frame', duration: 5, prompt: 'She smiles', images: [image(1)],
		metadata: { resolution: '1080p', ratio: 'adaptive', audio: true, watermark: false },
	})

	// An invalid duration never reaches the gateway.
	requests = []
	await assert.rejects(video.generateVideo('x', { modelId: 'sv-happywan', genMode: 'text-to-video', duration: '46' }, { catalogModelId: 'happywan' }), /Auto or a whole number from 2 to 45/)
	assert.equal(requests.length, 0)
	await assert.rejects(video.generateVideo('x', { modelId: 'sv-happywan', genMode: 'text-to-video', version: 'prime' }, { catalogModelId: 'happywan' }), /Standard only/)
	await assert.rejects(video.generateVideo('x', { modelId: 'sv-happywan', genMode: 'text-to-video', resolution: '4k-hdr' }, { catalogModelId: 'happywan' }), /only 480p/)
	assert.equal(requests.length, 0)

	// The actual queued route survives pause and restore without repeating its POST.
	const now = Date.now
	let clock = now()
	const start = clock
	const endpoint = 'https://gateway.one-take-ai.com/v1/videos'
	const resultUrl = 'https://example.test/clip.mp4'
	const checkLog = []
	const plugin = new BragiCanvas()
	Object.assign(plugin, { app, settings: { providers: { svnewapi: 'fixture' } } })
	const actual = new SvNewApiVideoProvider('fixture', app, 'assets', 'https://gateway.one-take-ai.com')
	globalThis.__request = async request => {
		checkLog.push(request)
		if (request.url === resultUrl) {
			assert.equal(request.headers?.Authorization, undefined)
			return { status: 200, arrayBuffer: Uint8Array.of(0, 0, 0, 16, 102, 116, 121, 112).buffer }
		}
		assert.equal(request.headers.Authorization, 'Bearer fixture')
		if (request.method === 'POST') {
			assert.equal(request.url, endpoint)
			return { status: 200, json: { id: 'accepted-happywan', status: 'queued' } }
		}
		assert.equal(request.url, endpoint + '/accepted-happywan')
		return { status: 200, json: clock < start + 741000 ? { status: 'in_progress' } : { status: 'completed', metadata: { url: resultUrl } } }
	}
	const accepted = await actual.generateVideo('A cube turns', { modelId: 'sv-happywan', genMode: 'text-to-video', duration: '2', resolution: '480p' }, { catalogModelId: 'happywan' })
	assert.equal(accepted.taskId, 'accepted-happywan')
	const placeholder = { id: 'result' }
	let data = { nodes: [{ id: 'result', type: 'text', x: 0, y: 0, width: 300, height: 400 }], edges: [{ id: 'edge', fromNode: 'prompt', toNode: 'result' }] }
	const canvas = { nodes: new Map([['result', placeholder]]), getData: () => structuredClone(data), removeNode: node => canvas.nodes.delete(node.id), importData: next => { data = next }, requestSave: async () => {} }
	const snapshot = { taskId: accepted.taskId, providerName: 'svnewapi', apiModelId: 'sv-happywan', modelName: 'Happywan', canvasPath: 'Test.canvas', sourceNodeId: 'prompt', placeholderNodeId: 'result', outputDir: 'assets', startedAt: start, outputType: 'video' }
	let q = new TaskQueue()
	let saved
	try {
		Date.now = () => clock
		q.onChange = () => { saved = JSON.stringify(q.getSnapshots()) }
		await q.addTask({ snapshot, provider: plugin.buildTaskProvider(snapshot), canvas, placeholder, sourceNode: { id: 'prompt' } })
		assert.equal(q.getSnapshots()[0].checkDeadlineAt, start + 600000)
		clock = start + 350000
		await q.pollAll()
		assert.equal(q.getSnapshots()[0].state, 'polling')
		clock = start + 600000
		await q.pollAll()
		assert.equal(JSON.parse(saved)[0].state, 'needs-attention')
		q.stop()
		q = new TaskQueue()
		q.restore(JSON.parse(saved))
		q.bindCanvas(canvas, 'Test.canvas', task => plugin.buildTaskProvider(task))
		clock = start + 741000
		await q.pollAll()
		assert.equal(checkLog.length, 2)
		placeholder.presentation.onResume()
		await q.pollAll()
		assert.equal(q.activeCount, 0)
		assert.equal(checkLog.filter(c => c.method === 'POST').length, 1)
		assert.equal(checkLog.filter(c => c.url === resultUrl).length, 1)
		assert.equal(data.nodes[0].file, writes.at(-1).path)
	} finally { Date.now = now; q.stop() }
	console.log('SVRouter Happywan checks passed, including ten-minute pause and single-submit resume')
} finally {
	globalThis.window = previousWindow
	delete globalThis.__request
	await runtime.cleanup()
}
