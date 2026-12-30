import type { ModelConfig, Mode } from './models/types'
import { resolveSeedreamImageSize, seedream55Options } from './providers/seedream'
import { buildApimartMidjourneyRequest } from './providers/apimart-midjourney'

/** Amount for one submission (not one result node), captured at submission time. */
export interface EstimatedCost {
	amount: number
	currency: 'USD' | 'CNY'
}
export const ESTIMATED_COST_HELP = 'This is an estimate for the entire generation request based on published provider pricing or the provider’s reported charge. Multiple results may share the same estimate. Actual charges, discounts and credits depend on your provider; check the provider’s billing page.'

export function decodeEstimatedCost(raw: unknown): EstimatedCost | undefined {
	if (!raw || typeof raw !== 'object') return
	const { amount, currency } = raw as Partial<EstimatedCost>
	if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || (currency !== 'USD' && currency !== 'CNY')) return
	return { amount, currency }
}

export function formatEstimatedCost(cost: EstimatedCost): string {
	const symbol = cost.currency === 'USD' ? 'US$' : 'CN¥'
	// Do not make a small positive estimate look free.
	return '≈ ' + symbol + (cost.amount < 0.01 ? cost.amount.toPrecision(2) : cost.amount.toFixed(2))
}

type Rates = Readonly<Record<string, number | undefined>>
function price(rates: Rates, key: string): number | undefined {
	return Object.prototype.hasOwnProperty.call(rates, key) ? rates[key] : undefined
}
export const usd = (amount: unknown) => decodeEstimatedCost({ amount, currency: 'USD' })
const cny = (amount: number | undefined) => decodeEstimatedCost({ amount, currency: 'CNY' })
const scale = (rate: number | undefined, units: number) => rate !== undefined && units > 0 ? rate * units : undefined
function number(value: unknown): number {
	return typeof value === 'number' || typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
}
function str(value: unknown): string {
	return typeof value === 'string' ? value : ''
}
function isOn(v: unknown): boolean { return v === true || v === 'true' || v === 'on' }

// Public, standard-account rates verified 2026-12-30. See docs/estimated-cost.md.
const APIMART_VIDEO: Record<string, Rates> = {
	'seedance-2.0': { '480P': 0.066, '720P': 0.142, '1080P': 0.3544, '4K': 0.722 },
	'seedance-2.0-fast': { '480P': 0.03984, '720P': 0.0856 },
	'seedance-2.0-mini': { '480P': 0.0181512, '720P': 0.0390344 },
	'seedance-2.5': { '480P': 0.09608, '720P': 0.216, '1080P': 0.5346, '4K': 0.86088 },
	'seedance-2-5-flash': { '480P': 0.06312, '720P': 0.14192 },
	'kling-v4': { '720P': 0.14, '1080P': 0.21 },
	'kling-v4.5-preview': { '480P': 0.0529416, '1080P': 0.1985296 },
	'MiniMax-H3': { '768P': 0.05712, '2K': 0.09144 },
	'muse-video-ext': { '720P': 0.012 },
	'pixverse-v7': { '480P': 0.0288, '720P': 0.0568, '1080P': 0.1136, '2K': 0.2136 },
	'viduq4-preview': { '540P': 0.0448, '720P': 0.0912, '1080P': 0.1024, '2K': 0.1624, '4K': 0.3328 },
}

const APIMART_VIDEO_INPUT: Record<string, Rates> = {
	'seedance-2.0': { '480P': 0.04, '720P': 0.08584, '1080P': 0.21568, '4K': 0.44432 },
	'seedance-2.0-fast': { '480P': 0.02368, '720P': 0.05128 },
	'seedance-2.0-mini': { '480P': 0.011048, '720P': 0.02376 },
	'seedance-2.5': { '480P': 0.0576, '720P': 0.1296, '1080P': 0.3192, '4K': 0.52768 },
	'seedance-2-5-flash': { '480P': 0.0384, '720P': 0.0864 },
}

