import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
export { buildApimartKling45Request } from './src/providers/apimart-kling45-payload.ts';
export { getModelById } from './src/models/index.ts';
export { APIMartProvider } from './src/providers/apimart.ts';
`)
try {
	const { buildApimartKling45Request: build, getModelById, APIMartProvider } = runtime.module
	const model = getModelById('kling-4.5-preview')
	assert.deepEqual(model.modes, ['text-to-video', 'first-frame', 'first-last-frame'])
	assert.deepEqual(Object.keys(model.supportedProviders), ['apimart', 'beatapi'])
	const id = model.supportedProviders.apimart.apiModelId
	assert.equal(id, 'kling-v4.5-preview')
	const one = 'https://temp.bragi.now/first.png'
	const two = 'https://temp.bragi.now/last.png'
	const prompt = 'A paper boat drifts across a pond.'
	const text = { model: id, prompt, duration: 3, resolution: '480p', aspect_ratio: '16:9' }
	assert.deepEqual(build(prompt, { resolution: '480p', duration: '3' }), text)
	for (const ratio of ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']) assert.equal(build(prompt, { aspect_ratio: ratio }).aspect_ratio, ratio)
	assert.deepEqual(build(prompt, { genMode: 'first-frame', refImages: [one] }), { model: id, prompt, duration: 5, resolution: '1080p', image_urls: [one] })
	assert.deepEqual(build(prompt, { genMode: 'first-last-frame', refImages: [one, two], aspect_ratio: '16:9', duration: 45 }).image_urls, [one, two])
	assert.equal(build(prompt, { genMode: 'first-last-frame', refImages: [one, two], aspect_ratio: '16:9' }).aspect_ratio, undefined)
	for (const params of [{ duration: 2 }, { duration: 46 }, { duration: 3.5 }, { resolution: '720p' }, { aspect_ratio: 'auto' }, { genMode: 'video-edit' }, { genMode: 'first-last-frame', refImages: [one] }, { refVideos: [one] }, { refPdfs: [one] }]) {
		assert.throws(() => build(prompt, params))
	}
	assert.throws(() => build(''), /prompt/)
	const provider = new APIMartProvider('fixture-key', {}, 'fixture')
	let requests = 0
	globalThis.__request = async options => {
		requests++
		assert.equal(options.url, 'https://api.apimart.ai/v1/videos/generations')
		assert.equal(options.method, 'POST')
		assert.deepEqual(JSON.parse(options.body), text)
		return { status: 200, json: { data: [{ task_id: 'fixture_task' }] } }
	}
	assert.deepEqual(await provider.generateVideo(prompt, { modelId: id, duration: 3, resolution: '480p' }), { done: false, taskId: 'fixture_task' })
	await assert.rejects(provider.generateVideo(prompt, { modelId: id, genMode: 'first-frame' }), /connected images/)
	assert.equal(requests, 1)
	console.log('APIMart Kling 4.5 Preview checks passed.')
} finally {
	await runtime.cleanup()
}
