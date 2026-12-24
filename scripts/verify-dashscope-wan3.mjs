import './test-window.mjs'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const tempDir = await mkdtemp(join(tmpdir(), 'bragi-dashscope-wan3-'))

try {
	const outfile = join(tempDir, 'dashscope.mjs')
	await build({
		entryPoints: ['src/providers/dashscope.ts'],
		bundle: true,
		platform: 'node',
		format: 'esm',
		outfile,
		logLevel: 'silent',
		plugins: [{
			name: 'mock-obsidian',
			setup(buildApi) {
				buildApi.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock-obsidian' }))
				buildApi.onLoad({ filter: /.*/, namespace: 'mock-obsidian' }, () => ({
					contents: `
						export function normalizePath(value) { return value }
						export async function requestUrl(options) { return process.__bragiWan3RequestHandler(options) }
					`,
					loader: 'js',
				}))
			},
		}],
	})

	const { DashScopeVideoProvider } = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`)
	const requests = []
	process.__bragiWan3RequestHandler = async (request) => {
		requests.push(request)
		return { status: 200, json: { output: { task_id: `task-${requests.length}` } } }
	}
	const directories = []
	const writes = []
	const app = { vault: { adapter: {
		exists: async path => directories.includes(path),
		mkdir: async path => { directories.push(path) },
		writeBinary: async (path, bytes) => { writes.push({ path, bytes }) },
	} } }
	const provider = new DashScopeVideoProvider(
		'test-key',
		app,
		'_bragi/assets',
		'https://workspace.ap-southeast-1.maas.aliyuncs.com/api/v1',
	)

	assert.deepEqual(await provider.generateVideo('Moonlit rooftop', {
		modelId: 'wan3.0-video',
		genMode: 'text-to-video',
	}), { done: false, taskId: 'task-1' })
	assert.equal(requests[0].url, 'https://workspace.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis')
	assert.equal(requests[0].headers['X-DashScope-Async'], 'enable')
	assert.deepEqual(JSON.parse(requests[0].body), {
		model: 'wan3.0-video',
		input: { prompt: 'Moonlit rooftop' },
		parameters: {
			resolution: '1080P',
			ratio: 'adaptive',
			duration: 5,
			audio: true,
			watermark: false,
		},
	})

	await provider.generateVideo('Use Image 1, Video 1, and Audio 1', {
		modelId: 'wan3.0-video',
		genMode: 'video-ref',
		refImages: ['https://example.com/ref.png'],
		refVideos: ['https://example.com/ref.mp4'],
		refAudios: ['https://example.com/ref.mp3'],
		refPdfs: ['https://example.com/brief.pdf'],
		resolution: '480P',
		ratio: '9:16',
		duration: '-1',
		audio: 'false',
		seed: 2147483648,
	})
	assert.deepEqual(JSON.parse(requests[1].body), {
		model: 'wan3.0-video',
		input: {
			prompt: 'Use Image 1, Video 1, and Audio 1',
			media: [
				{ type: 'reference_image', url: 'https://example.com/ref.png' },
				{ type: 'reference_video', url: 'https://example.com/ref.mp4' },
				{ type: 'reference_audio', url: 'https://example.com/ref.mp3' },
				{ type: 'file', url: 'https://example.com/brief.pdf' },
			],
		},
		parameters: {
			resolution: '480P',
			ratio: '9:16',
			duration: -1,
			audio: false,
			watermark: false,
			seed: 2147483647,
		},
	})

	await provider.generateVideo('Transition between frames', {
		modelId: 'wan3.0-video',
		genMode: 'first-last-frame',
		refImages: ['https://example.com/first.png', 'https://example.com/last.png'],
	})
	assert.deepEqual(JSON.parse(requests[2].body).input.media, [
		{ type: 'first_frame', url: 'https://example.com/first.png' },
		{ type: 'last_frame', url: 'https://example.com/last.png' },
	])

	await assert.rejects(
		() => provider.generateVideo('Missing ref', { modelId: 'wan3.0-video', genMode: 'image-ref' }),
		/requires at least one upstream reference/,
	)
	await assert.rejects(
		() => provider.generateVideo('Invalid mix', {
			modelId: 'wan3.0-video',
			genMode: 'first-frame',
			refImages: ['https://example.com/first.png'],
			refAudios: ['https://example.com/ref.mp3'],
		}),
		/cannot be combined with reference video, audio, or files/,
	)

	const happy = async (prompt, params) => {
		await provider.generateVideo(prompt, { modelId: 'happywan', ...params })
		return JSON.parse(requests.at(-1).body)
	}
	const img = 'https://media.example/first.png'
	const end = 'https://media.example/last.png'
	const video = 'https://media.example/clip.mp4'
	const audio = 'https://media.example/clip.wav'
	assert.deepEqual(await happy('A blue paper boat', {
		genMode: 'text-to-video', aspect_ratio: '21:9', resolution: '480p', duration: '45', generate_audio: 'false',
	}), {
		model: 'happywan', input: { prompt: 'A blue paper boat' },
		parameters: { reference_task_type: 'auto', resolution: '480P', ratio: '21:9', duration: 45, audio: false, watermark: false },
	})
	for (const resolution of ['480p', '720p', '1080p']) {
		const result = await happy('A blue paper boat', { version: 'prime', resolution })
		assert.equal(result.model, 'happywan-prime')
		assert.equal(result.parameters.resolution, resolution.toUpperCase())
		assert.equal(result.parameters.dynamic_range, undefined)
	}
	await assert.rejects(happy('A blue paper boat', { version: 'standard', resolution: '4k' }), /4K requires Prime/)
	for (const [resolution, dynamicRange] of [['4k', 'sdr'], ['4k-hdr', 'hdr']]) {
		assert.deepEqual(await happy('A blue paper boat', {
			genMode: 'text-to-video', aspect_ratio: '16:9', resolution, duration: '2', generate_audio: 'false',
		}), {
			model: 'happywan-prime', input: { prompt: 'A blue paper boat' },
			parameters: {
				reference_task_type: 'auto', resolution: '4K', dynamic_range: dynamicRange, output_format: 'mp4',
				ratio: '16:9', duration: 2, audio: false, watermark: false,
			},
		})
	}
	const frame = await happy('', { genMode: 'first-frame', refImages: [img], aspect_ratio: '16:9', duration: 'auto' })
	assert.deepEqual(frame.input, { media: [{ type: 'first_frame', url: img }] })
	assert.equal(frame.parameters.ratio, 'adaptive')
	assert.equal(frame.parameters.duration, -1)
	const pair = await happy('A match cut', { genMode: 'first-last-frame', refImages: [img, end] })
	assert.deepEqual(pair.input.media, [{ type: 'first_frame', url: img }, { type: 'last_frame', url: end }])
	assert.equal(pair.parameters.reference_task_type, 'auto')
	const mixed = await happy('Use the references', {
		genMode: 'reference-to-video', refImages: [img], refVideos: [video], refAudios: [audio], duration: 2,
	})
	assert.equal(mixed.parameters.reference_task_type, 'reference')
	assert.deepEqual(mixed.input.media, [
		{ type: 'reference_image', url: img },
		{ type: 'reference_video', url: video },
		{ type: 'reference_audio', url: audio },
	])
	const count = requests.length
	await assert.rejects(happy('Prompt', { genMode: 'first-frame', refImages: [img], refVideos: [video] }), /exactly one image/)
	await assert.rejects(happy('Prompt', { genMode: 'reference-to-video', refPdfs: ['https://media.example/file.pdf'] }), /PDF/)
	await assert.rejects(happy('Prompt', { genMode: 'reference-to-video' }), /needs an image, video, or audio/)
	await assert.rejects(happy('Prompt', { genMode: 'text-to-video', duration: 46 }), /2 to 45/)
	assert.equal(requests.length, count)

	const taskId = 'workspace/task'
	const taskUrl = 'https://workspace.ap-southeast-1.maas.aliyuncs.com/api/v1/tasks/workspace%2Ftask'
	const videoUrl = 'https://result.example/video.mp4'
	const bytes = Uint8Array.of(1, 2, 3).buffer
	let status = 'PENDING'
	const statusRequests = []
	process.__bragiWan3RequestHandler = async request => {
		statusRequests.push(request)
		if (request.url === videoUrl) return { status: 200, arrayBuffer: bytes }
		assert.equal(request.url, taskUrl)
		assert.equal(request.method, 'GET')
		assert.equal(request.headers.Authorization, 'Bearer test-key')
		return { status: 200, json: { output: {
			task_id: taskId,
			task_status: status,
			...(status === 'SUCCEEDED' ? { video_url: videoUrl } : {}),
			...(status === 'FAILED' ? { code: 'InvalidParameter', message: 'Invalid reference' } : {}),
		} } }
	}

	assert.deepEqual(await provider.checkStatus(taskId), { done: false, taskId })
	status = 'RUNNING'
	assert.deepEqual(await provider.checkStatus(taskId), { done: false, taskId })
	status = 'FAILED'
	await assert.rejects(provider.checkStatus(taskId), { kind: 'terminal', message: 'DashScope video: Invalid reference' })
	status = 'CANCELED'
	await assert.rejects(provider.checkStatus(taskId), { kind: 'terminal' })
	assert.equal(writes.length, 0)
	status = 'SUCCEEDED'
	const completed = await provider.checkStatus(taskId)
	assert.equal(completed.done, true)
	assert.match(completed.filePath, /^_bragi\/assets\/dashscope_video_\d+\.mp4$/)
	assert.deepEqual(directories, ['_bragi/assets'])
	assert.deepEqual(writes, [{ path: completed.filePath, bytes }])
	assert.deepEqual(statusRequests.at(-1), { url: videoUrl, throw: false })

	console.log('DashScope Wan 3.0 checks passed.')
} finally {
	delete process.__bragiWan3RequestHandler
	await rm(tempDir, { recursive: true, force: true })
}
