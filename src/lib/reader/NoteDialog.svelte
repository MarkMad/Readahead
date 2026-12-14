<script lang="ts">
  import { t } from '../i18n'
  import { onMount, untrack } from 'svelte'
  import Modal from '../ui/Modal.svelte'

  // Writing a note on a highlighted passage.
  let {
    quote,
    initial = '',
    onSave,
    onCancel,
  }: {
    quote: string
    initial?: string
    /** An empty note takes the note off. */
    onSave: (note: string) => void
    onCancel: () => void
  } = $props()

  let note = $state(untrack(() => initial))
  let input: HTMLTextAreaElement

  onMount(() => {
    input.focus()
    input.setSelectionRange(note.length, note.length)
  })

  function keydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      onSave(note)
    }
  }
</script>

<Modal title={initial ? t('note.edit') : t('note.add')} onConfirm={() => onSave(note)} {onCancel}>
  <p class="quote">{quote}</p>
  <textarea bind:this={input} bind:value={note} onkeydown={keydown} rows="5" maxlength="5000" placeholder={t('note.placeholder')} aria-label={t('note.label')}></textarea>
</Modal>

<style>
  .quote {
    margin: 0 0 0.7rem; padding-left: 0.6rem; border-left: 3px solid var(--accent); color: var(--muted); font-size: 0.82rem; line-height: 1.4;
    display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  }
  textarea {
    display: block; width: 100%; box-sizing: border-box; resize: vertical; padding: 0.6rem 0.7rem; border-radius: 9px; font: inherit;
    font-size: 0.9rem; line-height: 1.45; color: var(--fg); background: var(--bg); outline: none;
    border: 1px solid color-mix(in srgb, var(--muted) 40%, transparent);
  }
  textarea:focus { border-color: var(--accent); }
  :global(html.mobile) textarea { font-size: 1rem; }
  :global(html.mobile) .quote { font-size: 0.9rem; }
</style>
