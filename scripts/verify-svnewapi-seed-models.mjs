import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { testRuntime } from './test-runtime.mjs'

// Seedream 5.0 Pro / Flash / 5.5 and Seed Audio 1.5 through SVRouter: catalog opt-in, exact gateway bodies,
// the Seed Audio task flow (submit, poll, download), and error reporting. No network calls.
const runtime = await testRuntime(`
export { SvNewApiImageProvider, SvNewApiAudioProvider } from './src/providers/svnewapi';
export { ALL_MODELS, getEnabledModels, isAggregated, isApiModelIdEditable } from './src/models';
export { getConnectedConfiguredProviderIds, enableModelWithProvider } from './src/provider-model-prefs';
`)
const originalWindow = globalThis.window
// Skip image (3 s) and Seed Audio (5 s) polling delays; keep request deadline timers real.
globalThis.window = {
	setTimeout: (callback, delay) => delay === 3000 || delay === 5000 ? (queueMicrotask(callback), 0) : setTimeout(callback, delay),
	clearTimeout,
}
let requests = [], replies = [], writes = []
const reset = (...responses) => { requests = []; replies = responses; writes = [] }
globalThis.__request = async request => {
	requests.push(request)
	assert.ok(replies.length, `Unexpected request: ${request.url}`)
	const reply = replies.shift()
	if (reply instanceof Error) throw reply
	return reply
}
const json = (status, body) => ({ status, headers: {}, json: body })
const bytes = { status: 200, headers: {}, arrayBuffer: new TextEncoder().encode('RIFF0000WAVE').buffer }
const app = { vault: { adapter: { exists: async () => true, writeBinary: async (path, data) => writes.push({ path, size: data.byteLength }) } } }
const gateway = 'https://gateway.example.test'

