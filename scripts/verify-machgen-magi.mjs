import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module: rt, cleanup } = await testRuntime(`
export { buildMachGenRequest, MachGenVideoProvider, validateMachGenDurations } from './src/providers/machgen'
export { getProvider } from './src/providers/registry'
export { migrateSettings } from './src/settings-migrations'
export { magi2, magi25 } from './src/models/magi-2'
export { applyProviderOverride } from './src/models/params'
export { allowsEmptyPrompt } from './src/generation-prompt'
`)
try {
	const make = (prompt, params = {}) => rt.buildMachGenRequest(prompt, { modelId: 'Magi-2', ...params })
	const img = 'https://relay.example/image.png'
	const vid = 'https://relay.example/video.mp4'
	assert.deepEqual(make('Text'), { model: 'Magi-2', task_type: 'T2V', prompt: 'Text', video_config: { height: 1080, aspect_ratio: '16:9', duration_secs: 5, audio: true } })
	assert.deepEqual(make('Text', { resolution: '540p', duration: '4', generate_audio: 'false', seed: 0 }).video_config, { height: 540, aspect_ratio: '16:9', duration_secs: 4, audio: false, fps: 25 })
	assert.equal(make('Text', { modelId: 'Magi-2.5', duration: '-1' }).video_config.duration_secs, -1)
	assert.deepEqual(make('', { genMode: 'first-last-frame', refImages: [img, img] }).keyframe_indices, [0, -1])
	const refs = make('Animate @Image1 and @Video1', { modelId: 'Magi-2.5', genMode: 'reference-to-video', refImages: [img], refVideos: [vid] })
	assert.deepEqual(refs.subject_to_image_ids, { Image1: [0] })
	assert.deepEqual(refs.subject_to_video_ids, { Video1: [0] })
	assert.deepEqual(refs.src_image_urls, [img])
	assert.deepEqual(refs.src_video_urls, [vid])
	assert.equal(make('Ref', { modelId: 'Magi-2.5', genMode: 'reference-to-video', refImages: Array(50).fill(img) }).src_image_urls.length, 50)
	for (const [p, v] of [
		['', {}], ['Text', { resolution: '720p', duration: -1 }], ['Text', { resolution: '540p', aspect_ratio: 'adaptive' }],
		['Text', { modelId: 'Magi-2.5', resolution: '720p' }], ['', { genMode: 'first-frame', refImages: [img], resolution: '720p' }],
		['', { genMode: 'reference-to-video', refImages: [img] }], ['Text', { refImages: [img] }],
		['@Image2', { genMode: 'reference-to-video', refImages: [img] }], ['Text', { genMode: 'reference-to-video', refImages: Array(11).fill(img) }],
		['Text', { genMode: 'first-frame', refImages: ['https://secret@relay.example/x'] }], ['Text', { seed: 4294967296 }],
	]) assert.throws(() => make(p, v))
	assert.throws(() => rt.validateMachGenDurations('Magi-2', [20, 20], []))
	assert.throws(() => rt.validateMachGenDurations('Magi-2.5', [1], []))
	rt.validateMachGenDurations('Magi-2.5', [20, 20], [2, 30])
	assert.equal(rt.allowsEmptyPrompt('magi-2.5', 'first-frame', 1, 0, 0, 'machgen'), true)
	assert.equal(rt.allowsEmptyPrompt('magi-2', 'reference-to-video', 1, 0, 0, 'machgen'), false)
	const duration = rt.magi2.params.find(p => p.id === 'duration')
	assert.equal(rt.applyProviderOverride(duration, 'sandai').type, 'range')
	assert.equal(rt.applyProviderOverride(duration, 'machgen').type, 'select')
	assert.equal(rt.applyProviderOverride(duration, 'machgen').min, undefined)
	assert.equal(rt.magi25.supportedProviders.machgen.apiModelId, 'Magi-2.5')
	const settings = rt.migrateSettings({ providers: { machgen: 'fixture', sandai: 'old' } }).settings
	assert.equal(settings.providers.sandai, 'old')
	assert.equal(rt.getProvider('machgen').isConfigured(settings), true)
	assert.equal(settings.providerModelPrefs.machgen, undefined)
	const id = 't-fixture'
	const bytes = new Uint8Array([1, 2, 3]).buffer
	let written, posts = 0, checks = 0, downloads = 0
	const provider = new rt.MachGenVideoProvider('fixture', { vault: { adapter: {
		exists: async () => true, writeBinary: async (path, data) => { written = { path, data } },
	} } }, 'output')
	globalThis.__request = async ({ url, headers, method, body }) => {
		assert.equal(headers.Authorization, 'Bearer fixture')
		if (method === 'POST') {
			posts++
			assert.equal(url, 'https://api.machgen.ai/api/v0/generate')
			assert.equal(JSON.parse(body).model, 'Magi-2')
			return { status: 200, json: { task_id: id } }
		}
		if (url === 'https://api.machgen.ai/api/v0/assets/' + id) {
			downloads++
			return { status: 200, arrayBuffer: bytes }
		}
		assert.equal(url, 'https://api.machgen.ai/api/v0/tasks/' + id)
		checks++
		return { status: 200, json: checks === 1 ? { status: 'RUNNING' } : { status: 'COMPLETED', task_output: { video: 'https://other.example/video.mp4' } } }
	}
	assert.deepEqual(await provider.generateVideo('Text', { modelId: 'Magi-2' }), { done: false, taskId: id })
	assert.deepEqual(await provider.checkStatus(id), { done: false, taskId: id })
	assert.deepEqual(await provider.checkStatus(id), { done: true, filePath: 'output/machgen_magi_' + id + '.mp4' })
	assert.equal(posts, 1); assert.equal(checks, 2); assert.equal(downloads, 1)
	assert.equal(written.data, bytes)
	globalThis.__request = async () => ({ status: 429, headers: { 'retry-after': '1' } })
	await assert.rejects(provider.checkStatus(id), e => e.kind === 'retryable')
	globalThis.__request = async () => ({ status: 200, json: { status: 'FAILED' } })
	await assert.rejects(provider.checkStatus(id), e => e.kind === 'terminal')
	globalThis.__request = async () => ({ status: 200, json: {} })
	await assert.rejects(provider.checkStatus(id), e => e.kind === 'attention')
	await assert.rejects(provider.generateVideo('Text', { modelId: 'Magi-2' }), /Check provider task history/)
} finally {
	delete globalThis.__request
	await cleanup()
}