// The published five-second 16:9 billing examples use 24 fps. Use their exact
// per-video rounded prices scaled by requested duration, not request wall time.
// Other ratios/adaptive require actual dimensions; input video requires minimum-token tables.
const BYTEPLUS_EXAMPLES: Record<string, Rates> = {
	'dreamina-seedance-2-6-261215': { '720P': 1.264, '1080P': 3.110, '4K': 5.054 },
	'dreamina-seedance-2-6-flash-261215': { '480P': 0.250, '720P': 0.508, '1080P': 1.021 },
	'dreamina-seedance-2-5-260628': { '480P': 0.514, '720P': 1.156, '1080P': 2.843, '4K': 4.568 },
	'dreamina-seedance-2-0-260128': { '480P': 0.35, '720P': 0.76, '1080P': 1.87 },
	'dreamina-seedance-2-0-fast-260128': { '480P': 0.28, '720P': 0.60 },
}

export interface CostInput {
	model: ModelConfig
	provider: string
	apiModelId: string
	mode: Mode | null
	params: Readonly<Record<string, unknown>>
	imageCount: number
	videoCount: number
	audioCount: number
	/** Only present when all submitted video durations are known. */
	inputVideoSeconds?: number
	dashscopeBaseUrl?: string
}

function apimartEstimate(input: CostInput): EstimatedCost | undefined {
	const { apiModelId: id, params: p, model, videoCount, inputVideoSeconds } = input
	const resolution = str(p.resolution).toUpperCase()
	const seconds = number(p.duration ?? p.durationSeconds)
	if (model.type === 'image') {
		const size = str(p.imageSize).toUpperCase()
		if (id === 'gemini-3-pro-image-preview') return usd(price({ '1K': 0.02, '2K': 0.02, '4K': 0.03 }, size))
		if (id === 'gemini-3.1-flash-image-preview') return usd(price({ '0.5K': 0.015, '1K': 0.012, '2K': 0.014, '4K': 0.018 }, size))
		if (id === 'kling-v4-long-image') {
			return usd(price({ '1K-SHORT': 0.2142856, '1K-MEDIUM': 0.4285712, '1K-LONG': 0.7142856, '2K-SHORT': 0.2571432, '2K-MEDIUM': 0.5, '2K-LONG': 0.7857144 }, resolution + '-' + str(p.length).toUpperCase()))
		}
		if (id === 'midjourney') {
			// Reuse the adapter’s exact version/speed normalization. V9 has explicit HD/thinking tiers.
			const body = buildApimartMidjourneyRequest('Cost estimate', { ...p }, [])
			const speed = str(body.speed)
			if (body.version === '9') return usd(body.hd ? (body.thinking ? 0.175 : 0.1) : (body.thinking ? 0.125 : 0.05))
			// The legacy pricebook does not separate HD, so skip that variant.
			if (body.hd) return
			return usd(price({ relax: 0.04504, fast: 0.05504, turbo: 0.1 }, speed))
		}
		return
	}
	if (model.type !== 'video' || videoCount > 0 && !Number.isFinite(inputVideoSeconds)) return
	if (id === 'Omni-Flash-Ext') {
		if (videoCount) return
		const base = price({ '720P': 0.25, '1080P': 0.25, '4K': 0.75 }, resolution)
		return usd(base !== undefined && [4, 6, 8, 10].includes(seconds) ? base + (seconds - 4) * 0.025 : undefined)
	}
	if (id === 'kling-v3-omni' && !videoCount && Number.isInteger(seconds) && seconds > 0) {
		const quality = str(p.mode)
		const audio = isOn(p.sound)
		return usd(scale(price({ std: 0.0672, 'std-sound': 0.0896, pro: 0.0896, 'pro-sound': 0.112, '4k': 0.42856, '4k-sound': 0.42856 }, quality + (audio ? '-sound' : '')), seconds))
	}
	if (!Number.isInteger(seconds) || seconds <= 0 || input.mode === 'video-edit' || input.mode === 'motion-control') return
	const rate = APIMART_VIDEO[id] && price(APIMART_VIDEO[id], resolution)
	if (!videoCount) return usd(scale(rate, seconds))
	// The Seedance input tier applies to both output and all reference seconds.
	const referenceRate = APIMART_VIDEO_INPUT[id] && price(APIMART_VIDEO_INPUT[id], resolution)
	if (referenceRate !== undefined && inputVideoSeconds! > 0) return usd(scale(referenceRate, seconds + inputVideoSeconds!))
	// Do not guess how other providers bill reference video.
	return
}

