import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const { module: { BragiCanvas, DubbingModal, Modal, getProvider }, cleanup } = await testRuntime(`
	export { default as BragiCanvas } from './src/main'
	export { DubbingModal } from './src/ui/seed-audio-actions'
	export { Modal } from 'obsidian'
	export { getProvider } from './src/providers/registry'
`)

function box(type, body, extended = false) {
	const header = Buffer.alloc(extended ? 16 : 8)
	header.writeUInt32BE(extended ? 1 : header.length + body.length)
	header.write(type, 4)
	if (extended) header.writeBigUInt64BE(BigInt(header.length + body.length), 8)
	return Buffer.concat([header, body])
}
const track = type => box('trak', box('mdia', box('hdlr', Buffer.concat([Buffer.alloc(8), Buffer.from(type)]))))
const video = (...tracks) => Uint8Array.from(Buffer.concat([
	box('mdat', Buffer.from('soun')), // Not a track, even though it contains the handler name.
	box('moov', Buffer.concat(tracks.map(track)), true),
])).buffer

try {
	const plugin = new BragiCanvas()
	const canvas = { nodes: new Map(), selection: new Set() }
	let file = 'clip.mp4'
	const node = { id: 'source', canvas, getData: () => ({ file }) }
	canvas.nodes.set(node.id, node)
	canvas.selection.add(node)
	let bytes = video('vide', 'text')
	let reads = 0, decodes = 0, introChecks = 0
	const starts = [], modals = [], uploads = []
	plugin.app = {
		vault: { adapter: { readBinary: async () => { reads++; return bytes } } },
		loadLocalStorage: () => { introChecks++; return true },
	}
	plugin.seedAudioProvider = () => 'byteplus'
	plugin.startSingleGeneration = async (_, result, input) => { starts.push({ result, input }) }
	Modal.prototype.open = function () { modals.push(this) }
	globalThis.__request = async request => {
		uploads.push(request.body)
		return { json: { url: 'https://example.com/reference' } }
	}
	globalThis.OfflineAudioContext = class {
		async decodeAudioData() {
			decodes++
			if (decodes === 1) throw new Error('No decodable track')
			return { duration: 8, numberOfChannels: 1, length: 1 }
		}
		createBufferSource() { return { connect() {}, start() {} } }
		async startRendering() { return { length: 1, getChannelData: () => new Float32Array(1) } }
	}

	await assert.rejects(plugin.openVideoAudioAction('dubbing', node), /no audio track/)
	await assert.rejects(plugin.openVideoAudioAction('separate', node), /no audio track/)
	bytes = new Uint8Array([0, 0, 0, 1, 109, 111, 111, 118]).buffer
	await assert.rejects(plugin.openVideoAudioAction('dubbing', node), /Could not read/)
	assert.equal(introChecks, 0, 'Invalid media must not open or consume the first-use guide')
	assert.equal(modals.length + starts.length + uploads.length, 0)

	file = 'clip.MOV'
	bytes = video('vide', 'soun')
	reads = 0
	await Promise.all([plugin.openVideoAudioAction('dubbing', node), plugin.openVideoAudioAction('dubbing', node)])
	assert.equal(modals.length, 1)
	assert.ok(modals[0] instanceof DubbingModal)
	assert.equal(starts.length, 0)
	modals[0].submit('fr')
	assert.equal(starts[0].result.params.target_language, 'fr')
	assert.equal(starts[0].input.bytes, bytes)
	assert.equal(decodes, 1, 'Dubbing must not require a locally supported audio codec')

	await plugin.openVideoAudioAction('separate', node)
	assert.equal(starts.length, 2)
	assert.equal(starts[1].result.mode, 'stem-separation')
	assert.equal(Buffer.from(starts[1].input.bytes).toString('ascii', 0, 4), 'RIFF')

	// Stop at the mocked provider boundary. No live uploads or generations.
	plugin.getCanvasPath = () => null
	getProvider('byteplus').makeAudio = () => ({ generateAudio: async () => ({ filePaths: [] }) })
	for (const { result, input } of starts) {
		await plugin.runSingleGeneration(node, result, canvas, {}, result.prompt,
			{ videos: [file], pdfs: [] }, [], 'Test.canvas', 'assets', undefined, undefined, input)
	}
	assert.deepEqual(uploads, [bytes, starts[1].input.bytes])
	assert.equal(reads, 2, 'Each action reads its source only once')
	assert.equal(decodes, 2, 'Separation reuses the preflight WAV')

	const pending = plugin.openVideoAudioAction('separate', node)
	canvas.selection.clear()
	await pending
	assert.equal(starts.length, 2, 'A stale preflight cannot start generation')
	console.log('Video audio actions: missing tracks stop before UI or generation; valid input is prepared once.')
} finally { await cleanup() }
