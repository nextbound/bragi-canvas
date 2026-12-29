import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module: runtime, cleanup } = await testRuntime(`
	export { migrateSettings } from './src/settings-migrations'
	export { createMcpToolRegistry } from './src/mcp-tool-registry'
	export { normalizeMidjourneySelection } from './src/models/midjourney'
`)

try {
	const { migrateSettings, createMcpToolRegistry, normalizeMidjourneySelection } = runtime
	const { settings } = migrateSettings({
		settingsSchemaVersion: 16,
		providers: { apimart: 'future-apimart', legnext: 'test-legnext' },
		modelPrefs: { 'midjourney-niji-7': { enabled: true, selectedProvider: 'legnext' } },
		providerModelPrefs: { legnext: { 'midjourney-niji-7': true } },
		modelOrder: { image: ['midjourney-v8', 'luma-uni-1', 'midjourney-niji-7'] },
		lastImage: { modelId: 'midjourney-niji-7', params: { stylize: 250 }, batchCount: 2 },
	})
	assert.deepEqual(settings.modelPrefs.midjourney, { enabled: true, selectedProvider: 'legnext' })
	assert.deepEqual(settings.providerModelPrefs, { legnext: { midjourney: true } })
	assert.equal(settings.modelPrefs['midjourney-niji-7'], undefined)
	assert.deepEqual(settings.modelOrder.image, ['midjourney', 'luma-uni-1'])
	assert.deepEqual(settings.lastImage, { modelId: 'midjourney', params: { version: 'niji-7', stylize: 250 }, batchCount: 2 })
	assert.deepEqual(migrateSettings(settings).settings, settings)
	const fresh = migrateSettings({ providers: { apimart: 'test', legnext: 'test' } }).settings
	assert.equal(fresh.modelPrefs.midjourney, undefined)
	assert.deepEqual(migrateSettings(fresh).settings, fresh)
	assert.deepEqual(normalizeMidjourneySelection({ modelId: 'midjourney-niji-8', params: { resolution: 'hd' } }), {
		modelId: 'midjourney', params: { resolution: 'hd', version: 'niji-8' },
	})
	const { settings: combined } = migrateSettings({
		settingsSchemaVersion: 16,
		providers: { legnext: 'test', apimart: 'test' },
		modelPrefs: {
			'midjourney-v8': { enabled: true, selectedProvider: 'legnext' },
			'midjourney-niji-8': { enabled: true, selectedProvider: 'apimart' },
		},
		providerModelPrefs: { legnext: { 'midjourney-v8': true }, apimart: { 'midjourney-niji-8': true } },
		lastImage: { modelId: 'midjourney-niji-8' },
	})
	assert.equal(combined.modelPrefs.midjourney.selectedProvider, 'apimart')
	assert.deepEqual(combined.providerModelPrefs, { legnext: { midjourney: true }, apimart: { midjourney: true } })

	const data = { id: 'prompt', type: 'text', text: 'A moonlit garden' }
	const node = { id: data.id, text: data.text, getData: () => data }
	const canvas = { nodes: new Map([[node.id, node]]), requestFrame: async () => {} }
	let lastRun
	const tools = createMcpToolRegistry({
		getCanvas: () => canvas, getSettings: () => combined,
		runGeneration: async (_node, result) => {
			lastRun = result
			return { expectedOutputType: 'image', placeholderIds: ['test-output'] }
		},
	})
	const list = tools.find(tool => tool.name === 'list_models')
	const generate = tools.find(tool => tool.name === 'generate')
	const models = () => JSON.parse(list.handler({ type: 'image' }).content[0].text)
	const midjourney = models().find(model => model.id === 'midjourney')
	assert.deepEqual(models().map(model => model.id), ['midjourney'])
	assert.deepEqual(midjourney.params.find(param => param.id === 'version').options.map(option => option.value), ['v9', 'v8.2', 'niji-8', 'niji-7'])
	assert.deepEqual(midjourney.params.find(param => param.id === 'resolution').versions, ['v8.2', 'niji-8', 'v9'])
	assert.deepEqual(midjourney.params.find(param => param.id === 'speed').optionsByVersion['niji-7'].map(option => option.value), ['relax', 'fast', 'turbo'])

	const args = { nodeId: 'prompt', modelId: 'midjourney', mode: 'text-to-image', batchCount: 1 }
	const result = JSON.parse((await generate.handler({ ...args, params: { version: 'niji-7', speed: 'turbo', resolution: 'hd' } })).content[0].text)
	assert.equal(result.version, 'niji-7')
	assert.equal(lastRun.params.speed, 'turbo')
	assert.equal(lastRun.params.resolution, undefined)
	await generate.handler({ ...args, modelId: 'midjourney-niji-8', params: { resolution: 'hd' } })
	assert.equal(lastRun.params.version, 'niji-8')
	assert.equal(lastRun.params.resolution, 'hd')
	await assert.rejects(() => generate.handler({ ...args, params: { version: 'v8.2', speed: 'turbo' } }), /not supported for Speed/)
	await generate.handler({ ...args, params: { version: 'v9', resolution: 'hd', thinking: 'on' } })
	assert.equal(lastRun.params.speed, 'fast')
	assert.equal(lastRun.params.thinking, 'on')
	assert.equal(lastRun.params.resolution, 'hd')
	await assert.rejects(() => generate.handler({ ...args, params: { version: 'v9', speed: 'relax' } }), /not supported for Speed/)
	await generate.handler({ ...args, params: { version: 'v8.2', thinking: 'on' } })
	assert.equal(lastRun.params.thinking, undefined)
	combined.modelPrefs.midjourney.selectedProvider = 'legnext'
	assert.deepEqual(models()[0].params.find(param => param.id === 'version').options.map(option => option.value), ['v8.2', 'niji-7'])
	await assert.rejects(() => generate.handler({ ...args, params: { version: 'niji-8' } }), /not supported by legnext/)
	console.log('Midjourney catalog, versioned MCP controls, and settings migration checks passed.')
} finally {
	await cleanup()
}
