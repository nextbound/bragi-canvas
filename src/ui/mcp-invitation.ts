import { Setting, setIcon } from 'obsidian'

/** Only accept a validated port. Never interpolate a settings object or a vault path. */
export function invitationPrompt(port: number): string {
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid MCP port')
	return `Connect to Bragi Canvas over Streamable HTTP at http://127.0.0.1:${port}/mcp. Tell me which canvas is open.`
}

export function renderInvitation(parent: HTMLElement): (port: number, enabled: boolean) => void {
	const panel = parent.createDiv({ cls: 'bragi-invitation' })
	const row = new Setting(panel).setName('Invite an agent')
	const prompt = panel.createEl('textarea', { attr: { readonly: '', rows: '2', 'aria-label': 'Agent connection prompt' } })
	const copy = row.controlEl.createEl('button', { attr: { type: 'button' } })
	setIcon(copy.createSpan(), 'copy')
	const label = copy.createSpan({ attr: { 'aria-live': 'polite' } })
	let description = ''
	let revision = 0
	copy.addEventListener('click', () => {
		const current = ++revision
		const value = prompt.value
		void (async () => {
			try {
				await prompt.win.navigator.clipboard.writeText(value)
				if (current !== revision) return
				label.setText('Copied')
				row.setDesc(description)
				prompt.win.setTimeout(() => {
					if (current === revision) label.setText('Copy prompt')
				}, 1800)
			} catch {
				if (current !== revision || !prompt.isConnected) return
				label.setText('Copy prompt')
				row.setDesc('Clipboard unavailable. Copy the selected text manually.')
				prompt.focus()
				prompt.select()
			}
		})()
	})
	return (port, enabled) => {
		revision++
		prompt.value = invitationPrompt(port)
		description = enabled ? 'Copy the prompt and paste it into your agent’s chat.' : 'Enable the MCP server before connecting your agent.'
		row.setDesc(description)
		label.setText('Copy prompt')
	}
}
