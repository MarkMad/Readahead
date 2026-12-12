<script lang="ts">
  import { onMount } from 'svelte'
  import { slide } from 'svelte/transition'
  import { settings } from '../settings/settings.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import { listAllHighlights, deleteHighlight, colorValue, type NoteEntry } from '../reader/highlights'
  import { coverUrl, type Book } from './library'
  import Icon from '../ui/Icon.svelte'
  import { ControlsRow, IconButton, PillSelect, SearchBox } from '../ui'
  import { exportNotes } from './exportNotes.svelte'

  let {
    books,
    onOpen,
    count = $bindable(0),
  }: { books: Book[]; onOpen: (b: Book, at?: string) => void; count?: number } = $props()

  let notes = $state<NoteEntry[]>([])
  let loaded = $state(false)
  let query = $state('')
  let mode = $state<'books' | 'newest'>('books')
  const MODES = [
    { id: 'books', label: 'By book' },
    { id: 'newest', label: 'Newest first' },
  ] as const

  onMount(async () => {
    notes = await listAllHighlights()
    loaded = true
  })

  // Books start folded; these are the ones the reader has opened. Kept for the session, so coming back from reading
  // finds the page as it was.
  let opened = $state(new Set<string>())
  function toggle(id: string) {
    const next = new Set(opened)
    next.has(id) ? next.delete(id) : next.add(id)
    opened = next
  }

  /** What the confirmation is asking about, or null when it is closed. */
  let pending = $state<{ kind: 'note'; note: NoteEntry } | { kind: 'book'; book: Book; count: number } | null>(null)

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
  const day = (ms: number) => new Date(ms).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })
</script>

