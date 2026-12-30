<script lang="ts">
  import { t } from '../i18n'
  import { onMount, type Snippet } from 'svelte'
  import { flip } from 'svelte/animate'
  import { cubicOut } from 'svelte/easing'
  import BookCard from './BookCard.svelte'
  import { settings, updateSettings } from '../settings/settings.svelte'
  import { pinchGrid } from './pinchGrid'
  import Icon from '../ui/Icon.svelte'
  import type { Book } from './library'
  import type { Folder } from './folders'
  import type { Layout, ShelfItem } from './libraryView'

  let {
    books,
    items,
    layout,
    syncOn,
    canAdd,
    onOpen,
    onView,
    onRemove,
    onSync,
    onMove,
    onTags,
    onShare,
    onMarkRead,
    onAdd,
    onPick,
    folderTile,
  }: {
    books: Book[]
    /** Folders and books together when folders are shown as tiles. */
    items?: ShelfItem[]
    layout: Layout
    syncOn: boolean
    /** Whether to end the shelf with an empty cover that adds a book (not while searching or filtering). */
    canAdd: boolean
    onOpen: (b: Book) => void
    onView: (b: Book) => void
    onRemove: (b: Book, everywhere?: boolean) => void
    onSync: (b: Book, enabled: boolean) => void
    onMove: (b: Book) => void
    onTags: (b: Book) => void
    onShare: (b: Book) => void
    /** Mark it read or unread. */
    onMarkRead: (b: Book, read: boolean) => void
    onAdd: (e: MouseEvent) => void
    /** Picked for acting on with others; `range` with Shift. */
    onPick: (id: string, range: boolean) => void
    /** Renders a folder tile inside the shelf's grid or list. */
    folderTile?: Snippet<[Folder]>
  } = $props()

  const entries = $derived<ShelfItem[]>(
    items ?? books.map((book) => ({ kind: 'book' as const, id: book.id, sortOrder: book.sortOrder, book })),
  )

  // Sorting, filtering, searching, adding or removing a book: the covers glide to their new places, a book that goes
  // fades out and one that comes fades in. Not as the shelf first shows, nor when no book stays (another folder): that
  // is a new shelf, not the same one moving.
  let shown = false
  let calm = true
  let before = new Set<string>()
  onMount(() => {
    requestAnimationFrame(() => (shown = true))
  })
  $effect.pre(() => {
    const now = new Set(entries.map((x) => `${x.kind}:${x.id}`))
    let kept = 0
    for (const id of before) if (now.has(id)) kept++
    calm = !shown || !settings.animations || (before.size > 0 && kept === 0)
    before = now
  })
  const time = (ms: number) => (calm ? 0 : ms)
  const move = (node: Element, fromTo: { from: DOMRect; to: DOMRect }) =>
    flip(node, fromTo, { duration: time(280), easing: cubicOut })
  const resizing = (grid: HTMLElement) => pinchGrid(grid, () => settings.coverWidth, (coverWidth) => updateSettings({ coverWidth }))
  const appear = (_node: Element) => ({
    duration: time(200),
    easing: cubicOut,
    css: (t: number) => `opacity: ${t}; scale: ${0.9 + 0.1 * t}`, // not transform: a book going is held in place by one
  })
</script>

{#if entries.length || canAdd}
  <div
    class="books {layout}"
    class:small={layout === 'grid' && settings.coverWidth < 95}
    style:--cover="{settings.coverWidth}px"
    {@attach layout === 'grid' && resizing}
  >
    {#each entries as item (`${item.kind}:${item.id}`)}
      <div class="slot" animate:move in:appear out:appear>
        {#if item.kind === 'folder'}
          {@render folderTile?.(item.folder)}
        {:else}
          <BookCard
            book={item.book} {layout} {syncOn} {onOpen} {onView} {onRemove} {onSync} {onMove} {onTags} {onShare} {onMarkRead}
            onPick={(b, range) => onPick(b.id, range)}
          />
        {/if}
      </div>
    {/each}
    {#if canAdd}
      <button class="add-tile" onclick={onAdd} title={t('lib.addBooks')} aria-label={t('lib.addBooks')}>
        <span class="plate"><Icon name="plus" size={layout === 'grid' ? 30 : 20} /></span>
        {#if layout === 'list'}<span class="label">{t('lib.addBooks')}</span>{/if}
      </button>
    {/if}
  </div>
{:else}
  <p class="none">{t('lib.noMatch')}</p>
{/if}

<style>
  .books.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--cover), 1fr)); gap: 1.5rem 1rem; }
  /* Small covers: their words are smaller too, and there is no room for the tags. */
  .books.small { gap: 1.1rem 1rem; }
  .books.small :global(:is(.title, .name)) { font-size: 0.78rem; }
  .books.small :global(.author) { font-size: 0.7rem; }
  .books.small :global(:is(.tags, .format)) { display: none; }
  .books.small :global(.placeholder) { font-size: 0.72rem; }
  .books.list { display: flex; flex-direction: column; gap: 0.15rem; max-width: 900px; }
  .slot { min-width: 0; }

  /* The add tile is a cover with just an outline and a +, in neutral colours. */
  .add-tile { display: flex; min-width: 0; padding: 0; border: none; background: transparent; color: var(--muted); }
  .add-tile .plate {
    display: grid; place-items: center; aspect-ratio: 2 / 3; border-radius: 10px;
    border: 2px solid color-mix(in srgb, var(--muted) 55%, transparent);
    transition: border-color 140ms ease, color 140ms ease, transform 160ms ease;
  }
  .books.grid .add-tile { flex-direction: column; }
  .books.grid .add-tile .plate { width: 100%; }
  .books.list .add-tile { align-items: center; gap: 1rem; padding: 0.6rem; border-radius: 12px; }
  .books.list .add-tile .plate { width: 52px; border-radius: 6px; }
  .books.list .add-tile .label { font-size: 0.9rem; }
  .add-tile:hover { color: var(--fg); border: none; }
  .add-tile:hover .plate { border-color: var(--fg); transform: translateY(-3px); }
  .books.list .add-tile:hover { background: color-mix(in srgb, var(--fg) 5%, transparent); }

  .none { color: var(--muted); text-align: center; margin-top: 3rem; }
</style>
