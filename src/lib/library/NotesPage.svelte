<script lang="ts" module>
  // Books start folded; these are the ones the reader has opened. Kept for the session, so coming back from a book or
  // its page finds the notes as they were.
  let opened = $state(new Set<string>())
</script>

<script lang="ts">
  import { t, locale } from '../i18n'
  import { onMount } from 'svelte'
  import { slide } from 'svelte/transition'
  import { animDuration } from '../ui/motion'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import QuoteCardDialog from '../ui/QuoteCardDialog.svelte'
  import type { QuoteCardData } from '../ui/quoteCard'
  import { listAllHighlights, deleteHighlight, colorValue, type NoteEntry } from '../reader/highlights'
  import { coverUrl, type Book } from './library'
  import Icon from '../ui/Icon.svelte'
  import Signs from '../plugins/Signs.svelte'
  import NoteView from '../notes/NoteView.svelte'
  import { ControlsRow, IconButton, PillSelect, SearchBox } from '../ui'
  import { exportNotes } from './exportNotes.svelte'
  import BookActions from './BookActions.svelte'
  import { isMobile } from '../platform/platform'
  import { bookMenu, openMenuAtPointer, toggleMenuAtButton } from '../ui/menuState.svelte'

  let {
    books,
    onOpen,
    onView,
    syncOn = false,
    onRemove,
    onSync,
    onMove,
    onTags,
    onShare,
    onMarkRead,
    count = $bindable(0),
  }: {
    books: Book[]
    onOpen: (b: Book, at?: string) => void
    /** Open the book's page. */
    onView: (b: Book) => void
    // The book's menu, as in the library (BookActions).
    syncOn?: boolean
    onRemove: (b: Book, everywhere?: boolean) => void
    onSync: (b: Book, enabled: boolean) => void
    onMove: (b: Book) => void
    onTags: (b: Book) => void
    onShare: (b: Book) => void
    /** Mark it read or unread. */
    onMarkRead: (b: Book, read: boolean) => void
    count?: number
  } = $props()

  let notes = $state<NoteEntry[]>([])
  let loaded = $state(false)
  let query = $state('')
  let mode = $state<'books' | 'newest'>('books')
  const MODES = [
    { id: 'books', label: t('notesPage.byBook') },
    { id: 'newest', label: t('notesPage.newest') },
  ] as const

  onMount(async () => {
    notes = await listAllHighlights()
    loaded = true
  })

  function toggle(id: string) {
    const next = new Set(opened)
    next.has(id) ? next.delete(id) : next.add(id)
    opened = next
  }

  /** What the confirmation is asking about, or null when it is closed. */
  let pending = $state<{ kind: 'note'; note: NoteEntry } | { kind: 'book'; book: Book; count: number } | null>(null)
  let quoting = $state<QuoteCardData | null>(null)
  const askDeleteAll = (g: { book: Book; notes: NoteEntry[] }) => (pending = { kind: 'book', book: g.book, count: g.notes.length })

  async function confirmDelete() {
    const p = pending
    pending = null
    if (!p) return
    if (p.kind === 'note') {
      await deleteHighlight(p.note.bookId, p.note.cfi)
      notes = notes.filter((x) => !(x.bookId === p.note.bookId && x.cfi === p.note.cfi))
    } else {
      const mine = notes.filter((x) => x.bookId === p.book.id)
      await Promise.all(mine.map((x) => deleteHighlight(x.bookId, x.cfi)))
      notes = notes.filter((x) => x.bookId !== p.book.id)
    }
  }

  const excerpt = (t: string) => (t.length > 140 ? t.slice(0, 140).trimEnd() + '…' : t)

  const byId = $derived(new Map(books.map((b) => [b.id, b])))

  /** Notes of books still in the library that match the search (the text, or the book's title or author). */
  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase()
    return notes.filter((n) => {
      const b = byId.get(n.bookId)
      if (!b) return false
      return !q || `${n.text} ${n.note ?? ''} ${b.title} ${b.author}`.toLowerCase().includes(q)
    })
  })

  // The title bar above shows how many.
  $effect(() => {
    count = shown.length
  })

  /** One group per book, the book with the newest note first; within a book, in reading order. */
  const groups = $derived.by(() => {
    const map = new Map<string, NoteEntry[]>()
    for (const n of shown) (map.get(n.bookId) ?? map.set(n.bookId, []).get(n.bookId)!).push(n)
    return [...map.entries()].map(([id, list]) => ({
      book: byId.get(id)!,
      notes: [...list].sort((a, b) => (a.progress ?? 0) - (b.progress ?? 0) || a.createdAt - b.createdAt),
    }))
  })

  const percent = (n: NoteEntry) => (n.progress == null ? '' : `${Math.round(n.progress * 100)}%`)
  const day = (ms: number) => new Date(ms).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