{#snippet note(n: NoteEntry, showBook: boolean)}
  {@const b = byId.get(n.bookId)!}
  <li>
    <button class="note" onclick={() => onOpen(b, n.cfi)}>
      <span class="quote" class:underline={n.style === 'underline'} style="--c: {colorValue(n.color)}">{n.text}</span>
      {#if n.note}<span class="written">{n.note}</span>{/if}
      <span class="meta">
        {#if showBook}<span class="where">{b.title}</span>{/if}
        {#if percent(n)}<span>{percent(n)}</span>{/if}
        <span>{day(n.createdAt)}</span>
      </span>
    </button>
    <span class="del">
      <IconButton icon="trash" size={16} danger label="Delete note" onclick={() => (pending = { kind: 'note', note: n })} />
    </span>
  </li>
{/snippet}

<section class="notes">
  {#if loaded && !notes.length}
    <p class="empty">No notes yet. Select some text while reading to highlight it, and it will show up here.</p>
  {:else if loaded}
    <ControlsRow>
      {#snippet search()}
        <SearchBox bind:query placeholder="Search notes" label="Search notes, titles or authors" />
      {/snippet}
      <PillSelect bind:value={mode} options={MODES} label="Group notes" />
      {#snippet tools()}
        <IconButton icon="upload" label="Export notes" onclick={() => exportNotes(books, true)} />
        {#if mode === 'books' && groups.length > 1}
          {@const all = opened.size >= groups.length}
          <IconButton
            icon={all ? 'fold' : 'unfold'}
            label={all ? 'Collapse all' : 'Expand all'}
            onclick={() => (opened = all ? new Set() : new Set(groups.map((g) => g.book.id)))}
          />
        {/if}
      {/snippet}
    </ControlsRow>

    {#if !shown.length}
      <p class="empty">No notes match.</p>
    {:else if mode === 'books'}
      {#each groups as g (g.book.id)}
        {@const open = !!query.trim() || opened.has(g.book.id)}
        <div class="group">
          <div class="head">
            <button class="book" aria-expanded={open} onclick={() => toggle(g.book.id)}>
              <span class="chev" class:open><Icon name="chevron" size={16} /></span>
              {#if coverUrl(g.book)}<img src={coverUrl(g.book)} alt="" />{:else}<span class="ph"><Icon name="book" size={18} /></span>{/if}
              <span class="titles">
                <span class="title">{g.book.title}</span>
                <span class="author">{g.book.author || 'Unknown author'}</span>
              </span>
              <span class="count">{g.notes.length}</span>
            </button>
            <IconButton icon="play" size={15} label="Open the book" onclick={() => onOpen(g.book)} />
            <IconButton icon="trash" size={16} danger label="Delete all notes of this book" onclick={() => (pending = { kind: 'book', book: g.book, count: g.notes.length })} />
          </div>
          {#if open}
            <ul transition:slide={{ duration: settings.animations ? 220 : 0 }}>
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
    title={pending.kind === 'note' ? 'Delete this note?' : 'Delete all notes of this book?'}
    message={pending.kind === 'note'
      ? `“${excerpt(pending.note.text)}” will be removed from this device and, when you sync, from your others.`
      : `All ${pending.count} note${pending.count === 1 ? '' : 's'} from “${pending.book.title}” will be removed from this device and, when you sync, from your others.`}
    onConfirm={confirmDelete}
    onCancel={() => (pending = null)}
  />
{/if}

<style>
  .notes { max-width: 820px; margin: 0 auto; }
  .count { color: var(--muted); font-size: 0.85rem; font-family: system-ui, sans-serif; font-variant-numeric: tabular-nums; }

  .group { margin-bottom: 1.6rem; }
  .head { display: flex; align-items: center; gap: 0.15rem; margin-bottom: 0.35rem; }
  .book {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.75rem; padding: 0.4rem 0.5rem; border: none; border-radius: 10px;
    text-align: left;
  }
  .chev { display: grid; place-items: center; color: var(--muted); transition: transform 220ms ease; }
  .chev.open { transform: rotate(90deg); }
  .book:hover { background: color-mix(in srgb, var(--fg) 7%, transparent); color: var(--fg); }
  .book img, .ph { width: 34px; height: 50px; border-radius: 4px; object-fit: cover; flex-shrink: 0; }
  .ph { display: grid; place-items: center; background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--muted); }
  .titles { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .author { font-size: 0.8rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.2rem; }
  li { position: relative; display: flex; align-items: flex-start; gap: 0.15rem; }
  li .note { flex: 1; min-width: 0; }
  /* With a mouse the delete button waits for the pointer; on a touch screen it is always there. */
  li .del { margin-top: 0.4rem; opacity: 0; transition: opacity 100ms ease; }
  li:hover .del, li .del:focus-within { opacity: 1; }
  .note {
    display: flex; flex-direction: column; gap: 0.35rem; width: 100%; padding: 0.6rem 0.75rem; border: none; border-radius: 10px;
    text-align: left; color: var(--fg);
  }
  .note:hover { background: color-mix(in srgb, var(--fg) 7%, transparent); color: var(--fg); }
  /* The passage is marked the way it is in the book. */
  .written { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.45; padding-left: 0.6rem; border-left: 2px solid var(--accent); }
  .quote { line-height: 1.45; padding: 0.05rem 0.25rem; border-radius: 3px; width: fit-content; max-width: 100%; }
  .quote:not(.underline) { background: color-mix(in srgb, var(--c) 32%, transparent); box-decoration-break: clone; -webkit-box-decoration-break: clone; }
  .quote.underline { text-decoration: underline; text-decoration-color: var(--c); text-decoration-thickness: 2px; text-underline-offset: 3px; padding-left: 0; }
  .meta { display: flex; flex-wrap: wrap; gap: 0.2rem 0.8rem; font-size: 0.75rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .where { font-weight: 600; }
  .empty { margin: 3rem 1rem; text-align: center; color: var(--muted); line-height: 1.5; }

  :global(html.mobile) .note { padding: 0.8rem; font-size: 1rem; }
  :global(html.mobile) li .del { opacity: 1; }
  :global(html.mobile) .meta { font-size: 0.85rem; }
  :global(html.mobile) .book img, :global(html.mobile) .ph { width: 40px; height: 58px; }
</style>
