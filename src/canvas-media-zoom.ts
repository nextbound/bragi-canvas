import type { Canvas } from './types/canvas-internal'

const ZOOM_CLASS = 'bragi-media-zooming'
const ZOOM_MULTIPLIER = '--bragi-media-zoom-multiplier'
const ZOOM_IDLE_MS = 150

/** Observe the transform owner only. Pan, wheel and pinch all use the same layer. */
export function watchMediaZoom(canvas: Canvas, layer: HTMLElement): () => void {
	const win = layer.ownerDocument.defaultView
	if (!win?.MutationObserver) return () => {}

	let scale = canvas.scale
	let timer: number | undefined
	const release = () => {
		if (timer === undefined) return
		win.clearTimeout(timer)
		timer = undefined
		layer.classList.remove(ZOOM_CLASS)
		layer.style.removeProperty(ZOOM_MULTIPLIER)
	}

	const observer = new win.MutationObserver(() => {
		const current = canvas.scale
		if (current === scale || current === undefined || current <= 0 || !Number.isFinite(current)) return
		const initialized = scale !== undefined
		scale = current
		if (!initialized || !layer.isConnected) return

		if (timer !== undefined) {
			win.clearTimeout(timer)
		} else if (layer.querySelector('.bragi-media-container :is(img, video)')) {
			// Keep the host's live transform. Only passive media need a stable
			// inherited multiplier while the camera is moving.
			const multiplier = Number(canvas.wrapperEl?.style.getPropertyValue('--zoom-multiplier'))
			if (Number.isFinite(multiplier) && multiplier > 0) {
				layer.style.setProperty(ZOOM_MULTIPLIER, String(multiplier))
				layer.classList.add(ZOOM_CLASS)
			}
		}
		timer = win.setTimeout(release, ZOOM_IDLE_MS)
	})
	observer.observe(layer, { attributes: true, attributeFilter: ['style'] })
	win.addEventListener('blur', release)
	return () => {
		observer.disconnect()
		win.removeEventListener('blur', release)
		release()
	}
}
