import { Menu, setIcon } from 'obsidian'

export function settingsTabs<T extends string>(
	container: HTMLElement,
	tabs: { value: T; label: string; count?: number }[],
	current: T,
	label: string,
	onChange: (value: T) => void,
	segmented = false,
): void {
	const list = container.createDiv({
		cls: segmented ? 'bragi-settings-segments' : 'bragi-settings-tabs',
		attr: { role: 'tablist', 'aria-label': label },
	})
	const buttons = tabs.map(({ value, label, count }) => {
		const button = list.createEl('button', { type: 'button', text: label, attr: { role: 'tab' } })
		if (count !== undefined) button.createSpan({ cls: 'bragi-settings-count', text: String(count) })
		button.addEventListener('click', () => {
			if (current === value) return
			current = value
			update()
			onChange(value)
		})
		return button
	})
	const update = () => {
		buttons.forEach((button, index) => {
			const selected = tabs[index].value === current
			button.tabIndex = selected ? 0 : -1
			button.setAttribute('aria-selected', String(selected))
		})
	}
	update()
	list.addEventListener('keydown', event => {
		const index = buttons.findIndex(button => button === event.target)
		if (index < 0) return
		const target = event.key === 'Home' ? 0
			: event.key === 'End' ? buttons.length - 1
			: event.key === 'ArrowRight' ? (index + 1) % buttons.length
			: event.key === 'ArrowLeft' ? (index + buttons.length - 1) % buttons.length : null
		if (target === null) return
		event.preventDefault()
		buttons[target].focus()
		buttons[target].click()
	})
}

export function settingsSearch(container: HTMLElement, label: string, value = ''): HTMLInputElement {
	const search = container.createEl('input', { type: 'search', placeholder: `${label}…`, cls: 'bragi-settings-search', attr: { 'aria-label': label } })
	search.value = value
	search.autocomplete = 'off'
	search.spellcheck = false
	return search
}

export function showAnchoredMenu(menu: Menu, button: HTMLElement): void {
	const rect = button.getBoundingClientRect()
	menu.setUseNativeMenu(false).showAtPosition({ x: rect.left, y: rect.bottom + 4 }, button.ownerDocument)
}

export function settingsIconButton(container: HTMLElement, icon: string, label: string): HTMLButtonElement {
	const button = container.createEl('button', { type: 'button', cls: 'clickable-icon', attr: { 'aria-label': label, title: label } })
	setIcon(button, icon)
	return button
}
