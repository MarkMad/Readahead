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
  import { fade } from 'svelte/transition'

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

  // Edit holds two: the book's details, and its text and files (for the books that can be edited). They are a small
  // menu of their own beside this one, as a computer's menus do: a pointer over Edit opens it, a tap does too. It is
  // inside this menu's element (so a tap in it is not a tap outside), but placed on the screen by itself.
  const canEditText = $derived(EDITABLE_FORMATS.includes(book.format))
  let editOpen = $state(false)
  let editItem = $state<HTMLElement>()
  let place = $state({ left: 0, top: 0 })
  const hovers = matchMedia('(hover: hover)').matches
  const SUB_WIDTH = 290

  function openEdit() {
    const item = editItem?.getBoundingClientRect()
    const menu = editItem?.closest('.popover')?.getBoundingClientRect()
    if (!item || !menu) return
    // Right of the menu; else left of it; on a narrow screen, over it, just under Edit.
    let left = menu.right - 4
    let top = item.top - 5
    if (left + SUB_WIDTH > innerWidth - 8) left = menu.left - SUB_WIDTH + 4
    if (left < 8) {
      left = Math.max(8, Math.min(item.left + 24, innerWidth - SUB_WIDTH - 8))
      top = item.bottom - 2
    }
    place = { left, top: Math.max(8, Math.min(top, innerHeight - 150)) }
    editOpen = true
  }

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
    <div class="group" onmouseenter={() => hovers && openEdit()} onmouseleave={() => hovers && (editOpen = false)}>
      <button
        bind:this={editItem}
        role="menuitem"
        class:held={editOpen}
        aria-haspopup="true"
        aria-expanded={editOpen}
        onclick={() => (editOpen ? (editOpen = false) : openEdit())}
      >
        <Icon name="pencil" size={14} /> <span class="grow">{t('book.editMenu')}</span>
        <span class="chev"><Icon name="chevron" size={12} /></span>
      </button>
      {#if editOpen}
        <div class="sub" role="menu" style:left="{place.left}px" style:top="{place.top}px" style:width="{SUB_WIDTH}px" transition:fade={{ duration: 100 }}>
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
  .chev { display: grid; }
  .held { background: color-mix(in srgb, var(--fg) 8%, transparent); }
  /* A menu of its own, beside the book's: fixed on the screen, so the book's menu does not clip it. */
  .sub {
    position: fixed; z-index: 101; display: flex; flex-direction: column; padding: 4px; border-radius: 10px; max-width: calc(100vw - 16px);
    box-sizing: border-box; background: var(--bg); border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent);
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.25);
  }
  .lines small { font-size: 0.75rem; color: var(--muted); }
  :global(html.mobile) .lines small { font-size: 0.85rem; }
</style>
