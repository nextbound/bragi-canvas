import type { App, TFile } from 'obsidian'

// Same decode budget as reference previews. These limits only affect artwork:
// seeking and playback always use the original media element and duration.
const MAX_BYTES = 10 * 1024 * 1024
const MAX_SECONDS = 120
const MAX_CACHED_WAVES = 128
const MAX_BINS = 512

export function canDrawWaveform(duration: number) {
	return duration > 0 && duration <= MAX_SECONDS && typeof OfflineAudioContext !== 'undefined'
}

function cacheKey(file: TFile) {
	return JSON.stringify([file.path, file.stat.mtime, file.stat.size])
}

// A single width-independent envelope, at most 2 KiB per recording.
function waveformPower(audio: AudioBuffer): Float32Array {
	const count = Math.min(MAX_BINS, audio.length)
	const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
	const bins = new Float32Array(count)
	for (let index = 0; index < count; index++) {
		const start = Math.floor(index * audio.length / count)
		const end = Math.floor((index + 1) * audio.length / count)
		let power = 0
		for (const samples of channels) {
			for (let i = start; i < end; i++) power += samples[i] ** 2
		}
		bins[index] = power / ((end - start) * channels.length)
	}
	return bins
}

function waveformBars(bins: Float32Array, width: number) {
	const count = Math.min(bins.length, Math.max(1, Math.floor(width / 3)))
	const bars = Array.from({ length: count }, (_, index) => {
		const start = Math.floor(index * bins.length / count)
		const end = Math.floor((index + 1) * bins.length / count)
		let power = 0
		for (let i = start; i < end; i++) power += bins[i]
		return Math.sqrt(power / (end - start))
	})
	const peak = Math.max(0.001, ...bars)
	return bars.map(value => Math.max(1, Math.round(17 * value / peak)))
}

/** One decoder at a time per wrapper. Retain only small RMS arrays, never
 * buffers, object URLs, file references or detached player callbacks. */
export class WaveformQueue {
	private cache = new Map<string, Float32Array>()
	private pending = new Set<() => Promise<void>>()
	private busy = false
	private disposed = false

	constructor(private app: App) {}

	get hasSamples() { return this.cache.size > 0 }

	cached(file: TFile, width: number): number[] | undefined {
		const key = cacheKey(file)
		const bins = this.cache.get(key)
		if (!bins) return
		this.cache.delete(key)
		this.cache.set(key, bins)
		return waveformBars(bins, width)
	}

	request(file: TFile, duration: number, width: number, render: (bars: number[]) => void): () => void {
		if (this.disposed || !file.stat.size || file.stat.size > MAX_BYTES || !canDrawWaveform(duration)) return () => {}
		const key = cacheKey(file)
		let active = true
		const task = async () => {
			if (key !== cacheKey(file)) return
			const cached = this.cached(file, width)
			if (cached) {
				await Promise.resolve()
				if (active && !this.disposed) render(cached)
				return
			}
			const bytes = await this.app.vault.readBinary(file)
			if (this.disposed || !active || bytes.byteLength > MAX_BYTES) return
			const decoded = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(bytes)
			if (this.disposed || key !== cacheKey(file) || decoded.duration > MAX_SECONDS || !decoded.length) return
			const bins = waveformPower(decoded)
			this.cache.set(key, bins)
			const oldest = this.cache.keys().next()
			if (this.cache.size > MAX_CACHED_WAVES && !oldest.done) this.cache.delete(oldest.value)
			if (active) render(waveformBars(bins, width))
		}
		this.pending.add(task)
		this.next()
		return () => { active = false; this.pending.delete(task) }
	}

	private next() {
		const task = this.pending.values().next()
		if (this.disposed || this.busy || task.done) return
		this.pending.delete(task.value)
		this.busy = true
		// A media element may support a codec that Web Audio cannot decode.
		void task.value().catch(() => {}).finally(() => { this.busy = false; this.next() })
	}

	dispose() {
		this.disposed = true
		this.pending.clear()
		this.cache.clear()
	}
}
