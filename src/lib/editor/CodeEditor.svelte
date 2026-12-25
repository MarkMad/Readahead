<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte'
  import type { EditorView } from '@codemirror/view'
  import type { Lang } from './codemirror'

  // The code of one file of the book, in CodeMirror: coloured, with line numbers, folding, search (Ctrl+F) and its own
  // undo. A change made from outside (an edit in the preview) replaces the text and can be undone like any other.
  let { text, lang, onChange }: { text: string; lang: Lang; onChange: (text: string) => void } = $props()

  let host: HTMLDivElement
  let view: EditorView | null = null
  let cm: typeof import('./codemirror') | null = null
  /** While a change from outside is put in: it is not one typed here. */
  let taking = false

  onMount(async () => {
    cm = await import('./codemirror')
    view = cm.createEditor(host, untrack(() => text), lang, (t) => taking || onChange(t))
  })
  onDestroy(() => view?.destroy())

  $effect(() => {
    // The editor has one kind of line break: a file with Windows ones is not a change by itself.
    const next = text.replace(/\r\n?/g, '\n')
    if (!view || next === view.state.doc.toString()) return
    taking = true
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } })
    taking = false
  })

  export const undo = () => view && cm?.undo(view)
  export const redo = () => view && cm?.redo(view)
  export const search = () => view && cm?.openSearchPanel(view)
  /** Show and select the first place `needle` is written, from `from` on. */
  export function find(needle: string, from = 0) {
    if (!view || !cm || !needle) return
    const at = view.state.doc.toString().indexOf(needle, from)
    if (at >= 0) cm.reveal(view, at, at + needle.length)
  }
  export const focus = () => view?.focus()
</script>

<div class="code" bind:this={host}></div>

<style>
  .code { height: 100%; min-height: 0; overflow: hidden; }
  .code :global(.cm-editor) { height: 100%; }
  .code :global(.cm-editor.cm-focused) { outline: none; }
</style>