try {
	const { SvNewApiImageProvider, SvNewApiAudioProvider, ALL_MODELS, getEnabledModels, getConnectedConfiguredProviderIds, enableModelWithProvider, isAggregated, isApiModelIdEditable } = runtime.module

	// Catalog: these models offer SVRouter with fixed sv-* IDs, and nothing is enabled by default.
	const settings = { providers: { svnewapi: 'gateway-token', byteplus: 'ark-token' }, modelPrefs: {}, providerModelPrefs: {} }
	const connected = model => getConnectedConfiguredProviderIds(settings, model)
	for (const [id, apiModelId, type] of [['seedream-5.0-pro', 'sv-seedream-5.0-pro', 'image'], ['seedream-5.0-flash', 'sv-seedream-5.0-flash', 'image'], ['seedream-5.5', 'sv-seedream-5.5', 'image'], ['seed-audio-1.5', 'sv-seed-audio-1.5', 'audio']]) {
		const model = ALL_MODELS.find(model => model.id === id)
		assert.equal(model.supportedProviders.svnewapi?.apiModelId, apiModelId)
		assert.equal(isAggregated(model, 'svnewapi'), false, 'One gateway model, no variant routing')
		assert.equal(isApiModelIdEditable(model, 'svnewapi'), false)
		assert.equal(isApiModelIdEditable(model, 'byteplus'), true, 'BytePlus keeps its editable endpoint ID')
		assert.deepEqual(getEnabledModels(type, [], settings.modelPrefs, connected).filter(model => model.id === id), [], 'Adding provider support must not enable models')
		enableModelWithProvider(settings, id, 'byteplus')
		enableModelWithProvider(settings, id, 'svnewapi')
		assert.equal(settings.modelPrefs[id].selectedProvider, 'byteplus', 'Connecting SVRouter must preserve the selected provider')
	}

	// Seedream 5.5: UHD size, background and output format go to the gateway unchanged.
	const image = new SvNewApiImageProvider('gateway-token', app, 'assets', gateway)
	const ref = 'https://temp.bragi.now/ref.png'
	reset(json(404, { error: 'not found' }), json(200, { data: [{ url: 'https://media.example.test/out.png' }] }), { ...bytes, headers: { 'content-type': 'image/png' } })
	await image.generateImage('A lighthouse', { modelId: 'sv-seedream-5.5', aspectRatio: '16:9', resolution: 'UHD', background: 'transparent', output_format: 'png', refImages: [ref] }, 'seedream-5.5')
	assert.equal(requests[0].url, `${gateway}/v1/images/tasks`)
	assert.equal(requests[1].url, `${gateway}/v1/images/generations`)
	assert.deepEqual(JSON.parse(requests[1].body), {
		model: 'sv-seedream-5.5', prompt: 'A lighthouse', n: 1, size: '3840x2160', output_format: 'png', background: 'transparent', image: [ref], image_urls: [ref],
	})
	assert.equal(requests[2].headers?.Authorization, undefined, 'Result downloads carry no gateway token')
	reset(json(404, {}), json(200, { data: [{ url: 'https://media.example.test/out.png' }] }), bytes)
	await image.generateImage('A lighthouse', { modelId: 'sv-seedream-5.5', aspectRatio: '9:16', resolution: '1.5K' }, 'seedream-5.5')
	assert.deepEqual(JSON.parse(requests[1].body), { model: 'sv-seedream-5.5', prompt: 'A lighthouse', n: 1, size: '1152x2048', output_format: 'png', background: 'auto' })
	reset()
	await assert.rejects(() => image.generateImage('x', { modelId: 'sv-seedream-5.5', background: 'transparent', output_format: 'jpeg' }, 'seedream-5.5'), /require PNG/)
	await assert.rejects(() => image.generateImage('x', { modelId: 'sv-seedream-5.5', resolution: '4K' }, 'seedream-5.5'), /supported resolution/)
	assert.equal(requests.length, 0, 'Invalid Seedream 5.5 options fail before any request')
	// Seedream 5.0 Lite keeps its existing body.
	reset(json(404, {}), json(200, { data: [{ url: 'https://media.example.test/out.png' }] }), bytes)
	await image.generateImage('A lighthouse', { modelId: 'sv-seedream-5.0-lite', aspectRatio: '1:1', resolution: '2K' }, 'seedream-5.0-lite')
	assert.deepEqual(JSON.parse(requests[1].body), { model: 'sv-seedream-5.0-lite', prompt: 'A lighthouse', n: 1, size: '2048x2048' })

	// Seedream 5.0 Pro / Flash: explicit sizes; only Pro sends the fast prompt-optimization mode.
	for (const [catalogId, params, expected] of [
		['seedream-5.0-pro', { aspectRatio: '16:9', resolution: '1.5K', optimizeMode: 'fast', refImages: [ref] }, { size: '2048x1152', optimize_prompt_options: { mode: 'fast' }, image: [ref], image_urls: [ref] }],
		['seedream-5.0-pro', { aspectRatio: '1:1', resolution: '2K', optimizeMode: 'standard' }, { size: '2048x2048' }],
		['seedream-5.0-flash', { aspectRatio: '21:9', resolution: '1K' }, { size: '1568x672' }],
		['seedream-5.0-flash', { optimizeMode: 'fast' }, { size: '2048x2048' }],
	]) {
		const modelId = `sv-${catalogId}`
		reset(json(404, {}), json(200, { data: [{ url: 'https://media.example.test/out.jpeg' }] }), { ...bytes, headers: { 'content-type': 'image/jpeg' } })
		await image.generateImage('A lighthouse', { modelId, ...params }, catalogId)
		assert.equal(requests[1].url, `${gateway}/v1/images/generations`)
		assert.deepEqual(JSON.parse(requests[1].body), { model: modelId, prompt: 'A lighthouse', n: 1, ...expected })
		assert.match(writes[0].path, /\.jpe?g$/, 'Seedream 5.0 returns JPEG')
	}

	// Seed Audio: the BytePlus body with the sv-* model goes to /v1/audio/tasks, then the task is polled.
	const audio = new SvNewApiAudioProvider('gateway-token', app, 'assets', gateway)
	const voice = 'https://temp.bragi.now/voice.wav'
	const video = 'https://temp.bragi.now/scene.mp4'
	const queued = json(200, { id: 'task_a', task_id: 'task_a', object: 'audio.task', status: 'queued', task_type: 'reference_video' })
	const completed = result => json(200, { id: 'task_a', status: 'completed', result })
	reset(queued, json(200, { id: 'task_a', status: 'in_progress' }), completed({
		id: 'gen-1', model: 'sv-seed-audio-1.5',
		content: { video_url: 'https://media.example.test/final.mp4', audios: [{ url: 'https://media.example.test/a.wav' }, { url: 'https://media.example.test/b.wav' }] },
		usage: { duration_ms: 5000 },
	}), bytes, bytes, bytes)
	const tts = await audio.generateAudio('Say hello using @audio1.', { modelId: 'sv-seed-audio-1.5', mode: 'tts', refAudios: [voice], refVideos: [video], sample_rate: '24000' })
	assert.equal(requests[0].url, `${gateway}/v1/audio/tasks`)
	assert.equal(requests[0].method, 'POST')
	assert.equal(requests[0].headers.Authorization, 'Bearer gateway-token')
	assert.deepEqual(JSON.parse(requests[0].body), {
		model: 'sv-seed-audio-1.5', output_format: 'wav', include: ['video_url'], audio_config: { sample_rate: 24000, loudness_rate: 0, pitch_rate: 0 },
		content: [
			{ type: 'text', text: 'Say hello using @audio1.' },
			{ type: 'audio_url', role: 'reference_audio', audio_url: { url: voice } },
			{ type: 'video_url', role: 'reference_video', video_url: { url: video } },
		],
	})
	assert.equal(requests[1].url, `${gateway}/v1/audio/tasks/task_a`)
	assert.equal(requests[1].headers.Authorization, 'Bearer gateway-token')
	assert.deepEqual(requests.slice(3).map(request => [request.url, request.headers?.Authorization]), [
		['https://media.example.test/final.mp4', undefined], ['https://media.example.test/a.wav', undefined], ['https://media.example.test/b.wav', undefined],
	])
	assert.equal(tts.filePaths.length, 3)
	assert.match(tts.filePaths[0], /^assets\/dubbed_.*\.mp4$/)
	assert.equal(tts.warning, undefined)

	// Dubbing: empty prompt, dubbing_video role, target language and custom subtitles.
	reset(queued, completed({ content: { video_url: 'https://media.example.test/dubbed.mp4', audios: [{ url: 'https://media.example.test/voice.wav' }] } }), bytes, bytes)
	await audio.generateAudio('', { modelId: 'sv-seed-audio-1.5', mode: 'video-dubbing', refVideos: [video], target_language: 'zh', subtitleUrl: 'https://temp.bragi.now/t.srt' })
	const dubbing = JSON.parse(requests[0].body)
	assert.deepEqual(dubbing.content, [{ type: 'video_url', role: 'dubbing_video', video_url: { url: video } }])
	assert.deepEqual(dubbing.dubbing_config, { target_language: 'zh', custom_subtitle: { format: 'srt', url: 'https://temp.bragi.now/t.srt' } })
	assert.deepEqual(dubbing.audio_config, { sample_rate: 44100 })

	// Stem separation: named tracks, and a warning when a stem is missing. A 503 and a network
	// error while polling keep checking the same task and never resubmit.
	reset(queued, json(503, { error: 'busy' }), new Error('net::ERR_CONNECTION_RESET'), completed({
		id: 'gen-2', content: { audios: [{ url: 'https://media.example.test/s.wav', type: 'speaker' }, { url: 'https://media.example.test/m.wav', type: 'bgm' }] },
	}), bytes, bytes)
	const stems = await audio.generateAudio('Separate the tracks.', { modelId: 'sv-seed-audio-1.5', mode: 'stem-separation', refAudios: [voice], threeStems: true })
	assert.deepEqual(JSON.parse(requests[0].body).content[1], { type: 'audio_url', role: 'separate_audio', audio_url: { url: voice } })
	assert.equal(requests.filter(request => request.method === 'POST').length, 1, 'Polling errors must not resubmit')
	assert.deepEqual(stems.filePaths.map(path => path.split('/')[1].split('_').slice(0, 2).join('_')), ['voices_1', 'music_2'])
	assert.match(stems.warning, /did not identify these tracks: effects/)

	// A failed task reports the upstream code and message, without media URLs.
	reset(queued, json(200, { id: 'task_a', status: 'failed', error: { code: 'InvalidParameter.UnsupportedInput', message: 'cannot read https://temp.bragi.now/scene.mp4' } }))
	await assert.rejects(() => audio.generateAudio('', { modelId: 'sv-seed-audio-1.5', mode: 'video-dubbing', refVideos: [video] }),
		{ message: 'Seed Audio 1.5: InvalidParameter.UnsupportedInput — cannot read [media reference]' })
	// A gateway task that was cut off by a deploy is reported as failed too.
	reset(queued, json(200, { id: 'task_a', status: 'failed', error: { code: 'gateway_restarted', message: 'The gateway restarted before the task finished; it was refunded.' } }))
	await assert.rejects(() => audio.generateAudio('Rain', { modelId: 'sv-seed-audio-1.5', mode: 'tts' }), /gateway_restarted/)
	// A rejected submission is reported without polling.
	reset(json(400, { error: { code: 'invalid_request', message: 'roles from different tasks cannot be mixed', type: 'seed_audio_error' } }))
	await assert.rejects(() => audio.generateAudio('Rain', { modelId: 'sv-seed-audio-1.5', mode: 'tts' }), { message: 'SVRouter Seed Audio: invalid_request — roles from different tasks cannot be mixed' })
	assert.equal(requests.length, 1)
	// Local validation runs before anything is sent.
	reset()
	await assert.rejects(() => audio.generateAudio('Translate this', { modelId: 'sv-seed-audio-1.5', mode: 'video-dubbing', refVideos: [video] }), /Leave the dubbing prompt empty/)
	await assert.rejects(() => audio.generateAudio('Using @audio2', { modelId: 'sv-seed-audio-1.5', mode: 'tts', refAudios: [voice] }), /ordered upstream/)
	assert.equal(requests.length, 0)

	// Other SVRouter audio models keep the synchronous /v1/audio/speech route.
	reset({ ...bytes, headers: { 'content-type': 'audio/mpeg' } })
	await audio.generateAudio('Hello', { modelId: 'sv-elevenlabs-tts-v3', mode: 'tts', voice: 'Rachel' })
	assert.equal(requests[0].url, `${gateway}/v1/audio/speech`)

	// The video toolbar actions follow the model's active provider instead of assuming BytePlus.
	const main = await readFile('src/main.ts', 'utf8')
	const action = main.slice(main.search(/private (?:async )?openVideoAudioAction\(/), main.indexOf('private canFinalizeDraftNode'))
	assert.match(action, /activeProvider: provider, apiModelId: resolveApiModelId\(this\.settings, provider, model\)/)
	assert.doesNotMatch(action, /'byteplus'/)
	assert.match(main, /return provider === 'byteplus' \|\| provider === 'svnewapi' \? provider : null/)
	console.log('SVRouter Seedream 5.0 Pro / Flash / 5.5 and Seed Audio 1.5 checks passed')
} finally {
	globalThis.window = originalWindow
	delete globalThis.__request
	await runtime.cleanup()
}
