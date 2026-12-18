import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(
	"export { buildApimartPixverseRequest, validatePixverseDurations } from './src/providers/apimart-pixverse-payload';" +
	"export { getModelById, getProviderModes } from './src/models';" +
	"export { inferMode } from './src/generation-mode';" +
	"export { allowsEmptyPrompt } from './src/generation-prompt';" +
	"export { APIMartProvider } from './src/providers/apimart';",
)
try {
	const { buildApimartPixverseRequest: build, validatePixverseDurations, getModelById, getProviderModes, inferMode, allowsEmptyPrompt, APIMartProvider } = runtime.module
	const model = getModelById('pixverse-v7')
	assert.deepEqual(Object.keys(model.supportedProviders), ['apimart'])
	const modes = getProviderModes(model, 'apimart')
	assert.deepEqual(modes, ['text-to-video', 'first-frame', 'reference-to-video'])
	for (const [images, videos, audios, expected] of [
		[0, 0, 0, 'text-to-video'], [1, 0, 0, 'first-frame'], [2, 0, 0, 'reference-to-video'],
		[0, 1, 0, 'reference-to-video'], [1, 0, 1, 'reference-to-video'], [0, 0, 1, 'reference-to-video'],
	]) assert.equal(inferMode(modes, images, videos, audios), expected)
	assert.equal(allowsEmptyPrompt(model.id, 'first-frame', 1, 0, 0, 'apimart'), true)
	assert.equal(allowsEmptyPrompt(model.id, 'reference-to-video', 0, 1, 0, 'apimart', 1), true)
	assert.equal(allowsEmptyPrompt(model.id, 'reference-to-video', 0, 2, 0, 'apimart', 1), false)
	const defaults = { model: 'pixverse-v7', duration: 5, resolution: '720p', audio: false }
	const image = 'https://cdn.bragi.now/test/image.png'
	const video = 'https://cdn.bragi.now/test/video.mp4'
	const audio = 'https://cdn.bragi.now/test/audio.wav'
	assert.deepEqual(build(' scene '), { ...defaults, prompt: 'scene' })
	assert.deepEqual(build('', { genMode: 'first-frame', refImages: [image], aspect_ratio: '9:16' }), { ...defaults, image_urls: [image] })
	assert.deepEqual(build('@Image1 @Video1 @Audio1', { genMode: 'reference-to-video', refImages: [image], refVideos: [video], refAudios: [audio], resolution: '2k', audio: 'true' }), {
		...defaults, resolution: '2k', audio: true, prompt: '@Image1 @Video1 @Audio1', image_references: [{ url: image, ref_name: 'Image1' }],
		video_references: [{ url: video, ref_name: 'Video1' }], audio_references: [{ url: audio, ref_name: 'Audio1' }],
	})
	assert.deepEqual(build('', { refAudios: [audio], aspect_ratio: 'auto' }), { ...defaults, audio_references: [{ url: audio, ref_name: 'Audio1' }] })
	assert.equal(build('scene', { duration: '3' }).duration, 3)
	assert.equal(build('scene', { duration: 60 }).duration, 60)
	for (const duration of [2, 61, 3.5, 'x']) assert.throws(() => build('scene', { duration }), /whole number/)
	assert.throws(() => build('', { refVideos: [video] }), /requires a prompt/)
	assert.throws(() => build('scene', { genMode: 'first-frame', refImages: [image], refAudios: [audio] }), /exactly one image/)
	assert.throws(() => build('scene', { genMode: 'reference-to-video', refImages: Array(31).fill(image) }), /at most 30/)
	assert.throws(() => build('scene', { refPdfs: ['pdf'] }), /PDF/)
	validatePixverseDurations([3, 27], 'video')
	assert.throws(() => validatePixverseDurations([2.999], 'video'), /at least 3/)
	assert.throws(() => validatePixverseDurations([3, 27.001], 'audio'), /at most 30/)
	const provider = new APIMartProvider('test', { vault: {} }, 'Tests')
	const calls = []
	globalThis.__request = async options => {
		calls.push(options)
		return { status: 200, json: { data: [{ task_id: 'pixverse-task' }] } }
	}
	assert.deepEqual(await provider.generateVideo('scene', { modelId: model.id, genMode: 'reference-to-video', refImages: [image] }), { done: false, taskId: 'pixverse-task' })
	assert.equal(calls[0].url, 'https://api.apimart.ai/v1/videos/generations')
	assert.deepEqual(JSON.parse(calls[0].body), { ...defaults, prompt: 'scene', image_references: [{ url: image, ref_name: 'Image1' }] })
	await assert.rejects(provider.generateVideo('scene', { modelId: model.id, refImages: ['https://example.org/image.png'] }), /Bragi Relay/)
	assert.equal(calls.length, 1)
	console.log('PixVerse V7 catalog, mode and APIMart payload checks passed')
} finally {
	delete globalThis.__request
	await runtime.cleanup()
}
