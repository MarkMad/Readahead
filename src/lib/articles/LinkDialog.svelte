<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import { t } from '../i18n'
  import type { Book } from '../library/library'
  import Dialog from '../ui/Dialog.svelte'
  import { addFromLink, type Progress } from './article'
  import { addressIn } from './link'

  // Adding the article (or the book) at an address: to read now, or later.
  let { onAdded, onClose }: { onAdded: (book: Book, isNew: boolean, read: boolean) => unknown; onClose: () => void } = $props()

  let typed = $state('')
  let error = $state('')
  /** What is being done with it, while it is. */
  let busy = $state<{ read: boolean; pictures: Progress | null } | null>(null)
  let input: HTMLInputElement
  let gone = false

  // Without scrolling: the dialog is still coming in from below the screen on a phone.
  onMount(() => input.focus({ preventScroll: true }))
  onDestroy(() => (gone = true))

  async function add(read: boolean) {
    if (busy) return
    const address = addressIn(typed)
    if (!address) return void (error = t('article.bad'))
    error = ''
    busy = { read, pictures: null }
    try {
      const added = await addFromLink(address, (pictures) => busy && (busy.pictures = pictures), () => gone)
      if (added && !gone) await onAdded(added.book, added.isNew, read)
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    } finally {
      busy = null
    }
  }
</script>

<Dialog title={t('article.title')} compact width={440} {onClose} action={{ label: t('article.read'), run: () => add(true), disabled: !typed.trim() || !!busy }}>
  <div class="field">
    <input
      class="filled"
      class:bad={error}
      type="url"
      inputmode="url"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      bind:this={input}
      bind:value={typed}
      readonly={!!busy}
      oninput={() => (error = '')}
      onkeydown={(e) => e.key === 'Enter' && !e.ctrlKey && (e.preventDefault(), typed.trim() && add(true))}
      placeholder="https://…"
      aria-label={t('article.link')}
      enterkeyhint="go"
    />
    {#if error}
      <p class="error" role="alert">{error}</p>
    {:else if busy}
      <p role="status">{busy.pictures?.total ? t('article.pictures', { n: busy.pictures.done, total: busy.pictures.total }) : t('article.getting')}</p>
      <progress max={busy.pictures?.total || undefined} value={busy.pictures?.total ? busy.pictures.done : undefined} aria-label={t('article.getting')}></progress>
    {:else}
      <p>{t('article.about')}</p>
    {/if}
    <button class="later" disabled={!typed.trim() || !!busy} onclick={() => add(false)}>{t('article.later')}</button>
  </div>
</Dialog>

<style>
  .field { display: flex; flex-direction: column; gap: 0.55rem; }
  .field .filled.bad { box-shadow: var(--mark) var(--danger); }
  p { margin: 0; padding-left: 0.2rem; font-size: 0.82rem; line-height: 1.4; color: var(--muted); }
  .error { color: var(--danger); }
  progress { width: 100%; height: 4px; accent-color: var(--accent); }
  .later { align-self: flex-start; padding: 0.35rem 0.2rem; border: none; background: none; font-size: 0.88rem; color: var(--accent); }
  .later:disabled { opacity: 0.45; }
</style>
