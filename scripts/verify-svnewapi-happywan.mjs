import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

// Happywan through SVRouter (sv-happywan on the gateway's Model Studio channel): catalog
// opt-in, shared Model Studio prompt rules, and the exact gateway bodies. No network calls.
const runtime = await testRuntime(`
export { SvNewApiVideoProvider } from './src/providers/svnewapi';
export { ALL_MODELS, getEnabledModels, getProviderModes } from './src/models';
export { getConnectedConfiguredProviderIds, enableModelWithProvider } from './src/provider-model-prefs';
export { allowsEmptyPrompt } from './src/generation-prompt';
`)
let requests = []
globalThis.__request = async request => {
	requests.push(request)
	return { status: 200, headers: {}, json: { id: 'task_happywan', status: 'queued' } }
}
const gateway = 'https://gateway.example.test'
const app = { vault: { adapter: { exists: async () => true } } }

try {
	const { SvNewApiVideoProvider, ALL_MODELS, getEnabledModels, getProviderModes, getConnectedConfiguredProviderIds, enableModelWithProvider, allowsEmptyPrompt } = runtime.module

	// Catalog: SVRouter offers all four Model Studio modes and is never enabled by default.
	const model = ALL_MODELS.find(model => model.id === 'happywan')
	assert.equal(model.supportedProviders.svnewapi?.apiModelId, 'sv-happywan')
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
		const result = await video.generateVideo(prompt, { modelId: 'sv-happywan', ...params })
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
		model: 'sv-happywan', mode: 'first-frame', duration: -1, prompt: 'She smiles', images: [image(1)],
		metadata: { resolution: '1080p', ratio: 'adaptive', audio: true, watermark: false },
	})

	// An invalid duration never reaches the gateway.
	requests = []
	await assert.rejects(video.generateVideo('x', { modelId: 'sv-happywan', genMode: 'text-to-video', duration: '46' }), /Auto or a whole number from 2 to 45/)
	assert.equal(requests.length, 0)

	console.log('SVRouter Happywan checks passed')
} finally {
	delete globalThis.__request
	await runtime.cleanup()
}
