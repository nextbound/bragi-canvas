import assert from 'node:assert/strict'
import { testRuntime } from './test-runtime.mjs'

const runtime = await testRuntime(`
	export { BEATAPI_BASE_URL, BeatApiProvider, buildBeatApiImageRequest, buildBeatApiVideoRequest, validateBeatApiHappywanInputs } from './src/providers/beatapi';
	export { getProvider } from './src/providers/registry';
	export { ALL_MODELS, getEnabledModels, getModelById, getProviderModes, isAggregated, isApiModelIdEditable } from './src/models';
	export { CURRENT_SETTINGS_SCHEMA_VERSION, migrateSettings } from './src/settings-migrations';
	export { enableModelWithProvider, getConnectedConfiguredProviderIds } from './src/provider-model-prefs';
	export { createMcpToolRegistry } from './src/mcp-tool-registry';
	export { resolveReferencePrompt } from './src/reference-prompt';
`)

const originalWindow = globalThis.window
globalThis.window = {
	...originalWindow,
	setTimeout: (callback, delay) => delay <= 30000
		? (queueMicrotask(callback), 0)
		: setTimeout(callback, delay),
	clearTimeout,
}

const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer
const WEBP_BYTES = Uint8Array.from(Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==', 'base64')).buffer
const MP4_BYTES = Uint8Array.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]).buffer

const REF_IMG_1 = 'https://cdn.bragi.now/ref-1.png'
const REF_IMG_2 = 'https://cdn.bragi.now/ref-2.png'
const REF_VID_1 = 'https://cdn.bragi.now/ref-1.mp4'
const REF_AUD_1 = 'https://cdn.bragi.now/ref-1.mp3'

