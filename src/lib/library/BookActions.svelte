<script lang="ts">
  import { t } from '../i18n'
  import { canShare, type Book } from './library'
  import { pick } from './selection.svelte'
  import Icon from '../ui/Icon.svelte'
  import { menuAction as act } from '../ui/menuState.svelte'
  import Menu from '../ui/Menu.svelte'
  import { isPinned, togglePin } from './pins.svelte'
  import { canOpenWindows, openInWindow, opensInWindows } from '../platform/bookWindows'
  import { bookSyncInfo, isFinished } from './libraryView'
  import { editDetails } from './bookEdit.svelte'
  import { openRuleDraft } from '../rules/rulesStore.svelte'
  import { bookActionsFor, iconOf, runBookAction } from '../plugins/plugins.svelte'
  import { bookIn, shownIn } from '../tabs/tabList'
  import { openTab, tabbed, tabs } from '../tabs/tabs.svelte'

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
    onDeleteNotes,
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
    /** Delete all its notes (a phone's Notes page, which has no room for a button). */
    onDeleteNotes?: (b: Book) => void
  } = $props()

  const pinned = $derived(isPinned(book.id))
  const read = $derived(isFinished(book))
  const sync = $derived(bookSyncInfo(book))
</script>

<Menu>
  <button role="menuitem" onclick={act(() => onOpen(book))}>
    <Icon name="play" size={14} /> {book.lastReadAt ? t('book.continue') : t('book.start')}
  </button>
  {#if tabbed() && tabs.now.active && !shownIn(tabs.now).map(bookIn).includes(book.id)}
    <button role="menuitem" onclick={act(() => openTab(book, null, true))}>
      <Icon name="panes" size={14} /> {t('tab.beside')}
    </button>
  {/if}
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
  <button role="menuitem" onclick={act(() => editDetails(book))}>
    <Icon name="pencil" size={14} /> {t('book.edit')}
  </button>
  <button role="menuitem" onclick={act(() => openRuleDraft(book))}>
    <Icon name="sliders" size={14} /> {t('rules.makeFromBook')}
  </button>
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
  {#if bookActionsFor(book).length}
    <hr />
    {#each bookActionsFor(book) as a (`${a.plugin}/${a.id}`)}
      <button role="menuitem" title={a.from} onclick={act(() => runBookAction(a, book))}>
        <Icon name={iconOf(a)} size={14} /> {a.name}
      </button>
    {/each}
  {/if}
  <hr />
  {#if onDeleteNotes}
    <button role="menuitem" class="danger" onclick={act(() => onDeleteNotes(book))}>
      <Icon name="notes" size={14} /> {t('notesPage.deleteBookNotes')}
    </button>
  {/if}
  <!-- Asks where from: this device only, or everywhere when the book is synced. -->
  <button role="menuitem" class="danger" onclick={act(() => onRemove(book))}>
    <Icon name="trash" size={14} /> {t('book.remove')}
  </button>
</Menu>

<style>
  .lines { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; }
  .lines small { font-size: 0.75rem; color: var(--muted); }
  :global(html.mobile) .lines small { font-size: 0.85rem; }
</style>
