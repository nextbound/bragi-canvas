import { Menu, Notice, setIcon } from 'obsidian'
import type { App } from 'obsidian'
import type { Canvas, CanvasNode } from './types/canvas-internal'
import { bindMediaSeek, playbackPosition } from './media-playback'
import { canDrawWaveform, WaveformQueue } from './media-waveform'

function drawWave(slider: HTMLElement, bars: number[]) {
	// Both layers use the same full-width path. Only the clip boundary moves.
	const trace = bars.map((height, i) => `M${3 * i + 1.5} ${24 - height}v${height * 2}`).join('')
	for (const cls of ['bragi-wave-remaining', 'bragi-wave-played']) {
		const svg = slider.createSvg('svg', { cls, attr: {
			viewBox: `0 0 ${bars.length * 3} 48`, preserveAspectRatio: 'none', 'aria-hidden': 'true',
		} })
		svg.createSvg('path', { attr: { d: trace, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' } })
	}
	slider.classList.add('has-waveform')
}

interface Player {
	media: HTMLMediaElement
	root: HTMLElement
	dispose(): void
}

function mountPlayer(
	app: App, wrapper: HTMLElement, node: CanvasNode, media: HTMLMediaElement, waves: WaveformQueue,
): Player {
	const win = wrapper.win
	const audio = media.tagName === 'AUDIO'
	const originalControls = media.controls
	const root = node.containerEl.createDiv({ cls: `bragi-player ${audio ? 'is-audio' : 'is-video'}` })
	const slider = root.createDiv({ cls: 'bragi-player-seek', attr: {
		role: 'slider', 'aria-label': 'Seek', 'aria-valuemin': '0', tabindex: '0',
	} })
	const control = (label: string) => root.createEl('button', { cls: 'bragi-player-control', attr: { type: 'button', 'aria-label': label } })
	const toggle = control('Play')
	const time = root.createSpan({ cls: 'bragi-player-time' })
	const more = control('More playback options')
	more.classList.add('bragi-player-more')
	more.setAttribute('aria-haspopup', 'menu')
	setIcon(more, 'more-horizontal')
	let playing: boolean | undefined
	let tick = 0
	let disposed = false
	let cancelWave: (() => void) | undefined
	let waveTimer: number | undefined
	let waveWanted = false
	let waveRendered = false
	let menu: Menu | undefined
	const loadWave = () => {
		if (!audio || disposed || waveRendered || cancelWave || !canDrawWaveform(media.duration)) return
		// Visibility alone may reuse a cached envelope, never read a cold file.
		if (!waveWanted && !waves.hasSamples) return
		const data = node.getData()
		const file = data.type === 'file' && app.vault.getFileByPath(data.file)
		if (!file) return
		const render = (bars: number[]) => {
			if (disposed || waveRendered) return
			waveRendered = true
			drawWave(slider, bars)
		}
		const cached = waves.cached(file, node.width - 32)
		if (cached) render(cached)
		else if (waveWanted) cancelWave = waves.request(file, media.duration, node.width - 32, render)
	}
	const cancelHover = () => {
		if (waveTimer !== undefined) win.clearTimeout(waveTimer)
		waveTimer = undefined
	}
	const requestWave = () => {
		cancelHover()
		waveWanted = true
		loadWave()
	}
	const hover = () => {
		if (waveRendered || cancelWave || waveTimer !== undefined || node.width * (node.canvas.scale ?? 1) < 100) return
		waveTimer = win.setTimeout(() => {
			waveTimer = undefined
			requestWave()
		}, 150)
	}
	let paintedTime = -1, paintedDuration = -1
	const paint = (seconds: number) => {
		if (seconds === paintedTime && media.duration === paintedDuration) return
		paintedTime = seconds
		paintedDuration = media.duration
		const { current, fraction, label } = playbackPosition(seconds, media.duration)
		slider.style.setProperty('--bragi-elapsed', `${fraction * 100}%`)
		if (label !== time.textContent) {
			time.setText(label)
			slider.setAttribute('aria-valuetext', label)
		}
		slider.setAttribute('aria-valuenow', String(current))
	}
	const duration = () => {
		const { ready } = playbackPosition(media.currentTime, media.duration)
		slider.setAttribute('aria-valuemax', String(ready ? media.duration : 0))
		slider.setAttribute('aria-disabled', String(!ready))
	}
	const animate = () => {
		tick = 0
		if (disposed || media.paused || media.ended || !media.isConnected || wrapper.classList.contains('bragi-inline-tool-mode')) return
		paint(media.currentTime)
		tick = win.requestAnimationFrame(animate)
	}
	const sync = (event?: Event) => {
		if (!event || event.type === 'durationchange' || event.type === 'loadedmetadata') duration()
		paint(media.currentTime)
		const active = !media.paused && !media.ended
		if (playing !== active) {
			playing = active
			setIcon(toggle, active ? 'pause' : 'play')
			toggle.setAttribute('aria-label', active ? 'Pause' : 'Play')
		}
		if (active && !tick) tick = win.requestAnimationFrame(animate)
		if (!active && tick) {
			win.cancelAnimationFrame(tick)
			tick = 0
		}
		if (audio && !waveRendered && !cancelWave) {
			if (active) requestWave()
			else if (!event || event.type === 'durationchange' || event.type === 'loadedmetadata') loadWave()
		}
	}
	const play = () => {
		if (media.ended) media.currentTime = 0
		void media.play().catch((err: unknown) => {
			if (!disposed && (err as Error).name !== 'AbortError') new Notice('Playback unavailable. Check the source file or codec.')
		})
	}
	toggle.addEventListener('click', () => {
		if (media.paused || media.ended) play()
		else media.pause()
	})
	more.addEventListener('click', () => {
		menu = new Menu()
		menu.addItem(item => item.setTitle(media.muted ? 'Unmute' : 'Mute').onClick(() => { media.muted = !media.muted }))
		menu.addItem(item => item.setTitle('Loop').setChecked(media.loop).onClick(() => { media.loop = !media.loop }))
		if (!audio && node.containerEl.requestFullscreen && root.ownerDocument.fullscreenEnabled) {
			const doc = root.ownerDocument
			menu.addItem(item => item.setTitle(doc.fullscreenElement ? 'Exit full screen' : 'Full screen').onClick(() => {
				const request = doc.fullscreenElement ? doc.exitFullscreen() : node.containerEl.requestFullscreen()
				void request.catch(() => new Notice('Full screen is unavailable.'))
			}))
		}
		const rect = more.getBoundingClientRect()
		menu.showAtPosition({ x: rect.left, y: rect.bottom }, root.ownerDocument)
	})
	// Native drags that started outside the player must see their release.
	for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'keydown']) {
		root.addEventListener(type, event => event.stopPropagation())
	}
	const stopSeek = bindMediaSeek(wrapper, slider, media, paint, play)
	if (audio) {
		node.nodeEl.addEventListener('pointerenter', hover)
		node.nodeEl.addEventListener('pointerleave', cancelHover)
		root.addEventListener('focusin', requestWave)
		root.addEventListener('pointerdown', requestWave, true)
	}
	const events = ['timeupdate', 'durationchange', 'loadedmetadata', 'seeking', 'seeked', 'play', 'pause', 'ended'] as const
	for (const type of events) media.addEventListener(type, sync)
	media.controls = false
	sync()
	return {
		media, root,
		dispose() {
			disposed = true
			if (tick) win.cancelAnimationFrame(tick)
			cancelHover()
			node.nodeEl.removeEventListener('pointerenter', hover)
			node.nodeEl.removeEventListener('pointerleave', cancelHover)
			root.removeEventListener('focusin', requestWave)
			root.removeEventListener('pointerdown', requestWave, true)
			cancelWave?.()
			for (const type of events) media.removeEventListener(type, sync)
			stopSeek()
			menu?.hide()
			root.remove()
			media.controls = originalControls
		},
	}
}

/** Only observe host-mounted audio and video file nodes. No extra players,
 * resource URLs, metadata fetches, or per-frame scans of Canvas.nodes. */
export function watchMediaPlayers(app: App, canvas: Canvas, wrapper: HTMLElement, nodes: WeakMap<Element, CanvasNode>): () => void {
	const win = wrapper.ownerDocument?.defaultView
	const layer = canvas.canvasEl
	if (!layer || !win?.IntersectionObserver || !win.MutationObserver || !wrapper.setPointerCapture) return () => {}
	const players = new Map<Element, Player>()
	const visible = new Set<Element>()
	const waves = new WaveformQueue(app)
	let disposed = false
	const release = (el: Element) => {
		players.get(el)?.dispose()
		players.delete(el)
	}
	const refresh = (el: Element) => {
		const node = nodes.get(el)
		if (!node || !visible.has(el) || !el.isConnected || canvas.nodes.get(node.id) !== node ||
			!wrapper.contains(el) || !node.containerEl || node.nodeEl !== el) return release(el)
		const media = node.contentEl?.querySelector<HTMLMediaElement>('audio,video')
		if (!media || media.error || !media.play || !media.pause || !el.contains(media)) return release(el)
		const current = players.get(el)
		if (current?.media === media && current.root.isConnected && node.containerEl.contains(current.root)) {
			// Some file views reapply the controls attribute during render.
			if (media.controls) media.controls = false
			return
		}
		release(el)
		if (wrapper.classList.contains('bragi-inline-tool-mode') || !media.controls) return
		players.set(el, mountPlayer(app, wrapper, node, media, waves))
	}
	const visibility = new win.IntersectionObserver(entries => {
		if (disposed) return
		for (const { target, isIntersecting } of entries) {
			if (isIntersecting) visible.add(target)
			else visible.delete(target)
			refresh(target)
		}
	}, { root: wrapper })
	const observe = (el: Element) => {
		if (el.matches('.bragi-audio-node, .bragi-video-node')) visibility.observe(el)
	}
	let inline = wrapper.classList.contains('bragi-inline-tool-mode')
	const mounted = new win.MutationObserver(records => {
		for (const record of records) {
			if (record.target === wrapper) {
				const next = wrapper.classList.contains('bragi-inline-tool-mode')
				if (inline && !next) visible.forEach(refresh)
				inline = next
				continue
			}
			if (record.target === layer) {
				for (const child of record.removedNodes) {
					if (!child.instanceOf(win.Element)) continue
					visibility.unobserve(child)
					visible.delete(child)
					release(child)
				}
				for (const child of record.addedNodes) if (child.instanceOf(win.Element)) observe(child)
				continue
			}
			// File views may swap a native embed without replacing the node.
			const target = record.target as Element
			const el = target.closest?.('.bragi-audio-node, .bragi-video-node')
			if (el && !target.closest('.bragi-player') &&
				(target.closest('.canvas-node-content') || (target === nodes.get(el)?.containerEl && players.has(el)))) refresh(el)
		}
	})
	const ready = (event: Event) => {
		const media = event.target as Element
		if (!media.matches?.('audio,video')) return
		const el = media.closest('.bragi-audio-node, .bragi-video-node')
		if (!el || !nodes.has(el)) return
		if (event.type === 'error' || event.type === 'emptied') release(el)
		else {
			observe(el)
			refresh(el)
		}
	}
	const events = ['error', 'emptied', 'loadstart', 'loadedmetadata'] as const
	for (const type of events) wrapper.addEventListener(type, ready, true)
	layer.querySelectorAll('.bragi-audio-node, .bragi-video-node').forEach(observe)
	mounted.observe(layer, { childList: true, subtree: true })
	mounted.observe(wrapper, { attributes: true, attributeFilter: ['class'] })
	return () => {
		disposed = true
		visibility.disconnect()
		mounted.disconnect()
		for (const type of events) wrapper.removeEventListener(type, ready, true)
		players.forEach(player => player.dispose())
		players.clear()
		visible.clear()
		waves.dispose()
	}
}
