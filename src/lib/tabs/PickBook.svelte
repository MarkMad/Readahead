<script lang="ts">
  import { onMount } from 'svelte'
  import { t } from '../i18n'
  import { coverUrl, titleHue, type Book } from '../library/library'
  import { visibleBooks } from '../library/libraryView'
  import { pins } from '../library/pins.svelte'
  import { isMobile } from '../platform/platform'
  import { SearchBox } from '../ui'
  import Dialog from '../ui/Dialog.svelte'
  import { openIn } from './tabList'
  import { allBooks, learnAgain, tabs } from './tabs.svelte'

  // Another book from the library, picked over the one being read: for a new tab, or to go beside it.
  let { title, onPick, onClose }: { title: string; onPick: (book: Book) => void; onClose: () => void } = $props()

  /** A long library is searched, not scrolled to its end. */
  const MOST = 80
  let query = $state('')
  const open = $derived(openIn(tabs.now))
  const found = $derived(visibleBooks(allBooks(), query, 'recent', pins.ids).slice(0, MOST))
  let list: HTMLElement

  onMount(() => {
    void learnAgain().catch(console.error) // how far each has been read
    // A phone's keyboard would cover half of the books.
    if (!isMobile) list.closest('.pick')?.querySelector('input')?.focus({ preventScroll: true })
  })

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.target as Element).matches('input') && found[0]) {
      e.preventDefault()
      onPick(found[0])
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const rows = [...list.querySelectorAll<HTMLElement>('button')]
      const at = rows.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)
      e.preventDefault()
      if (at < 0) list.closest('.pick')?.querySelector('input')?.focus()
      else rows[at]?.focus()
    }
  }
</script>

<Dialog {title} width={520} {onClose}>
  <!-- svelte-ignore a11y_no_static_element_interactions (the arrow keys go through the list) -->
  <div class="pick" {onkeydown}>
    <div class="find"><SearchBox bind:query label={t('lib.searchLabel')} /></div>
    <div class="list" bind:this={list}>
      {#each found as book (book.id)}
        {@const url = coverUrl(book)}
        <button onclick={() => onPick(book)}>
          {#if url}<img src={url} alt="" loading="lazy" />{:else}<i style:background="hsl({titleHue(book.title)} 35% 45%)"></i>{/if}
          <span class="names"><span>{book.title}</span><small>{book.author}</small></span>
          <small class="end">{open.includes(book.id) ? t('tab.isOpen') : book.lastReadAt ? `${Math.round(book.progress * 100)}%` : book.format.toUpperCase()}</small>
        </button>
      {:else}
        <p>{t('lib.noMatch')}</p>
      {/each}
    </div>
  </div>
</Dialog>

<style>
  /* One height, however many are found: a card that shrank under the search would move as it is typed in. */
  .pick { display: flex; flex-direction: column; gap: 0.6rem; min-height: min(62vh, 480px); }
  .find { position: sticky; top: -0.4rem; z-index: 1; padding: 0.4rem 0 0.2rem; background: color-mix(in srgb, var(--fg) 4%, var(--bg)); }
  .find :global(.search) { width: 100%; max-width: none; box-sizing: border-box; }
  .list { display: flex; flex-direction: column; margin: 0 -0.5rem; }
  .list button { display: flex; align-items: center; gap: 0.8rem; padding: 0.45rem 0.5rem; border: none; border-radius: 10px; text-align: left; color: var(--fg); background: none; }
  @media (hover: hover) { .list button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 7%, transparent); } }
  .list button:focus-visible { outline: none; background: color-mix(in srgb, var(--accent) 14%, transparent); }
  img, i { flex-shrink: 0; width: 32px; height: 46px; border-radius: 4px; object-fit: cover; }
  .names { display: flex; flex: 1; flex-direction: column; gap: 0.1rem; min-width: 0; }
  .names > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .names span { font-size: 0.92rem; font-weight: 550; }
  small { color: var(--muted); font-size: 0.8rem; }
  .end { flex-shrink: 0; font-variant-numeric: tabular-nums; }
  p { margin: 2rem 0; text-align: center; color: var(--muted); }
  :global(html.mobile) .find { background: var(--bg); }
  :global(html.mobile) .names span { font-size: 1rem; }
  :global(html.mobile) small { font-size: 0.88rem; }
</style>
