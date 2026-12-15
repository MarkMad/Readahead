<script lang="ts">
  import { t } from '../i18n'
  import { canShare, type Book } from './library'
  import { pick } from './selection.svelte'
  import Icon, { type IconName } from '../ui/Icon.svelte'
  import { ago } from '../sync/sync.svelte'
  import { menuAction as act } from './bookMenu.svelte'
  import Menu from '../ui/Menu.svelte'
  import { isPinned, togglePin } from './pins.svelte'
  import { canOpenWindows, openInWindow, opensInWindows } from '../platform/bookWindows'
  import { isFinished } from './libraryView'
  import { editDetails, editText } from './bookEdit.svelte'
  import { EDITABLE_FORMATS } from '../editor/bookFiles'

  // A book's menu: from its card in the library (the ⋯ button or a right click) and from its own page.
  let {
    book,
    syncOn = false,
    selectable = true,
    onOpen,
    onRemove,
    onSync,
    onMove,
    onTags,
    onShare,
    onMarkRead,
  }: {
    book: Book
    syncOn?: boolean
    /** Offer Select, which picks books in the library (not on the Notes page). */
    selectable?: boolean
    onOpen: (b: Book) => void
    /** Without `everywhere`, the dialog asks. */
    onRemove: (b: Book, everywhere?: boolean) => void
    onSync: (b: Book, enabled: boolean) => void
    onMove: (b: Book) => void
    onTags: (b: Book) => void
    onShare: (b: Book) => void
    /** Mark it read or unread. */
    onMarkRead: (b: Book, read: boolean) => void
  } = $props()

  // Edit holds two: the book's details, and its text and files (for the books that can be edited). A pointer over it
  // opens them under it; a tap does the same, as a finger cannot hover.
  const canEditText = $derived(EDITABLE_FORMATS.includes(book.format))
  let editOpen = $state(false)
  const hovers = matchMedia('(hover: hover)').matches

  const pinned = $derived(isPinned(book.id))
  const read = $derived(isFinished(book))
  const sync = $derived<{ icon: IconName; long: string }>(
    !book.syncEnabled
      ? { icon: 'cloudOff', long: t('book.notSynced') }
      : book.syncedAt
        ? { icon: 'cloud', long: t('book.syncedAgo', { ago: ago(book.syncedAt) }) }
        : { icon: 'cloudWait', long: t('book.waitingSync') },
  )
</script>

<Menu>
  <button role="menuitem" onclick={act(() => onOpen(book))}>
    <Icon name="play" size={14} /> {book.lastReadAt ? t('book.continue') : t('book.start')}
  </button>
  <!-- With the setting on, reading already opens one. -->
  {#if canOpenWindows && !opensInWindows()}
    <button role="menuitem" onclick={act(() => openInWindow(book).catch(console.error))}>
      <Icon name="restore" size={14} /> {t('book.newWindow')}
    </button>
  {/if}
  <button role="menuitem" onclick={act(() => togglePin(book.id))}>
    <Icon name="pin" size={14} /> {pinned ? t('book.unpin') : t('book.pinTop')}
  </button>
  <button role="menuitem" onclick={act(() => onMarkRead(book, !read))}>
    <Icon name={read ? 'undo' : 'check'} size={14} /> {read ? t('book.markUnread') : t('book.markRead')}
  </button>
  <button role="menuitem" onclick={act(() => onMove(book))}>
    <Icon name="folder" size={14} /> {t('book.moveTo')}
  </button>
  <button role="menuitem" onclick={act(() => onTags(book))}>
    <Icon name="tag" size={14} /> {t('book.tags')}
  </button>
  {#if canEditText}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="group" onmouseenter={() => hovers && (editOpen = true)} onmouseleave={() => hovers && (editOpen = false)}>
      <button role="menuitem" aria-haspopup="true" aria-expanded={editOpen} onclick={() => (editOpen = !editOpen)}>
        <Icon name="pencil" size={14} /> <span class="grow">{t('book.editMenu')}</span>
        <span class="chev" class:open={editOpen}><Icon name="chevron" size={12} /></span>
      </button>
      {#if editOpen}
        <div class="sub" role="group">
          <button role="menuitem" class="two" onclick={act(() => editDetails(book))}>
            <Icon name="info" size={14} />
            <span class="lines"><span>{t('book.editDetails')}</span><small>{t('book.editDetailsHint')}</small></span>
          </button>
          <button role="menuitem" class="two" onclick={act(() => editText(book))}>
            <Icon name="code" size={14} />
            <span class="lines"><span>{t('book.editText')}</span><small>{t('book.editTextHint')}</small></span>
          </button>
        </div>
      {/if}
    </div>
  {:else}
    <button role="menuitem" onclick={act(() => editDetails(book))}>
      <Icon name="pencil" size={14} /> {t('book.edit')}
    </button>
  {/if}
  {#if selectable}
    <button role="menuitem" onclick={act(() => pick(book.id, [], false))}>
      <Icon name="check" size={14} /> {t('book.select')}
    </button>
  {/if}
  {#if canShare}
    <button role="menuitem" onclick={act(() => onShare(book))}>
      <Icon name="share" size={14} /> {t('book.share')}
    </button>
  {/if}

  {#if syncOn}
    <!-- The toggle, with where the book stands under it. -->
    <button role="menuitem" class="two" onclick={act(() => onSync(book, !book.syncEnabled))}>
      <Icon name={book.syncEnabled ? 'cloudOff' : 'cloud'} size={14} />
      <span class="lines">
        <span>{book.syncEnabled ? t('book.stopSync') : t('book.sync')}</span>
        <small>{sync.long}</small>
      </span>
    </button>
  {/if}
  <hr />
  <!-- Asks where from: this device only, or everywhere when the book is synced. -->
  <button role="menuitem" class="danger" onclick={act(() => onRemove(book))}>
    <Icon name="trash" size={14} /> {t('book.remove')}
  </button>
</Menu>

<style>
  .lines { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; }
  .group { display: flex; flex-direction: column; }
  .group > button { width: 100%; }
  .grow { flex: 1; }
  .chev { display: grid; transition: rotate 150ms ease; rotate: 90deg; }
  .chev.open { rotate: -90deg; }
  .sub { display: flex; flex-direction: column; margin: 2px 0 4px 0.9rem; padding-left: 0.35rem; border-left: 2px solid color-mix(in srgb, var(--muted) 25%, transparent); }
  .lines small { font-size: 0.75rem; color: var(--muted); }
  :global(html.mobile) .lines small { font-size: 0.85rem; }
</style>
