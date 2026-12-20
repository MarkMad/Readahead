<script lang="ts">
  import { t } from '../i18n'
  import { onMount, untrack } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { hasTag, MAX_TAG_NAME } from './folders'

  // A book's tags (or several books'): every tag in the library as a chip to tap on or off, and a field for a new one.
  let {
    title,
    tags,
    known,
    onSave,
    onCancel,
  }: {
    title: string
    /** The book's tags now. */
    tags: string[]
    /** Every tag in use in the library. */
    known: string[]
    onSave: (tags: string[]) => void
    onCancel: () => void
  } = $props()

  let picked = $state(untrack(() => [...tags]))
  let draft = $state('')
  let field: HTMLInputElement
  const all = $derived([...known, ...picked.filter((t) => !hasTag(known, t))])

  // Focused without scrolling: the dialog is still coming in (from below the screen, on a phone) and the page under it
  // would scroll to bring the field into view.
  onMount(() => {
    if (!all.length) field.focus({ preventScroll: true })
  })

  const toggle = (tag: string) =>
    (picked = hasTag(picked, tag) ? picked.filter((t) => t.toLowerCase() !== tag.toLowerCase()) : [...picked, tag])

  /** Pick what is typed (commas separate several). */
  function addDraft() {
    for (const part of draft.split(',')) {
      const name = part.trim().replace(/\s+/g, ' ')
      if (name && !hasTag(picked, name)) picked = [...picked, all.find((t) => t.toLowerCase() === name.toLowerCase()) ?? name]
    }
    draft = ''
  }

  const save = () => {
    addDraft()
    onSave($state.snapshot(picked))
  }

  /** Enter adds the typed tag; with nothing typed it saves. */
  function key(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    if (draft.trim()) addDraft()
    else save()
  }
</script>

<Dialog {title} onClose={onCancel} action={{ label: t('ui.save'), run: save }}>
  <div class="new filled">
    <Icon name="tag" size={18} />
    <input
      bind:this={field}
      type="text"
      bind:value={draft}
      maxlength={MAX_TAG_NAME}
      placeholder={t('lib.newTag')}
      aria-label={t('lib.newTag')}
      enterkeyhint="done"
      onkeydown={key}
    />
    {#if draft.trim()}
      <button type="button" class="add" aria-label={t('tags.add')} onclick={() => (addDraft(), field.focus())}><Icon name="plus" size={18} /></button>
    {/if}
  </div>

  {#if all.length}
    <div class="group">
      <span class="field-label">{picked.length ? t('lib.tagsPicked', { n: picked.length }) : t('lib.tapToPick')}</span>
      <div class="chips">
        {#each all as tag (tag.toLowerCase())}
          {@const on = hasTag(picked, tag)}
          <button type="button" aria-pressed={on} class:on onclick={() => toggle(tag)}>
            {#if on}<Icon name="check" size={15} />{/if}
            {tag}
          </button>
        {/each}
      </div>
    </div>
  {:else}
    <p class="hint">{t('lib.noTags')}</p>
  {/if}
</Dialog>

<style>
  .new.filled { display: flex; align-items: center; gap: 0.6rem; padding: 0.25rem 0.35rem 0.25rem 0.9rem; color: var(--muted); }
  .new input { flex: 1; min-width: 0; height: 40px; padding: 0; border: none; font: inherit; font-size: 0.98rem; color: var(--fg); background: none; outline: none; }
  .add {
    display: grid; place-items: center; flex-shrink: 0; width: 36px; height: 36px; min-height: 0; padding: 0; border: none; border-radius: 50%;
    color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); animation: pop 160ms ease-out;
  }
  @keyframes pop { from { scale: 0.6; opacity: 0; } }

  .group { display: flex; flex-direction: column; gap: 0.6rem; }
  .chips { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .chips button {
    display: inline-flex; align-items: center; gap: 0.3rem; min-height: 36px; padding: 0 0.9rem; border-radius: 10px; font-size: 0.9rem;
    color: var(--fg); background: none; border: 1px solid color-mix(in srgb, var(--muted) 40%, transparent); overflow-wrap: anywhere;
    transition: background 160ms ease, border-color 160ms ease, color 160ms ease;
  }
  .chips button:hover { background: color-mix(in srgb, var(--fg) 6%, transparent); color: var(--fg); }
  .chips button.on, .chips button.on:hover {
    padding-left: 0.6rem; border-color: transparent; color: color-mix(in srgb, var(--accent) 80%, var(--fg));
    background: color-mix(in srgb, var(--accent) 15%, transparent);
  }
  .hint { margin: 0; color: var(--muted); font-size: 0.88rem; line-height: 1.5; }

  :global(html.mobile) .new input { height: 46px; font-size: 1.05rem; }
  :global(html.mobile) .add { width: 40px; height: 40px; }
  :global(html.mobile) .chips button { min-height: 42px; font-size: 1rem; }
</style>
