import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
	export { imageRecord, generationGroups } from './src/image-generation-info'
	export { replacePlaceholderWithFiles, duplicateWithConnections } from './src/canvas-ops'
`)
const { imageRecord, generationGroups, replacePlaceholderWithFiles, duplicateWithConnections } = runtime.module

try {
	process.env.TZ = 'Asia/Shanghai'
	const fields = { bragiGenModelName: 'Nano Banana 3', bragiGenerationProvider: 'gemini', bragiGenVersion: '1.66.0' }
	const start = new Date(2026, 11, 18, 10, 24, 6, 80).getTime()
	const groups = data => generationGroups(imageRecord(data)).map(rows => rows.map(row => [row.label, row.value]))
	const times = (a, b) => ({ bragiGenSentAt: a, bragiGenReceivedAt: b })
	const historical = Object.freeze({
		bragiAssetIds: { gemini: 'ref' }, bragiLastGen: { model: 'other' },
		bragiGenStartedAt: start, file: 'img.png', type: 'file',
	})
	assert.equal(imageRecord(historical), undefined)
	assert.equal(imageRecord({
		bragiGenModelName: ' ', bragiGenerationProvider: null, bragiGenVersion: {}, ...times('0', NaN),
	}), undefined)
	assert.equal(imageRecord(times(Infinity, 1e19)), undefined)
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
		const node = { canvas, id: data.id, getData: () => data }
		nodes.set(node.id, node)
		return node
	}
	const source = add({ id: 'prompt', type: 'text', x: -500, y: 0, width: 200, height: 100 })
	const placeholder = add({ id: 'pending', type: 'text', x: 0, y: 0, width: 400, height: 200, bragiGenerationProvider: 'old' })
	const results = [3400, 2000].map((ms, i) => ({ file: i + '.png', ...fields, ...times(start, start + ms) }))
	replacePlaceholderWithFiles(canvas, placeholder, results, source)
	const saved = JSON.parse(JSON.stringify(canvas.getData()))
	assert.equal(saved.edges.length, 2)
	assert.deepEqual(saved.nodes.slice(1).map(n => groups(n)[0]), [
		[...overview, ['Total time', '3.4 s']], [...overview, ['Total time', '2.0 s']],
	])
	const duplicate = duplicateWithConnections(canvas, nodes.get(saved.nodes[1].id))
	assert.deepEqual(groups(nodes.get(duplicate.newNodeId).getData()), groups(saved.nodes[1]))
	const clip = add({ ...saved.nodes[1], id: 'video', file: 'clip.mp4' })
	const clipCopy = duplicateWithConnections(canvas, clip)
	assert.equal(imageRecord(nodes.get(clipCopy.newNodeId).getData()), undefined)
	console.log('Image records, partial groups, local times, multi-image results and duplication passed.')
} finally {
	await runtime.cleanup()
}
