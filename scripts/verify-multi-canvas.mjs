import assert from 'node:assert/strict'
import http from 'node:http'
import { testRuntime } from './test-runtime.mjs'

const { module: { BragiMcpServer, TFile, BragiCanvas, getProvider }, cleanup } = await testRuntime(
	"export {BragiMcpServer} from './src/mcp-server'; export {TFile} from 'obsidian'; export {default as BragiCanvas} from './src/main'; export {getProvider} from './src/providers/registry';",
)
const reservation = http.createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const A = 'A/Board.canvas'
const B = 'B/Board.canvas'
const C = 'C/Board.canvas'
const files = new Map([A, B, C].map(path => [path, Object.assign(new TFile(path), { extension: 'canvas' })]))
const leaves = []
let foreground
let nextId = 0
let opens = 0

function view(path) {
	const nodes = new Map()
	const canvas = {
		nodes, selection: new Set(), edges: [],
		getData: () => ({ nodes: [...nodes.values()].map(node => node.getData()), edges: canvas.edges }),
		getEdgesForNode: () => [],
		requestSave: async () => {},
		requestFrame: async () => {},
		createTextNode: ({ text, focus, pos, size }) => {
			assert.equal(focus, false)
			return insert({ text, id: String(++nextId), type: 'text', ...pos, ...size })
		},
		importData: data => {
			for (const item of data.nodes) insert(item)
			canvas.edges = data.edges
		},
		removeNode: node => nodes.delete(node.id),
	}
	function insert(data) {
		const node = {
			id: data.id, canvas, text: data.text, getData: () => data, setData: next => Object.assign(data, next),
			moveAndResize(box) {
				// Obsidian rounds all four fields. An omitted field becomes NaN in the spatial index.
				for (const key of ['x', 'y', 'width', 'height']) data[key] = Math.round(box[key])
			},
		}
		nodes.set(node.id, node)
		return node
	}
	canvas.selection.add(insert({ id: 'shared', type: 'text', text: path, x: 0, y: 0, width: 300, height: 200 }))
	canvas.view = { canvas, file: files.get(path), getViewType: () => 'canvas' }
	return canvas.view
}

const a = view(A), b = view(B)
leaves.push({ view: a }, { view: b })
foreground = b
const writes = new Set()
const app = {
	vault: {
		getAbstractFileByPath: path => files.get(path),
		adapter: {
			exists: async path => writes.has(path) || !path.endsWith('.png'),
			writeBinary: async path => { assert.ok(!writes.has(path)); writes.add(path) },
		},
	},
	workspace: {
		getLeavesOfType: () => leaves,
		getActiveViewOfType: () => foreground,
		getLeaf: () => assert.fail('Normal tab creation can activate a new tab or reuse a blank one'),
		getMostRecentLeaf: () => ({
			parent: {
				insertChild(index, leaf) {
					assert.equal(index, -1)
					leaf.openFile = async (file, state) => {
						assert.equal(state.active, false)
						opens++
						await new Promise(resolve => setTimeout(resolve, 15))
						leaf.view = view(file.path)
						leaves.push(leaf)
					}
				},
			},
		}),
	},
}
const settings = {
	providers: { openai: 'mock' },
	providerModelPrefs: { openai: { 'gpt-image-2': true } },
	modelPrefs: { 'gpt-image-2': { enabled: true, selectedProvider: 'openai' } },
}
const queue = { getSnapshots: () => [A, B].map(canvasPath => ({ canvasPath, taskId: canvasPath, startedAt: Date.now() })) }
const assets = []
const plugin = new BragiCanvas()
plugin.app = app
plugin.settings = { ...settings, generatedAssets: [], knownCanvases: [] }
plugin.saveData = async () => {}
const jobs = []
getProvider('openai').makeImage = () => ({
	generateImage: prompt => new Promise(resolve => jobs.push({ prompt, resolve })),
})
async function finishJobs() {
	for (const { prompt, resolve } of jobs.splice(0).reverse()) {
		resolve({ filePath: `_bragi/assets/${prompt[0]}-${++nextId}.png` })
	}
	await new Promise(resolve => setImmediate(resolve))
}
const server = new BragiMcpServer(
	() => plugin.getActiveCanvas(), app,
	(node, result) => plugin.executeGeneration(node, result),
	() => settings, queue, undefined, (file, path) => assets.push([file, path]),
	undefined, undefined, plugin.reviews,
)

