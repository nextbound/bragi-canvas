import { Menu, setIcon } from 'obsidian'
import { showAnchoredMenu } from './settings-controls'

interface GenerateMenuChoice {
	value: string
	label: string
	disabled?: boolean
}

/** A compact picker that uses the host menu for focus, navigation, and checked items. */
export class GenerateMenu {
	readonly button: HTMLButtonElement
	private label: HTMLSpanElement
	private choices: GenerateMenuChoice[] = []
	private current = ''
	private fallback = ''

	constructor(parent: HTMLElement, label: string, onChange?: (value: string) => void, appendItems?: (menu: Menu) => void) {
		this.button = parent.createEl('button', {
			type: 'button', cls: 'bragi-bar-picker', attr: { 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
		})
		this.label = this.button.createSpan({ cls: 'bragi-bar-picker-label' })
		setIcon(this.button.createSpan({ cls: 'bragi-bar-picker-chevron' }), 'chevron-down')
		this.button.addEventListener('click', () => {
			const menu = new Menu()
			for (const choice of this.choices) {
				menu.addItem(item => item.setTitle(choice.label).setChecked(choice.value === this.current)
					.setDisabled(!!choice.disabled).onClick(() => {
						if (choice.value === this.current) return
						this.value = choice.value
						onChange?.(choice.value)
					}))
			}
			appendItems?.(menu)
			this.button.setAttribute('aria-expanded', 'true')
			menu.onHide(() => this.button.setAttribute('aria-expanded', 'false'))
			showAnchoredMenu(menu, this.button)
		})
	}

	setChoices(choices: GenerateMenuChoice[], value: string, fallback = '', triggerLabel?: string, hasAction = false): void {
		this.choices = choices
		this.fallback = fallback
		this.value = value
		if (triggerLabel !== undefined) this.label.setText(triggerLabel)
		this.button.disabled = !hasAction && !choices.some(choice => !choice.disabled)
	}

	get value(): string { return this.current }
	set value(value: string) {
		this.current = value
		this.label.setText(this.choices.find(choice => choice.value === value)?.label ?? this.fallback)
	}

	setHidden(hidden: boolean): void {
		this.button.classList.toggle('bragi-hidden', hidden)
	}
}
