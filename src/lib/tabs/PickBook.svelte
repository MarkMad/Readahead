<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import { t } from '../i18n'
  import { coverUrl, importBook, readMetadata, titleHue, type Book } from '../library/library'
  import { visibleBooks } from '../library/libraryView'
  import { failure, pickFiles, supported } from '../library/pickFiles'
  import { pins } from '../library/pins.svelte'
  import { isMobile } from '../platform/platform'
  import { SearchBox } from '../ui'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { tabsOf } from './tabList'
  import { allBooks, bookOf, learnAgain, tabs } from './tabs.svelte'

  // Another book, picked over the one being read: for a new tab, or to go beside it. One from the library, or a file, which
  // is added to the library.
  let {
    title,
    onPick,
    onClose,
  }: {
    title: string
    /** `copy`: in one more tab, though it has one. */
    onPick: (book: Book, copy?: boolean) => void
    onClose: () => void
  } = $props()

  /** A long library is searched, not scrolled to its end. */
  const MOST = 80
  let query = $state('')
  const isOpen = (book: Book) => tabsOf(tabs.now, book.id).length > 0
  const found = $derived(visibleBooks(allBooks(), query, 'recent', pins.ids).slice(0, MOST))
  let list: HTMLElement

  onMount(() => {
    void learnAgain().catch(console.error) // how far each has been read
    // A phone's keyboard would cover half of the books.
    if (!isMobile) list.closest('.pick')?.querySelector('input')?.focus({ preventScroll: true })
  })

  /** Its title and cover are nice to have before it opens, but not worth a long wait: some books take their time. */
  const PATIENCE_MS = 4000
  let adding = $state(false)
  let problem = $state('')
  let closed = false
  onDestroy(() => (closed = true))

  async function fromFile() {
    const [path] = await pickFiles(false)
    if (!path || adding) return
    problem = ''
    if (!supported([path]).length) return void (problem = t('home.noSupported'))
    adding = true
    try {
      const { book, isNew } = await importBook(path)
      if (isNew) {
        const read = readMetadata(book).then(learnAgain)
        read.catch(console.error)
        await Promise.race([read, new Promise((go) => setTimeout(go, PATIENCE_MS))])
      }
      // Closed meanwhile: the book is in the library, and that is all.
      if (!closed) onPick(bookOf(book.id) ?? book)
    } catch (e) {
      console.error(e)
      problem = t('home.failed', { list: failure(path, e) })
    } finally {
      adding = false
    }
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.target as Element).matches('input') && found[0]) {
      e.preventDefault()
      onPick(found[0])
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const rows = [...list.querySelectorAll<HTMLElement>('.go')]
      const at = rows.findIndex((row) => row.parentElement!.contains(document.activeElement)) + (e.key === 'ArrowDown' ? 1 : -1)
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
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    <div class="list" bind:this={list}>
      <div class="line">
        <button class="go" disabled={adding} onclick={fromFile}>
          <i class="file"><Icon name="upload" size={16} /></i>
          <span class="names"><span>{adding ? t('home.importing', { n: 1 }) : t('tab.openFile')}</span></span>
        </button>
      </div>
      {#each found as book (book.id)}
        {@const url = coverUrl(book)}
        <div class="line">
          <button class="go" onclick={() => onPick(book)}>
            {#if url}<img src={url} alt="" loading="lazy" />{:else}<i style:background="hsl({titleHue(book.title)} 35% 45%)"></i>{/if}
            <span class="names"><span>{book.title}</span><small>{book.author}</small></span>
            <small class="end">{isOpen(book) ? t('tab.isOpen') : book.lastReadAt ? `${Math.round(book.progress * 100)}%` : book.format.toUpperCase()}</small>
          </button>
          {#if isOpen(book)}
            <button class="copy" aria-label="{t('tab.openCopy')}: {book.title}" title={t('tab.openCopy')} onclick={() => onPick(book, true)}><Icon name="copy" size={17} /></button>
          {/if}
        </div>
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
  .line { display: flex; align-items: center; gap: 0.2rem; }
  .list button { display: flex; align-items: center; border: none; border-radius: 10px; color: var(--fg); background: none; }
  .go { flex: 1; gap: 0.8rem; min-width: 0; padding: 0.45rem 0.5rem; text-align: left; }
  .list .copy { flex-shrink: 0; justify-content: center; width: 40px; height: 40px; padding: 0; color: var(--muted); }
  @media (hover: hover) { .list button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 7%, transparent); } }
  .list button:focus-visible { outline: none; background: color-mix(in srgb, var(--accent) 14%, transparent); }
  img, i { flex-shrink: 0; width: 32px; height: 46px; border-radius: 4px; object-fit: cover; }
  .names { display: flex; flex: 1; flex-direction: column; gap: 0.1rem; min-width: 0; }
  .names > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .names span { font-size: 0.92rem; font-weight: 550; }
  small { color: var(--muted); font-size: 0.8rem; }
  .end { flex-shrink: 0; font-variant-numeric: tabular-nums; }
  .file { display: grid; place-items: center; box-sizing: border-box; border: 1.5px dashed color-mix(in srgb, var(--fg) 28%, transparent); color: var(--muted); }
  .problem { margin: 0; text-align: left; font-size: 0.86rem; color: var(--danger, #d33); }
  p { margin: 2rem 0; text-align: center; color: var(--muted); }
  :global(html.mobile) .find { background: var(--bg); }
  :global(html.mobile) .names span { font-size: 1rem; }
  :global(html.mobile) small { font-size: 0.88rem; }
</style>
