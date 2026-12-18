// Canvas takes over native drag events to move nodes. Capture reference drags
// locally and keep the element alive during the polling refresh.
let active: HTMLElement | undefined
let cancel: (() => void) | undefined

export function cancelRefSorting(): void {
	cancel?.()
}

export function isRefDragActive(): boolean {
	return !!active?.isConnected
}

export function enableRefSorting(
	strip: HTMLElement,
	horizontal: boolean,
	move: (from: number, gap: number) => void,
): void {
	const items = Array.from(strip.children) as HTMLElement[]
	const clear = () => items.forEach(el => el.removeClass('is-before', 'is-after', 'drag-over'))
	for (const type of ['pointerdown', 'mousedown', 'dblclick', 'click']) {
		strip.addEventListener(type, event => event.stopPropagation())
	}
	items.forEach((item, from) => {
		let start: PointerEvent | undefined
		let events: AbortController | undefined
		let gap = -1
		let ghost: HTMLElement | undefined

		const reset = () => {
			if (!start) return
			start = undefined
			events?.abort()
			if (cancel === reset) cancel = undefined
			if (active === item) active = undefined
			ghost?.remove()
			ghost = undefined
			item.removeClass('is-dragging')
			clear()
			gap = -1
		}
		const track = (e: PointerEvent) => {
			if (start?.pointerId !== e.pointerId) return
			if (!ghost && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 4) return
			const bounds = strip.getBoundingClientRect()
			const rect = item.getBoundingClientRect()
			if (!ghost) {
				active = item
				const source = item.querySelector<HTMLElement>('.bragi-ref-preview') ?? item
				ghost = source.cloneNode(true) as HTMLElement
				const still = source.querySelector('canvas')
				if (still) ghost.querySelector('canvas')?.getContext('2d')?.drawImage(still, 0, 0)
				ghost.addClass('bragi-ref-floating')
				ghost.setAttribute('aria-hidden', 'true')
				ghost.removeAttribute('tabindex')
				item.appendChild(ghost)
				item.addClass('is-dragging')
			}
			const x = (e.clientX - rect.left) * item.offsetWidth / rect.width - item.offsetWidth / 2
			const y = (e.clientY - rect.top) * item.offsetHeight / rect.height - (horizontal ? 24 : item.offsetHeight / 2)
			ghost.setCssProps({ '--bragi-drag-x': x + 'px', '--bragi-drag-y': y + 'px' })
			clear()
			gap = -1
			if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) return
			if (horizontal) {
				if (e.clientX < bounds.left + 16) strip.scrollLeft -= 12
				if (e.clientX > bounds.right - 16) strip.scrollLeft += 12
				const index = items.findIndex(el => {
					const box = el.getBoundingClientRect()
					return e.clientX < box.left + box.width / 2
				})
				gap = index < 0 ? items.length : index
				if (gap === from || gap === from + 1) return
				if (gap < items.length) items[gap].addClass('is-before')
				else items[gap - 1].addClass('is-after')
			} else {
				if (e.clientY < bounds.top + 12) strip.scrollTop -= 8
				if (e.clientY > bounds.bottom - 12) strip.scrollTop += 8
				const target = items.findIndex(el => e.clientY <= el.getBoundingClientRect().bottom)
				if (target < 0 || target === from) return
				items[target].addClass('drag-over')
				gap = target > from ? target + 1 : target
			}
		}
		item.addEventListener('pointerdown', e => {
			if (!e.isPrimary || e.button !== 0 || items.length < 2) return
			e.preventDefault()
			cancelRefSorting()
			item.focus({ preventScroll: true })
			start = e
			cancel = reset
			// Obsidian can retarget pointerup to the item below the cursor.
			// Listen on this window only while the button is down.
			events = new AbortController()
			const options = { capture: true, signal: events.signal }
			const win = item.win
			win.addEventListener('blur', reset, options)
			win.addEventListener('pointerdown', reset, options)
			win.addEventListener('pointercancel', reset, options)
			win.addEventListener('keydown', key => {
				if (key.key === 'Escape') {
					key.stopPropagation()
					reset()
				}
			}, options)
			win.addEventListener('pointermove', pointer => {
				if (!item.isConnected) return reset()
				track(pointer)
			}, options)
			win.addEventListener('pointerup', pointer => {
				if (pointer.pointerId !== start?.pointerId) return
				track(pointer)
				const to = gap
				reset()
				if (item.isConnected && to >= 0 && to !== from && to !== from + 1) move(from, to)
			}, options)
		})
	})
}
