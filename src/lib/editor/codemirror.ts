// CodeMirror and its languages, in a chunk of their own: loaded only when a book is opened for editing, or the boxes for
// the reader's own CSS are on show.
import { basicSetup, minimalSetup } from 'codemirror'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { EditorState, type Extension } from '@codemirror/state'
import { indentWithTab, redo, undo } from '@codemirror/commands'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { openSearchPanel } from '@codemirror/search'
import { tags } from '@lezer/highlight'
import { html } from '@codemirror/lang-html'
import { xml } from '@codemirror/lang-xml'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'

export type Lang = 'html' | 'xml' | 'css' | 'md' | 'txt'

export { EditorView, undo, redo, openSearchPanel }

// The app's colours rather than a theme of CodeMirror's own, so it follows light, dark and sepia alike. A colour mixed
// with the text's comes out darker on a light page and lighter on a dark one.
const tint = (hue: string) => `color-mix(in srgb, ${hue} 72%, var(--fg))`
const look = EditorView.theme({
  '&': { height: '100%', color: 'var(--fg)', backgroundColor: 'transparent', fontSize: '0.9rem' },
  '.cm-scroller': { fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, monospace', lineHeight: '1.55' },
  '.cm-content': { caretColor: 'var(--accent)', padding: '0.6rem 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'color-mix(in srgb, var(--fg) 35%, transparent)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--fg) 4%, transparent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 28%, transparent) !important',
  },
  '.cm-matchingBracket': { backgroundColor: 'color-mix(in srgb, var(--accent) 22%, transparent)', outline: 'none' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, #f5c542 40%, transparent)' },
  '.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, #f5a742 70%, transparent)' },
  '.cm-panels': { color: 'var(--fg)', backgroundColor: 'color-mix(in srgb, var(--fg) 5%, var(--bg))', borderColor: 'transparent' },
  '.cm-panel input, .cm-panel button': { font: 'inherit', fontSize: '0.85rem', color: 'var(--fg)' },
  '.cm-tooltip': { color: 'var(--fg)', backgroundColor: 'var(--bg)', border: '1px solid color-mix(in srgb, var(--fg) 15%, transparent)' },
  '.cm-foldPlaceholder': { color: 'var(--muted)', backgroundColor: 'color-mix(in srgb, var(--fg) 8%, transparent)', border: 'none' },
})
const colours = HighlightStyle.define([
  { tag: [tags.tagName, tags.angleBracket, tags.className, tags.labelName], color: tint('#c2410c') },
  { tag: tags.attributeName, color: tint('#15803d') },
  { tag: [tags.attributeValue, tags.string], color: tint('#1d4ed8') },
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [tags.propertyName, tags.keyword], color: tint('#7c3aed') },
  { tag: [tags.number, tags.unit, tags.color], color: tint('#b45309') },
  { tag: [tags.heading], color: tint('#c2410c'), fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: [tags.link, tags.url], color: tint('#1d4ed8') },
  { tag: tags.processingInstruction, color: 'var(--muted)' },
])

const language = (lang: Lang): Extension => (lang === 'html' ? html() : lang === 'xml' ? xml() : lang === 'css' ? css() : lang === 'md' ? markdown() : [])

/** A box in a form: no line numbers, folding or search, and Tab goes on to the next control. */
export interface Field {
  /** What it is for, read out by screen readers. */
  label: string
  placeholder?: string
}
const fieldLook = EditorView.theme({
  '&': { fontSize: 'inherit' },
  '.cm-scroller': { lineHeight: '1.45' },
  '.cm-content': { padding: '0.5rem 0' },
  '.cm-line': { padding: '0 0.5rem' },
  '.cm-placeholder': { color: 'var(--muted)' },
})
const asField = ({ label, placeholder: hint }: Field): Extension => [
  minimalSetup,
  fieldLook,
  EditorView.contentAttributes.of({ 'aria-label': label }),
  hint ? placeholder(hint) : [],
]

export function createEditor(parent: HTMLElement, text: string, lang: Lang, onChange: (text: string) => void, field?: Field): EditorView {
  return new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        field ? asField(field) : [basicSetup, keymap.of([indentWithTab])],
        // A book's lines are paragraphs: wrapped to the width, not scrolled sideways.
        EditorView.lineWrapping,
        look,
        syntaxHighlighting(colours),
        language(lang),
        EditorView.updateListener.of((u) => u.docChanged && onChange(u.state.doc.toString())),
      ],
    }),
  })
}

/** Put the cursor at `offset` and bring it into sight. */
export function reveal(view: EditorView, from: number, to = from) {
  view.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: 'center' }) })
}
