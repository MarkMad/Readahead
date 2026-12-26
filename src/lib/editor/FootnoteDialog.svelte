<script lang="ts">
  import { t } from '../i18n'
  import { onMount } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { isLetter } from '../platform/keys'
  import { sanitizePaste } from './bookView'

  // The words of a footnote: paragraphs, with bold and italic. Its number and links are not shown; they are the
  // editor's to keep.
  let { title, words, elsewhere, onSave, onDelete, onClose }: {
    title: string
    /** The paragraphs it has; none for a new one. */
    words: HTMLElement[]
    /** The file it is in, when that is not the chapter being edited. */
    elsewhere?: string
    onSave: (box: HTMLElement) => void
    onDelete?: () => void
    onClose: () => void
  } = $props()

  let box: HTMLDivElement
  let empty = $state(true)
  const look = () => (empty = !box.textContent?.trim())

  onMount(() => {
    if (words.length) box.replaceChildren(...words)
    else box.innerHTML = '<p><br></p>'
    look()
    box.focus()
    document.execCommand('defaultParagraphSeparator', false, 'p')
    document.execCommand('styleWithCSS', false, 'false')
    const range = document.createRange()
    range.selectNodeContents(box.lastElementChild ?? box)
    range.collapse(false)
    const sel = getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
  })

  function style(kind: 'bold' | 'italic') {
    box.focus()
    document.execCommand(kind)
  }
  function onkeydown(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
    const kind = isLetter(e, 'b') ? 'bold' : isLetter(e, 'i') ? 'italic' : null
    if (!kind) return
    e.preventDefault()
    style(kind)
  }
  function onpaste(e: ClipboardEvent) {
    if (!e.clipboardData) return
    e.preventDefault()
    const held = document.createElement('div')
    held.append(sanitizePaste(document, e.clipboardData.getData('text/html'), e.clipboardData.getData('text/plain')))
    document.execCommand('insertHTML', false, held.innerHTML)
  }
</script>

<Dialog {title} {onClose} width={520} action={{ label: t('ui.save'), run: () => onSave(box), disabled: empty }}>
  <div class="wrap">
    <div class="tools">
      <button title="{t('editor.bold')} (Ctrl+B)" aria-label={t('editor.bold')} onmousedown={(e) => e.preventDefault()} onclick={() => style('bold')}><strong>B</strong></button>
      <button title="{t('editor.italic')} (Ctrl+I)" aria-label={t('editor.italic')} onmousedown={(e) => e.preventDefault()} onclick={() => style('italic')}><em>I</em></button>
      {#if onDelete}
        <button class="delete" onclick={onDelete}><Icon name="trash" size={14} /> {t('editor.footnoteDelete')}</button>
      {/if}
    </div>
    <div
      bind:this={box}
      class="filled box"
      class:empty
      contenteditable="true"
      role="textbox"
      tabindex="0"
      aria-multiline="true"
      aria-label={t('editor.footnoteText')}
      data-hint={t('editor.footnoteText')}
      oninput={look}
      {onkeydown}
      {onpaste}
    ></div>
    {#if elsewhere}<p class="where">{t('editor.footnoteElsewhere', { file: elsewhere })}</p>{/if}
  </div>
</Dialog>

<style>
  /* (pre-wrap: else a space typed at an end is written as a non-breaking one.) */
  .wrap { display: flex; flex-direction: column; gap: 0.5rem; }
  .tools { display: flex; align-items: center; gap: 0.2rem; }
  .tools button {
    display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; min-width: 32px; height: 32px; min-height: 0; padding: 0 0.5rem;
    border: none; border-radius: 8px; font-family: Georgia, 'Times New Roman', serif; font-size: 0.95rem; color: var(--fg); background: none;
  }
  .tools button:hover { background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .tools .delete { margin-left: auto; padding: 0 0.75rem; border-radius: 999px; font-family: inherit; font-size: 0.82rem; color: var(--danger); }
  .tools .delete:hover { background: color-mix(in srgb, var(--danger) 10%, transparent); }
  .box { position: relative; min-height: 7.5em; max-height: 45vh; overflow-y: auto; line-height: 1.5; white-space: pre-wrap; cursor: text; overflow-wrap: anywhere; }
  .box.empty::before { content: attr(data-hint); position: absolute; color: var(--muted); pointer-events: none; }
  .box :global(p) { margin: 0 0 0.5em; }
  .box :global(p:last-child) { margin-bottom: 0; }
  .box :global(a) { color: var(--accent); text-decoration: underline; }
  .where { margin: 0; font-size: 0.8rem; color: var(--muted); }
</style>
