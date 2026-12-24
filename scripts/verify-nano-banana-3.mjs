import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
	export { default as BragiCanvas } from './src/main';
	export { createMcpToolRegistry } from './src/mcp-tool-registry';
	export { getModelById, isApiModelIdEditable } from './src/models';
	export { GeminiProvider } from './src/providers/gemini';
`)

const modelId = 'nano-banana-3'
const apiId = 'gemini-nano-banana-3'
const proId = 'nano-banana-pro'
const prompt = 'Paint the harbor after sunset.'
const ratios = ['1:1', '16:9', '9:16', '3:2', '2:3', '4:3', '3:4', '4:5', '5:4', '21:9']
const sizes = ['1K', '2K', '4K']
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0])
const webp = Buffer.from('RIFF0000WEBP')
const inlineData = (mimeType, bytes) => ({ inlineData: { mimeType, data: bytes.toString('base64') } })
const result = (...parts) => ({ status: 200, json: { candidates: [{ content: { parts } }] } })
const url = id => `https://generativelanguage.googleapis.com/v1beta/models/${id}:generateContent`
const body = (aspectRatio, imageSize, refs = []) => ({
	contents: [{ parts: [...refs, { text: prompt }] }],
	generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio, imageSize } },
})

function makeCanvas() {
	const nodes = new Map()
	let edges = []
	const canvas = {
		nodes,
		getData: () => ({ nodes: [...nodes.values()].map(node => node.getData()), edges }),
		getEdgesForNode: node => edges.filter(edge => edge.toNode === node.id).map(edge => ({
			from: { node: nodes.get(edge.fromNode) }, to: { node }, getData: () => edge,
		})),
		createTextNode: ({ pos, size }) => addNode({ id: 'placeholder', type: 'text', ...pos, ...size }),
		removeNode: node => nodes.delete(node.id),
		importData: data => {
			edges = data.edges
			for (const node of data.nodes) if (!nodes.has(node.id)) addNode(node)
		},
		requestFrame: async () => {},
		requestSave: async () => {},
	}
	function addNode(data) {
		const node = { canvas, id: data.id, getData: () => data, setData: next => { data = next } }
		nodes.set(data.id, node)
		return node
	}
	const source = addNode({ id: 'source', type: 'text', text: prompt, x: 0, y: 0, width: 300, height: 200 })
	function connect(paths) {
		edges = paths.map((file, index) => {
			const node = addNode({ id: `ref-${index}`, type: 'file', file, x: -350, y: index * 200, width: 300, height: 200 })
			return { fromNode: node.id, toNode: source.id, toEnd: 'arrow' }
		})
		source.setData({ ...source.getData(), bragiImageOrder: paths.slice().reverse() })
	}
	return { canvas, source, connect }
}

