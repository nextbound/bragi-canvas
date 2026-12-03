import assert from 'node:assert/strict'
import { build } from 'esbuild'

const bundle = await build({
	stdin: {
		contents: `export { validateDubbingSubtitles } from './src/seed-audio-media.ts';
			export { SeedAudioProvider } from './src/providers/seed-audio.ts';
			export { SeedreamProvider } from './src/providers/seedream.ts';`,
		resolveDir: process.cwd(), loader: 'ts',
	},
	bundle: true, platform: 'node', format: 'esm', write: false,
	plugins: [{
		name: 'mock-obsidian',
		setup(plugin) {
			plugin.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }))
			plugin.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
				contents: 'export function requestUrl(options) { return globalThis.bragiSeedRequest(options) }',
			}))
		},
	}],
})
const { SeedAudioProvider, SeedreamProvider, validateDubbingSubtitles } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
const saved = new Map()
const app = { vault: { adapter: {
	exists: async () => true,
	writeBinary: async (path, bytes) => saved.set(path, Buffer.from(bytes)),
} } }
const provider = new SeedAudioProvider('test-key', app, 'assets')
const modelId = 'dola-seed-audio-1-5-261128'
const requests = []
const voice = 'https://example.com/voice.wav'
const video = 'https://example.com/reference.mp4'
const wav = new TextEncoder().encode('RIFF0000WAVE')
globalThis.bragiSeedRequest = async request => {
	if (request.method === 'POST') {
		assert.equal(request.url, 'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations')
		assert.equal(request.headers.Authorization, 'Bearer test-key')
		requests.push(JSON.parse(request.body))
		return { status: 200, headers: {}, json: { id: 'test-generation', content: { video_url: 'https://example.com/final.mp4', audios: [
			{ url: 'https://example.com/first.wav' }, { url: 'https://example.com/second.wav' },
		] } } }
	}
	assert.equal(request.headers, undefined)
	return { arrayBuffer: wav.buffer }
}

const audio = await provider.generateAudio('Say hello using @audio1.', { modelId, mode: 'tts', refAudios: [voice], refVideos: [video], sample_rate: '24000' })
assert.equal(audio.filePaths.length, 3)
assert.match(audio.filePaths[0], /\.mp4$/)
assert.deepEqual(audio.filePaths.map(path => saved.get(path)), [Buffer.from(wav), Buffer.from(wav), Buffer.from(wav)])
assert.deepEqual(requests[0], {
	model: modelId, output_format: 'wav', include: ['video_url'], audio_config: { sample_rate: 24000, loudness_rate: 0, pitch_rate: 0 },
	content: [
		{ type: 'text', text: 'Say hello using @audio1.' },
		{ type: 'audio_url', role: 'reference_audio', audio_url: { url: voice } },
		{ type: 'video_url', role: 'reference_video', video_url: { url: video } },
	],
})
await provider.generateAudio('', { modelId, mode: 'video-dubbing', refVideos: [video], target_language: 'fr' })
assert.deepEqual(requests[1].content, [{ type: 'video_url', role: 'dubbing_video', video_url: { url: video } }])
assert.deepEqual(requests[1].dubbing_config, { target_language: 'fr' })
assert.deepEqual(requests[1].audio_config, { sample_rate: 44100 })
await provider.generateAudio('Separate vocals.', { modelId, mode: 'stem-separation', refAudios: [voice] })
assert.deepEqual(requests[2].content[1], { type: 'audio_url', role: 'separate_audio', audio_url: { url: voice } })
await assert.rejects(() => provider.generateAudio('Using @audio2', { modelId, mode: 'tts', refAudios: [voice] }), /ordered upstream/)
await assert.rejects(() => provider.generateAudio('Translate this', { modelId, mode: 'video-dubbing', refVideos: [video] }), /Leave the dubbing prompt empty/)
assert.equal(requests.length, 3)
await provider.generateAudio('', { modelId, mode: 'video-dubbing', refVideos: [video], target_language: 'es-ES', subtitleUrl: 'https://example.com/translation.srt' })
assert.deepEqual(requests[3].dubbing_config.custom_subtitle, { format: 'srt', url: 'https://example.com/translation.srt' })
assert.deepEqual(requests[3].include, ['video_url'])
assert.equal(requests[2].include, undefined)
const encode = text => new TextEncoder().encode(text).buffer
validateDubbingSubtitles(encode('1\r\n00:00:00,000 --> 00:00:01,500\r\nHello!'), 2)
for (const cue of ['1\n00:00:00,000 --> 00:00:16,000\nHello', '1\n00:00:01,000 --> 00:00:00,100\nHello', 'This is not SRT']) {
	assert.throws(() => validateDubbingSubtitles(encode(cue), 20), /SRT cue/)
}

const respond = globalThis.bragiSeedRequest
globalThis.bragiSeedRequest = async request => {
	if (request.url.endsWith('second.wav')) throw new Error('Download expired')
	return respond(request)
}
const partial = await provider.generateAudio('Say hello.', { modelId, mode: 'tts' })
assert.equal(partial.filePaths.length, 1)
assert.match(partial.warning, /Saved 1 of 2/)
globalThis.bragiSeedRequest = async () => ({
	status: 404, headers: { 'x-request-id': 'test-request' },
	json: { error: { code: 'InvalidEndpointOrModel.NotFound', message: 'Model unavailable. Request id: test-request' } },
})
await assert.rejects(() => provider.generateAudio('Say hello.', { modelId, mode: 'tts' }), {
	message: 'Seed Audio 1.5: InvalidEndpointOrModel.NotFound — Model unavailable. Request id: test-request',
})

const imageProvider = new SeedreamProvider('test-key', app, 'assets', 'https://ark.ap-southeast.bytepluses.com/api/v3/images/generations')
globalThis.bragiSeedRequest = async request => {
	assert.deepEqual(JSON.parse(request.body), {
		model: 'ep-custom', prompt: 'Paint a silhouette', size: '3840x2160', response_format: 'b64_json',
		watermark: false, output_format: 'png', background: 'transparent', image: ['data:image/png;base64,AA=='],
	})
	return { status: 200, json: { data: [{ b64_json: 'iVBORw0KGgo=' }] } }
}
const image = await imageProvider.generateImage('Paint a silhouette', {
	modelId: 'ep-custom', resolution: 'UHD', aspectRatio: '16:9', background: 'transparent', refImages: ['data:image/png;base64,AA=='],
}, 'seedream-5.5')
assert.match(image.filePath, /\.png$/)
await assert.rejects(() => imageProvider.generateImage('Paint a silhouette', {
	modelId: 'ep-custom', background: 'transparent', output_format: 'jpeg',
}, 'seedream-5.5'), /require PNG/)
console.log('BytePlus Seed model request and result checks passed.')
