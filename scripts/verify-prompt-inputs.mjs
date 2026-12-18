import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
export { getUpstreamInputs } from './src/edge-parser'
export { getOrderedPrompts } from './src/text-refs'
export { createMcpToolRegistry } from './src/mcp-tool-registry'
export { orderMedia, moveMedia } from './src/media-references'
export { resolveReferencePrompt } from './src/reference-prompt'
export { parseKlingKeyframes } from './src/kling-keyframes'
`)
try {
	const { orderMedia, moveMedia, resolveReferencePrompt, getUpstreamInputs, getOrderedPrompts, parseKlingKeyframes, createMcpToolRegistry } = runtime.module
	const source = (id, data) => ({ id, text: data.text, getData: () => data })
	const file = path => source(path, { type: 'file', file: path })
	const text = source('note', { type: 'text', text: 'Start from @img1' })
	const saved = { type: 'text', bragiTextOrder: ['note', 'Notes.md'] }
	const prompt = source('prompt', saved)
	const sources = [file('a.jpg'), file('Notes.md'), file('A.MP4'), file('song.wav'), text, file('b.png'), file('B.mov'), file('voice.mp3'), file('a.jpg'), file('A.MP4'), file('script.pdf')]
	const edge = (node, ends = {}) => ({ from: { node }, to: { node: prompt }, getData: () => ends })
	const edges = sources.map(n => edge(n))
	edges.push(edge(file('ignore.jpg'), { fromEnd: 'arrow' }), edge(file('ignore.mp4'), { toEnd: 'none' }))
	const canvas = { nodes: new Map([...sources, prompt].map(n => [n.id, n])), getEdgesForNode: () => edges }
	const app = { vault: { getFileByPath: () => ({}), read: async () => 'Use soft light.' } }
	const read = () => getUpstreamInputs(canvas, prompt)
	const initial = read().mediaRefs
	assert.deepEqual(initial.map(r => r.label), ['@img1', '@vid1', '@aud1', '@img2', '@vid2', '@aud2'])
	assert.deepEqual(read().pdfs, ['script.pdf'])
	assert.deepEqual(await getOrderedPrompts(canvas, prompt, app), ['Start from @img1', 'Use soft light.'])
	const legacy = orderMedia(initial, { ovidImageOrder: ['gone.jpg', 'b.png'], bragiAudioOrder: ['voice.mp3', 'voice.mp3'] })
	assert.deepEqual(legacy.map(r => r.path), ['b.png', 'A.MP4', 'voice.mp3', 'a.jpg', 'B.mov', 'song.wav'])
	assert.equal(moveMedia(initial, 1, 2), undefined)
	assert.equal(moveMedia(initial, 0, 6).at(-1), 'a.jpg')
	saved.bragiMediaOrder = moveMedia(initial, 2, 0)
	assert.deepEqual(read().mediaRefs.map(r => r.label), ['@aud1', '@img1', '@vid1', '@img2', '@vid2', '@aud2'])
	saved.bragiMediaOrder = moveMedia(read().mediaRefs, 4, 1)
	const listing = createMcpToolRegistry({ getCanvas: () => canvas, app }).find(tool => tool.name === 'get_upstream')
	const response = JSON.parse((await listing.handler({ id: prompt.id })).content[0].text)
	assert.deepEqual(response.videos, ['B.mov', 'A.MP4'])
	assert.deepEqual(response.mediaRefs, read().mediaRefs)
	assert.deepEqual(response.textRefs.map(r => r.nodeId), ['note', 'Notes.md'])
	assert.deepEqual(orderMedia([initial[0], { kind: 'audio', path: 'new.wav' }], saved).map(r => r.path), ['a.jpg', 'new.wav'])

	const expand = (value, id, provider, type = 'video') => resolveReferencePrompt(value, read(), { id, type }, provider)
	const aliases = '@img1, @VID2 and @aud1.'
	assert.equal(expand(aliases, 'kling-4.0', 'apimart'), '@Image1, @Video2 and @Audio1.')
	assert.equal(expand(aliases, 'seedance-2.5', 'byteplus'), 'Image 1, Video 2 and Audio 1.')
	assert.equal(expand('@img1 / @aud1', 'fast-h3-omni', 'svnewapi'), '<Picture 1> / <Audio 1>')
	assert.equal(expand('@aud2', 'seed-audio-1.5', 'byteplus', 'audio'), '@audio2')
	assert.equal(expand('@aud1', 'voice', 'example', 'audio'), '@aud1')
	const literal = 'The first image, @Image1, user@img1.org, @img1test, @video2, @audio1.'
	assert.equal(expand(literal, 'test', 'test'), literal)
	for (const missing of ['@vid0', '@img3', '@aud01', '@aud10']) assert.throws(() => expand(missing, 'test', 'test'), /no matching/)
	const block = expand('[Keyframes]\n@img1: Start\n[@img2]: End\n[/Keyframes]', 'kling-4.0', 'apimart')
	assert.equal(parseKlingKeyframes(block, 2).frames.length, 2)

	// Capture the input to the real asynchronous dispatcher without network access.
	const main = await readFile('src/main.ts', 'utf8')
	const ast = ts.createSourceFile('main.ts', main, ts.ScriptTarget.Latest, true)
	const cls = ast.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'BragiCanvas')
	const start = cls.members.find(n => n.name?.getText(ast) === 'startSingleGeneration').getText(ast)
	const code = ts.transpileModule('class Subject { syncGenerating = new Set(); ' + start + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
	let placeholders = 0
	const deps = { getUpstreamInputs, getOrderedPrompts, resolveReferencePrompt, HAPPYWAN_ID: 'happywan',
		getCanvasFromNode: () => canvas, selectedVoiceMode: () => 'builtin', computeOutputSize: () => ({}), readAspectRatio: () => undefined,
		Notice: class {}, createPlaceholderNode: () => ({ id: String(++placeholders) }) }
	const Subject = new Function(...Object.keys(deps), code + ';return Subject')(...Object.values(deps))
	const subject = new Subject()
	let request
	Object.assign(subject, { app, getCanvasPath: () => 'Inputs.canvas', getOutputDir: () => 'assets', runSingleGeneration: async (...args) => { request = args } })
	const result = { model: { id: 'minimax-h3', type: 'video' }, activeProvider: 'pika', params: {}, prompt: 'Match @vid1 to @aud2.' }
	await subject.startSingleGeneration(prompt, result)
	assert.equal(request[4], 'Start from @Image1\nUse soft light.\nMatch @Video1 to @Audio2.')
	assert.deepEqual(request[5].videos, response.videos)
	assert.equal(result.prompt, 'Match @vid1 to @aud2.')
	await assert.rejects(subject.startSingleGeneration(prompt, { ...result, prompt: '@img9' }), /no matching/)
	assert.equal(placeholders, 1)
	console.log('Mixed media ordering, legacy migration, MCP, aliases and generation preflight passed.')
} finally {
	await runtime.cleanup()
}
