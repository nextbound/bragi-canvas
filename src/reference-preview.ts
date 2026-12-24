import type { App, TFile } from 'obsidian'

interface Preview {
	duration: number
	still?: HTMLCanvasElement
	peaks?: number[]
}

const cache = new Map<string, Promise<Preview>>()
const pending: Array<() => void> = []
let running = 0
let epoch = 0

// The source files can be large. Keep only small canvas frames and peak arrays.
function next(): void {
	while (running < 2 && pending.length) pending.shift()?.()
}

function samplePeaks(samples: Float32Array): number[] {
	const peaks = Array.from({ length: 20 }, (_, i) => {
		const start = Math.floor(samples.length * i / 20)
		const end = Math.floor(samples.length * (i + 1) / 20)
		let power = 0
		for (let j = start; j < end; j++) power += samples[j] ** 2
		return Math.sqrt(power / Math.max(1, end - start))
	})
	const max = Math.max(0.001, ...peaks)
	return peaks.map(p => Math.max(3, Math.round(p * 24 / max)))
}

async function loadPreview(app: App, file: TFile, video: boolean, doc: Document): Promise<Preview> {
	const url = app.vault.getResourcePath(file)
	const result = await new Promise<Preview>((resolve, reject) => {
		const player = video ? doc.createElement('video') : doc.createElement('audio')
		const finish = (value?: Preview) => {
			window.clearTimeout(timeout)
			player.onerror = player.onloadedmetadata = player.onloadeddata = null
			player.removeAttribute('src')
			player.load()
			if (value) resolve(value)
			else reject(new Error('Preview unavailable'))
		}
		const timeout = window.setTimeout(() => finish(), 8000)
		player.muted = true
		player.preload = video ? 'auto' : 'metadata'
		player.onerror = () => finish()
		player.onloadedmetadata = () => {
			if (!video) finish({ duration: player.duration })
		}
		player.onloadeddata = () => {
			if (!player.instanceOf(HTMLVideoElement)) return
			const { videoWidth: w, videoHeight: h, duration } = player
			if (!w || !h) return finish()
			const still = doc.createElement('canvas')
			still.width = 136
			still.height = 96
			const scale = Math.max(still.width / w, still.height / h)
			const ctx = still.getContext('2d')
			if (!ctx) return finish()
			ctx.drawImage(player, (136 - w * scale) / 2, (96 - h * scale) / 2, w * scale, h * scale)
			finish({ duration, still })
		}
		player.src = url
	})
	// Metadata is sufficient for long recordings. Never read a whole movie for its waveform.
	if (!video && file.stat.size <= 10 * 1024 * 1024 && result.duration > 0 && result.duration <= 120) {
		try {
			const decoder = new OfflineAudioContext(1, 1, 8000)
			const audio = await decoder.decodeAudioData(await app.vault.readBinary(file))
			result.peaks = samplePeaks(audio.getChannelData(0))
		} catch {
			// Some playable codecs lack Web Audio support. Keep the duration and audio icon.
		}
	}
	return result
}

function requestPreview(app: App, file: TFile, video: boolean, doc: Document): Promise<Preview> {
	const key = JSON.stringify([file.path, file.stat.mtime, file.stat.size])
	const cached = cache.get(key)
	if (cached) return cached
	const task = new Promise<Preview>((resolve, reject) => {
		pending.push(() => {
			running++
			void loadPreview(app, file, video, doc).then(resolve, reject).finally(() => {
				running--
				next()
			})
		})
		next()
	})
	cache.set(key, task)
	if (cache.size > 80) {
		const oldest = cache.keys().next()
		if (!oldest.done) cache.delete(oldest.value)
	}
	return task
}

function timeLabel(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds <= 0) return ''
	const n = Math.max(1, Math.round(seconds))
	const pad = (part: number) => String(part).padStart(2, '0')
	return (n >= 3600 ? Math.floor(n / 3600) + ':' + pad(Math.floor(n / 60) % 60) : Math.floor(n / 60)) + ':' + pad(n % 60)
}

export function missingPreview(frame: HTMLElement, missing: boolean): void {
	frame.empty()
	frame.createSpan({ cls: 'bragi-ref-message', text: missing ? 'Missing' : 'No preview' })
}

function drawPreview(frame: HTMLElement, value: Preview): void {
	frame.empty()
	if (value.still) {
		const copy = frame.createEl('canvas', { cls: 'bragi-ref-thumb' })
		copy.width = 136
		copy.height = 96
		copy.getContext('2d')?.drawImage(value.still, 0, 0)
	} else {
		const wave = frame.createSvg('svg', { cls: 'bragi-ref-waveform', attr: { viewBox: '0 0 60 24', 'aria-hidden': 'true' } })
		const peaks = value.peaks ?? [7, 13, 19, 9, 15, 8, 4]
		peaks.forEach((height, i) => {
			const x = 30 + (i - (peaks.length - 1) / 2) * (value.peaks ? 3 : 4)
			wave.createSvg('rect', { attr: { x: x - 1, y: (24 - height) / 2, width: 2, height, rx: 1, fill: 'currentColor' } })
		})
	}
	const duration = timeLabel(value.duration)
	const tag = frame.createSpan({ cls: 'bragi-ref-time', text: duration })
	if (value.still) tag.addClass('is-video')
	if (!duration && !value.still) tag.remove()
	if (duration && frame.parentElement) frame.parentElement.title += ' · ' + duration
}

// The observer holds its targets weakly, so closing a canvas with offscreen
// references cannot keep its DOM and file objects alive.
const watching = new WeakMap<Element, () => void>()
let observer: IntersectionObserver | undefined

export function releasePreviews(strip?: Element): void {
	if (strip) {
		strip.querySelectorAll('.bragi-ref-preview').forEach(frame => {
			observer?.unobserve(frame)
			watching.delete(frame)
		})
		return
	}
	observer?.disconnect()
	observer = undefined
	cache.clear()
	pending.length = 0
	epoch++
}

export function watchPreview(frame: HTMLElement, app: App, file: TFile, video: boolean): void {
	const generation = epoch
	frame.createSpan({ cls: 'bragi-ref-message', text: '…' })
	observer ??= new IntersectionObserver((entries, source) => {
		for (const entry of entries) {
			if (!entry.isIntersecting) continue
			source.unobserve(entry.target)
			watching.get(entry.target)?.()
			watching.delete(entry.target)
		}
	})
	watching.set(frame, () => {
		if (!frame.isConnected || generation !== epoch) return
		void requestPreview(app, file, video, frame.ownerDocument).then(result => {
			if (frame.isConnected && generation === epoch) drawPreview(frame, result)
		}).catch(() => {
			if (frame.isConnected && generation === epoch) missingPreview(frame, false)
		})
	})
	observer.observe(frame)
}