function seedreamEstimate(input: CostInput): EstimatedCost | undefined {
	const { apiModelId: id, params: p, provider, imageCount } = input
	const resolution = str(p.resolution)
	const ratio = str(p.aspectRatio)
	if (!resolution || !ratio) return
	const size = id === 'dola-seedream-5-5-261028' ? seedream55Options({ ...p }, imageCount).size : resolveSeedreamImageSize(resolution, ratio)
	const [w, h] = size.split('x').map(Number)
	const pixels = w * h
	if (!Number.isFinite(pixels) || pixels <= 0) return
	if (provider === 'byteplus') {
		if (id === 'dola-seedream-5-5-261028') return usd(imageCount * 0.008 + (pixels <= 2601123.84 ? 0.02 : pixels <= 4624220.16 ? 0.035 : 0.079))
		if (id === 'dola-seedream-5-0-pro-260628') return usd(Math.max(0, imageCount - 1) * 0.003 + (pixels <= 2610000 ? 0.045 : 0.09))
		return usd(price({ 'dola-seedream-5-0-flash-260915': 0.018, 'seedream-5-0-lite-260128': 0.035 }, id))
	}
	if (provider === 'bytedance') {
		if (id === 'doubao-seedream-5-0-pro-260628') return cny(Math.max(0, imageCount - 1) * 0.02 + (pixels <= 2610000 ? 0.30 : 0.60))
		return cny(price({ 'doubao-seedream-5-0-flash-260915': 0.12 }, id))
	}
}

function dashscopeEstimate(input: CostInput): EstimatedCost | undefined {
	const { model, params: p, videoCount, inputVideoSeconds } = input
	// Prices differ by deployment scope. The international endpoint is the only
	// one for which these list prices are asserted; custom endpoints are unknown.
	const host = new URL(input.dashscopeBaseUrl || 'https://dashscope.aliyuncs.com/api/v1').hostname
	if (host !== 'dashscope-intl.aliyuncs.com') return
	const seconds = number(p.duration)
	const resolution = str(p.resolution).toUpperCase()
	if (!Number.isInteger(seconds) || seconds <= 0 || (videoCount && !(inputVideoSeconds! > 0))) return
	const prime = p.version === 'prime' || p.variant === 'prime'
	if (model.id === 'happywan') {
		const output = prime ? { '480P': 0.068, '720P': 0.14, '1080P': 0.28, '4K': 0.51, '4K-HDR': 0.59 } : { '480P': 0.05, '720P': 0.10, '1080P': 0.20 }
		const inputRate = prime ? { '480P': 0.0408, '720P': 0.084, '1080P': 0.168, '4K': 0.31, '4K-HDR': 0.31 } : output
		const rate = price(output, resolution), ref = price(inputRate, resolution)
		return usd(rate !== undefined && ref !== undefined ? rate * seconds + ref * (inputVideoSeconds ?? 0) : undefined)
	}
	if (model.id === 'wan-3.0') return usd(scale(price(prime ? { '480P': 0.068, '720P': 0.14, '1080P': 0.28 } : { '480P': 0.05, '720P': 0.10, '1080P': 0.20 }, resolution), seconds + (inputVideoSeconds ?? 0)))
	if (model.id === 'happyhorse-1.1' && !videoCount && input.mode !== 'video-edit') return usd(scale(price({ '480P': 0.07, '720P': 0.14, '1080P': 0.18 }, resolution), seconds))
}

/** No network calls, no credentials, no generation-side effects. Unknown or
 * unverified routes return undefined instead of borrowing a different provider's rate.
 */
