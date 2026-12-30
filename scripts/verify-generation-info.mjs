import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
	export { default as BragiCanvas } from './src/main'
	export { getProvider } from './src/providers/registry'
	export { generationRecord, generationGroups, generationRequest } from './src/generation-info'
	export { estimateGenerationCost, seedanceCompletionRate, tokenCost, geminiImageCost, gptTextCost, decodeEstimatedCost } from './src/estimated-cost'
	export { ALL_MODELS } from './src/models'
	export { decodeTaskSnapshots } from './src/task-queue'
	export { replacePlaceholderWithFiles, duplicateWithConnections } from './src/canvas-ops'
`)
const { generationRecord, generationGroups, replacePlaceholderWithFiles, duplicateWithConnections } = runtime.module

try {
	process.env.TZ = 'Asia/Shanghai'
	const fields = { bragiGenModelName: 'Nano Banana 3', bragiGenerationProvider: 'gemini', bragiGenVersion: '1.66.0' }
	const start = new Date(2026, 11, 18, 10, 24, 6, 80).getTime()
	const groups = data => generationGroups(generationRecord(data)).map(rows => rows.map(row => [row.label, row.value]))
	const times = (a, b) => ({ bragiGenSentAt: a, bragiGenReceivedAt: b })
	const historical = Object.freeze({
		bragiAssetIds: { gemini: 'ref' }, bragiLastGen: { model: 'other' },
		bragiGenStartedAt: start, file: 'img.png', type: 'file',
	})
	assert.equal(generationRecord(historical), undefined)
	assert.equal(generationRecord({
		bragiGenModelName: ' ', bragiGenerationProvider: null, bragiGenVersion: {}, ...times('0', NaN),
	}), undefined)
	assert.equal(generationRecord(times(Infinity, 1e19)), undefined)
	assert.deepEqual(groups({ ...historical, bragiGenerationProvider: 'gemini' }), [[['Provider', 'Google Gemini']]])
	assert.deepEqual(groups({ bragiGenVersion: 'v1.60.0' }), [[['Bragi Canvas', 'v1.60.0']]])
	assert.deepEqual(groups({ bragiGenReceivedAt: start }), [[['Dec 18, 2026', 'UTC+8'], ['Received at', '10:24:06']]])
	const overview = [['Model', 'Nano Banana 3'], ['Provider', 'Google Gemini']]
	const version = [['Bragi Canvas', 'v1.66.0']]
	assert.deepEqual(groups(fields), [overview, version])
	assert.deepEqual(groups({ ...fields, ...times(start, start + 18400) }), [
		[...overview, ['Total time', '18.4 s']],
		[['Dec 18, 2026', 'UTC+8'], ['Sent at', '10:24:06'], ['Received at', '10:24:24']],
		version,
	])
	assert.deepEqual(groups(times(start, start))[0], [['Total time', '0.0 s']])
	assert.deepEqual(groups(times(start, start + 1150))[0], [['Total time', '1.2 s']])
	assert.equal(groups(times(start, start - 1)).flat().some(row => row[0] === 'Total time'), false)
	const midnight = new Date(2026, 11, 19).getTime()
	assert.deepEqual(groups(times(midnight - 1000, midnight))[1], [
		['2026', 'UTC+8'], ['Sent at', 'Dec 18  23:59:59'], ['Received at', 'Dec 19  00:00:00'],
	])
	const newYear = new Date(2027, 0, 1).getTime()
	assert.deepEqual(groups(times(newYear - 1000, newYear))[1].slice(1), [
		['Sent at', 'Dec 31, 2026  23:59:59'], ['Received at', 'Jan 1, 2027  00:00:00'],
	])
	process.env.TZ = 'Asia/Kathmandu'
	assert.equal(groups({ bragiGenSentAt: start })[0][0][1], 'UTC+5:45')
	process.env.TZ = 'America/New_York'
	const fallback = Date.parse('2026-11-01T06:00:00Z')
	assert.deepEqual(groups(times(fallback - 1000, fallback))[1].slice(1), [
		['Sent at', '01:59:59 UTC-4'], ['Received at', '01:00:00 UTC-5'],
	])

	const { estimateGenerationCost, seedanceCompletionRate, tokenCost, geminiImageCost, gptTextCost, decodeEstimatedCost, ALL_MODELS, decodeTaskSnapshots } = runtime.module
	const cost = { amount: 0.32, currency: 'USD' }
	const costFields = { ...fields, bragiGenEstimatedCost: cost }
	assert.deepEqual(groups(costFields)[0].at(-1), ['Estimated cost', '≈ US$0.32'])
	assert.equal(groups({ ...fields, bragiGenEstimatedCost: { amount: NaN, currency: 'USD' } })[0].length, 2)
	for (const invalid of [null, 0, { amount: -1, currency: 'USD' }, { amount: '1', currency: 'USD' }, { amount: 1, currency: 'BTC' }, { amount: 0, currency: 'USD' }]) assert.equal(decodeEstimatedCost(invalid), undefined)
	const input = (id, provider, params, extra = {}) => {
		const model = ALL_MODELS.find(model => model.id === id)
		return { model, provider, apiModelId: model.supportedProviders[provider].apiModelId, params, mode: 'text-to-video', imageCount: 0, videoCount: 0, audioCount: 0, ...extra }
	}
	const magi = input('magi-2', 'machgen', { resolution: '1080p', duration: 4 })
	assert.deepEqual(estimateGenerationCost(magi), cost)
	assert.equal(estimateGenerationCost({ ...magi, apiModelId: 'custom' }), undefined)
	assert.equal(estimateGenerationCost({ ...magi, params: { ...magi.params, duration: -1 } }), undefined)
	assert.ok(Math.abs(estimateGenerationCost(input('magi-2.5', 'machgen', { resolution: '1080p', duration: 4 }, { videoCount: 1, inputVideoSeconds: 5 })).amount - 0.57) < 1e-9)
	assert.equal(estimateGenerationCost(input('magi-2.5', 'machgen', { resolution: '1080p', duration: 4 }, { videoCount: 1 })), undefined)
	const seed = input('seedance-2.6', 'byteplus', { resolution: '720p', duration: 5, ratio: '16:9' })
	assert.deepEqual(estimateGenerationCost(seed), { amount: 1.264, currency: 'USD' })
	assert.deepEqual(tokenCost(seedanceCompletionRate({ ...seed, videoCount: 1 }), 100000), { amount: 0.7, currency: 'USD' })
	const wan = input('happywan', 'dashscope', { resolution: '4k-hdr', version: 'prime', duration: 5 }, { videoCount: 1, inputVideoSeconds: 2, dashscopeBaseUrl: 'https://dashscope-intl.aliyuncs.com/api/v1' })
	assert.ok(Math.abs(estimateGenerationCost(wan).amount - 3.57) < 1e-9)
	assert.equal(estimateGenerationCost({ ...wan, dashscopeBaseUrl: 'https://example.com' }), undefined)
	const mj = input('midjourney', 'apimart', { version: 'v9', speed: 'fast', resolution: 'hd', thinking: 'on' }, { mode: 'text-to-image' })
	assert.deepEqual(estimateGenerationCost(mj), { amount: 0.175, currency: 'USD' })
	const sr = input('seedream-5.0-pro', 'bytedance', { resolution: '2K', aspectRatio: '1:1' }, { imageCount: 3, mode: 'text-to-image' })
	assert.deepEqual(estimateGenerationCost(sr), { amount: 0.64, currency: 'CNY' })
	const gemini = geminiImageCost('gemini-nano-banana-3', { promptTokenCount: 100, candidatesTokenCount: 1120, candidatesTokensDetails: [{ modality: 'IMAGE', tokenCount: 1120 }], thoughtsTokenCount: 10 })
	assert.ok(Math.abs(gemini.amount - 0.033825) < 1e-10)
	assert.equal(geminiImageCost('gemini-nano-banana-3', { promptTokenCount: 100, candidatesTokenCount: 1120 }), undefined)
	assert.deepEqual(gptTextCost('openai', 'gpt-5.5', { input_tokens: 1000, output_tokens: 100, input_tokens_details: { cached_tokens: 500 } }), { amount: 0.00575, currency: 'USD' })
	const snapshot = { taskId: 'fixture', providerName: 'machgen', apiModelId: 'Magi-2', modelName: 'MAGI-2', canvasPath: 'test.canvas', sourceNodeId: 'source', placeholderNodeId: 'pending', outputDir: 'assets', startedAt: start, bragiGenEstimatedCost: cost }
	assert.deepEqual(decodeTaskSnapshots(JSON.parse(JSON.stringify([snapshot])))[0].bragiGenEstimatedCost, cost)
	assert.equal(decodeTaskSnapshots([{ ...snapshot, bragiGenEstimatedCost: 'unknown' }])[0].bragiGenEstimatedCost, undefined)

	// Round-trip multiple outputs, including a later candidate that finished first.
	const nodes = new Map()
	let edges = []
	const canvas = {
		nodes, getEdgesForNode: () => [],
		getData: () => ({ nodes: [...nodes.values()].map(node => node.getData()), edges }),
		removeNode: node => nodes.delete(node.id),
		importData: data => { edges = data.edges; for (const item of data.nodes) add(item) },
		requestSave: async () => {}, requestFrame: async () => {},
	}
	function add(data) {
		const node = { canvas, id: data.id, getData: () => data, setData: value => { data = value } }
		nodes.set(node.id, node)
		return node
	}
	const source = add({ id: 'prompt', type: 'text', x: -500, y: 0, width: 200, height: 100 })
	const placeholder = add({ id: 'pending', type: 'text', x: 0, y: 0, width: 400, height: 200, bragiGenerationProvider: 'old' })
	const results = [3400, 2000].map((ms, i) => ({ file: i + '.png', ...costFields, ...times(start, start + ms) }))
	replacePlaceholderWithFiles(canvas, placeholder, results, source)
	const saved = JSON.parse(JSON.stringify(canvas.getData()))
	assert.equal(saved.edges.length, 2)
	assert.deepEqual(saved.nodes.slice(1).map(n => groups(n)[0]), [
		[...overview, ['Total time', '3.4 s'], ['Estimated cost', '≈ US$0.32']], [...overview, ['Total time', '2.0 s'], ['Estimated cost', '≈ US$0.32']],
	])
	const duplicate = duplicateWithConnections(canvas, nodes.get(saved.nodes[1].id))
	assert.deepEqual(groups(nodes.get(duplicate.newNodeId).getData()), groups(saved.nodes[1]))
	const clip = add({ ...saved.nodes[1], id: 'video', file: 'clip.mp4' })
	const clipCopy = duplicateWithConnections(canvas, clip)
	assert.deepEqual(groups(nodes.get(clipCopy.newNodeId).getData()), groups(saved.nodes[1]))
	for (const item of [{ type: 'text', text: 'Result' }, { type: 'file', file: 'clip.mp3' }]) {
		const original = add({ ...fields, ...times(start, start + 2000), ...item, id: item.type, x: 0, y: 0 })
		const copy = duplicateWithConnections(canvas, original)
		assert.deepEqual(groups(nodes.get(copy.newNodeId).getData()), groups(original.getData()))
	}
	for (const flag of ['bragiGenerating', 'ovidGenerating', 'bragiGenerationFailed']) {
		assert.equal(generationRecord({ ...fields, type: 'text', [flag]: true }), undefined)
	}
	// Run the production result writers with local provider doubles.
	const { BragiCanvas, getProvider } = runtime.module
	const plugin = new BragiCanvas()
	plugin.manifest = { version: '1.75.0' }
	plugin.rememberGeneratedAsset = () => {}
	plugin.getCanvasPath = () => 'test.canvas'
	const provider = getProvider('gemini')
	const inputs = { images: [], videos: [], pdfs: [], audios: [], mediaRefs: [] }
	for (const [type, response, values] of [
		['text', { text: 'One---SPLIT---Two' }, ['One', 'Two']],
		['video', { done: true, filePath: 'clip.mp4' }, ['clip.mp4']],
		['audio', { filePath: 'speech.wav' }, ['speech.wav']],
		['audio', { filePaths: ['a.mp3', 'b.mp3'] }, ['a.mp3', 'b.mp3']],
	]) {
		const kind = type[0].toUpperCase() + type.slice(1)
		provider['make' + kind] = () => ({ ['generate' + kind]: async () => response })
		const model = { type, id: 'fixture', name: 'Test ' + kind, params: [], supportedProviders: { gemini: {} } }
		const selection = { model, activeProvider: 'gemini', apiModelId: 'fixture', params: {}, mode: 'text-to-' + type }
		const before = new Set(nodes.keys())
		const pending = add({ id: 'pending', type: 'text', x: 200, y: 0, width: 300, height: 200 })
		const sent = Date.now()
		await plugin.runSingleGeneration(source, selection, canvas, pending, 'Test', inputs, [], 'test.canvas', 'assets', [])
		const outputs = canvas.getData().nodes.filter(n => !before.has(n.id))
		assert.deepEqual(outputs.map(n => n.file ?? n.text), values)
		for (const output of outputs) {
			assert.equal(output.bragiGenModelName, model.name)
			assert.equal(output.bragiGenerationProvider, 'gemini')
			assert.equal(output.bragiGenVersion, '1.75.0')
			assert.ok(output.bragiGenReceivedAt >= output.bragiGenSentAt && output.bragiGenSentAt >= sent)
		}
	}
	console.log('Generation records, partial groups, local times, multi-image results and duplication passed.')
} finally {
	await runtime.cleanup()
}
