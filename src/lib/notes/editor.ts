// The editor a note is written in: Markdown and math with a live preview. Loaded when a note is first written.
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { livePreview, mathSyntax } from './livePreview'
import 'katex/dist/katex.min.css'
import './note.css'
import './editor.css'

export interface NoteEditor {
  focus(): void
  destroy(): void
}

export function createNoteEditor(
  parent: HTMLElement,
  options: { text: string; limit: number; label: string; hint: string; onChange: (text: string) => void },
): NoteEditor {
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.text,
      selection: { anchor: options.text.length },
      extensions: [
        history(),
        // Ctrl+Enter is the dialog's (it saves).
        keymap.of([...defaultKeymap.filter((k) => k.key !== 'Mod-Enter'), ...historyKeymap]),
        markdown({ base: markdownLanguage, extensions: [mathSyntax] }),
        EditorView.lineWrapping,
        placeholder(options.hint),
        EditorView.contentAttributes.of({
          'aria-label': options.label,
          spellcheck: 'true',
          autocorrect: 'on',
          autocapitalize: 'sentences',
        }),
        // As long as the field was: what would make it longer is not taken in.
        EditorState.transactionFilter.of((tr) =>
          tr.docChanged && tr.newDoc.length > options.limit && tr.newDoc.length > tr.startState.doc.length ? [] : tr,
        ),
        livePreview,
        EditorView.updateListener.of((u) => u.docChanged && options.onChange(u.state.doc.toString())),
      ],
    }),
  })
  return { focus: () => view.focus(), destroy: () => view.destroy() }
}
