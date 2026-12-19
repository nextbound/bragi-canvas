export function playbackTime(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds < 0) return '--:--'
	const whole = Math.floor(seconds)
	const pad = (value: number) => String(value).padStart(2, '0')
	const minutes = Math.floor(whole / 60)
	return `${minutes >= 60 ? `${Math.floor(minutes / 60)}:${pad(minutes % 60)}` : minutes}:${pad(whole % 60)}`
}

export function playbackPosition(time: number, duration: number) {
	const ready = Number.isFinite(duration) && duration > 0
	const current = Math.max(0, Math.min(Number.isFinite(time) ? time : 0, ready ? duration : 0))
	return {
		ready, current, fraction: ready ? current / duration : 0,
		label: `${playbackTime(current)} / ${ready ? playbackTime(duration) : '--:--'}`,
	}
}

/** Pause only for the duration of a scrub. Some codecs deliver timeupdate
 * late, so paint the requested time synchronously, including reverse seeks. */
export function bindMediaSeek(
	wrapper: HTMLElement, slider: HTMLElement, media: HTMLMediaElement, paint: (time: number) => void, play: () => void,
): () => void {
	const win = wrapper.ownerDocument.defaultView
	let drag: { pointer: number; playing: boolean; initial: number } | null = null
	const seek = (time: number) => {
		const { ready, current } = playbackPosition(time, media.duration)
		if (!ready) return
		try {
			media.currentTime = current
			paint(current)
		} catch {
			paint(media.currentTime)
		}
	}
	const move = (event: PointerEvent) => {
		if (event.pointerId !== drag?.pointer) return
		event.stopPropagation()
		const rect = slider.getBoundingClientRect()
		if (rect.width > 0) seek((event.clientX - rect.left) / rect.width * media.duration)
	}
	const end = (restore: boolean, resume: boolean) => {
		if (!drag) return
		const { pointer, playing, initial } = drag
		drag = null
		delete wrapper.dataset.bragiMediaGesture
		win?.removeEventListener('blur', cancel)
		if (slider.hasPointerCapture(pointer)) slider.releasePointerCapture(pointer)
		if (restore) seek(initial)
		if (playing && resume && media.currentTime < media.duration) play()
	}
	const cancel = () => end(true, true)
	const finish = (event: PointerEvent) => {
		if (event.pointerId !== drag?.pointer) return
		event.stopPropagation()
		if (event.type === 'pointerup') move(event)
		end(event.type !== 'pointerup', true)
	}
	const down = (event: PointerEvent) => {
		event.stopPropagation()
		if (drag || !event.isPrimary || event.button !== 0 || wrapper.dataset.bragiMediaGesture
			|| !playbackPosition(media.currentTime, media.duration).ready) return
		event.preventDefault()
		slider.focus({ preventScroll: true })
		slider.setPointerCapture(event.pointerId)
		wrapper.dataset.bragiMediaGesture = 'seek'
		drag = { pointer: event.pointerId, playing: !media.paused && !media.ended, initial: media.currentTime }
		if (drag.playing) media.pause()
		win?.addEventListener('blur', cancel)
		move(event)
	}
	const key = (event: KeyboardEvent) => {
		if (event.key === 'Escape' && drag) cancel()
		else if (event.key === 'Home') seek(0)
		else if (event.key === 'End') seek(media.duration)
		else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') seek(media.currentTime + 1)
		else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') seek(media.currentTime - 1)
		else if (event.key === ' ' || event.key === 'Enter') {
			if (media.paused) play()
			else media.pause()
		} else return
		event.stopPropagation()
		event.preventDefault()
	}
	const endings = ['pointerup', 'pointercancel', 'lostpointercapture'] as const
	slider.addEventListener('pointerdown', down)
	slider.addEventListener('pointermove', move)
	slider.addEventListener('keydown', key)
	for (const type of endings) slider.addEventListener(type, finish)
	return () => {
		end(false, media.isConnected && wrapper.contains(media))
		slider.removeEventListener('pointerdown', down)
		slider.removeEventListener('pointermove', move)
		slider.removeEventListener('keydown', key)
		for (const type of endings) slider.removeEventListener(type, finish)
	}
}
