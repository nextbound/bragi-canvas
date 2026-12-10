import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
export { findUnusedAssets, cleanUnusedAssets, unusedAssetSummary } from './src/unused-assets'
export { exportProviderCredentials, readProviderCredentials } from './src/provider-credentials'
export { DEFAULT_SETTINGS } from './src/settings'
`)

const { findUnusedAssets, cleanUnusedAssets, unusedAssetSummary, exportProviderCredentials, readProviderCredentials, DEFAULT_SETTINGS } = runtime.module
const output = 'Tests/Provider settings/outputs'
const path = name => `${output}/${name}`
const file = (name, size = 1024) => ({ path: name, extension: name.split('.').at(-1), stat: { size, mtime: 10, ctime: 1 } })

try {
	const original = { ...DEFAULT_SETTINGS.providers, byteplus: 'fixture-ark', byteplusSecretKey: 'fixture-asset-secret', byteplusAssetGroupId: 'group-fixture', bedrockAccessKeyId: 'fixture-aws', bedrockRegion: 'us-west-2' }
	const exported = JSON.parse(exportProviderCredentials(original))
	assert.equal(exported.providers.byteplusSecretKey, 'fixture-asset-secret')
	assert.equal(exported.providers.bedrockRegion, 'us-west-2')
	assert.deepEqual(Object.keys(exported).sort(), ['format', 'providers', 'version'])
	const parsed = readProviderCredentials(exported)
	assert.deepEqual(parsed.names, ['AWS Bedrock', 'BytePlus'])
	assert.equal(parsed.values.byteplusAssetGroupId, 'group-fixture')
	assert.equal(parsed.values.openai, undefined)
	const legacy = readProviderCredentials({
		providers: { byteplus: 'legacy-fixture', byteplusProjectName: 'group-legacy', openai: '', unrelated: true },
		mcpToken: 'fixture-local-token', modelOrder: { image: ['fixture-model'] },
	})
	assert.deepEqual(legacy.names, ['BytePlus'])
	assert.equal(legacy.values.byteplusAssetGroupId, 'group-legacy')
	assert.equal(legacy.values.openai, undefined)
	assert.equal(legacy.values.mcpToken, undefined)
	assert.equal(legacy.values.modelOrder, undefined)
	assert.throws(() => readProviderCredentials({ providers: { byteplus: 42 } }), /invalid/)
	assert.throws(() => readProviderCredentials({ providers: { openai: '' } }), /No saved/)
	assert.throws(() => readProviderCredentials({ ...exported, version: 2 }), /unsupported/)

	const indexed = new Map([
		file(path('node.png')), file(path('bg.png')), file(path('note-image.png')), file(path('linked.mov')),
		file(path('unindexed image.png')), file(path('canvas-text.png')), file(path('live.png')),
		file(path('pending.mp4')), file(path('unused.webp')), file(path('nested/old.mp4'), 2048),
		file('Other/untouched.webm'), file('Other/saved.canvas'), file('Other/notes.md'), file('Other/unindexed.md'),
	].map(entry => [entry.path, entry]))
	const source = new Map([
		['Other/saved.canvas', JSON.stringify({ nodes: [
			{ type: 'file', file: path('node.png') },
			{ type: 'group', background: path('bg.png') },
			{ type: 'text', text: '![[canvas-text.png]]' },
		] })],
		['Other/unindexed.md', '![unindexed](unindexed%20image.png)'],
	])
	const removed = []
	const events = new Map()
	const on = (name, callback) => { events.set(name, callback); return name }
	const offref = name => events.delete(name)
	const app = {
		vault: {
			getFiles: () => [...indexed.values()],
			getFileByPath: path => indexed.get(path),
			cachedRead: async ({ path }) => source.get(path),
			on, offref,
		},
		workspace: {
			getLeavesOfType: type => type === 'canvas' ? [{ view: { canvas: { getData: () => ({ nodes: [{ type: 'file', file: path('live.png') }] }) } } }] : [],
			on, offref,
		},
		metadataCache: {
			resolvedLinks: { 'Other/notes.md': { [path('linked.mov')]: 1 } },
			getFileCache: ({ path }) => path === 'Other/notes.md' ? { embeds: [{ link: 'note-image.png#anchor' }] } : null,
			getFirstLinkpathDest: link => indexed.get(path(link)),
		},
		fileManager: { trashFile: async ({ path }) => { removed.push(path); indexed.delete(path) } },
	}
	const scan = () => findUnusedAssets(app, output, () => [path('pending.mp4')])
	const preview = await scan()
	assert.deepEqual(preview.map(file => file.path), [path('nested/old.mp4'), path('unused.webp')])
	assert.equal(unusedAssetSummary(preview), '2 unused files · 3 KB')
	assert.equal(unusedAssetSummary([]), '0 unused files · 0 B')

	source.set('Other/saved.canvas', '{{malformed')
	await assert.rejects(scan, /Could not check references/)
	source.set('Other/saved.canvas', JSON.stringify({ nodes: [{ type: 'file', file: path('nested/old.mp4') }] }))
	const skipped = await cleanUnusedAssets(app, preview, scan, () => true)
	assert.equal(skipped.interrupted, true)
	assert.equal(removed.length, 0)
	const obsolete = await cleanUnusedAssets(app, preview, async () => {
		events.get('modify')(file('Other/notes.md'))
		return scan()
	}, () => false)
	assert.equal(obsolete.interrupted, true)
	assert.equal(removed.length, 0)
	const cleaned = await cleanUnusedAssets(app, preview, scan, () => false)
	assert.equal(cleaned.interrupted, false)
	assert.deepEqual(removed, [path('unused.webp')], 'Recheck references before deleting a confirmed file')
	assert.equal(events.size, 0)
} finally {
	await runtime.cleanup()
}
console.log('Provider credentials and vault-wide cleanup checks passed.')
