import assert from 'node:assert/strict'
import { build } from 'esbuild'

globalThis.window = { setTimeout: (fn, ms) => setTimeout(fn, ms === 10000 || ms === 3000 ? 0 : ms), clearTimeout }

const bundle = await build({
	stdin: { contents: `export { APIMartProvider } from './src/providers/apimart.ts';
		export { buildApimartMidjourneyRequest } from './src/providers/apimart-midjourney.ts';`, resolveDir: process.cwd(), loader: 'ts' },
	bundle: true, platform: 'node', format: 'esm', write: false,
	plugins: [{
		name: 'mock-obsidian',
		setup(plugin) {
			plugin.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }))
			plugin.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
				contents: 'export function requestUrl(options) { return globalThis.bragiMidjourneyRequest(options) }',
			}))
		},
	}],
})
const { APIMartProvider, buildApimartMidjourneyRequest } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)

const styleImage = 'https://temp.bragi.now/style.png'
const niji7 = buildApimartMidjourneyRequest('Test', { version: 'niji-7', speed: 'turbo' }, [])
assert.deepEqual(niji7, { model: 'midjourney', prompt: 'Test', version: '7', niji: true, size: '1:1', speed: 'turbo' })
assert.deepEqual(buildApimartMidjourneyRequest('Test', { version: 'niji-8', speed: 'turbo', resolution: 'hd' }, [styleImage]), {
	model: 'midjourney', prompt: 'Test', version: '8', niji: true, size: '1:1', speed: 'fast', hd: true, image_urls: [styleImage],
})
assert.throws(() => buildApimartMidjourneyRequest('Test --repeat 2', {}, []), /Bragi count control/)
assert.throws(() => buildApimartMidjourneyRequest('Test --r 2', {}, []), /Bragi count control/)

const paths = []
const start = Date.now()
let clock = start
const app = { vault: { adapter: {
	exists: async () => true,
	writeBinary: async path => { paths.push(path); clock += 500 },
} } }
const provider = new APIMartProvider('test-key', app, 'assets')
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]).buffer
const jpeg = new Uint8Array([255, 216, 255, 224]).buffer
const url = name => `https://example.com/${name}`
const response = (status, json = {}, arrayBuffer) => ({ status, json, arrayBuffer, headers: {} })
let submissions = 0
let statusReads = 0
let detailAvailable = true
let secondDownloadWorks = true
globalThis.bragiMidjourneyRequest = async options => {
	if (options.method === 'POST') {
		assert.equal(options.url, 'https://api.apimart.ai/v1/midjourney/generations')
		assert.equal(options.headers.Authorization, 'Bearer test-key')
		assert.deepEqual(JSON.parse(options.body), {
			model: 'midjourney', prompt: 'Clay fox', version: '8.2', size: '16:9', speed: 'fast', raw: true, sref: [styleImage], stylize: 250,
		})
		return response(200, { data: ++submissions === 1 ? [{ task_id: 'task_test' }] : { task_id: 'task_test' } })
	}
	if (options.url.endsWith('/tasks/task_test')) {
		clock += 1000
		if (++statusReads === 1) return response(503)
		return response(200, { data: { status: 'completed', result: { images: [{ url: [url('grid')] }] } } })
	}
	if (options.url.endsWith('/midjourney/task_test')) return detailAvailable
		? response(200, { image_urls: [url('first'), url('second')], grid_image_url: url('grid') })
		: response(502)
	assert.equal(options.headers, undefined)
	if (options.url === url('second') && !secondDownloadWorks) return response(403)
	// The first URL finishes last. Keep the timestamp paired with its own file.
	if (options.url === url('first')) await new Promise(resolve => setImmediate(resolve))
	clock += 100
	return response(200, {}, options.url === url('second') ? jpeg : png)
}

const options = { modelId: 'midjourney', version: 'v8.2', refImages: [styleImage], reference_kind: 'style', style: 'raw', speed: 'fast', ar: '16:9', stylize: '250' }
const now = Date.now
let result
try {
	Date.now = () => clock
	result = await provider.generateImage('Clay fox', options)
} finally {
	Date.now = now
}
const outputs = [result, ...result.additionalImages]
assert.deepEqual(outputs.map(image => image.filePath), ['assets/mj_task_test_1.png', 'assets/mj_task_test_2.jpg'])
assert.deepEqual(paths, outputs.map(image => image.filePath).reverse())
assert.deepEqual(outputs.map(image => image.receivedAt - start), [2700, 2100])
assert.equal(submissions, 1)
assert.equal(statusReads, 2)

secondDownloadWorks = false
const partial = await provider.generateImage('Clay fox', options)
assert.deepEqual(partial.additionalImages, [])
assert.match(partial.warning, /Saved 1 of 2 Midjourney images \(task task_test\)/)

detailAvailable = false
const fallback = await provider.generateImage('Clay fox', options)
assert.match(fallback.filePath, /mj_task_test_1\.png$/)
assert.deepEqual(fallback.additionalImages, [])
console.log('APIMart Midjourney request, polling, and image result checks passed.')