async function rpc(method, params, session) {
	const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
		method: method === 'close' ? 'DELETE' : 'POST',
		headers: { 'Content-Type': 'application/json', ...(session ? { 'Mcp-Session-Id': session } : {}) },
		body: method === 'close' ? undefined : JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
	})
	if (method === 'close') return response.status
	if (!response.ok) throw new Error(String(response.status))
	const json = await response.json()
	if (json.error) throw new Error(json.error.message)
	return method === 'initialize' ? response.headers.get('mcp-session-id') : json.result
}
const client = session => async (name, args = {}) =>
	JSON.parse((await rpc('tools/call', { name, arguments: args }, session)).content[0].text)

try {
	await server.start(port)
	const { tools } = await rpc('tools/list')
	assert.equal(tools.length, 38)
	for (const name of ['create_text_node', 'select_node', 'generate', 'update_nodes_batch', 'upload_image_as_node',
		'create_thread', 'reply_thread', 'set_caption', 'set_asset_id', 'delete_edge']) {
		assert.ok(tools.find(t => t.name === name).inputSchema.properties.notesVersion, name)
	}
	for (const name of ['set_canvas_notes', 'append_canvas_notes']) {
		assert.ok(tools.find(t => t.name === name).inputSchema.required.includes('notesVersion'))
	}
	for (const tool of tools) {
		if (!['bind_canvas', 'open_canvas', 'list_models', 'list_canvases', 'list_open_canvases'].includes(tool.name)) {
			assert.ok(tool.inputSchema.properties.canvasPath, tool.name)
		}
	}
	const initialize = () => rpc('initialize', { clientInfo: { name: 'codex-cli', version: '1' } })
	const sid = await initialize()
	const x = client(sid), y = client(await initialize()), stateless = client()
	const people = path => server.presence.list(path)
	await assert.rejects(stateless('list_review_changes'), /No foreground fallback/)
	await assert.rejects(x('list_review_changes'), /No foreground fallback/)
	assert.deepEqual(people(A), [])
	assert.equal((await x('list_open_canvases')).find(item => item.isActive).path, B)
	await assert.rejects(stateless('bind_canvas', { path: A }), /initialized/)
	await assert.rejects(stateless('select_node', { id: 'shared' }), /session/)
	await stateless('get_node', { id: 'shared' })
	assert.deepEqual(people(B), [])
	await Promise.all([x('bind_canvas', { path: A }), y('bind_canvas', { path: B })])
	assert.equal(people(A)[0].name, 'Codex')
	assert.equal(people(A)[0].focus, undefined)
	assert.notEqual(people(A)[0].id, sid)
	assert.notEqual(people(A)[0].id, people(B)[0].id)
	assert.equal((await x('get_active_canvas_info')).isActive, false)
	assert.equal((await stateless('get_active_canvas_info')).path, B)
	await assert.rejects(x('open_canvas', { path: '../B.canvas' }), /vault-relative/)
	await assert.rejects(x('bind_canvas', { path: C }), /not open/)
	const put = (call, text, extra = {}) => call('create_text_node', { x: 1, y: 2, text, ...extra })
	const [first, second] = await Promise.all([put(x, 'alpha'), put(y, 'beta')])
	assert.ok(a.canvas.nodes.has(first.id) && !b.canvas.nodes.has(first.id))
	assert.ok(b.canvas.nodes.has(second.id) && !a.canvas.nodes.has(second.id))
	await x('select_node', { id: first.id })
	assert.equal((await x('get_selection'))[0].id, first.id)
	assert.equal((await x('get_selection', { visibleOnly: true }))[0].id, 'shared')
	assert.deepEqual(people(A)[0].focus, { nodeId: first.id })
	const previous = people(A)[0].sequence
	await assert.rejects(x('get_node', { id: 'missing' }), /not found/)
	assert.equal(people(A)[0].sequence, previous)
	assert.equal([...a.canvas.selection][0].id, 'shared')
	const question = {
		anchor: { nodeId: 'shared', u: 1, v: 0 }, text: 'Choose one',
		options: [{ nodeId: first.id, label: 'First' }, { nodeId: 'shared', label: 'Second' }],
		idempotencyKey: 'question',
	}
	const review = await x('create_thread', question)
	const { threadId } = review
	assert.equal(review.status, 'pending')
	assert.ok(!JSON.stringify(review).includes(sid))
	assert.equal(review.authorId, people(A)[0].id)
	assert.equal(review.messages[0].name, 'Codex')
	assert.equal(review.messages[0].agentKind, 'codex')
	assert.deepEqual(people(A)[0].focus, { nodeId: 'shared' })
	assert.equal((await y('list_review_changes')).changes.length, 0)
	const note = await y('create_thread', { anchor: { x: -120.5, y: 640 }, text: 'Leave space here.', idempotencyKey: 'free-pin' })
	assert.deepEqual(note.anchor, { x: -120.5, y: 640, missing: false })
	assert.deepEqual((await y('get_thread', { threadId: note.threadId })).anchor, note.anchor)
	assert.deepEqual((await y('list_review_changes')).changes[0].anchor, note.anchor)
	await assert.rejects(x('get_thread', { threadId: note.threadId }), /not found/)
	await assert.rejects(x('create_thread', { ...question, anchor: { ...question.anchor, x: 2, y: 3 } }))
	assert.equal((await y('create_thread', { ...question, canvasPath: A })).threadId, threadId)
	const cursor = (await x('list_review_changes')).nextCursor
	const replies = await Promise.allSettled([x, y].map((call, i) => call('reply_thread', {
		canvasPath: A, threadId, expectedRevision: 1, text: 'Wait', idempotencyKey: `reply-${i}`,
	})))
	assert.equal(replies.filter(r => r.status === 'fulfilled').length, 1)
	assert.match(replies.find(r => r.status === 'rejected').reason.message, /Revision conflict/)
	const reconnectId = await rpc('initialize')
	const reconnected = client(reconnectId)
	await assert.rejects(reconnected('get_thread', { threadId }), /No foreground fallback/)
	await reconnected('bind_canvas', { path: A })
	const page = await reconnected('list_review_changes', { cursor })
	assert.equal(page.changes[0].revision, 2)
	assert.equal(page.changes[0].status, 'pending')
	assert.equal(page.changes[0].authorId, review.authorId)
	assert.equal(await rpc('close', {}, reconnectId), 204)
	assert.deepEqual(await x('list_review_changes', { cursor }), page)
	assert.equal((await y('get_active_canvas_info')).path, B)
	assert.equal((await x('get_selection'))[0].id, first.id)
	assert.equal([...a.canvas.selection][0].id, 'shared')
	assert.equal((await stateless('get_node', { id: 'shared', canvasPath: A })).node.text, A)
	assert.equal((await x('get_node', { id: 'shared', canvasPath: B })).node.text, B)
	assert.equal(people(B).length, 2)
	assert.deepEqual(people(B)[0].focus, { nodeId: 'shared' })
	assert.deepEqual(people(A)[0].focus, { nodeId: 'shared' })
	assert.equal((await x('list_pending_tasks')).length, 1)
	assert.equal((await stateless('list_pending_tasks')).length, 2)
	assert.equal((await x('get_task_status', { taskId: B })).status, 'not_found')
	const generate = call => call('generate', { nodeId: 'shared', modelId: 'gpt-image-2' })
	const results = await Promise.all([generate(x), generate(y)])
	assert.deepEqual(results.map(r => r.canvasPath), [A, B])
	assert.deepEqual(jobs.map(job => job.prompt).sort(), [A, B])
	foreground = a
	await finishJobs()
	for (const [board, label] of [[a, 'A'], [b, 'B']]) {
		const results = board.canvas.getData().nodes.filter(node => node.type === 'file')
		assert.equal(results.length, 1)
		assert.ok(results[0].file.startsWith(`_bragi/assets/${label}-`))
	}
	assert.deepEqual(plugin.settings.generatedAssets.map(record => record.canvasPath).sort(), [A, B])
	const upload = call => call('upload_image_as_node', { x: 10, y: 20, filename: 'ref.png', base64: 'AA==' })
	await Promise.all([upload(x), upload(y)])
	assert.equal(writes.size, 2)
	assert.deepEqual(assets.map(([, path]) => path).sort(), [A, B])

	// Block A at the edge barrier. B must remain usable, and a queued A call must wait.
	let release, entered
	const ready = new Promise(resolve => { entered = resolve })
	a.canvas.requestFrame = () => new Promise(resolve => { release = resolve; entered() })
	const pending = x('connect_nodes', { fromId: 'shared', toId: first.id })
	await ready
	await x('get_node', { id: first.id })
	await y('bind_canvas', { path: A })
	assert.equal(people(A).length, 2)
	assert.equal(people(B).length, 1)
	const queued = put(y, 'queued')
	foreground = null
	await put(x, 'other', { canvasPath: B })
	assert.ok(![...a.canvas.nodes.values()].some(n => n.text === 'queued'))
	a.canvas.createTextNode({ text: 'human', focus: false })
	release()
	await Promise.all([pending, queued])
	assert.deepEqual(people(A)[0].focus, { nodeId: first.id }, 'A late edge must not supersede a newer focus')
	assert.ok([...a.canvas.nodes.values()].some(n => n.text === 'human'))
	a.canvas.requestFrame = async () => {}
	await Promise.all([generate(x), generate(y)])
	assert.deepEqual(jobs.map(job => job.prompt), [A, A])
	await finishJobs()
	assert.equal(a.canvas.getData().nodes.filter(node => node.file?.startsWith('_bragi/assets/A-')).length, 3)
	assert.equal((await y('get_selection'))[0].id, 'shared')
	a.canvas.nodes.get('shared').isEditing = true
	await assert.rejects(x('delete_node', { id: 'shared' }), /being edited/)
	await assert.rejects(x('update_node', { id: 'shared', height: 240 }), /being edited/)
	await assert.rejects(y('update_nodes_batch', { updates: [{ id: 'shared', x: 100 }] }), /being edited/)
	a.canvas.nodes.get('shared').isEditing = false
	const change = (call, text) => call('update_node', { id: 'shared', text, expectedText: A })
	const edits = await Promise.allSettled([change(x, 'one'), change(y, 'two')])
	assert.equal(edits.filter(item => item.status === 'fulfilled').length, 1)
	assert.match(edits.find(item => item.status === 'rejected').reason.message, /Text changed/)

	const initial = { x: 120, y: -20, width: 500, height: 250 }
	const { id } = await x('create_group_node', { ...initial, label: 'Frame' })
	const expected = { ...initial }
	const fields = Object.keys(initial)
	for (let mask = 1; mask < 16; mask++) {
		const values = { x: 0, y: -mask, width: 500 + mask, height: 250 + mask }
		const patch = Object.fromEntries(fields.filter((_, i) => mask & (1 << i)).map(key => [key, values[key]]))
		await x('update_node', { id, ...patch })
		Object.assign(expected, patch)
		const { node } = await x('get_node', { id })
		for (const key of fields) assert.equal(node[key], expected[key], `Field ${key} after ${JSON.stringify(patch)}`)
	}
	await x('update_node', { id, height: 480, color: '3' })
	const frame = (await x('get_node', { id })).node
	assert.deepEqual(frame, { id, type: 'group', ...expected, height: 480, color: '3' })
	await x('update_nodes_batch', { updates: [{ id, x: -100 }] })
	assert.deepEqual((await x('get_node', { id })).node, { ...frame, x: -100 })
	const damaged = a.canvas.nodes.get(id)
	damaged.setData({ width: NaN })
	await assert.rejects(x('update_node', { id, height: 600 }), /Invalid node geometry/)
	assert.equal(damaged.getData().height, 480)
	await x('update_node', { id, ...initial })
	assert.deepEqual((await x('get_node', { id })).node, { ...frame, ...initial })
	assert.equal(b.canvas.nodes.has(id), false)
	foreground = a
	// Notes follow the target, never the connection, foreground or basename.
	await assert.rejects(stateless('get_canvas_notes'), /No foreground fallback/)
	await assert.rejects(stateless('set_canvas_notes', { markdown: 'unsafe', notesVersion: null }), /No foreground fallback/)
	assert.deepEqual(await x('get_canvas_notes'), { markdown: '', notesVersion: null })
	const before = await x('list_review_changes')
	const markdown = '## Layout\n- Use 80 px spacing.\n'
	const initialNotes = await x('set_canvas_notes', { markdown, notesVersion: null })
	assert.equal(initialNotes.markdown, markdown)
	assert.ok(initialNotes.notesVersion)
	assert.deepEqual((await y('bind_canvas', { path: A })).notes, initialNotes)
	assert.deepEqual((await stateless('open_canvas', { path: A })).notes, initialNotes)
	assert.deepEqual(await x('list_review_changes'), before)
	assert.ok(!JSON.stringify(await x('read_canvas')).includes('80 px'))
	assert.equal((await y('get_canvas_notes', { canvasPath: B })).notesVersion, null)
	await assert.rejects(put(y, 'wrong board', { canvasPath: B, notesVersion: initialNotes.notesVersion }), /get_canvas_notes/)
	const nodeCount = a.canvas.nodes.size
	for (const operation of [
		() => put(stateless, 'unguarded'),
		() => put(x, 'unguarded'),
		() => generate(y),
		() => upload(x),
		() => y('create_thread', question),
		() => x('update_nodes_batch', { updates: [{ id, x: 7 }] }),
	]) await assert.rejects(operation(), /get_canvas_notes/)
	assert.equal(jobs.length, 0)
	assert.equal(writes.size, 2)
	assert.equal(a.canvas.nodes.size, nodeCount)
	const add = { notesVersion: initialNotes.notesVersion, markdown: '\nNext shot' }
	const appended = await stateless('append_canvas_notes', { ...add, canvasPath: A })
	assert.equal(appended.markdown, markdown + add.markdown)
	await assert.rejects(x('append_canvas_notes', add), /get_canvas_notes/)
	await assert.rejects(y('set_canvas_notes', add), /get_canvas_notes/)
	assert.deepEqual(await x('get_canvas_notes'), appended)
	await assert.rejects(put(x, 'stale', { notesVersion: add.notesVersion }), /get_canvas_notes/)
	const guarded = { notesVersion: appended.notesVersion }
	await put(stateless, 'accepted', { canvasPath: A, ...guarded })
	assert.equal((await y('create_thread', { ...question, ...guarded })).threadId, threadId)
	const request = { nodeId: 'shared', modelId: 'gpt-image-2', ...guarded }
	await x('generate', request)
	assert.deepEqual(jobs.map(job => job.prompt), [a.canvas.nodes.get('shared').getData().text], 'Notes never enter prompts')
	await finishJobs()

	// A human changes the notes during the generation input barrier.
	const waiting = new Promise(resolve => {
		a.canvas.requestFrame = () => new Promise(done => { release = done; resolve() })
	})
	const starting = y('generate', request)
	await waiting
	const edited = await plugin.reviews.saveNotes({ path: A, canvas: a.canvas, assertLive() {} }, guarded.notesVersion, 'Human draft')
	release()
	await assert.rejects(starting, /get_canvas_notes/)
	a.canvas.requestFrame = async () => {}
	assert.equal(jobs.length, 0)
	const cleared = await x('set_canvas_notes', { notesVersion: edited.notesVersion, markdown: '' })
	assert.notEqual(cleared.notesVersion, null)
	await assert.rejects(y('set_canvas_notes', { notesVersion: null, markdown: 'stale' }), /get_canvas_notes/)
	await put(x, 'legacy')
	foreground = b
	leaves.shift()
	await assert.rejects(x('create_thread', question), /not open/)
	await assert.rejects(x('get_thread', { threadId }), /not open/)
	server.presence.sweep()
	assert.deepEqual(people(A), [])
	await assert.rejects(put(x, 'wrong'), /not open/)
	assert.ok(![...b.canvas.nodes.values()].some(n => n.text === 'wrong'))
	const recent = app.workspace.getMostRecentLeaf
	app.workspace.getMostRecentLeaf = () => ({ parent: {} })
	await assert.rejects(x('open_canvas', { path: C }), /Background tabs unavailable/)
	assert.equal((await x('get_active_canvas_info', { canvasPath: B })).path, B)
	assert.equal(foreground, b)
	app.workspace.getMostRecentLeaf = recent
	await Promise.all([x('open_canvas', { path: C }), y('open_canvas', { path: C })])
	assert.equal(opens, 1)
	assert.equal((await x('get_active_canvas_info')).path, C)
	assert.equal(foreground, b)
	await x('bind_canvas', { path: null })
	assert.equal(people(C).length, 1)
	assert.equal((await x('get_active_canvas_info')).path, B)
	await x('select_node', { id: second.id })
	assert.equal((await x('get_selection'))[0].id, second.id)
	assert.equal([...b.canvas.selection][0].id, 'shared')
	assert.equal(people(B).length, 1)
	assert.equal(await rpc('close', {}, sid), 204)
	assert.deepEqual(people(B), [])
	await assert.rejects(put(x, 'expired'), /404/)
	assert.equal((await y('get_active_canvas_info')).path, C)
	await y('get_node', { id: 'shared' })
	server.presence.sweep(Date.now() + 61_000)
	assert.equal(people(C)[0].focus, undefined)
	server.presence.sweep(Date.now() + 301_000)
	assert.deepEqual(people(C), [])
	assert.equal((await y('get_active_canvas_info')).path, C, 'Presence TTL must not redirect a bound session')
	console.log('Multi Canvas MCP: HTTP sessions, shared and independent canvases, foreground edits, uploads, generation, recovery and stale targets passed.')
} finally {
	await server.stop()
	await cleanup()
}
