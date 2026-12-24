import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module: rt, cleanup } = await testRuntime(`
export { buildSandAiRequest, SandAiVideoProvider } from './src/providers/sandai'
export { getProvider } from './src/providers/registry'
export { migrateSettings } from './src/settings-migrations'
export { inferMode } from './src/generation-mode'
export { allowsEmptyPrompt } from './src/generation-prompt'
`)
try {
	const refs = ['https://relay.example/one.png', 'https://relay.example/two.png']
	const modes = ['text-to-video', 'reference-to-video']
	assert.equal(rt.inferMode(modes, 1, 0), 'reference-to-video')
	assert.equal(rt.inferMode(modes, 2, 0), 'reference-to-video')
	assert.equal(rt.inferMode(modes, 0, 0), 'text-to-video')
	assert.equal(rt.allowsEmptyPrompt('magi-2', 'reference-to-video', 1, 0, 0, 'sandai'), false)
	assert.equal(rt.allowsEmptyPrompt('magi-2', 'reference-to-video', 1, 0, 0, 'pika'), true)
	assert.deepEqual(rt.buildSandAiRequest('Text only', {}), {
		model: 'magi-2', parts: [{ type: 'text', text: 'Text only' }],
		duration: 5, aspectRatio: '16:9', resolution: '1080p', generateAudio: true,
	})
	const p = rt.buildSandAiRequest('Use images', { genMode: 'reference-to-video', refImages: refs, duration: 4, generate_audio: 'false', seed: 0 })
	assert.deepEqual(p.parts.slice(1), refs.map(url => ({ type: 'reference_image', image: { url } })))
	assert.equal(p.generateAudio, false)
	assert.equal(p.seed, 0)
	for (const args of [
		['', {}], ['Text', { genMode: 'first-frame', refImages: refs.slice(0, 1) }],
		['Text', { genMode: 'reference-to-video', refImages: Array(11).fill(refs[0]) }],
		['Text', { genMode: 'reference-to-video', refImages: ['https://person:pass@relay.example/a.png'] }],
		['Text', { genMode: 'reference-to-video', refImages: refs, refVideos: ['https://relay.example/clip.mp4'] }],
		['Text', { duration: 3 }], ['Text', { resolution: '720p' }],
	]) assert.throws(() => rt.buildSandAiRequest(...args))
	const configured = rt.migrateSettings({ providers: { sandai: 'fixture-key', pika: 'existing-fixture' } }).settings
	assert.equal(configured.providers.pika, 'existing-fixture')
	assert.equal(rt.getProvider('sandai').isConfigured(configured), true)
	assert.equal(configured.providerModelPrefs.sandai, undefined)

	const id = '9223372036854775807'
	const target = 'https://output.example/video.mp4?temporary=fixture'
	const contents = new Uint8Array([1, 2, 3]).buffer
	let write
	const provider = new rt.SandAiVideoProvider('fixture-key', { vault: { adapter: {
		exists: async () => true, writeBinary: async (path, data) => { write = { path, data } },
	} } }, 'output')
	let calls = 0
	globalThis.__request = async ({ url, headers, method }) => {
		calls++
		if (url === target) {
			assert.equal(headers, undefined)
			return { status: 200, arrayBuffer: contents }
		}
		assert.equal(headers.Authorization, 'Bearer fixture-key')
		if (method === 'POST') return { status: 202, json: { id } }
		assert.equal(url, 'https://api.sand.ai/v2/generations/' + id)
		return { status: 200, json: calls === 2 ? { status: 'processing' } : { status: 'succeeded', output: { videoUrl: target } } }
	}
	assert.deepEqual(await provider.generateVideo('Text'), { done: false, taskId: id })
	assert.deepEqual(await provider.checkStatus(id), { done: false, taskId: id })
	const path = 'output/sand_ai_magi_2_' + id + '.mp4'
	assert.deepEqual(await provider.checkStatus(id), { done: true, filePath: path })
	assert.deepEqual(write, { path, data: contents })
	assert.equal(calls, 4)
	globalThis.__request = async () => ({ status: 409, json: { error: { details: { generation_id: id } } } })
	assert.deepEqual(await provider.generateVideo('Text'), { done: false, taskId: id })
	globalThis.__request = async () => { throw new Error('Temporary network interruption') }
	await assert.rejects(provider.generateVideo('Text'), /Check provider task history/)
} finally {
	delete globalThis.__request
	await cleanup()
}