</script>

{#snippet note(n: NoteEntry, showBook: boolean)}
  {@const b = byId.get(n.bookId)!}
  <li>
    <div class="entry">
    <button class="note" onclick={() => onOpen(b, n.cfi)}>
      <span class="quote" class:underline={n.style === 'underline' || n.style === 'squiggly'} class:wavy={n.style === 'squiggly'} style="--c: {colorValue(n.color)}">{n.text}</span>
      {#if n.note}<span class="written"><NoteView text={n.note} /></span>{/if}
      <span class="meta">
        {#if showBook}<span class="where">{b.title}</span>{/if}
        {#if percent(n)}<span>{percent(n)}</span>{/if}
        <span>{day(n.createdAt)}</span>
      </span>
    </button>
    <Signs bookId={n.bookId} cfi={n.cfi} />
    </div>
    <span class="del">
      <IconButton
        icon="share"
        size={16}
        label={t('quote.shareAction')}
        onclick={() => (quoting = { text: n.text, title: b.title, author: b.author, coverUrl: coverUrl(b) })}
      />
      <IconButton icon="trash" size={16} danger label={t('notesPage.deleteNote')} onclick={() => (pending = { kind: 'note', note: n })} />
    </span>
  </li>
{/snippet}

<section class="notes">
  {#if loaded && !notes.length}
    <p class="empty">{t('notesPage.empty')}</p>
  {:else if loaded}
    <ControlsRow>
      {#snippet search()}
        <SearchBox bind:query placeholder={t('notesPage.search')} label={t('notesPage.searchLabel')} />
      {/snippet}
      <PillSelect bind:value={mode} options={MODES} label={t('notesPage.group')} />
      {#snippet tools()}
        <IconButton icon="upload" label={t('export.title')} onclick={() => exportNotes(books, true)} />
        {#if mode === 'books' && groups.length > 1}
          {@const all = opened.size >= groups.length}
          <IconButton
            icon={all ? 'fold' : 'unfold'}
            label={all ? t('notesPage.collapseAll') : t('notesPage.expandAll')}
            onclick={() => (opened = all ? new Set() : new Set(groups.map((g) => g.book.id)))}
          />
        {/if}
      {/snippet}
    </ControlsRow>

    {#if !shown.length}
      <p class="empty">{t('notesPage.noMatch')}</p>
    {:else if mode === 'books'}
      {#each groups as g (g.book.id)}
        {@const open = !!query.trim() || opened.has(g.book.id)}
        <div class="group">
          <!-- svelte-ignore a11y_no_static_element_interactions (the right click only opens the menu the ⋯ button also opens) -->
          <div class="head" data-book={g.book.id} oncontextmenu={(e) => openMenuAtPointer(g.book.id, e)}>
            <button class="fold" aria-expanded={open} aria-label={open ? t('notesPage.hide') : t('notesPage.show')} onclick={() => toggle(g.book.id)}>
              <span class="chev" class:open><Icon name="chevron" size={16} /></span>
            </button>
            <button class="book" title={t('card.about', { title: g.book.title })} onclick={() => onView(g.book)}>
              <span class="cover">
                {#if coverUrl(g.book)}<img src={coverUrl(g.book)} alt="" />{:else}<span class="ph"><Icon name="book" size={18} /></span>{/if}
              </span>
              <span class="titles">
                <span class="title">{g.book.title}</span>
                <span class="author">{g.book.author || t('card.unknownAuthor')}</span>
              </span>
            </button>
            <button class="count" aria-expanded={open} title={open ? t('notesPage.hide') : t('notesPage.show')} onclick={() => toggle(g.book.id)}>{g.notes.length}</button>
            <!-- A phone has these two in the menu: beside the title they left no room for it. -->
            {#if !isMobile}
              <IconButton icon="play" size={15} label={t('notesPage.openBook')} onclick={() => onOpen(g.book)} />
              <IconButton icon="trash" size={16} danger label={t('notesPage.deleteBookNotes')} onclick={() => askDeleteAll(g)} />
            {/if}
            <span class="more"><IconButton icon="more" size={16} label={t('card.more')} onclick={(e) => toggleMenuAtButton(g.book.id, e)} /></span>
            {#if bookMenu.id === g.book.id}
              <BookActions book={g.book} {syncOn} selectable={false} {onOpen} {onRemove} {onSync} {onMove} {onTags} {onShare} {onMarkRead} onDeleteNotes={isMobile ? () => askDeleteAll(g) : undefined} />
            {/if}
          </div>
          {#if open}
            <ul transition:slide={{ duration: animDuration(220) }}>
              {#each g.notes as n (n.cfi)}{@render note(n, false)}{/each}
            </ul>
          {/if}
        </div>
      {/each}
    {:else}
      <ul class="flat">
        {#each shown as n (n.bookId + n.cfi)}{@render note(n, true)}{/each}
      </ul>
    {/if}
  {/if}
</section>

{#if pending}
  <ConfirmDialog
    title={pending.kind === 'note' ? t('notesPage.deleteNoteQ') : t('notesPage.deleteBookNotesQ')}
    message={pending.kind === 'note'
      ? t('notesPage.deleteNoteMsg', { text: excerpt(pending.note.text) })
      : t('notesPage.deleteBookNotesMsg', { n: pending.count, title: pending.book.title })}
    onConfirm={confirmDelete}
    onCancel={() => (pending = null)}
  />
{/if}

{#if quoting}
  <QuoteCardDialog quote={quoting} onClose={() => (quoting = null)} />
{/if}

<style>
  .notes { max-width: 820px; margin: 0 auto; }
  .count { color: var(--muted); font-size: 0.85rem; font-family: system-ui, sans-serif; font-variant-numeric: tabular-nums; }

  .group { margin-bottom: 1.6rem; }
  .head { display: flex; align-items: center; gap: 0.15rem; margin-bottom: 0.35rem; }
  .fold { display: grid; place-items: center; width: 32px; height: 50px; padding: 0; border: none; border-radius: 10px; }
  .book {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.75rem; padding: 0.4rem 0.5rem; border: none; border-radius: 10px;
    text-align: left;
  }
  .chev { display: grid; place-items: center; color: var(--muted); transition: transform 220ms ease; }
  .chev.open { transform: rotate(90deg); }
  .fold:hover, .book:hover, button.count:hover { background: color-mix(in srgb, var(--fg) 7%, transparent); color: var(--fg); }
  /* The book's name reads as a way to its page. */
  .book:hover .title { text-decoration: underline; text-underline-offset: 3px; }
  .cover { display: contents; }
  button.count { min-width: 32px; height: 36px; padding: 0 0.4rem; border: none; border-radius: 10px; }
  .book img, .ph { width: 34px; height: 50px; border-radius: 4px; object-fit: cover; flex-shrink: 0; }
  .ph { display: grid; place-items: center; background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--muted); }
  .titles { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .author { font-size: 0.8rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.2rem; }
  li { position: relative; display: flex; align-items: flex-start; gap: 0.15rem; }
  .entry { flex: 1; min-width: 0; }
  /* With a mouse the note actions wait for the pointer; on a touch screen they are always there. */
  li .del { display: flex; align-items: center; gap: 0.1rem; margin-top: 0.4rem; opacity: 0; transition: opacity 100ms ease; }
  li:hover .del, li .del:focus-within { opacity: 1; }
  .note {
    display: flex; flex-direction: column; gap: 0.35rem; width: 100%; padding: 0.6rem 0.75rem; border: none; border-radius: 10px;
    text-align: left; color: var(--fg);
  }
  .note:hover { background: color-mix(in srgb, var(--fg) 7%, transparent); color: var(--fg); }
  /* The passage is marked the way it is in the book. */
  .written { overflow-wrap: anywhere; line-height: 1.45; padding-left: 0.6rem; border-left: 2px solid var(--accent); }
  .quote { line-height: 1.45; padding: 0.05rem 0.25rem; border-radius: 3px; width: fit-content; max-width: 100%; }
  .quote:not(.underline) { background: color-mix(in srgb, var(--c) 32%, transparent); box-decoration-break: clone; -webkit-box-decoration-break: clone; }
  .quote.underline { text-decoration: underline; text-decoration-color: var(--c); text-decoration-thickness: 2px; text-underline-offset: 3px; padding-left: 0; }
  .quote.wavy { text-decoration-style: wavy; text-decoration-thickness: 1.5px; }
  .meta { display: flex; flex-wrap: wrap; gap: 0.2rem 0.8rem; font-size: 0.75rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .where { font-weight: 600; }
  .empty { margin: 3rem 1rem; text-align: center; color: var(--muted); line-height: 1.5; }

  /* A long title takes two lines. */
  :global(html.mobile) .title { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; white-space: normal; overflow-wrap: anywhere; line-height: 1.25; }
  :global(html.mobile) .note { padding: 0.8rem; font-size: 1rem; }
  :global(html.mobile) li .del { opacity: 1; }
  :global(html.mobile) .meta { font-size: 0.85rem; }
  :global(html.mobile) .book img, :global(html.mobile) .ph { width: 40px; height: 58px; }
</style>
