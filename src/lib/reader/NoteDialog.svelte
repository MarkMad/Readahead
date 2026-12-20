<script lang="ts">
  import { t } from '../i18n'
  import { onMount, untrack } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'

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
    input.focus({ preventScroll: true })
    input.setSelectionRange(note.length, note.length)
  })
</script>

<Dialog title={initial ? t('note.edit') : t('note.add')} compact width={420} onClose={onCancel} action={{ label: t('ui.save'), run: () => onSave(note) }}>
  <p class="quote">{quote}</p>
  <textarea class="filled" bind:this={input} bind:value={note} rows="5" maxlength="5000" placeholder={t('note.placeholder')} aria-label={t('note.label')}></textarea>
</Dialog>

<style>
  .quote {
    margin: 0; padding-left: 0.6rem; border-left: 3px solid var(--accent); color: var(--muted); font-size: 0.84rem; line-height: 1.4;
    display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  }
  textarea { resize: vertical; line-height: 1.45; }
  :global(html.mobile) .quote { font-size: 0.9rem; }
</style>
