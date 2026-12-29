<script lang="ts">
  import { t } from '../i18n'
  import { coverTitle, coverUrl, isPaged, titleHue, type Book } from './library'
  import { bookSyncInfo, isFinished } from './libraryView'
  import { isMobile } from '../platform/platform'
  import Icon from '../ui/Icon.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import { placeNames } from '../sync/sync.svelte'
  import { bookMenu, openMenuAtPointer, toggleMenuAtButton } from '../ui/menuState.svelte'
  import BookActions from './BookActions.svelte'
  import { isPinned } from './pins.svelte'
  import { isSelected, picking as isPicking } from './selection.svelte'

  let {
    book,
    layout = 'grid',
    syncOn = false,
    onOpen,
    onView,
    onRemove,
    onSync,
    onMove,
    onTags,
    onShare,
    onMarkRead,
    onPick,
  }: {
    book: Book
    layout?: 'grid' | 'list'
    /** A sync service is set up, so books have a sync status and sync actions. */
    syncOn?: boolean
    /** Start reading, from the menu. */
    onOpen: (b: Book) => void
    /** The book's page, from its cover or title. */
    onView: (b: Book) => void
    onRemove: (b: Book, everywhere?: boolean) => void
    onSync: (b: Book, enabled: boolean) => void
    onMove: (b: Book) => void
    onTags: (b: Book) => void
    onShare: (b: Book) => void
    /** Mark it read or unread. */
    onMarkRead: (b: Book, read: boolean) => void
    /** Picked for acting on with others; `range` with Shift. */
    onPick: (b: Book, range: boolean) => void
  } = $props()

  const picked = $derived(isSelected(book.id))
  const picking = $derived(isPicking())

  // With Ctrl (⌘) or Shift, or while some are picked, a click picks the book instead of opening its page.
  // A press on the sync icon (on the cover, or in the list's row, with words on a computer) says what it means.
  let explaining = $state(false)
  function click(e: MouseEvent) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || picking) onPick(book, e.shiftKey)
    else if ((e.target as Element).closest('.badge, .syncstate')) explaining = true
    else onView(book)
  }
  // Shift + click would select the text between the two books.
  const noTextPick = (e: MouseEvent) => e.shiftKey && e.preventDefault()

  const cover = $derived(coverUrl(book))
  const pinned = $derived(isPinned(book.id))
  const pct = $derived(Math.round(book.progress * 100))
  /** On a phone the list has the progress line under the words, where it can be seen, and not on the small cover. */
  const lined = $derived(isMobile && layout === 'list')
  const status = $derived(
    isFinished(book) ? 'finished' : book.lastReadAt ? 'reading' : 'new',
  )

  // Placeholder cover: a stable hue from the title.
  const hue = $derived(titleHue(book.title))

  // Where the book stands with sync.
  const sync = $derived(bookSyncInfo(book))

  const open = $derived(bookMenu.id === book.id)
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<article class="card {layout}" class:picked class:picking data-book={book.id} oncontextmenu={(e) => openMenuAtPointer(book.id, e)}>
  <button class="cover" onclick={click} onmousedown={noTextPick} title={picking ? undefined : t('card.about', { title: book.title })} aria-pressed={picking ? picked : undefined}>
    {#if cover}
      <img src={cover} alt="" loading="lazy" class:page={isPaged(book.format)} />
    {:else}
      <div class="placeholder" style="--h: {hue}">
        <span>{coverTitle(book.title)}</span>
        {#if book.author}<small>{book.author}</small>{/if}
      </div>
    {/if}
    {#if pinned}
      <span class="pin" title={t('card.pinned')} aria-label={t('card.pinned')}><Icon name="pin" size={layout === 'grid' ? 13 : 10} filled /></span>
    {/if}
    {#if syncOn}
      <span class="badge" class:off={!book.syncEnabled} title={sync.long} aria-label={sync.long}>
        <Icon name={sync.icon} size={layout === 'grid' ? 14 : 11} />
      </span>
    {/if}
    {#if book.progress > 0 && !lined}
      <div class="bar"><div style="width: {Math.max(2, pct)}%"></div></div>
    {/if}
  </button>

  <div class="meta">
    <button class="title" onclick={click} onmousedown={noTextPick}>{book.title}</button>
    <div class="author">{book.author || t('card.unknownAuthor')}</div>
    {#if lined && status === 'reading'}
      <div class="line" aria-hidden="true"><div style="width: {pct && Math.max(2, pct)}%"></div></div>
    {/if}
    <div class="row">
      <span class="status" class:done={status === 'finished'} class:new={status === 'new'}>
        {#if status === 'finished'}<Icon name="check" size={12} />{/if}
        {status === 'finished' ? t('card.finished') : status === 'new' ? t('card.new') : `${pct}%`}
      </span>
      {#if layout === 'list' && book.page && book.totalPages}
        <span class="pages">{book.page}/{book.totalPages}</span>
      {/if}
      {#if layout === 'list' && syncOn}
        <button class="syncstate" class:off={!book.syncEnabled} aria-label={sync.short} onclick={click}><Icon name={sync.icon} size={isMobile ? 15 : 12} />{#if !isMobile} {sync.short}{/if}</button>
      {/if}
      <span class="format">{book.format.toUpperCase()}</span>
      <div class="menu">
        <button class="icon-btn" aria-label={t('card.more')} aria-haspopup="menu" aria-expanded={open} onclick={(e) => toggleMenuAtButton(book.id, e)}>
          <Icon name="more" />
        </button>
      </div>
    </div>
    {#if book.tags.length}
      <div class="tags" title={book.tags.join(', ')}>
        {#each book.tags as tag (tag)}<span>{tag}</span>{/each}
      </div>
    {/if}
  </div>
  <button class="tick" onclick={() => onPick(book, false)} aria-label={picked ? t('card.unselect', { title: book.title }) : t('card.select', { title: book.title })} aria-pressed={picked}>
    <Icon name="check" size={layout === 'grid' ? 14 : 11} />
  </button>
</article>

{#if explaining}
  <ConfirmDialog
    title={sync.short}
    message={`${sync.about(placeNames())}${book.syncedAt && book.syncEnabled ? ` ${sync.long}.` : ''}`}
    confirmLabel={book.syncEnabled ? t('book.stopSync') : t('book.sync')}
    danger={false}
    onConfirm={() => {
      explaining = false
      onSync(book, !book.syncEnabled)
    }}
    onCancel={() => (explaining = false)}
  />
{/if}

{#if open}
  <BookActions {book} {syncOn} {onOpen} {onRemove} {onSync} {onMove} {onTags} {onShare} {onMarkRead} />
{/if}

<style>
  .card { position: relative; min-width: 0; }
  .card.grid { display: flex; flex-direction: column; gap: 0.6rem; }
  .card.list {
    display: flex; gap: 1rem; align-items: center;
    padding: 0.6rem; border-radius: 12px;
  }
  .card.list:hover { background: color-mix(in srgb, var(--fg) 5%, transparent); }

  .cover {
    position: relative; display: block; padding: 0; border: none; overflow: hidden;
    aspect-ratio: 2 / 3; border-radius: 10px;
    background: color-mix(in srgb, var(--fg) 6%, transparent);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.12), 0 6px 18px rgb(0 0 0 / 0.08);
    outline: 3px solid transparent; outline-offset: 2px;
    transition: transform 160ms ease, box-shadow 160ms ease, outline-color 140ms ease, scale 160ms ease;
  }
  .grid .cover { width: 100%; }
  .list .cover { width: 52px; flex-shrink: 0; border-radius: 6px; }
  /* Lifted under a pointer. Not on a touch screen: there the last tap leaves the page "hovering" where it was, and the
     cover under a menu that has just closed stayed lifted, as if picked. */
  @media (hover: hover) {
    .cover:hover { transform: translateY(-3px); box-shadow: 0 2px 4px rgb(0 0 0 / 0.14), 0 12px 28px rgb(0 0 0 / 0.14); }
  }
  .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
  /* Pressed: a veil in the text colour, so the cover dims on a light theme and lightens on a dark one. */
  .cover::after {
    content: ''; position: absolute; inset: 0; background: var(--fg); opacity: 0; pointer-events: none;
    transition: opacity 160ms ease;
  }
  .cover:active::after { opacity: 0.14; transition-duration: 60ms; }
  /* A PDF's cover is its first page, of any shape: all of it, on paper white. */
  .cover img.page { object-fit: contain; background: #fff; }

  .placeholder {
    width: 100%; height: 100%; display: grid; place-items: center; align-content: center; gap: 0.5em; padding: 12%;
    grid-template-columns: minmax(0, 1fr); overflow-wrap: anywhere;
    background: linear-gradient(160deg, hsl(var(--h) 45% 46%), hsl(calc(var(--h) + 12) 48% 30%));
    color: #fff; text-align: center; font-family: Georgia, 'Times New Roman', serif;
    font-size: 0.95rem; line-height: 1.25;
  }
  .list .placeholder { font-size: 0; }
  .placeholder small { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 0.75em; opacity: 0.8; }
  .placeholder span { display: -webkit-box; -webkit-line-clamp: 5; line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; }

  .bar { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: rgb(0 0 0 / 0.25); }
  .bar div { height: 100%; background: var(--accent); }

  .meta { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 0.15rem; }
  .title {
    padding: 0; border: none; text-align: left; font-weight: 600; font-size: 0.9rem;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .title:hover { color: var(--accent); }
  .author { color: var(--muted); font-size: 0.8rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.2rem; font-size: 0.75rem; color: var(--muted); }
  .status { display: inline-flex; align-items: center; gap: 0.2rem; font-variant-numeric: tabular-nums; }
  .status.done { color: #3a9a5b; }
  .status.new { color: var(--accent); }
  .format { margin-left: auto; letter-spacing: 0.04em; font-size: 0.68rem; opacity: 0.8; }

  .line { height: 4px; margin-top: 0.35rem; border-radius: 2px; overflow: hidden; background: color-mix(in srgb, var(--fg) 18%, transparent); }
  .line div { height: 100%; border-radius: 2px; background: var(--accent); }

  .menu { position: relative; }
  .icon-btn { display: grid; place-items: center; width: 26px; height: 26px; padding: 0; border: none; border-radius: 7px; }
  .icon-btn:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--fg); }
  /* A phone makes every button at least 44px tall, which pulled the lines of the list apart: there they are as tall as their
     words, and a finger still has more than it sees. */
  /* The title's letters begin where the cover does, however many lines there are under them (tags make one more). */
  :global(html.mobile) .card.list { align-items: flex-start; }
  :global(html.mobile) .list .meta { margin-top: -4px; }
  :global(html.mobile) .list .title { min-height: 0; padding: 0.5rem 0; margin: -0.5rem 0; line-height: 1.3; }
  :global(html.mobile) .list .icon-btn { position: relative; min-height: 0; }
  :global(html.mobile) .list .icon-btn::after { content: ''; position: absolute; inset: -9px; }
  /* One line of tags; the ones that do not fit are cut off (the tooltip has them all). */
  .tags { display: flex; gap: 0.25rem; overflow: hidden; margin-top: 0.1rem; }
  .tags span {
    flex-shrink: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    padding: 0 0.4rem; border-radius: 999px; font-size: 0.68rem; line-height: 1.5;
    color: var(--muted); background: color-mix(in srgb, var(--fg) 7%, transparent);
  }

  /* The pin in the cover's top left corner (the top right one is for picking), the sync status at its foot,
     just above the progress line. */
  /* A larger target than it looks, for a finger. */
  .badge::after { content: ''; position: absolute; inset: -8px; }
  .badge:hover { background: rgb(0 0 0 / 0.75); }
  .badge {
    position: absolute; left: 6px; bottom: 10px; display: grid; place-items: center;
    width: 24px; height: 24px; border-radius: 50%;
    background: rgb(0 0 0 / 0.6); color: #fff; /* no blur of what is behind: in a library of thousands, each pick took half a second */
  }
  .list .badge { left: 3px; bottom: 6px; width: 18px; height: 18px; }
  .badge.off { background: rgb(0 0 0 / 0.4); color: rgb(255 255 255 / 0.75); }
  .pin {
    position: absolute; top: 6px; left: 6px; display: grid; place-items: center;
    width: 24px; height: 24px; border-radius: 50%; background: var(--accent); color: #fff;
  }
  .list .pin { top: 3px; left: 3px; width: 18px; height: 18px; }

  /* Picking: a round tick on the cover's top right corner, shown on hover and while any book is picked;
     filled for the picked ones, whose cover gets a ring and sinks back a little. */
  .tick {
    position: absolute; top: 6px; right: 6px; z-index: 1; display: grid; place-items: center;
    width: 24px; height: 24px; padding: 0; border-radius: 50%;
    border: 2px solid #fff; background: rgb(0 0 0 / 0.35); color: transparent;
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.35);
    opacity: 0; scale: 0.8; transition: opacity 140ms ease, scale 160ms ease, background 140ms ease, color 140ms ease;
  }
  /* In a list, on the small cover's right edge, halfway down. */
  .list .tick { top: 50%; right: auto; left: calc(0.6rem + 52px - 9px); translate: 0 -50%; width: 18px; height: 18px; border-width: 1.5px; }
  @media (hover: hover) { .card:hover .tick { opacity: 1; scale: 1; } }
  .card.picking .tick { opacity: 1; scale: 1; }
  .tick:hover { background: rgb(0 0 0 / 0.55); color: rgb(255 255 255 / 0.7); }
  .card.picked .tick { background: var(--accent); border-color: var(--accent); color: #fff; }
  /* A phone makes every button at least 44px tall, which stretched the tick into an oval. */
  :global(html.mobile) .tick { min-height: 0; width: 28px; height: 28px; }
  :global(html.mobile) .list .tick { top: calc(0.6rem + 39px); width: 22px; height: 22px; }
  /* Focused (a long press focuses the cover before its menu opens), the cover keeps its clear ring: the rule that hides
     a tap's focus ring took it away, and when focus left (a tap on Edit) it came back fading from the text colour. */
  .cover:focus { outline: 3px solid transparent; }
  .card.picked .cover { outline-color: var(--accent); scale: 0.94; }
  .list .cover { outline-width: 2px; }
  .card.list.picked { background: color-mix(in srgb, var(--accent) 10%, transparent); }
  .card.picking .cover:hover { transform: none; }
  .syncstate { display: inline-flex; align-items: center; gap: 0.25rem; padding: 0; border: none; background: none; color: inherit; font: inherit; }
  .syncstate:hover { color: var(--accent); }
  /* Only an icon: a larger target than it looks. */
  :global(html.mobile) .syncstate { position: relative; min-height: 0; }
  :global(html.mobile) .syncstate::after { content: ''; position: absolute; inset: -12px -8px; }

  /* Another book held over this one makes a folder of the two (BookDrag.svelte): the cover turns into the folder, a
     tinted box, and its picture shrinks into the left of it, leaving the right for the book about to come in. */
  .cover > img, .cover > .placeholder {
    transition: scale 220ms cubic-bezier(0.2, 0.8, 0.2, 1), translate 220ms cubic-bezier(0.2, 0.8, 0.2, 1),
      border-radius 220ms ease, box-shadow 220ms ease;
  }
  .cover > .pin, .cover > .badge, .cover > .bar { transition: opacity 140ms ease; }
  .card:global(.drop-over) .cover {
    transform: none; scale: 1.06; outline-color: transparent;
    background: color-mix(in srgb, var(--fg) 13%, var(--bg));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--fg) 10%, transparent), 0 10px 26px rgb(0 0 0 / 0.2);
  }
  .card:global(.drop-over) .cover > img, .card:global(.drop-over) .cover > .placeholder {
    scale: 0.42; translate: -23% 0; border-radius: 14px; box-shadow: 0 2px 6px rgb(0 0 0 / 0.3);
  }
  .card.list:global(.drop-over) .cover > img, .card.list:global(.drop-over) .cover > .placeholder { border-radius: 8px; }
  .card:global(.drop-over) .cover > .pin, .card:global(.drop-over) .cover > .badge, .card:global(.drop-over) .cover > .bar,
  .card:global(.drop-over) .tick { opacity: 0; }
  .syncstate.off { opacity: 0.8; }
</style>
