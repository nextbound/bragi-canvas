// A fast drag can cross a small target before pointer capture takes effect.
// Listen in the owning window only while this gesture is active. Its handlers
// check the pointer ID so other interactions keep their normal event path.
export function trackMediaPointer(
	win: Window, target: HTMLElement, move: (event: PointerEvent) => void, finish: (event: PointerEvent) => void,
): () => void {
	win.addEventListener('pointermove', move, true)
	win.addEventListener('pointerup', finish, true)
	win.addEventListener('pointercancel', finish, true)
	target.addEventListener('lostpointercapture', finish)
	return () => {
		win.removeEventListener('pointermove', move, true)
		win.removeEventListener('pointerup', finish, true)
		win.removeEventListener('pointercancel', finish, true)
		target.removeEventListener('lostpointercapture', finish)
	}
}