export function estimateGenerationCost(input: CostInput): EstimatedCost | undefined {
	try {
		const { model, provider, apiModelId: id, params: p, videoCount, inputVideoSeconds, imageCount } = input
		if (model.supportedProviders[provider]?.apiModelId !== id) return
		if (provider === 'apimart') return apimartEstimate(input)
		if (provider === 'dashscope') return dashscopeEstimate(input)
		const seconds = number(p.duration)
		const resolution = str(p.resolution).toUpperCase()
		if ((provider === 'byteplus' || provider === 'bytedance') && model.type === 'image') return seedreamEstimate(input)
		if (provider === 'byteplus' && model.type === 'video' && BYTEPLUS_EXAMPLES[id] && !videoCount && Number.isInteger(seconds) && seconds > 0) {
			const ratio = str(p.ratio)
			if (ratio !== '16:9' && ratio !== '9:16') return
			const tier = resolution === 'DRAFT' ? '480P' : resolution
			return usd(scale(price(BYTEPLUS_EXAMPLES[id], tier), seconds / 5))
		}
		if (provider === 'machgen' && Number.isInteger(seconds) && seconds > 0) {
			if (id === 'Magi-2') return usd(scale(price({ '540P': 0.02, '720P': 0.04, '1080P': 0.08 }, resolution), seconds))
			if (id === 'Magi-2.5' && resolution === '1080P' && (!videoCount || inputVideoSeconds! > 0)) return usd(0.08 * seconds + 0.05 * (inputVideoSeconds ?? 0))
		}
		if (id === 'magi-2' && provider === 'sandai' && Number.isInteger(seconds) && seconds > 0) return usd(seconds * 0.08)
		if (id === 'sand-ai/magi-2' && provider === 'pika' && Number.isInteger(seconds) && seconds > 0) return usd(seconds * 0.08)
		if (provider === 'pika' && id === 'alibaba/happywan/reference-to-video' && !videoCount && Number.isInteger(seconds) && seconds > 0) return usd(scale(price({ '480P': 0.05, '720P': 0.10, '1080P': 0.20 }, resolution), seconds))
		if (provider === 'fal' && id === 'xai/grok-imagine-image' && !imageCount) return usd(0.02)
		if (provider === 'fal' && id === 'fal-ai/elevenlabs/sound-effects/v2' && input.mode === 'sound-effect' && seconds > 0) return usd(Math.min(Math.max(seconds, 0.5), 22) * 0.002)
		if (provider === 'sonilo' && id === 'sonilo-music') {
			if (input.mode === 'music' && seconds > 0) return usd(Math.max(seconds, 10) * 0.135 / 60)
			if (input.mode === 'video-to-music' && videoCount === 1 && inputVideoSeconds! > 0) return usd(Math.max(inputVideoSeconds!, 10) * 0.54 / 60)
		}
	} catch {
		// Pricing metadata must never prevent a generation.
	}
}


// Seedance publishes a per-million completion-token rate for each resolution and
// input-video tier. Capture the rate at submission and apply returned usage
// after completion, including the provider's minimum billable token adjustment.
const SEEDANCE_TOKEN_RATES: Record<string, { currency: EstimatedCost['currency']; regular: Rates; video: Rates }> = {
	'dreamina-seedance-2-6-261215': { currency: 'USD', regular: { '720P': 11.7, '1080P': 12.8, '4K': 5.2 }, video: { '720P': 7, '1080P': 7.7, '4K': 3.2 } },
	'dreamina-seedance-2-6-flash-261215': { currency: 'USD', regular: { '480P': 5.2, '720P': 4.7, '1080P': 4.2 }, video: { '480P': 3.2, '720P': 2.8, '1080P': 2.5 } },
	'dreamina-seedance-2-5-260628': { currency: 'USD', regular: { '480P': 10.7, '720P': 10.7, '1080P': 11.7, '4K': 4.7 }, video: { '480P': 6.4, '720P': 6.4, '1080P': 7, '4K': 2.9 } },
	'dreamina-seedance-2-0-260128': { currency: 'USD', regular: { '480P': 7, '720P': 7, '1080P': 7.7 }, video: { '480P': 4.3, '720P': 4.3, '1080P': 4.7 } },
	'dreamina-seedance-2-0-fast-260128': { currency: 'USD', regular: { '480P': 5.6, '720P': 5.6 }, video: { '480P': 3.3, '720P': 3.3 } },
	'doubao-seedance-2-5-260628': { currency: 'CNY', regular: { '480P': 70, '720P': 70, '1080P': 77, '4K': 31 }, video: { '480P': 42, '720P': 42, '1080P': 46, '4K': 19 } },
	'doubao-seedance-2-0-260128': { currency: 'CNY', regular: { '480P': 46, '720P': 46, '1080P': 51 }, video: { '480P': 28, '720P': 28, '1080P': 31 } },
	'doubao-seedance-2-0-fast-260128': { currency: 'CNY', regular: { '480P': 37, '720P': 37 }, video: { '480P': 22, '720P': 22 } },
}

