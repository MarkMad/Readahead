<script lang="ts">
  import { onMount, untrack } from 'svelte'

  // Where a note is written: Markdown and math, looking finished as they are typed (editor.ts).
  let {
    value = $bindable(''),
    limit = 20000,
    label,
    hint,
    class: cls = '',
  }: {
    value?: string
    /** The most characters that can be typed. */
    limit?: number
    label: string
    hint: string
    class?: string
  } = $props()

  let host: HTMLDivElement

  onMount(() => {
    let editor: { destroy(): void } | null = null
    let gone = false
    const text = untrack(() => value)
    import('./editor').then(({ createNoteEditor }) => {
      if (gone) return
      const made = createNoteEditor(host, { text, limit, label, hint, onChange: (now) => (value = now) })
      editor = made
      made.focus()
    }, (e) => console.error('Could not open the note editor', e))
    return () => {
      gone = true
      editor?.destroy()
    }
  })
</script>

<div class="note-editor {cls}" bind:this={host}></div>

<style>
  .note-editor { min-height: 8.6em; }
  /* The editor has the field's padding inside it, so that a press near the edge still lands in the text. */
  .note-editor:global(.filled) { padding: 0; font-size: 0.92rem; }
  :global(html.mobile) .note-editor:global(.filled) { font-size: 1.05rem; }
</style>
