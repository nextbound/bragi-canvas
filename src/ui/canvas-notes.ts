import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { EditorState, RangeSetBuilder, StateField } from '@codemirror/state'
import { Decoration, EditorView, keymap, placeholder } from '@codemirror/view'
import { Modal, Notice, type App } from 'obsidian'
import type { CanvasTarget } from '../mcp-canvas'
import type { CanvasNotes } from '../reviews/model'
import { NotesConflict, type ReviewStore } from '../reviews/store'

// Only decorate the Markdown source. Never render HTML, embeds or remote resources.
// Reveal the original markers on the current line for direct editing.
function formatLines(state: EditorState) {
	const marks = new RangeSetBuilder<Decoration>()
	const { doc, selection } = state
	const active = doc.lineAt(selection.main.head).number
	let fence = ''
	for (let i = 1; i <= doc.lines; i++) {
		const { from, text } = doc.line(i)
		const marker = /^ {0,3}(\x60{3,}|~{3,})/.exec(text)?.[1]
		if (marker) {
			if (!fence) fence = marker
			else if (marker.startsWith(fence)) fence = ''
			continue
		}
		if (fence) continue
		if (!text && doc.length) {
			marks.add(from, from, Decoration.line({ class: 'bragi-notes-gap' }))
			continue
		}
		const prefix = /^(#{1,6}|[-*+])[ \t]+/.exec(text)?.[0]
		if (!prefix) continue
		const heading = prefix.startsWith('#')
		if (heading || i !== active) {
			marks.add(from, from, Decoration.line({ class: heading ? 'bragi-notes-heading' : 'bragi-notes-bullet' }))
		}
		if (i !== active) marks.add(from, from + prefix.length, Decoration.replace({}))
	}
	return marks.finish()
}

const liveMarkdown = StateField.define({
	create: formatLines,
	update: (marks, tr) => {
		if (tr.docChanged) return formatLines(tr.state)
		if (!tr.selection) return marks
		const { doc, selection } = tr.startState
		return doc.lineAt(selection.main.head).number === doc.lineAt(tr.selection.main.head).number
			? marks : formatLines(tr.state)
	},
	provide: field => EditorView.decorations.from(field),
})

class DiscardNotes extends Modal {
	constructor(app: App, private discard: () => void) {
		super(app)
	}

	onOpen() {
		this.modalEl.addClass('bragi-notes-discard')
		this.titleEl.setText('Discard changes to canvas notes?')
		const actions = this.contentEl.createDiv({ cls: 'bragi-notes-actions' })
		const keep = actions.createEl('button', { text: 'Keep editing' })
		keep.onclick = () => this.close()
		actions.createEl('button', { text: 'Discard changes', cls: 'mod-warning' }).onclick = () => {
			this.close()
			this.discard()
		}
		keep.focus()
	}
}

class NotesModal extends Modal {
	private editor?: EditorView
	private saveButton!: HTMLButtonElement
	private comparison!: HTMLElement
	private saving = false
	private confirming = false

	constructor(app: App, private store: ReviewStore, private target: CanvasTarget, private base: CanvasNotes) {
		super(app)
	}

	onOpen() {
		this.modalEl.addClass('bragi-notes')
		this.titleEl.setText('Canvas notes')
		this.titleEl.id ||= 'bragi-notes-' + crypto.randomUUID()
		this.contentEl.createDiv({ cls: 'bragi-notes-subtitle', text: 'Agents read these notes before making changes to this canvas.' })
		this.comparison = this.contentEl.createDiv({ cls: 'bragi-notes-comparison' })
		const area = this.contentEl.createDiv({ cls: 'bragi-notes-editor' })
		const footer = this.contentEl.createDiv({ cls: 'bragi-notes-actions' })
		footer.createSpan({ text: 'Last update' })
		footer.createEl('button', { text: 'Cancel' }).onclick = () => this.close()
		this.saveButton = footer.createEl('button', { text: 'Save', cls: 'bragi-notes-save' })
		this.saveButton.disabled = true
		this.saveButton.onclick = () => { void this.save() }
		const doc = EditorState.create({ doc: this.base.markdown }).doc
		this.editor = new EditorView({
			parent: area,
			doc,
			selection: { anchor: doc.length },
			extensions: [
				history(), liveMarkdown, EditorView.lineWrapping,
				EditorView.contentAttributes.of({ 'aria-labelledby': this.titleEl.id, 'aria-multiline': 'true' }),
				placeholder('Write in Markdown. Leave a rule, a decision, or the next step…'),
				keymap.of([
					{ key: 'Mod-Enter', run: () => { void this.save(); return true } },
					...defaultKeymap, ...historyKeymap,
				]),
				EditorView.updateListener.of(update => {
					if (update.docChanged) this.updateSave()
				}),
			],
		})
		this.editor.focus()
	}

	private dirty() {
		return !!this.editor && this.editor.state.doc.toString() !== this.base.markdown.replace(/\r\n?/g, '\n')
	}

	private updateSave() {
		this.saveButton.disabled = this.saving || !this.dirty() || this.comparison.hasChildNodes()
	}

	private async save() {
		const editor = this.editor
		if (!editor || editor.composing || this.saveButton.disabled) return
		this.saving = true
		this.updateSave()
		const draft = editor.state.doc
		try {
			this.base = await this.store.saveNotes(this.target, this.base.notesVersion, draft.toString())
			// Typing during disk I/O must never be discarded by a successful save.
			if (editor.state.doc === draft) super.close()
		} catch (error) {
			if (error instanceof NotesConflict) this.compare(error.latest)
			else new Notice('Could not save canvas notes. Your draft is still open. Check the canvas and try again.')
		} finally {
			this.saving = false
			this.updateSave()
		}
	}

	private compare(latest: CanvasNotes) {
		const previous = this.base.markdown
		this.base = latest
		if (!this.dirty()) return
		new Notice('Canvas notes changed. Review the saved version before saving your draft.')
		this.comparison.createDiv({ text: 'Latest saved version' })
		this.comparison.createEl('pre', { text: latest.markdown || 'Notes cleared' })
		const actions = this.comparison.createDiv({ cls: 'bragi-notes-actions' })
		const resume = () => {
			this.comparison.empty()
			this.updateSave()
			this.editor?.focus()
		}
		actions.createEl('button', { text: 'Keep my draft' }).onclick = resume
		// Offer a lossless merge only when the other writer appended text.
		if (!latest.markdown.startsWith(previous)) return
		const suffix = latest.markdown.slice(previous.length)
		if (!suffix || this.editor?.state.doc.toString().endsWith(suffix)) return
		actions.createEl('button', { text: 'Add new text to draft' }).onclick = () => {
			const editor = this.editor
			if (!editor) return
			const end = editor.state.doc.length
			if (!editor.state.doc.toString().endsWith(suffix)) {
				editor.dispatch({ changes: { from: end, insert: suffix }, scrollIntoView: true })
			}
			resume()
		}
	}

	close() {
		if (this.saving || this.confirming) return
		if (!this.dirty()) return super.close()
		this.confirming = true
		const confirm = new DiscardNotes(this.app, () => super.close())
		confirm.onClose = () => {
			this.confirming = false
			this.editor?.focus()
		}
		confirm.open()
	}

	onClose() {
		this.editor?.destroy()
		this.editor = undefined
		this.contentEl.empty()
	}
}

export async function openCanvasNotes(app: App, store: ReviewStore, target: CanvasTarget) {
	try {
		const notes = await store.getNotes(target)
		new NotesModal(app, store, target, notes).open()
	} catch {
		new Notice('Could not open canvas notes. Check that the canvas is open and plugin data is available.')
	}
}
