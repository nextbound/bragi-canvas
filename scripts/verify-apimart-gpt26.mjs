import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(
	"export { APIMartProvider } from './src/providers/apimart';\n" +
	"export { ALL_MODELS, getEnabledModels, isAggregated, isApiModelIdEditable } from './src/models';\n" +
	"export { enableModelWithProvider, getConnectedConfiguredProviderIds } from './src/provider-model-prefs';"
)
const originalWindow = globalThis.window
globalThis.window = { setTimeout, clearTimeout }
try {
	const { APIMartProvider, ALL_MODELS, getEnabledModels, isAggregated, isApiModelIdEditable,
		enableModelWithProvider, getConnectedConfiguredProviderIds } = runtime.module
	const id = 'gpt-image-2.6'
	const models = ALL_MODELS.filter(model => model.id.startsWith(id))
	assert.equal(models.length, 1)
	assert.deepEqual(Object.keys(models[0].supportedProviders), ['apimart'])
	assert.deepEqual(models[0].modes, ['text-to-image'])
	assert.equal(isAggregated(models[0], 'apimart'), true)
	assert.equal(isApiModelIdEditable(models[0], 'apimart'), false)
	const variantOptions = models[0].params.find(param => param.id === 'variant').options
	assert.deepEqual(variantOptions.map(option => option.value), ['flare', 'sunburst'])
	const settings = { providers: { apimart: 'test-key' }, modelPrefs: {}, providerModelPrefs: {} }
	const connected = model => getConnectedConfiguredProviderIds(settings, model)
	assert.deepEqual(getEnabledModels('image', [], settings.modelPrefs, connected), [])
	enableModelWithProvider(settings, id, 'apimart')
	assert.deepEqual(getEnabledModels('image', [], settings.modelPrefs, connected).map(model => model.id), [id])

	const writes = []
	const provider = new APIMartProvider('test-key', {
		vault: { adapter: { exists: async () => true, writeBinary: async path => writes.push(path) } },
	}, 'assets')
	const refs = ['https://temp.bragi.now/ref-1.png', 'https://temp.bragi.now/ref-2.png']
	const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]).buffer
	const complete = { data: { status: 'completed', result: { images: [{ url: ['https://example.test/image.png'] }] } } }
	for (const [variant, expectedVariant, quality, images] of [
		['flare', 'flare', 'high', []],
		['sunburst', 'sunburst', 'xhigh', refs],
		[undefined, 'flare', 'max', []],
	]) {
		const calls = []
		globalThis.__request = async options => {
			calls.push(options)
			if (options.method === 'POST') return { status: 200, json: { data: [{ task_id: 'test_task' }] } }
			if (options.url.endsWith('/v1/tasks/test_task')) return { status: 200, json: complete }
			assert.equal(options.url, 'https://example.test/image.png')
			return { status: 200, headers: { 'content-type': 'image/png' }, arrayBuffer: bytes }
		}
		const pending = await provider.generateImage('An oak leaf', {
			modelId: id, variant, quality, imageSize: '4K', aspectRatio: '16:9', refImages: images,
		})
		assert.equal(calls.length, 1)
		assert.deepEqual(pending, { done: false, taskId: 'test_task' })
		const result = await provider.checkImageStatus(id, pending.taskId)
		assert.equal(calls.length, 3)
		assert.equal(calls[0].url, 'https://api.apimart.ai/v1/images/generations')
		assert.deepEqual(JSON.parse(calls[0].body), {
			model: [id, expectedVariant].join('-'), prompt: 'An oak leaf', n: 1, size: '16:9',
			resolution: '4k', quality, ...(images.length ? { image_urls: images } : {}),
		})
		assert.equal(calls[1].url, 'https://api.apimart.ai/v1/tasks/test_task')
		assert.equal(calls[2].headers?.Authorization, undefined)
		assert.match(result.filePath, /^assets\/.+\.png$/)
	}
	assert.equal(writes.length, 3)
	globalThis.__request = async () => assert.fail('Invalid reference count must not submit')
	await assert.rejects(provider.generateImage('Invalid', {
		modelId: id, refImages: Array(17).fill(refs[0]),
	}), /up to 16 reference images/)

	console.log('APIMart GPT Image 2.6 catalog, opt-in, variants, quality, relay references, and async output passed.')
} finally {
	globalThis.window = originalWindow
	delete globalThis.__request
	await runtime.cleanup()
}