try {
	const {
		ALL_MODELS,
		BEATAPI_BASE_URL,
		BeatApiProvider,
		buildBeatApiImageRequest,
		buildBeatApiVideoRequest,
		getProvider,
		getEnabledModels,
		getModelById,
		getProviderModes,
		isAggregated,
		isApiModelIdEditable,
		CURRENT_SETTINGS_SCHEMA_VERSION,
		migrateSettings,
		enableModelWithProvider,
		getConnectedConfiguredProviderIds,
		createMcpToolRegistry,
		resolveReferencePrompt,
	} = runtime.module

	// 1. Settings schema 21 and strict opt-in behavior (for both schema 20 and legacy schema 0).
	assert.ok(CURRENT_SETTINGS_SCHEMA_VERSION >= 21, 'Adding BeatAPI must advance the settings schema version.')
	const migrated = migrateSettings({
		settingsSchemaVersion: 20,
		migrationProviders_1_9: true,
		providers: { beatapi: 'sk-test-key' },
	}).settings
	assert.equal(migrated.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA_VERSION)
	assert.equal(migrated.providers.beatapi, 'sk-test-key')
	assert.deepEqual(migrated.modelPrefs, {}, 'Configuring a BeatAPI key must not auto-enable models.')
	assert.deepEqual(migrated.providerModelPrefs, {}, 'Configuring a BeatAPI key must not auto-connect models.')
	const legacyMigrated = migrateSettings({
		settingsSchemaVersion: 0,
		providers: { beatapi: 'sk-test-key' },
	}).settings
	assert.deepEqual(legacyMigrated.modelPrefs, {}, 'Legacy migration must not auto-enable models on BeatAPI.')
	assert.deepEqual(legacyMigrated.providerModelPrefs, {}, 'Legacy migration must not auto-connect models on BeatAPI.')
	const connected = model => getConnectedConfiguredProviderIds(migrated, model)
	assert.deepEqual(getEnabledModels('image', [], migrated.modelPrefs, connected), [])
	assert.deepEqual(getEnabledModels('video', [], migrated.modelPrefs, connected), [])

	const spec = getProvider('beatapi')
	assert.ok(spec)
	assert.equal(spec.name, 'BeatAPI')
	assert.equal(spec.docUrl, 'https://docs.beatapi.io')
	assert.equal(spec.isConfigured({ providers: { beatapi: '' } }), false)
	assert.equal(spec.isConfigured({ providers: { beatapi: '  sk-test  ' } }), true)

	// 2. Connection check via GET /v1/models.
	const testCalls = []
	globalThis.__request = async req => {
		testCalls.push(req)
		if (req.headers?.Authorization === 'Bearer sk-good') return { status: 200, json: { object: 'list', data: [] } }
		return { status: 401, json: { error: { code: 'invalid_api_key', message: 'Invalid API key' } } }
	}
	assert.deepEqual(await spec.testConnection({ beatapi: '' }), { ok: false, message: 'API key is empty.' })
	assert.equal((await spec.testConnection({ beatapi: 'sk-good' })).ok, true)
	assert.equal((await spec.testConnection({ beatapi: 'sk-bad' })).ok, false)
	assert.equal(testCalls[0].url, `${BEATAPI_BASE_URL}/v1/models`)

	// 3. Catalog coverage across all 9 target families (14 model entries).
	const expectedModels = [
		['muse-video-2-ext', 'muse-video-2', false],
		['seedance-2.6', 'seedance-2.6', false],
		['seedance-2.6-flash', 'seedance-2.6-flash', false],
		['seedance-2.5', 'seedance-2.5', false],
		['seedance-2.5-flash', 'seedance-2.5-flash', false],
		['kling-4.5-preview', 'kling-v4.5-preview', false],
		['happywan', 'happywan', false],
		['happywan-beta', 'happywan-beta', false],
		['muse-image-2', 'muse-image-2', false],
		['midjourney', 'mj-v9', true],
		['gpt-image-2', 'gpt-image-2', false],
		['gpt-image-2.6', 'gpt-image-2.6', true],
		['seedream-5.5', 'seedream-5.5', false],
		['nano-banana-3', 'nano-banana-3', false],
	]
	assert.deepEqual(
		ALL_MODELS.filter(model => model.supportedProviders.beatapi).map(model => model.id).sort(),
		expectedModels.map(([id]) => id).sort(),
	)
	for (const [catalogId, apiModelId, aggregated] of expectedModels) {
		const model = getModelById(catalogId)
		assert.ok(model, `Expected catalog model ${catalogId}`)
		assert.equal(model.supportedProviders.beatapi?.apiModelId, apiModelId)
		assert.equal(isAggregated(model, 'beatapi'), aggregated)
		assert.equal(isApiModelIdEditable(model, 'beatapi'), false)
	}
	assert.deepEqual(
		getProviderModes(getModelById('muse-video-2-ext'), 'beatapi'),
		['text-to-video', 'image-ref', 'video-ref', 'video-edit', 'video-extend'],
	)
	assert.equal(
		resolveReferencePrompt('Follow @img1 and @vid1 with @aud1', { images: ['a.png'], videos: ['b.mp4'], audios: ['c.mp3'] }, { id: 'muse-video-2-ext', type: 'video' }, 'beatapi'),
		'Follow @Image1 and @Video1 with @Audio1',
	)

	// 4. Image payload builders and validation.
	assert.deepEqual(
		buildBeatApiImageRequest('  Ceramic teapot  ', { modelId: 'muse-image-2', aspectRatio: '16:9', refImages: [REF_IMG_1] }, 'muse-image-2'),
		{ model: 'muse-image-2', prompt: 'Ceramic teapot', aspect_ratio: '16:9', images: [REF_IMG_1] },
	)
	assert.throws(() => buildBeatApiImageRequest('x', { aspectRatio: '21:9' }, 'muse-image-2'), /ratio must be/)
	assert.throws(() => buildBeatApiImageRequest('x', { refImages: Array(11).fill(REF_IMG_1) }, 'muse-image-2'), /up to 10/)

	// Midjourney V9 (4K, standard + image prompt, style ref) and V8.2 (speed).
	assert.deepEqual(
		buildBeatApiImageRequest('A red fox in snow', { version: 'v9', ar: '16:9', resolution: '4k', stylize: 250, style: 'raw' }, 'midjourney'),
		{ model: 'mj-v9', action: 'generate', prompt: 'A red fox in snow --s 250 --raw', quality: '4k', aspect_ratio: '16:9' },
	)
	assert.deepEqual(
		buildBeatApiImageRequest('Studio glass', { version: 'v9', ar: '4:5', resolution: 'hd', reference_kind: 'style', refImages: [REF_IMG_1] }, 'midjourney'),
		{ model: 'mj-v9', action: 'generate', prompt: `Studio glass --sref ${REF_IMG_1}`, quality: 'hd', aspect_ratio: '4:5' },
	)
	assert.deepEqual(
		buildBeatApiImageRequest('Lantern street', { version: 'v8.2', ar: '3:2', resolution: 'standard', speed: 'relax', refImages: [REF_IMG_1, REF_IMG_2] }, 'midjourney'),
		{ model: 'mj-v8.2', action: 'generate', prompt: 'Lantern street', quality: 'standard', aspect_ratio: '3:2', speed: 'relax', images: [REF_IMG_1, REF_IMG_2] },
	)
	assert.throws(() => buildBeatApiImageRequest('Fox', { version: 'v9', resolution: '4k', refImages: [REF_IMG_1] }, 'midjourney'), /does not allow image prompts at 4K/)
	assert.throws(() => buildBeatApiImageRequest('Fox', { version: 'v9', refImages: [REF_IMG_1, REF_IMG_2] }, 'midjourney'), /at most 1 image prompt/)
	assert.throws(() => buildBeatApiImageRequest('Fox --v 9', { version: 'v9' }, 'midjourney'), /rejects version/)

	// GPT Image 2 and GPT Image 2.6 variants.
	assert.deepEqual(
		buildBeatApiImageRequest('Neon sign', { aspectRatio: '3:2', imageSize: '2K', quality: 'high', refImages: [REF_IMG_1] }, 'gpt-image-2'),
		{ model: 'gpt-image-2', prompt: 'Neon sign', aspect_ratio: '3:2', resolution: '2K', images: [REF_IMG_1] },
	)
	assert.deepEqual(
		buildBeatApiImageRequest('Oak leaf', { variant: 'flare-beta', aspectRatio: '16:9', imageSize: '4K', quality: 'max' }, 'gpt-image-2.6'),
		{ model: 'gpt-image-2.6-flare-beta', prompt: 'Oak leaf', aspect_ratio: '16:9', resolution: '4K' },
	)
	assert.deepEqual(
		buildBeatApiImageRequest('Oak leaf', { variant: 'sunburst', aspectRatio: '1:1', imageSize: '2K', quality: 'xhigh' }, 'gpt-image-2.6'),
		{ model: 'gpt-image-2.6-sunburst', prompt: 'Oak leaf', aspect_ratio: '1:1', resolution: '2K', quality: 'xhigh' },
	)

	// Seedream 5.5 and Nano Banana 3.
	assert.deepEqual(
		buildBeatApiImageRequest('Harbor sunrise', { aspectRatio: '21:9', resolution: '1.5K', background: 'transparent' }, 'seedream-5.5'),
		{ model: 'seedream-5.5', prompt: 'Harbor sunrise', aspect_ratio: '21:9', resolution: '1.5K' },
	)
	assert.throws(() => buildBeatApiImageRequest('Harbor', { resolution: 'UHD' }, 'seedream-5.5'), /1K, 1\.5K, or 2K/)

	assert.deepEqual(
		buildBeatApiImageRequest('Cutout bottle', { aspectRatio: 'auto', imageSize: '8K', background: 'transparent', refImages: [REF_IMG_1] }, 'nano-banana-3'),
		{ model: 'nano-banana-3', prompt: 'Cutout bottle', aspect_ratio: 'auto', resolution: '8K', background: 'transparent', output_format: 'png', images: [REF_IMG_1] },
	)
	assert.throws(() => buildBeatApiImageRequest('x', { refImages: Array(15).fill(REF_IMG_1) }, 'nano-banana-3'), /up to 14/)

	// 5. Video payload builders and validation.
	assert.deepEqual(
		buildBeatApiVideoRequest('Ocean waves', { genMode: 'video-edit', duration: 12, resolution: '720p', aspect_ratio: '21:9', generate_audio: 'false', refVideos: [REF_VID_1], refImages: [REF_IMG_1] }, { catalogModelId: 'muse-video-2-ext' }),
		{ model: 'muse-video-2', prompt: 'Ocean waves', duration: 12, resolution: '720p', aspect_ratio: '21:9', generate_audio: false, reference_images: [REF_IMG_1], reference_videos: [REF_VID_1], task_type: 'edit' },
	)
	assert.throws(() => buildBeatApiVideoRequest('Audio only', { genMode: 'video-ref', refAudios: [REF_AUD_1] }, { catalogModelId: 'muse-video-2-ext' }), /require at least one image or video/)

	assert.deepEqual(
		buildBeatApiVideoRequest('Mountain flyover', { genMode: 'video-extend', duration: '10', ratio: '16:9', resolution: '4k', generate_audio: 'true', output_format: 'mov', refVideos: [REF_VID_1] }, { catalogModelId: 'seedance-2.6' }),
		{ model: 'seedance-2.6', prompt: 'Mountain flyover', resolution: '4K', generate_audio: true, reference_videos: [REF_VID_1], task_type: 'extend', aspect_ratio: 'adaptive', duration: 10 },
	)
	assert.deepEqual(
		buildBeatApiVideoRequest('Edit motion', { genMode: 'video-edit', duration: '-1', ratio: 'adaptive', resolution: '1080p', refVideos: [REF_VID_1] }, { catalogModelId: 'seedance-2.6-flash' }),
		{ model: 'seedance-2.6-flash', prompt: 'Edit motion', resolution: '1080p', generate_audio: true, reference_videos: [REF_VID_1], task_type: 'edit' },
	)
	assert.throws(() => buildBeatApiVideoRequest('4K flash', { resolution: '4k' }, { catalogModelId: 'seedance-2.6-flash' }), /720p, 1080p/)
	assert.throws(() => buildBeatApiVideoRequest('Audio only', { genMode: 'video-ref', refAudios: [REF_AUD_1] }, { catalogModelId: 'seedance-2.6-flash' }), /require at least one reference image or video/)

	assert.deepEqual(
		buildBeatApiVideoRequest('Portrait motion', { genMode: 'first-last-frame', duration: 8, aspect_ratio: '9:16', resolution: '1080p', generate_audio: 'false', refImages: [REF_IMG_1, REF_IMG_2] }, { catalogModelId: 'kling-4.5-preview' }),
		{ model: 'kling-v4.5-preview', prompt: 'Portrait motion', duration: 8, aspect_ratio: '9:16', resolution: '1080p', generate_audio: false, images: [REF_IMG_1, REF_IMG_2] },
	)
	assert.throws(() => buildBeatApiVideoRequest('Short clip', { duration: 3 }, { catalogModelId: 'kling-4.5-preview' }), /4 to 45/)
	assert.throws(() => buildBeatApiVideoRequest('Low resolution', { resolution: '480p' }, { catalogModelId: 'kling-4.5-preview' }), /1080p/)
	assert.throws(() => buildBeatApiVideoRequest('Bad ref', { genMode: 'first-frame', refImages: [REF_IMG_1], refVideos: [REF_VID_1] }, { catalogModelId: 'kling-4.5-preview' }), /only frame images/)

	assert.deepEqual(
		buildBeatApiVideoRequest('City rain', { genMode: 'text-to-video', duration: '12', resolution: '1080p', aspect_ratio: 'adaptive', generate_audio: 'true' }, { catalogModelId: 'happywan' }),
		{ model: 'happywan', prompt: 'City rain', duration: 12, resolution: '1080p', generate_audio: true },
	)
	assert.deepEqual(
		buildBeatApiVideoRequest('City rain', { genMode: 'reference-to-video', duration: '10', resolution: '720p', aspect_ratio: 'adaptive', refVideos: [REF_VID_1], refAudios: [REF_AUD_1] }, { catalogModelId: 'happywan' }),
		{ model: 'happywan', prompt: 'City rain', duration: 10, resolution: '720p', generate_audio: true, aspect_ratio: 'adaptive', reference_videos: [REF_VID_1], reference_audios: [REF_AUD_1], task_type: 'reference' },
	)
	assert.deepEqual(
		buildBeatApiVideoRequest('Flat clip', { genMode: 'reference-to-video', duration: '6', resolution: '720p', aspect_ratio: '16:9', refImages: [REF_IMG_1] }, { catalogModelId: 'happywan-beta' }),
		{ model: 'happywan-beta', prompt: 'Flat clip', duration: 6, resolution: '720p', generate_audio: true, aspect_ratio: '16:9', reference_images: [REF_IMG_1] },
	)
	assert.throws(() => buildBeatApiVideoRequest('Silent beta', { generate_audio: 'false' }, { catalogModelId: 'happywan-beta' }), /always generates synchronized audio/)

	// 6. Async image flow (including retryable 503 poll and multi-image Midjourney output).
	const writes = []
	const app = {
		vault: {
			adapter: {
				exists: async () => true,
				mkdir: async () => {},
				writeBinary: async (path, bytes) => writes.push({ path, bytes }),
			},
		},
	}
	const provider = new BeatApiProvider('sk-beat-test', app, '_bragi/assets')
	const imgRequests = []
	let imgPollAttempt = 0
	globalThis.__request = async req => {
		imgRequests.push(req)
		if (req.url === `${BEATAPI_BASE_URL}/v1/images/tasks`) {
			assert.equal(req.headers.Authorization, 'Bearer sk-beat-test')
			return { status: 201, json: { data: { id: 'task_mj_v9_001', status: 'queued' } } }
		}
		if (req.url === `${BEATAPI_BASE_URL}/v1/tasks/task_mj_v9_001`) {
			assert.equal(req.headers.Authorization, 'Bearer sk-beat-test')
			imgPollAttempt++
			if (imgPollAttempt === 1) return { status: 503, headers: {} }
			if (imgPollAttempt === 2) return { status: 200, json: { data: { id: 'task_mj_v9_001', status: 'processing', poll_after_seconds: 5 } } }
			return {
				status: 200,
				json: {
					data: {
						id: 'task_mj_v9_001',
						status: 'succeeded',
						output: {
							url: 'https://cdn.beatapi.io/out/1.webp',
							media: [
								{ type: 'image', url: 'https://cdn.beatapi.io/out/1.webp', mime_type: 'image/webp' },
								{ type: 'image', url: 'https://cdn.beatapi.io/out/2.png', mime_type: 'image/png' },
							],
						},
					},
				},
			}
		}
		assert.equal(req.headers?.Authorization, undefined, 'Result downloads must not send provider credentials.')
		if (req.url === 'https://cdn.beatapi.io/out/1.webp') return { status: 200, arrayBuffer: WEBP_BYTES }
		if (req.url === 'https://cdn.beatapi.io/out/2.png') return { status: 200, arrayBuffer: PNG_BYTES }
		assert.fail(`Unexpected request: ${req.url}`)
	}

	const mjResult = await provider.generateImage('Storm cliff', { version: 'v9', ar: '16:9', resolution: 'standard' }, 'midjourney')
	assert.equal(mjResult.filePath, '_bragi/assets/beatapi_task_mj_v9_001_1.webp')
	assert.equal(mjResult.additionalImages?.length, 1)
	assert.equal(mjResult.additionalImages[0].filePath, '_bragi/assets/beatapi_task_mj_v9_001_2.png')
	assert.equal(writes.length, 2)

	// 7. Async video submit and checkStatus recovery/error classification.
	let videoPollState = 'queued'
	const videoRequests = []
	globalThis.__request = async req => {
		videoRequests.push(req)
		if (req.url === `${BEATAPI_BASE_URL}/v1/videos/tasks`) {
			return { status: 201, json: { data: { id: 'task_vid_001', status: 'queued' } } }
		}
		if (req.url === `${BEATAPI_BASE_URL}/v1/tasks/task_vid_001`) {
			if (videoPollState === 'queued') return { status: 200, json: { data: { id: 'task_vid_001', status: 'processing' } } }
			if (videoPollState === '503') return { status: 503, headers: { 'retry-after': '3' } }
			if (videoPollState === 'failed') return { status: 200, json: { data: { id: 'task_vid_001', status: 'failed', error_code: 'content_policy', error_message: 'Rejected' } } }
			return {
				status: 200,
				json: {
					data: {
						id: 'task_vid_001',
						status: 'succeeded',
						output: {
							url: 'https://cdn.beatapi.io/out/clip.mp4',
							media: [{ type: 'video', url: 'https://cdn.beatapi.io/out/clip.mp4', mime_type: 'video/mp4' }],
						},
					},
				},
			}
		}
		assert.equal(req.url, 'https://cdn.beatapi.io/out/clip.mp4')
		assert.equal(req.headers?.Authorization, undefined)
		return { status: 200, arrayBuffer: MP4_BYTES }
	}

	const submitted = await provider.generateVideo('Wind over dunes', { genMode: 'text-to-video', duration: 5, resolution: '1080p', aspect_ratio: '16:9' }, { catalogModelId: 'kling-4.5-preview' })
	assert.deepEqual(submitted, { done: false, taskId: 'task_vid_001' })
	assert.deepEqual(await provider.checkStatus('task_vid_001'), { done: false, taskId: 'task_vid_001' })
	videoPollState = '503'
	await assert.rejects(() => provider.checkStatus('task_vid_001'), err => err.kind === 'retryable' && err.retryAfterMs === 3000)
	videoPollState = 'failed'
	await assert.rejects(() => provider.checkStatus('task_vid_001'), err => err.kind === 'terminal' && /content_policy/.test(err.message))
	videoPollState = 'succeeded'
	let downloadingPhase = false
	const completed = await provider.checkStatus('task_vid_001', phase => { if (phase === 'downloading') downloadingPhase = true })
	assert.equal(downloadingPhase, true)
	assert.deepEqual(completed, { done: true, filePath: '_bragi/assets/beatapi_video_task_vid_001.mp4' })
	assert.equal(videoRequests.filter(r => r.method === 'POST').length, 1, 'Polling must never resubmit a video task.')

	// 8. MCP list_models exposes BeatAPI-scoped versions and overrides when opted in.
	enableModelWithProvider(migrated, 'midjourney', 'beatapi')
	enableModelWithProvider(migrated, 'gpt-image-2.6', 'beatapi')
	const tools = createMcpToolRegistry({ getCanvas: () => null, app, getSettings: () => migrated })
	const listed = JSON.parse(tools.find(t => t.name === 'list_models').handler({ type: 'image' }).content[0].text)
	const mjListed = listed.find(m => m.id === 'midjourney')
	assert.deepEqual(mjListed.params.find(p => p.id === 'version').options.map(o => o.value), ['v9', 'v8.2'])
	assert.deepEqual(mjListed.params.find(p => p.id === 'resolution').optionsByVersion.v9.map(o => o.value), ['standard', 'hd', '4k'])
	const gpt26Listed = listed.find(m => m.id === 'gpt-image-2.6')
	assert.deepEqual(gpt26Listed.params.find(p => p.id === 'variant').options.map(o => o.value), ['flare-beta', 'sunburst-beta', 'flare', 'sunburst'])

	// Switch providers on shared models and check the effective MCP controls in both directions.
	function videoParams(id, providerId) {
		migrated.providers[providerId] = 'fixture'
		enableModelWithProvider(migrated, id, providerId, { preserveActiveProvider: false })
		const videos = JSON.parse(tools.find(t => t.name === 'list_models').handler({ type: 'video' }).content[0].text)
		const matching = videos.filter(model => model.id === id)
		assert.equal(matching.length, 1)
		assert.equal(matching[0].provider, providerId)
		return Object.fromEntries(matching[0].params.map(param => [param.id, param]))
	}
	const values = param => param.options.map(option => option.value)
	const apimart = videoParams('kling-4.5-preview', 'apimart')
	assert.equal(apimart.duration.min, 3)
	assert.deepEqual(values(apimart.resolution), ['480p', '1080p'])
	assert.deepEqual(apimart.aspect_ratio.modes, ['text-to-video'])
	assert.equal(apimart.generate_audio, undefined)
	const kling = videoParams('kling-4.5-preview', 'beatapi')
	assert.equal(kling.duration.min, 4)
	assert.deepEqual(values(kling.resolution), ['1080p'])
	assert.equal(kling.aspect_ratio.modes, undefined)
	assert.deepEqual(values(kling.generate_audio), ['true', 'false'])
	const dashscope = videoParams('happywan', 'dashscope')
	assert.deepEqual(values(dashscope.version), ['standard', 'prime'])
	assert.deepEqual(dashscope.resolution.optionsByVersion.prime.map(o => o.value), ['480p', '720p', '1080p', '4k', '4k-hdr'])
	const happywan = videoParams('happywan', 'beatapi')
	assert.equal(happywan.version, undefined)
	assert.deepEqual(values(happywan.resolution), ['480p', '720p', '1080p'])
	assert.equal(happywan.resolution.optionsByVersion, undefined)
	assert.equal(happywan.watermark, undefined)
	assert.equal(videoParams('seedance-2.6', 'beatapi').output_format, undefined)
	assert.deepEqual(values(videoParams('seedance-2.6', 'svnewapi').output_format), ['mp4', 'mov'])

	console.log('BeatAPI opt-in provider, catalog coverage, request validation, async image/video polling, and MCP checks passed.')
} finally {
	globalThis.window = originalWindow
	delete globalThis.__request
	await runtime.cleanup()
}