try {
	const { BragiCanvas, GeminiProvider, createMcpToolRegistry, getModelById, isApiModelIdEditable } = runtime.module
	const { canvas, source, connect } = makeCanvas()
	const requests = [], writes = [], reads = []
	const paths = Array.from({ length: 15 }, (_, index) => `refs/shore-${index}.${index % 2 ? 'jpg' : 'png'}`)
	const inputs = new Map(paths.map((path, index) => [path, Buffer.concat([index % 2 ? jpeg : png, Buffer.of(index)])]))
	const app = {
		workspace: { getLeavesOfType: () => [{ view: { canvas, file: { path: 'fixture.canvas' } } }] },
		vault: { adapter: {
			exists: async () => true,
			readBinary: async path => {
				reads.push(path)
				return Uint8Array.from(inputs.get(path)).buffer
			},
			writeBinary: async (path, bytes) => writes.push({ path, bytes: Buffer.from(bytes) }),
		} },
	}
	const provider = new GeminiProvider('fixture', app, '_bragi/assets')
	let response = result(inlineData('image/png', png))
	globalThis.__request = async ({ url, method, body }) => {
		assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[^/]+:generateContent$/)
		assert.equal(method, 'POST')
		requests.push({ url, body: JSON.parse(body) })
		return response
	}

	const model = getModelById(modelId)
	assert.deepEqual(model.supportedProviders, {
		gemini: { apiModelId: apiId },
		svnewapi: { apiModelId: 'sv-nano-banana-3' },
	})
	assert.equal(isApiModelIdEditable(model, 'gemini'), false)
	assert.equal(isApiModelIdEditable(model, 'svnewapi'), false)
	const settings = {
		providers: { gemini: 'fixture', fal: 'fixture' },
		modelPrefs: { [proId]: { enabled: true, selectedProvider: 'fal' } },
		providerModelPrefs: { fal: { [proId]: true }, gemini: { [proId]: true } },
		modelOrder: { image: [] }, apiModelIdOverrides: {}, generatedAssets: [], knownCanvases: [],
	}
	const plugin = new BragiCanvas()
	Object.assign(plugin, { app, settings, manifest: { version: '1.66.0' }, saveData: async () => {} })
	let completion
	const runSingle = plugin.runSingleGeneration.bind(plugin)
	plugin.runSingleGeneration = (...args) => { completion = runSingle(...args); return completion }
	const tools = createMcpToolRegistry({
		getCanvas: () => canvas, app, getSettings: () => settings,
		runGeneration: (node, selection) => plugin.executeGeneration(node, selection),
	})
	const decode = response => JSON.parse(response.content[0].text)
	const list = () => decode(tools.find(tool => tool.name === 'list_models').handler({ type: 'image' }))
	const generate = tools.find(tool => tool.name === 'generate').handler
	const args = { nodeId: source.id, modelId }
	const previous = list()
	assert.deepEqual(previous.map(({ id, provider }) => [id, provider]), [[proId, 'fal']])
	assert.deepEqual(previous[0].providers, ['gemini', 'fal'])
	await assert.rejects(() => generate(args), /not enabled/)
	settings.modelPrefs[modelId] = { enabled: true, selectedProvider: 'gemini' }
	assert.deepEqual(list(), previous)
	await assert.rejects(() => generate(args), /No configured provider/)
	settings.providerModelPrefs.gemini[modelId] = true
	settings.providers.gemini = ''
	assert.deepEqual(list(), [{ ...previous[0], providers: ['fal'] }])
	settings.providers.gemini = 'fixture'
	assert.deepEqual(list().filter(entry => entry.id !== modelId), previous)
	const listed = list().find(entry => entry.id === modelId)
	assert.equal(listed.provider, 'gemini')
	assert.deepEqual(listed.modes, ['text-to-image'])
	assert.deepEqual(listed.params.map(param => [param.id, param.default, param.options.map(option => option.value)]), [
		['aspectRatio', '1:1', ratios], ['imageSize', '1K', sizes], ['background', 'auto', ['auto', 'transparent']],
	])

	async function runCanvas(params, expectedBody, expectedBytes, extension) {
		const previousNodes = new Set(canvas.nodes.keys())
		const previousWrites = writes.length
		const previousRequests = requests.length
		const started = decode(await generate({ ...args, params }))
		assert.deepEqual(started.placeholderIds, ['placeholder'])
		assert.equal(started.mode, 'text-to-image')
		assert.equal(started.expectedOutputType, 'image')
		await completion
		assert.equal(canvas.nodes.has('placeholder'), false)
		assert.deepEqual(requests.slice(previousRequests), [{ url: url(apiId), body: expectedBody }])
		const output = canvas.getData().nodes.filter(node => !previousNodes.has(node.id))
		assert.equal(output.length, 1)
		assert.equal(output[0].type, 'file')
		assert.equal(output[0].bragiGenModelName, model.name)
		assert.equal(output[0].bragiGenerationProvider, 'gemini')
		assert.equal(output[0].bragiGenVersion, '1.66.0')
		assert.ok(output[0].bragiGenReceivedAt >= output[0].bragiGenSentAt)
		assert.deepEqual(Object.keys(output[0]).filter(k => k.startsWith('bragi')).sort(),
			['bragiGenModelName', 'bragiGenReceivedAt', 'bragiGenSentAt', 'bragiGenVersion', 'bragiGenerationProvider'])
		assert.ok(output[0].file.endsWith(`.${extension}`))
		assert.deepEqual(writes.slice(previousWrites), [{ path: output[0].file, bytes: expectedBytes }])
		assert.ok(canvas.getData().edges.some(edge => edge.fromNode === source.id && edge.toNode === output[0].id))
	}
	await runCanvas(undefined, body('1:1', '1K'), png, 'png')
	assert.deepEqual(reads, [])

	const preview = { preview: true, ...inlineData('image/png', png) }
	const thought = { thought: true, ...inlineData('image/png', png) }
	response = { status: 200, json: { candidates: [
		{ content: { parts: [thought, { text: 'Planning the image.' }] } },
		{ finishReason: 'STOP', content: { parts: [
			preview, inlineData('image/svg+xml', png), inlineData('application/pdf', png),
			{ inlineData: { mimeType: 'image/png', data: '' } },
			{ inline_data: { mime_type: 'image/webp', data: webp.toString('base64') } },
			inlineData('image/jpeg', jpeg),
		] } },
	] } }
	const connected = paths.slice(0, 14)
	const ordered = connected.slice().reverse()
	connect(connected)
	const refs = ordered.map(path => inlineData(path.endsWith('.jpg') ? 'image/jpeg' : 'image/png', inputs.get(path)))
	await runCanvas({ aspectRatio: '9:16', imageSize: '4K', quality: 'ignored' }, body('9:16', '4K', refs), webp, 'webp')
	assert.deepEqual(reads, ordered)

	connect(paths)
	await assert.rejects(() => generate(args), /up to 14 reference images/)
	connect(['refs/unsupported.mp4'])
	await assert.rejects(() => generate(args), /accepts only image references/)
	connect([])
	for (const imageSize of ['512', '8K', '2k', 2048]) {
		await assert.rejects(() => generate({ ...args, params: { imageSize } }), /size must be 1K, 2K, or 4K/)
	}
	await assert.rejects(() => generate({ ...args, params: { aspectRatio: '8:1' } }), /supported aspect ratio/)
	await assert.rejects(() => generate({ ...args, mode: 'image-ref-to-image' }), /not supported/)
	const largeReference = `data:image/png;base64,${'A'.repeat(10_000_000)}`
	await assert.rejects(() => provider.generateImage(prompt, { modelId: apiId, refImages: [largeReference, largeReference] }), /20 MB inline limit/)
	await assert.rejects(() => provider.generateImage(prompt, { modelId: apiId, refImages: ['https://fixture.invalid/image.png'] }), /requires inline PNG or JPEG/)
	assert.equal(writes.length, 2)
	assert.equal(requests.length, 2)
	assert.deepEqual(reads, ordered)
	assert.equal(canvas.nodes.has('placeholder'), false)

	response = result(inlineData('image/jpeg', jpeg))
	for (const aspectRatio of ratios) {
		for (const imageSize of sizes) {
			const output = await provider.generateImage(prompt, { modelId: apiId, aspectRatio, imageSize })
			assert.deepEqual(requests.at(-1), { url: url(apiId), body: body(aspectRatio, imageSize) })
			assert.ok(output.filePath.endsWith('.jpg'))
			assert.deepEqual(writes.at(-1), { path: output.filePath, bytes: jpeg })
		}
	}

	response = result(inlineData('image/jpeg', jpeg), inlineData('image/png', png))
	const transparentBody = body('1:1', '1K')
	transparentBody.generationConfig.imageConfig.background = 'TRANSPARENT'
	await runCanvas({ background: 'transparent' }, transparentBody, png, 'png')
	await runCanvas({ background: 'auto' }, body('1:1', '1K'), jpeg, 'jpg')
	await assert.rejects(() => generate({ ...args, params: { background: 'opaque' } }), /Select Auto or Transparent/)
	await assert.rejects(() => provider.generateImage(prompt, { modelId: apiId, background: 'opaque' }), /Select Auto or Transparent/)
	response = result(inlineData('image/jpeg', jpeg))
	await assert.rejects(() => provider.generateImage(prompt, { modelId: apiId, background: 'transparent' }), /returned no PNG/)

	const writesBeforeMissingFinal = writes.length
	response = { status: 200, json: { candidates: [{ finishReason: 'IMAGE_SAFETY', content: { parts: [thought, preview] } }] } }
	await assert.rejects(() => provider.generateImage(prompt, { modelId: apiId }), /No image generated.*IMAGE_SAFETY/)
	assert.equal(writes.length, writesBeforeMissingFinal)

	response = result(thought, inlineData('image/jpeg', jpeg))
	await provider.generateImage(prompt)
	assert.deepEqual(requests.at(-1), { url: url('gemini-3-pro-image-preview'), body: body('1:1', '1K') })
	assert.deepEqual(writes.at(-1).bytes, png)
	const legacyRef = inlineData('image/jpeg', jpeg)
	await provider.generateImage(prompt, {
		modelId: 'gemini-3.1-flash-image-preview', aspectRatio: '8:1', imageSize: '512',
		refImages: [`data:image/jpeg;base64,${legacyRef.inlineData.data}`],
	})
	assert.deepEqual(requests.at(-1), { url: url('gemini-3.1-flash-image-preview'), body: body('8:1', '512', [legacyRef]) })
	assert.deepEqual(writes.at(-1).bytes, png)
	console.log('Nano Banana 3 passed offline opt-in, Canvas and MCP routing, ordered inline references, request limits, aspect and size, final raster MIME, and Gemini regression checks.')
} finally {
	delete globalThis.__request
	await runtime.cleanup()
}
