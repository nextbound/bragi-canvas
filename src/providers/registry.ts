import { errorMessage } from '../task-errors'
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- Obsidian Canvas internals and provider payloads are runtime-shaped data that this plugin narrows at use sites. */
import type { App } from 'obsidian'
import type { BragiSettings } from '../settings'
import type { ImageProvider, VideoProvider, AudioProvider } from './types'
import type { TextGenProvider } from './text-gen'

import { OpenAIProvider } from './openai'
import { GeminiProvider } from './gemini'
import { SeedreamProvider } from './seedream'
import { SeedAudioProvider } from './seed-audio'
import { SeedanceProvider } from './seedance'
import { KlingProvider } from './kling'
import { PikaVideoProvider, testPikaConnection } from './pika'
import { TokenHubVideoProvider, testTokenHubConnection } from './tokenhub'
import { HiggsfieldVideoProvider, testHiggsfieldConnection } from './higgsfield'
import { SAND_AI_API, SandAiVideoProvider } from './sandai'
import { MACHGEN_API, MachGenVideoProvider } from './machgen'
import { VeoProvider } from './veo'
import { FalImageProvider, FalVideoProvider } from './fal'
import { FalAudioProvider } from './fal-audio'
import { BflImageProvider, testBflConnection } from './bfl'
import { RunPodFluxImageProvider, testRunPodConnection } from './runpod'
import { ElevenLabsProvider } from './elevenlabs'
import { MiniMaxProvider } from './minimax'
import { MurekaProvider, testMurekaConnection } from './mureka'
import { SoniloProvider, testSoniloConnection } from './sonilo'
import { BreezeBlueProvider, testBreezeBlueConnection } from './breezeblue'
import { LegnextProvider } from './legnext'
import { APIMartProvider } from './apimart'
import { SuchuangVideoProvider, testSuchuangConnection } from './suchuang'
import { LumaProvider } from './luma'
import { MuleRouterImageProvider, MuleRouterVideoProvider, testMuleRouterConnection } from './mulerouter'
import { XAIImageProvider, XAIVideoProvider, XAIAudioProvider } from './xai'
import { TokenRouterImageProvider, TokenRouterTextProvider, TokenRouterVideoProvider } from './tokenrouter'
import { Token360VideoProvider } from './token360'
import { DashScopeAudioProvider, DashScopeVideoProvider, dashScopeUrl } from './dashscope'
import { SvNewApiImageProvider, SvNewApiVideoProvider, SvNewApiAudioProvider, SVROUTER_BASE_URL } from './svnewapi'
import { BEATAPI_BASE_URL, BeatApiProvider } from './beatapi'
import { BYTEPLUS_SEEDANCE_ENDPOINT, normalizeSeedanceEndpoint } from './seedance-endpoints'

const LUMA_ENDPOINT = 'https://luma.bragi.now'
import { OpenAITextProvider, APIMartTextProvider, GeminiTextProvider, AnthropicTextProvider, BedrockClaudeTextProvider, XAITextProvider } from './text-gen'
import { DashScopeTextProvider } from './dashscope-text'
import { requestUrl } from 'obsidian'

export type ProviderKey = keyof BragiSettings['providers']

export interface ProviderField {
	key: ProviderKey
	label: string
	placeholder: string
	type?: 'password' | 'text' | 'select'
	optionalGroup?: string
	options?: Array<{ label: string; value: string }>
}

export interface ProviderCtx {
	settings: BragiSettings
	app: App
	outputDir: string
}

export interface TestResult {
	ok: boolean
	/** One-line human message shown in Notice. */
	message: string
}

export interface ProviderSpec {
	id: string
	name: string
	docUrl?: string
	fields: ProviderField[]
	/**
	 * How this provider normally receives reference media, by modality. Per-model
	 * exceptions go on `ModelConfig.supportedProviders[id].refDelivery`. Resolved
	 * via `getRefDelivery(model, providerId, modality)`.
	 */
	defaultRefDelivery?: import('../models/types').RefDeliverySpec
	isConfigured: (s: BragiSettings) => boolean
	makeImage?: (ctx: ProviderCtx) => ImageProvider
	makeVideo?: (ctx: ProviderCtx) => VideoProvider
	makeText?: (ctx: ProviderCtx) => TextGenProvider
	makeAudio?: (ctx: ProviderCtx) => AudioProvider
	/**
	 * Try a cheap, no-quota-consuming call to verify key + network.
	 * Takes the provider's draft field values so Test works before Save.
	 */
	testConnection?: (draft: Partial<Record<ProviderKey, string>>) => Promise<TestResult>
}

// ── Generic test helpers (work for most OpenAI-compatible gateways) ──

