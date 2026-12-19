import type { App, TFile } from 'obsidian'

// Same decode budget as reference previews. These limits only affect artwork:
// seeking and playback always use the original media element and duration.
const MAX_BYTES = 10 * 1024 * 1024
const MAX_SECONDS = 120
const MAX_CACHED_WAVES = 24

export function waveformBins(samples: Float32Array, count: number): number[] {
	const bars = Array.from({ length: Math.min(count, samples.length) }, (_, index) => {
		const start = Math.floor(index * samples.length / count)
		const end = Math.floor((index + 1) * samples.length / count)
		let power = 0
		for (let i = start; i < end; i++) power += samples[i] ** 2
		return Math.sqrt(power / Math.max(1, end - start))
	})
	const peak = Math.max(0.001, ...bars)
	return bars.map(value => Math.max(1, Math.round(17 * value / peak)))
}

/** One decoder at a time per wrapper. Retain only small RMS arrays, never
 * buffers, object URLs, file references or detached player callbacks. */
export class WaveformQueue {
	private cache = new Map<string, number[]>()
	private pending = new Set<() => Promise<void>>()
	private busy = false
	private disposed = false

	constructor(private app: App) {}

	request(file: TFile, duration: number, width: number, render: (bars: number[]) => void): () => void {
		if (this.disposed || !file.stat.size || file.stat.size > MAX_BYTES || !(duration > 0 && duration <= MAX_SECONDS)
			|| typeof OfflineAudioContext === 'undefined') return () => {}
		const count = Math.min(512, Math.max(1, Math.floor(width / 3)))
		const key = JSON.stringify([file.path, file.stat.mtime, file.stat.size, count])
		let active = true
		const task = async () => {
			let bars = this.cache.get(key)
			if (!bars) {
				const bytes = await this.app.vault.readBinary(file)
				if (this.disposed || !active || bytes.byteLength > MAX_BYTES) return
				const decoded = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(bytes)
				if (this.disposed || !active || decoded.duration > MAX_SECONDS) return
				bars = waveformBins(decoded.getChannelData(0), Math.min(decoded.length, count))
				this.cache.set(key, bars)
				const oldest = this.cache.keys().next()
				if (this.cache.size > MAX_CACHED_WAVES && !oldest.done) this.cache.delete(oldest.value)
			}
			if (active && bars.length) render(bars)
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