export function seedanceCompletionRate(input: CostInput): EstimatedCost | undefined {
	if (input.provider !== 'byteplus' && input.provider !== 'bytedance') return
	if (input.model.supportedProviders[input.provider]?.apiModelId !== input.apiModelId) return
	const tier = str(input.params.resolution).toUpperCase()
	const rule = SEEDANCE_TOKEN_RATES[input.apiModelId]
	if (!rule || (input.provider === 'byteplus' ? rule.currency !== 'USD' : rule.currency !== 'CNY')) return
	const amount = price(input.videoCount ? rule.video : rule.regular, tier === 'DRAFT' ? '480P' : tier)
	return decodeEstimatedCost({ amount, currency: rule.currency })
}

export function tokenCost(rate: EstimatedCost | undefined, tokens: unknown): EstimatedCost | undefined {
	if (!rate || typeof tokens !== 'number' || !Number.isSafeInteger(tokens) || tokens <= 0) return
	return decodeEstimatedCost({ amount: rate.amount * tokens / 1_000_000, currency: rate.currency })
}

// Token accounting uses completed response counters, not guessed tokenization.
function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
function tokens(value: unknown): number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : NaN
}

export function geminiImageCost(modelId: string, usageValue: unknown): EstimatedCost | undefined {
	const rates: Record<string, readonly [number, number, number]> = {
		'gemini-nano-banana-3': [1.5, 7.5, 30],
		'gemini-3.1-flash-image-preview': [0.5, 3, 60],
		'gemini-3-pro-image-preview': [2, 12, 120],
	}
	if (!Object.prototype.hasOwnProperty.call(rates, modelId)) return
	const [inputRate, textRate, imageRate] = rates[modelId]
	const usage = asRecord(usageValue)
	const input = tokens(usage.promptTokenCount), totalOutput = tokens(usage.candidatesTokenCount)
	const thinking = tokens(usage.thoughtsTokenCount ?? 0)
	if (!Array.isArray(usage.candidatesTokensDetails)) return
	let image = 0, text = 0
	for (const raw of usage.candidatesTokensDetails) {
		const part = asRecord(raw)
		const count = tokens(part.tokenCount)
		if (part.modality === 'IMAGE') image += count
		else if (part.modality === 'TEXT') text += count
		else return
	}
	if (!(image > 0) || image + text !== totalOutput) return
	return usd((input * inputRate + (text + thinking) * textRate + image * imageRate) / 1_000_000)
}

export function gptTextCost(provider: 'openai' | 'apimart', modelId: string, usageValue: unknown): EstimatedCost | undefined {
	const usage = asRecord(usageValue)
	const input = tokens(usage.input_tokens ?? usage.prompt_tokens), output = tokens(usage.output_tokens ?? usage.completion_tokens)
	const cached = tokens(asRecord(usage.input_tokens_details ?? usage.prompt_tokens_details).cached_tokens ?? 0)
	if (cached > input) return
	const long = input > 272000
	if (modelId === 'gpt-5.5') {
		const discount = provider === 'apimart' ? 0.8 : 1
		return usd(discount * ((input - cached) * (long ? 10 : 5) + cached * (long ? 1 : 0.5) + output * (long ? 45 : 30)) / 1_000_000)
	}
	if (modelId === 'gpt-5.5-pro' && provider === 'openai' && cached === 0) {
		return usd((input * (long ? 60 : 30) + output * (long ? 270 : 180)) / 1_000_000)
	}
}

export function claudeTextCost(modelId: unknown, usageValue: unknown): EstimatedCost | undefined {
	let inputRate: number
	if (modelId === 'claude-opus-4-7') inputRate = 5
	else if (modelId === 'claude-sonnet-4-6') inputRate = 3
	else return
	const usage = asRecord(usageValue)
	// No caching is requested by Bragi. Do not assume a rate for unexpected cache writes.
	if (tokens(usage.cache_creation_input_tokens ?? 0) !== 0 || tokens(usage.cache_read_input_tokens ?? 0) !== 0) return
	return usd((tokens(usage.input_tokens) * inputRate + tokens(usage.output_tokens) * inputRate * 5) / 1_000_000)
}