async function testListModels(url: string, token: string): Promise<TestResult> {
	try {
		const resp = await requestUrl({
			url, method: 'GET',
			headers: { 'Authorization': `Bearer ${token}` },
			throw: false,
		})
		if (resp.status === 200) return { ok: true, message: 'Connected.' }
		if (resp.status === 401 || resp.status === 403) return { ok: false, message: 'Invalid API key.' }
		return { ok: false, message: `Unexpected status ${resp.status}.` }
	} catch (err: unknown) {
		return { ok: false, message: `Network error: ${errorMessage(err)}` }
	}
}

async function testSeedanceEndpoint(url: string, token: string): Promise<TestResult> {
	try {
		const resp = await requestUrl({
			url,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${token}`,
			},
			// Deliberately invalid body: a client error proves the endpoint and auth
			// are reachable without creating a billable generation task.
			body: '{}',
			throw: false,
		})
		if (resp.status === 401 || resp.status === 403) return { ok: false, message: 'Invalid API key.' }
		if (resp.status >= 200 && resp.status < 500 && resp.status !== 404) return { ok: true, message: 'Connected.' }
		return { ok: false, message: `Unexpected status ${resp.status}.` }
	} catch (err: unknown) {
		return { ok: false, message: `Network error: ${errorMessage(err)}` }
	}
}

async function testGenericGet(url: string, headers: Record<string, string>): Promise<TestResult> {
	try {
		const resp = await requestUrl({ url, method: 'GET', headers, throw: false })
		if (resp.status === 200) return { ok: true, message: 'Connected.' }
		if (resp.status === 401 || resp.status === 403) return { ok: false, message: 'Invalid API key.' }
		return { ok: false, message: `Unexpected status ${resp.status}.` }
	} catch (err: unknown) {
		return { ok: false, message: `Network error: ${errorMessage(err)}` }
	}
}

function responseMessage(resp: { json?: unknown; text?: string }): string {
	const body = resp.json || (() => { try { return JSON.parse(resp.text || '') } catch { return null } })()
	const msg = body?.error?.message || body?.message || body?.output?.message || body?.code || resp.text || ''
	return typeof msg === 'string' ? msg : JSON.stringify(msg).substring(0, 240)
}

function isCredentialFailure(resp: { status: number; json?: unknown; text?: string }): boolean {
	if (resp.status === 401) return true
	if (resp.status !== 403) return false
	const msg = responseMessage(resp).toLowerCase()
	return /invalid|incorrect|unauthorized|api-?key/.test(msg) && /key|token|credential|api/.test(msg)
}

export const PROVIDERS: ProviderSpec[] = [
	{
		id: 'openai',
		name: 'OpenAI',
		docUrl: 'https://platform.openai.com/api-keys',
		fields: [{ key: 'openai', label: 'API key', placeholder: 'sk-proj-...', type: 'password' }],
		// GPT Image edits upload raw bytes as multipart; reference images stay inline.
		defaultRefDelivery: { image: 'inline' },
		isConfigured: (s) => !!s.providers.openai,
		makeImage: ({ settings, app, outputDir }) =>
			new OpenAIProvider(settings.providers.openai, app, outputDir),
		makeText: ({ settings }) =>
			new OpenAITextProvider(settings.providers.openai),
		testConnection: (d) => testListModels('https://api.openai.com/v1/models', d.openai || ''),
	},
	{
		id: 'anthropic',
		name: 'Anthropic',
		docUrl: 'https://console.anthropic.com/settings/keys',
		fields: [{ key: 'anthropic', label: 'API key', placeholder: 'sk-ant-...', type: 'password' }],
		isConfigured: (s) => !!s.providers.anthropic,
		makeText: ({ settings }) =>
			new AnthropicTextProvider(settings.providers.anthropic),
		testConnection: async (d) => {
			const key = d.anthropic || ''
			if (!key) return { ok: false, message: 'API key is empty.' }
			try {
				// POST with invalid body → if auth fails returns 401/403; if 400 → auth passed
				const resp = await requestUrl({
					url: 'https://api.anthropic.com/v1/messages',
					method: 'POST',
					headers: {
						'x-api-key': key,
						'anthropic-version': '2023-06-01',
						'content-type': 'application/json',
					},
					body: '{}',
					throw: false,
				})
				if (resp.status === 401 || resp.status === 403) return { ok: false, message: 'Invalid API key.' }
				// 400 (missing fields) means auth passed — key is valid
				if (resp.status === 400 || resp.status === 200) return { ok: true, message: 'Connected.' }
				return { ok: false, message: `Unexpected status ${resp.status}.` }
			} catch (err: unknown) {
				return { ok: false, message: `Network error: ${errorMessage(err)}` }
			}
		},
	},
	{
		id: 'bedrock',
		name: 'AWS Bedrock',
		docUrl: 'https://console.aws.amazon.com/bedrock/',
		fields: [
			{ key: 'bedrockAccessKeyId', label: 'Access key ID', placeholder: 'Access Key ID', type: 'password' },
			{ key: 'bedrockSecretAccessKey', label: 'Secret access key', placeholder: 'Secret Access Key', type: 'password' },
			{ key: 'bedrockRegion', label: 'Region', placeholder: 'us-east-1', type: 'select', options: [
				{ label: 'us-east-1', value: 'us-east-1' },
				{ label: 'us-west-2', value: 'us-west-2' },
			]},
		],
		isConfigured: (s) => !!(s.providers.bedrockAccessKeyId && s.providers.bedrockSecretAccessKey && s.providers.bedrockRegion),
		makeText: ({ settings }) =>
			new BedrockClaudeTextProvider(settings.providers.bedrockAccessKeyId, settings.providers.bedrockSecretAccessKey, settings.providers.bedrockRegion),
		// Bedrock test would need full AWS SigV4 signing; skip for now (ship key-validation later)
	},
	{
		id: 'gemini',
		name: 'Google Gemini',
		docUrl: 'https://aistudio.google.com/apikey',
		fields: [{ key: 'gemini', label: 'API key', placeholder: 'AIza...', type: 'password' }],
		// Gemini image (nano-banana inlineData) and Veo (bytesBase64) require inline bytes.
		defaultRefDelivery: { image: 'inline' },
		isConfigured: (s) => !!s.providers.gemini,
		makeImage: ({ settings, app, outputDir }) =>
			new GeminiProvider(settings.providers.gemini, app, outputDir),
		makeVideo: ({ settings, app, outputDir }) =>
			new VeoProvider(settings.providers.gemini, app, outputDir),
		makeText: ({ settings }) =>
			new GeminiTextProvider(settings.providers.gemini),
		testConnection: async (d) => {
			const key = d.gemini || ''
			if (!key) return { ok: false, message: 'API key is empty.' }
			try {
				const resp = await requestUrl({
					url: `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
					method: 'GET',
					throw: false,
				})
				if (resp.status === 200) return { ok: true, message: 'Connected.' }
				// Gemini surfaces invalid / expired keys as 400 with reason = API_KEY_INVALID
				const err = resp.json?.error
				if (resp.status === 400 && err?.status === 'INVALID_ARGUMENT') {
					return { ok: false, message: errorMessage(err) }
				}
				if (resp.status === 401 || resp.status === 403) return { ok: false, message: 'Invalid API key.' }
				return { ok: false, message: `Unexpected status ${resp.status}.` }
			} catch (err: unknown) {
				return { ok: false, message: `Network error: ${errorMessage(err)}` }
			}
		},
	},
	{
		id: 'bytedance',
		name: 'Volcengine',
		docUrl: 'https://console.volcengine.com/ark',
		fields: [{ key: 'bytedance', label: 'ARK API key', placeholder: '...', type: 'password' }],
		// Seedream/Seedance on Volcengine accept public URLs.
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.bytedance,
		makeImage: ({ settings, app, outputDir }) =>
			new SeedreamProvider(settings.providers.bytedance, app, outputDir),
		makeVideo: ({ settings, app, outputDir }) =>
			new SeedanceProvider(settings.providers.bytedance, app, outputDir),
		testConnection: (d) => testListModels('https://ark.cn-beijing.volces.com/api/v3/models', d.bytedance || ''),
	},
	{
		id: 'byteplus',
		name: 'BytePlus',
		docUrl: 'https://console.byteplus.com/ark',
		fields: [
			{ key: 'byteplus', label: 'ARK API key', placeholder: '...', type: 'password' },
			{ key: 'byteplusAccessKey', label: 'Access key', placeholder: 'AK...', type: 'password', optionalGroup: 'Real-person references' },
			{ key: 'byteplusSecretKey', label: 'Secret key', placeholder: 'SK...', type: 'password', optionalGroup: 'Real-person references' },
			{ key: 'byteplusAssetGroupId', label: 'Asset group ID', placeholder: 'group-2026...-xxxxx', type: 'text', optionalGroup: 'Real-person references' },
			{ key: 'byteplusSeedanceEndpoint', label: 'Seedance endpoint', placeholder: BYTEPLUS_SEEDANCE_ENDPOINT, type: 'text', optionalGroup: 'Advanced' },
		],
		// Default to relay; Seedance overrides to native_asset when AK/SK are set (see seedance models).
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.byteplus,
		makeImage: ({ settings, app, outputDir }) =>
			new SeedreamProvider(settings.providers.byteplus, app, outputDir, 'https://ark.ap-southeast.bytepluses.com/api/v3/images/generations'),
		makeVideo: ({ settings, app, outputDir }) =>
			new SeedanceProvider(settings.providers.byteplus, app, outputDir, settings.providers.byteplusSeedanceEndpoint),
		makeAudio: ({ settings, app, outputDir }) => new SeedAudioProvider(settings.providers.byteplus, app, outputDir),
		testConnection: (d) => testSeedanceEndpoint(
			normalizeSeedanceEndpoint(d.byteplusSeedanceEndpoint, BYTEPLUS_SEEDANCE_ENDPOINT),
			d.byteplus || '',
		),
	},
	{
		id: 'kling',
		name: 'Kling',
		docUrl: 'https://klingai.com/document-api/api/video/3-0-omni/video-omni',
		fields: [
			{ key: 'klingAk', label: 'Access key', placeholder: 'AK', type: 'password' },
			{ key: 'klingSk', label: 'Secret key', placeholder: 'SK', type: 'password' },
		],
		isConfigured: (s) => !!(s.providers.klingAk && s.providers.klingSk),
		// Kling image2video accepts a public image URL (verified live) — relay avoids
		// bloating the JSON body with base64. stripDataUriPrefix passes a URL through unchanged.
		// Motion Control's reference video also goes through relay so Kling can fetch it by URL.
		defaultRefDelivery: { image: 'relay', video: 'relay' },
		makeVideo: ({ settings, app, outputDir }) =>
			new KlingProvider(settings.providers.klingAk, settings.providers.klingSk, app, outputDir),
		// Kling uses JWT with HMAC-SHA256; auth is complex. Skip network test for now — Save will fail fast at first use.
	},
	{
		id: 'pika',
		name: 'Pika',
		docUrl: 'https://dev.pika.art/models',
		fields: [{ key: 'pika', label: 'API key', placeholder: 'pk_...', type: 'password' }],
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.pika,
		makeVideo: ({ settings, app, outputDir }) =>
			new PikaVideoProvider(settings.providers.pika, app, outputDir),
		testConnection: (d) => testPikaConnection(d.pika || ''),
	},
	{
		id: 'tokenhub',
		name: 'TokenHub',
		fields: [{ key: 'tokenhub', label: 'API key', placeholder: 'Enter API key', type: 'password' }],
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.tokenhub?.trim(),
		makeVideo: ({ settings, app, outputDir }) =>
			new TokenHubVideoProvider(settings.providers.tokenhub?.trim() || '', app, outputDir),
		testConnection: (d) => testTokenHubConnection(d.tokenhub?.trim() || ''),
	},
	{
		id: 'sandai',
		name: 'Sand AI',
		docUrl: 'https://platform.sand.ai/docs/api-keys/',
		fields: [{ key: 'sandai', label: 'API key', placeholder: 'Enter API key', type: 'password' }],
		defaultRefDelivery: { image: 'relay' },
		isConfigured: (s) => !!s.providers.sandai?.trim(),
		makeVideo: ({ settings, app, outputDir }) =>
			new SandAiVideoProvider(settings.providers.sandai, app, outputDir),
		testConnection: (d) => testGenericGet(`${SAND_AI_API}/v1/balance`, { Authorization: `Bearer ${d.sandai?.trim() ?? ''}` }),
	},
	{
		id: 'machgen',
		name: 'MachGen',
		docUrl: 'https://www.machgen.ai/docs/rest_api',
		fields: [{ key: 'machgen', label: 'API key', placeholder: 'MGA_...', type: 'password' }],
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.machgen?.trim(),
		makeVideo: ({ settings, app, outputDir }) => new MachGenVideoProvider(settings.providers.machgen, app, outputDir),
		testConnection: (d) => testGenericGet(MACHGEN_API + '/api/v0/models?kind=video', { Authorization: 'Bearer ' + (d.machgen?.trim() ?? '') }),
	},
	{
		id: 'higgsfield',
		name: 'Higgsfield',
		docUrl: 'https://console.higgsfield.ai',
		fields: [{ key: 'higgsfield', label: 'API key', placeholder: 'key-id:secret', type: 'password' }],
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.higgsfield?.trim(),
		makeVideo: ({ settings, app, outputDir }) =>
			new HiggsfieldVideoProvider(settings.providers.higgsfield, app, outputDir),
		testConnection: (d) => testHiggsfieldConnection(d.higgsfield || ''),
	},
	{
		id: 'fal',
		name: 'fal.ai',
		docUrl: 'https://fal.ai/dashboard/keys',
		fields: [{ key: 'fal', label: 'API key', placeholder: 'key-id:secret', type: 'password' }],
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.fal,
		makeImage: ({ settings, app, outputDir }) =>
			new FalImageProvider(settings.providers.fal, app, outputDir),
		makeVideo: ({ settings, app, outputDir }) =>
			new FalVideoProvider(settings.providers.fal, app, outputDir),
		makeAudio: ({ settings, app, outputDir }) =>
			new FalAudioProvider(settings.providers.fal, app, outputDir),
		testConnection: async (d) => {
			const key = d.fal || ''
			if (!key) return { ok: false, message: 'API key is empty.' }
			// fal uses `Authorization: Key <key>`. Hit the queue status endpoint of a well-known model.
			try {
				const resp = await requestUrl({
					url: 'https://queue.fal.run/fal-ai/fast-sdxl/requests/ping-test/status',
					method: 'GET',
					headers: { 'Authorization': `Key ${key}` },
					throw: false,
				})
				// 401/403 = bad key. 404 (request id not found) or any other status = auth passed.
				if (resp.status === 401 || resp.status === 403) return { ok: false, message: 'Invalid API key.' }
				return { ok: true, message: 'Connected.' }
			} catch (err: unknown) {
				return { ok: false, message: `Network error: ${errorMessage(err)}` }
			}
		},
	},
	{
		id: 'elevenlabs',
		name: 'ElevenLabs',
		docUrl: 'https://elevenlabs.io/app/settings/api-keys',
		fields: [{ key: 'elevenlabs', label: 'API key', placeholder: 'sk_...', type: 'password' }],
		isConfigured: (s) => !!s.providers.elevenlabs,
		makeAudio: ({ settings, app, outputDir }) =>
			new ElevenLabsProvider(settings.providers.elevenlabs, app, outputDir),
		testConnection: async (d) => {
			const key = d.elevenlabs || ''
			if (!key) return { ok: false, message: 'API key is empty.' }
			// ElevenLabs keys are fine-grained; a key scoped only for TTS returns 401 on
			// /v1/user + /v1/voices. Distinguish "bad key" from "valid key without this scope"
			// by inspecting the error code in the response body.
			try {
				const resp = await requestUrl({
					url: 'https://api.elevenlabs.io/v1/user',
					method: 'GET',
					headers: { 'xi-api-key': key },
					throw: false,
				})
				if (resp.status === 200) return { ok: true, message: 'Connected.' }
				const body = resp.json?.detail
				const reason = body?.status || body?.code || ''
				// missing_permissions / paid_plan_required / etc. → key is valid, just scoped
				if (typeof reason === 'string' && reason.startsWith('missing_permissions')) {
					return { ok: true, message: 'Connected (key is scope-limited, but valid).' }
				}
				if (resp.status === 401) return { ok: false, message: 'Invalid API key.' }
				return { ok: false, message: `Unexpected status ${resp.status}.` }
			} catch (err: unknown) {
				return { ok: false, message: `Network error: ${errorMessage(err)}` }
			}
		},
	},
	{
		id: 'bfl',
		name: 'BFL',
		docUrl: 'https://docs.bfl.ai/',
		fields: [{ key: 'bfl', label: 'API key', placeholder: 'bfl_...', type: 'password' }],
		defaultRefDelivery: { image: 'inline' },
		isConfigured: (s) => !!s.providers.bfl,
		makeImage: ({ settings, app, outputDir }) =>
			new BflImageProvider(settings.providers.bfl, app, outputDir),
		testConnection: (d) => testBflConnection(d.bfl || ''),
	},
	{
		id: 'runpod',
		name: 'RunPod',
		docUrl: 'https://www.runpod.io/serverless',
		fields: [{ key: 'runpod', label: 'API key', placeholder: 'rpa_...', type: 'password' }],
		defaultRefDelivery: { image: 'inline' },
		isConfigured: (s) => !!s.providers.runpod,
		makeImage: ({ settings, app, outputDir }) =>
			new RunPodFluxImageProvider(settings.providers.runpod, app, outputDir),
		testConnection: (d) => testRunPodConnection(d.runpod || ''),
	},
	{
		id: 'minimax',
		name: 'MiniMax',
		docUrl: 'https://platform.minimaxi.com/',
		fields: [{ key: 'minimax', label: 'Bearer token', placeholder: 'eyJ...', type: 'password' }],
		isConfigured: (s) => !!s.providers.minimax,
		makeAudio: ({ settings, app, outputDir }) =>
			new MiniMaxProvider(settings.providers.minimax, app, outputDir),
		testConnection: async (d) => {
			const key = d.minimax || ''
			if (!key) return { ok: false, message: 'Token is empty.' }
			// MiniMax token is a JWT; decode for GroupId. The most reliable test is a cheap TTS call with dry-run false
			// but that costs quota. Use a GET on the API root — returns 401 on bad token, 404 or 200 on good.
			try {
				const resp = await requestUrl({
					url: 'https://api.minimax.io/v1/files/list',
					method: 'GET',
					headers: { 'Authorization': `Bearer ${key}` },
					throw: false,
				})
				if (resp.status === 401 || resp.status === 403) return { ok: false, message: 'Invalid token.' }
				// 200 / 400 / 404 all mean auth passed
				if (resp.status < 500) return { ok: true, message: 'Connected.' }
				return { ok: false, message: `Unexpected status ${resp.status}.` }
			} catch (err: unknown) {
				return { ok: false, message: `Network error: ${errorMessage(err)}` }
			}
		},
	},
	{
		id: 'mureka',
		name: 'Mureka',
		docUrl: 'https://platform.mureka.ai/docs/en/quickstart.html',
		fields: [{ key: 'mureka', label: 'API key', placeholder: 'Mureka API key', type: 'password' }],
		isConfigured: (s) => !!s.providers.mureka,
		makeAudio: ({ settings, app, outputDir }) =>
			new MurekaProvider(settings.providers.mureka, app, outputDir),
		testConnection: (d) => testMurekaConnection(d.mureka || ''),
	},
	{
		id: 'sonilo',
		name: 'Sonilo',
		docUrl: 'https://platform.sonilo.com/docs',
		fields: [{ key: 'sonilo', label: 'API key', placeholder: 'Sonilo API key', type: 'password' }],
		defaultRefDelivery: { video: 'relay' },
		isConfigured: (s) => !!s.providers.sonilo,
		makeAudio: ({ settings, app, outputDir }) => new SoniloProvider(settings.providers.sonilo, app, outputDir),
		testConnection: (d) => testSoniloConnection(d.sonilo || ''),
	},
	{
		id: 'breezeblue',
		name: 'BreezeBlue',
		docUrl: 'https://docs.breezeblue.ai/guides/voice-design',
		fields: [{ key: 'breezeblue', label: 'API key', placeholder: 'BreezeBlue API key', type: 'password' }],
		isConfigured: (s) => !!s.providers.breezeblue,
		makeAudio: ({ settings, app, outputDir }) => new BreezeBlueProvider(settings.providers.breezeblue, app, outputDir),
		testConnection: (d) => testBreezeBlueConnection(d.breezeblue || ''),
	},
	{
		id: 'dashscope',
		name: 'DashScope',
		docUrl: 'https://dashscope.console.aliyun.com/',
		fields: [
			{ key: 'dashscope', label: 'API key', placeholder: 'sk-...', type: 'password' },
			{ key: 'dashscopeBaseUrl', label: 'Base URL', placeholder: 'https://dashscope.aliyuncs.com/api/v1', type: 'text', optionalGroup: 'Advanced' },
		],
		isConfigured: (s) => !!s.providers.dashscope,
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		makeVideo: ({ settings, app, outputDir }) =>
			new DashScopeVideoProvider(settings.providers.dashscope, app, outputDir, settings.providers.dashscopeBaseUrl),
		makeAudio: ({ settings, app, outputDir }) =>
			new DashScopeAudioProvider(settings.providers.dashscope, app, outputDir, settings.providers.dashscopeBaseUrl),
		makeText: ({ settings }) =>
			new DashScopeTextProvider(settings.providers.dashscope, settings.providers.dashscopeBaseUrl),
		testConnection: async (d) => {
			const key = d.dashscope || ''
			if (!key) return { ok: false, message: 'API key is empty.' }
			try {
				const resp = await requestUrl({
					url: dashScopeUrl(d.dashscopeBaseUrl, '/services/aigc/text-generation/generation'),
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						'Authorization': `Bearer ${key}`,
					},
					// Deliberately invalid body: 400 means auth passed, without spending tokens.
					body: '{}',
					throw: false,
				})
				if (isCredentialFailure(resp)) return { ok: false, message: responseMessage(resp) || 'Invalid API key.' }
				if (resp.status < 500) return { ok: true, message: 'Connected.' }
				return { ok: false, message: `Unexpected status ${resp.status}.` }
			} catch (err: unknown) {
				return { ok: false, message: `Network error: ${errorMessage(err)}` }
			}
		},
	},
	{
		id: 'legnext',
		name: 'Legnext',
		docUrl: 'https://legnext.ai',
		fields: [{ key: 'legnext', label: 'API key', placeholder: 'key...', type: 'password' }],
		isConfigured: (s) => !!s.providers.legnext,
		makeImage: ({ settings, app, outputDir }) =>
			new LegnextProvider(settings.providers.legnext, app, outputDir),
		testConnection: async (d) => {
			const key = d.legnext || ''
			if (!key) return { ok: false, message: 'API key is empty.' }
			return testGenericGet('https://api.legnext.ai/api/account/balance', { 'x-api-key': key })
		},
	},
	{
		id: 'tokenrouter',
		name: 'TokenRouter',
		docUrl: 'https://www.tokenrouter.com',
		fields: [
			{ key: 'tokenrouter', label: 'API key', placeholder: 'sk-...', type: 'password' },
			{ key: 'tokenrouterModelArkAssetGroupId', label: 'Asset group ID', placeholder: 'asset_group_id', type: 'text', optionalGroup: 'Advanced' },
		],
		// Relay by default; Seedance overrides to native_asset when ModelArk creds are set.
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.tokenrouter,
		makeImage: ({ settings, app, outputDir }) =>
			new TokenRouterImageProvider(settings.providers.tokenrouter, app, outputDir, 'https://api.tokenrouter.com/v1'),
		makeVideo: ({ settings, app, outputDir }) =>
			new TokenRouterVideoProvider(settings.providers.tokenrouter, app, outputDir, 'https://api.tokenrouter.com/v1'),
		makeText: ({ settings }) =>
			new TokenRouterTextProvider(settings.providers.tokenrouter, 'https://api.tokenrouter.com/v1'),
		testConnection: (d) => testListModels('https://api.tokenrouter.com/v1/models', d.tokenrouter || ''),
	},
	{
		id: 'token360',
		name: 'Token360',
		docUrl: 'https://www.token360.ai/en-US/docs/api-reference/video-generation/submit-video-generation-request',
		fields: [
			{ key: 'token360', label: 'API key', placeholder: 'sk-token360-...', type: 'password' },
			{ key: 'token360AssetGroupId', label: 'Asset group ID', placeholder: 'legacy_rf_9032', type: 'text', optionalGroup: 'Advanced' },
		],
		// Relay by default; Seedance overrides to native_asset when an asset group is set.
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.token360,
		makeVideo: ({ settings, app, outputDir }) =>
			new Token360VideoProvider(settings.providers.token360, app, outputDir),
		testConnection: async (d) => {
			const key = d.token360 || ''
			if (!key) return { ok: false, message: 'API key is empty.' }
			return testGenericGet('https://api.token360.ai/v1/videos?limit=1', { 'Authorization': `Bearer ${key}` })
		},
	},
	{
		id: 'mulerouter',
		name: 'MuleRouter',
		docUrl: 'https://www.mulerouter.ai/docs/api-reference/endpoint/carrothub/z-image-spicy/generation',
		fields: [{ key: 'mulerouter', label: 'API key', placeholder: 'sk-mr-...', type: 'password' }],
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.mulerouter,
		makeImage: ({ settings, app, outputDir }) =>
			new MuleRouterImageProvider(settings.providers.mulerouter, app, outputDir),
		makeVideo: ({ settings, app, outputDir }) =>
			new MuleRouterVideoProvider(settings.providers.mulerouter, app, outputDir),
		testConnection: (d) => testMuleRouterConnection(d.mulerouter || ''),
	},
	{
		id: 'apimart',
		name: 'APIMart',
		docUrl: 'https://apimart.ai/register?aff=simon',
		fields: [{ key: 'apimart', label: 'API key', placeholder: 'sk-...', type: 'password' }],
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.apimart,
		makeImage: ({ settings, app, outputDir }) =>
			new APIMartProvider(settings.providers.apimart, app, outputDir),
		makeVideo: ({ settings, app, outputDir }) =>
			new APIMartProvider(settings.providers.apimart, app, outputDir),
		makeText: ({ settings }) =>
			new APIMartTextProvider(settings.providers.apimart, 'https://api.apimart.ai/v1'),
		testConnection: (d) => testListModels('https://api.apimart.ai/v1/models', d.apimart || ''),
	},
	{
		id: 'suchuang',
		name: 'SuChuang',
		docUrl: 'https://api.wuyinkeji.com/doc/72',
		fields: [{ key: 'suchuang', label: 'API key', placeholder: 'API key', type: 'password' }],
		defaultRefDelivery: { image: 'relay' },
		isConfigured: (s) => !!s.providers.suchuang,
		makeVideo: ({ settings, app, outputDir }) =>
			new SuchuangVideoProvider(settings.providers.suchuang, app, outputDir),
		testConnection: (d) => testSuchuangConnection(d.suchuang || ''),
	},
	{
		id: 'xai',
		name: 'xAI',
		docUrl: 'https://console.x.ai',
		fields: [{ key: 'xai', label: 'API key', placeholder: 'xai-...', type: 'password' }],
		defaultRefDelivery: { image: 'relay', video: 'relay' },
		isConfigured: (s) => !!s.providers.xai,
		makeImage: ({ settings, app, outputDir }) =>
			new XAIImageProvider(settings.providers.xai, app, outputDir),
		makeVideo: ({ settings, app, outputDir }) =>
			new XAIVideoProvider(settings.providers.xai, app, outputDir),
		makeText: ({ settings }) =>
			new XAITextProvider(settings.providers.xai),
		makeAudio: ({ settings, app, outputDir }) =>
			new XAIAudioProvider(settings.providers.xai, app, outputDir),
		testConnection: (d) => testListModels('https://api.x.ai/v1/models', d.xai || ''),
	},
	{
		id: 'luma',
		name: 'Luma',
		fields: [
			{ key: 'lumaToken', label: 'API key', placeholder: 'API Key', type: 'password' },
		],
		defaultRefDelivery: { image: 'relay' },
		isConfigured: (s) => !!s.providers.lumaToken,
		makeImage: ({ settings, app, outputDir }) =>
			new LumaProvider(LUMA_ENDPOINT, settings.providers.lumaToken, app, outputDir),
		testConnection: async (d) => {
			const endpoint = LUMA_ENDPOINT
			const token = d.lumaToken || ''
			if (!token) return { ok: false, message: 'API key is empty.' }
			try {
				// POST with empty body: 401 = bad token, 400 = token OK but missing prompt.
				const authResp = await requestUrl({
					url: `${endpoint}/v1/images/generate`,
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						'Authorization': `Bearer ${token}`,
					},
					body: '{}',
					throw: false,
				})
				if (authResp.status === 401) return { ok: false, message: 'Invalid API key.' }
				if (authResp.status !== 400 && authResp.status !== 200) {
					return { ok: false, message: `Unexpected status ${authResp.status}.` }
				}
				// Auth passed — now check upstream account health.
				const healthResp = await requestUrl({ url: `${endpoint}/health`, method: 'GET', throw: false })
				const healthy = healthResp.json?.accounts?.healthy ?? 0
				if (healthy > 0) return { ok: true, message: `Connected. ${healthy} account(s) healthy.` }
				return { ok: false, message: 'Token OK but no healthy Luma accounts upstream.' }
			} catch (err: unknown) {
				return { ok: false, message: `Network error: ${errorMessage(err)}` }
			}
		},
	},
	{
		id: 'svnewapi',
		name: 'SVRouter',
		// Self-hosted new-api / One-API gateway behind a fixed domain; the gateway root has no `/v1` suffix.
		fields: [
			{ key: 'svnewapi', label: 'API key', placeholder: 'sk-...', type: 'password' },
		],
		// The gateway forwards reference media as public relay URLs (fal/byteplus upstreams accept URLs).
		defaultRefDelivery: { image: 'relay', video: 'relay' },
		isConfigured: (s) => !!s.providers.svnewapi,
		makeImage: ({ settings, app, outputDir }) =>
			new SvNewApiImageProvider(settings.providers.svnewapi, app, outputDir, SVROUTER_BASE_URL),
		makeVideo: ({ settings, app, outputDir }) =>
			new SvNewApiVideoProvider(settings.providers.svnewapi, app, outputDir, SVROUTER_BASE_URL),
		makeAudio: ({ settings, app, outputDir }) =>
			new SvNewApiAudioProvider(settings.providers.svnewapi, app, outputDir, SVROUTER_BASE_URL),
		// Text is plain OpenAI /v1/chat/completions — reuse the shared OpenAI text client.
		makeText: ({ settings }) =>
			new OpenAITextProvider(settings.providers.svnewapi, `${SVROUTER_BASE_URL}/v1`),
		testConnection: (d) => {
			if (!d.svnewapi) return Promise.resolve({ ok: false, message: 'API key is empty.' })
			return testListModels(`${SVROUTER_BASE_URL}/v1/models`, d.svnewapi)
		},
	},
	{
		id: 'beatapi',
		name: 'BeatAPI',
		docUrl: 'https://docs.beatapi.io',
		fields: [{ key: 'beatapi', label: 'API key', placeholder: 'sk-...', type: 'password' }],
		defaultRefDelivery: { image: 'relay', video: 'relay', audio: 'relay' },
		isConfigured: (s) => !!s.providers.beatapi?.trim(),
		makeImage: ({ settings, app, outputDir }) =>
			new BeatApiProvider(settings.providers.beatapi.trim(), app, outputDir),
		makeVideo: ({ settings, app, outputDir }) =>
			new BeatApiProvider(settings.providers.beatapi.trim(), app, outputDir),
		testConnection: (d) => {
			const key = d.beatapi?.trim() || ''
			if (!key) return Promise.resolve({ ok: false, message: 'API key is empty.' })
			return testListModels(`${BEATAPI_BASE_URL}/v1/models`, key)
		},
	},
]

export function getProvider(id: string): ProviderSpec | undefined {
	return PROVIDERS.find(p => p.id === id)
}

export function getConfiguredProviderIds(settings: BragiSettings): string[] {
	return PROVIDERS.filter(p => p.isConfigured(settings)).map(p => p.id)
}

/* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- Resume strict linting after the runtime-shaped data boundary. */
