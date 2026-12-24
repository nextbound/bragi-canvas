import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module: { BragiCanvas, getProvider, migrateSettings, enableModelWithProvider, TaskQueue }, cleanup } = await testRuntime(`
	export { default as BragiCanvas } from './src/main'
	export { getProvider } from './src/providers/registry'
	export { migrateSettings } from './src/settings-migrations'
	export { enableModelWithProvider } from './src/provider-model-prefs'
	export { TaskQueue } from './src/task-queue'
`)
const now = Date.now
const originalWindow = globalThis.window
globalThis.window = { setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {} }
const image = 'https://example.test/ref.png'
const video = 'https://example.test/ref.mp4'
const api = 'https://api.beatapi.io/v1'
const providers = { beatapi: 'fixture' }
const seedance = 'seedance-2.6'
const seedream = 'seedream-5.5'
const context = { catalogModelId: seedance }
const spec = getProvider('beatapi')

try {
	assert.equal(migrateSettings({ settingsSchemaVersion: 20 }).settings.providers.beatapi, '')
	const { settings } = migrateSettings({ settingsSchemaVersion: 20, providers })
	assert.ok(spec.isConfigured(settings))
	assert.deepEqual(settings.modelPrefs, {})
	assert.deepEqual(settings.providerModelPrefs, {})
	const legacy = migrateSettings({ providers: { ...providers, byteplus: 'fixture' },
		modelPrefs: { [seedance]: { enabled: true, selectedProvider: 'byteplus' } } }).settings
	assert.notEqual(legacy.providerModelPrefs.beatapi?.[seedance], true)
	enableModelWithProvider(legacy, seedance, 'beatapi')
	assert.equal(legacy.modelPrefs[seedance].selectedProvider, 'byteplus')
	globalThis.__request = async request => {
		assert.equal(request.url, api + '/models')
		assert.equal(request.headers.Authorization, 'Bearer fixture')
		return { status: 200 }
	}
	assert.equal((await spec.testConnection(providers)).ok, true)

	const writes = []
	const app = { vault: { adapter: { exists: async () => true, writeBinary: async path => writes.push(path) } } }
	const plugin = Object.assign(new BragiCanvas(), { app, settings })
	const outputDir = 'saved'
	const provider = spec.makeVideo({ settings, app, outputDir })
	await assert.rejects(provider.generateVideo('Test', { modelId: seedance, resolution: 'draft' }, context), /resolution/)
	await assert.rejects(provider.generateVideo('Test', { modelId: seedance, genMode: 'video-edit', refImages: [image] }, context), /requires a video/)
	await assert.rejects(provider.generateImage('Test', { modelId: seedream, refImages: Array(11).fill(image) }), /10/)
	for (const [status, data, kind] of [[429, {}, 'retryable'], [403, {}, 'attention'], [200, { status: 'failed' }, 'terminal'], [200, {}, 'attention']]) {
		globalThis.__request = async () => ({ status, json: { data } })
		await assert.rejects(provider.checkStatus('task'), { kind })
	}

	let clock = now()
	Date.now = () => clock
	for (const outputType of ['image', 'video']) {
		const isImage = outputType === 'image'
		const apiModelId = isImage ? seedream : seedance
		const taskId = 'task_' + outputType
		const start = clock
		const calls = []
		const url = isImage ? image : video
		globalThis.__request = async request => {
			calls.push(request)
			if (request.url === url) {
				assert.equal(request.headers?.Authorization, undefined)
				return { status: 200, arrayBuffer: isImage ? Uint8Array.of(137,80,78,71,13,10,26,10).buffer : Uint8Array.of(0,0,0,24,102,116,121,112).buffer }
			}
			assert.equal(request.headers.Authorization, 'Bearer fixture')
			if (request.method === 'POST') return { status: 202, json: { data: { id: taskId } } }
			assert.equal(request.url, api + '/tasks/' + taskId)
			const output = isImage ? { media: [{ type: 'image', url }] } : { url }
			return { status: 200, json: { data: clock < start + 700000 ? { status: 'processing' } : { status: 'succeeded', output } } }
		}
		const submitted = isImage
			? await spec.makeImage({ settings, app, outputDir }).generateImage('Test', { modelId: seedream, refImages: [image] })
			: await provider.generateVideo('Test', { modelId: seedance, genMode: 'video-edit', resolution: '4k', refVideos: [video], duration: '30', generate_audio: 'false' }, context)
		assert.deepEqual(submitted, { done: false, taskId })
		assert.equal(calls.length, 1)
		assert.equal(calls[0].url, api + '/' + outputType + 's/tasks')
		assert.match(calls[0].headers['Idempotency-Key'], /^[0-9a-f-]{36}$/)
		assert.deepEqual(JSON.parse(calls[0].body), isImage
			? { model: seedream, prompt: 'Test', images: [image], aspect_ratio: '1:1', resolution: '2K' }
			: { model: seedance, prompt: 'Test', reference_videos: [video], task_type: 'edit', aspect_ratio: 'adaptive', resolution: '4K', generate_audio: false })
		const sourceNode = { id: 'prompt' }
		const placeholder = { id: 'output' }
		let data = { nodes: [{ id: 'output', type: 'text', x: 0, y: 0, width: 300, height: 400 }], edges: [] }
		const canvas = {
			nodes: new Map([['output', placeholder]]), getData: () => structuredClone(data),
			removeNode: node => canvas.nodes.delete(node.id), importData: next => { data = next }, requestSave: async () => {},
		}
		const snapshot = { taskId, providerName: 'beatapi', apiModelId, modelName: apiModelId, canvasPath: 'Test.canvas',
			sourceNodeId: sourceNode.id, placeholderNodeId: placeholder.id, outputDir, startedAt: start, outputType }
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
		await Promise.all([queue.pollAll(), queue.pollAll()])
		assert.equal(queue.activeCount, 0)
		assert.equal(calls.filter(c => c.method === 'POST').length, 1)
		assert.equal(calls.filter(c => c.url === url).length, 1)
		assert.equal(data.nodes[0].file, writes.at(-1))
		assert.ok(data.nodes[0].file.startsWith(outputDir + '/'))
		queue.stop()
	}
	// A lost create receipt survives restart. Only the same key, endpoint and
	// serialized body may be replayed. Once an ID is received, only GET is used.
	const testApp = { vault: { adapter: { exists: async () => true, writeBinary: async () => {} } } }
	for (const modality of ['video', 'image']) {
	const testProvider = spec.makeVideo({ settings, app: testApp, outputDir })
	const isImage = modality === 'image'
	const newSubmission = () => isImage
		? testProvider.prepareImage('Recover', { modelId: seedream, refImages: [image] })
		: testProvider.prepareVideo('Recover', { modelId: seedance, duration: '5' }, context)
	const submission = await newSubmission()
	assert.notEqual((await newSubmission()).key, submission.key)
	await assert.rejects(testProvider.prepareVideo('Recover', { modelId: seedance, duration: '-1' }, context), /4 to 30/)
	let persisted
	let posts = 0
	let gets = 0
	const remoteId = 'remote_receipt'
	const placeholder = { id: 'pending' }
	let canvasData = { nodes: [{ id: 'pending', type: 'text', x: 0, y: 0, width: 300, height: 400 }], edges: [] }
	const canvas = {
		nodes: new Map([['pending', placeholder]]), getData: () => structuredClone(canvasData),
		removeNode: node => canvas.nodes.delete(node.id), importData: next => { canvasData = next }, requestSave: async () => {},
	}
	globalThis.__request = async request => {
		if (request.method === 'POST') {
			assert.equal(request.headers['Idempotency-Key'], submission.key)
			assert.equal(request.body, submission.body)
			assert.equal(request.url, api + '/' + modality + 's/tasks')
			// Before each POST, the full original request must be persisted.
			assert.deepEqual(JSON.parse(persisted)[0].beatapiSubmission, submission)
			posts++
			if (posts === 1) throw new Error('Network response lost')
			if (posts === 2) return { status: 409, json: {} }
			return { status: 201, json: { data: { id: remoteId } } }
		}
		assert.equal(request.url, api + '/tasks/' + remoteId)
		gets++
		return { status: 200, json: { data: { status: 'processing' } } }
	}
	let recovery = new TaskQueue()
	recovery.onChange = () => { persisted = JSON.stringify(recovery.getSnapshots()) }
	const pending = { taskId: submission.key, beatapiSubmission: submission, providerName: 'beatapi', apiModelId: isImage ? seedream : seedance,
		modelName: modality, canvasPath: 'Test.canvas', sourceNodeId: 'prompt', placeholderNodeId: 'pending', outputDir, startedAt: clock, outputType: modality }
	const queuedProvider = plugin.buildTaskProvider(pending)
	// No request may be sent if the initial durable write fails.
	recovery.onChange = () => { throw new Error('Storage not available') }
	await recovery.addTask({ snapshot: pending, provider: queuedProvider, canvas, placeholder, sourceNode: { id: 'prompt' } })
	await recovery.pollAll()
	assert.equal(posts, 0)
	recovery.onChange = () => { persisted = JSON.stringify(recovery.getSnapshots()) }
	recovery.resume('pending', 'Test.canvas')
	await recovery.pollAll()
	assert.equal(posts, 1)
	recovery.stop()
	recovery = new TaskQueue()
	recovery.onChange = () => { persisted = JSON.stringify(recovery.getSnapshots()) }
	recovery.restore(JSON.parse(persisted))
	recovery.bindCanvas(canvas, 'Test.canvas', () => queuedProvider)
	clock += 60000
	await recovery.pollAll()
	assert.equal(posts, 2)
	clock += 60000
	await recovery.pollAll()
	assert.equal(posts, 3)
	assert.equal(JSON.parse(persisted)[0].beatapiTaskId, remoteId)
	assert.equal(JSON.parse(persisted)[0].beatapiSubmission, undefined)
	recovery.stop()
	recovery = new TaskQueue()
	recovery.onChange = () => { persisted = JSON.stringify(recovery.getSnapshots()) }
	recovery.restore(JSON.parse(persisted))
	recovery.bindCanvas(canvas, 'Test.canvas', () => queuedProvider)
	clock += 1000
	await recovery.pollAll()
	assert.equal(gets, 1)
	assert.equal(posts, 3)
	recovery.stop()
	const expired = { ...submission, createdAt: clock - 24 * 60 * 60 * 1000 }
	await assert.rejects(testProvider.submitBeatApi(expired), /expired/)
	const wrongAccount = spec.makeVideo({ settings: { ...settings, providers: { ...settings.providers, beatapi: 'other-fixture' } }, app: testApp, outputDir })
	await assert.rejects(wrongAccount.submitBeatApi(submission), /original BeatAPI connection/)
	assert.equal(posts, 3)
	}
	assert.equal(writes.length, 2)
	console.log('BeatAPI opt-in and single-submit image and video recovery passed.')
} finally {
	Date.now = now
	globalThis.window = originalWindow
	delete globalThis.__request
	await cleanup()
}
