<script lang="ts">
  import { t, locale } from '../i18n'
  import { isLetter } from '../platform/keys'
  import { onMount, untrack } from 'svelte'
  import { ask } from '@tauri-apps/plugin-dialog'
  import { getCurrentWebview } from '@tauri-apps/api/webview'
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import {
    listBooks,
    resumeMetadata,
    fillMissingCovers,
    shareBook,
    removeBook,
    setBookSync,
    setBookRead,
    setBooksOrder,
    type Book,
  } from './library'
  import TitleBar from '../ui/TitleBar.svelte'
  import UpdateBanner from '../updates/UpdateBanner.svelte'
  import BarBack from '../ui/BarBack.svelte'
  import PluginButton, { IN_BAR } from '../plugins/PluginButton.svelte'
  import PluginMenu from '../plugins/PluginMenu.svelte'
  import { pluginsHere } from '../plugins/plugins'
  import { chooseLibraryView, libraryView, libraryViewNow, pagesHere, showLibraryView, tellPlugins, iconOf, plugins, runSource } from '../plugins/plugins.svelte'
  import { setRemover, setShower } from '../plugins/reading'
  import { CONTINUE, showWidget } from '../plugins/widgets'
  import BookDrag from './BookDrag.svelte'
  import DragSelect from './DragSelect.svelte'
  import BookPage from './BookPage.svelte'
  import { bookMenu, menuAction, toggleMenuAtButton } from '../ui/menuState.svelte'
  import AddSheet from './AddSheet.svelte'
  import LinkDialog from '../articles/LinkDialog.svelte'
  import Menu from '../ui/Menu.svelte'
  import CatalogPage from '../catalogs/CatalogPage.svelte'
  import { catalogBack, catalogs } from '../catalogs/catalogs.svelte'
  import Icon from '../ui/Icon.svelte'
  import PageHeader from '../ui/PageHeader.svelte'
  import HomeWidgets from './HomeWidgets.svelte'
  import { homeWidgets, loadWidgets } from './appWidgets.svelte'
  import { CHANGED } from '../stats/stats.svelte'
  import { fold } from '../ui/motion'
  import { showRecentBooks } from '../platform/jumpList'
  import LibraryControls from './LibraryControls.svelte'
  import LibrarySearch from './LibrarySearch.svelte'
  import { arrive, names, search } from './searchState.svelte'
  import { read } from './searchWords'
  import { isMobile } from '../platform/platform'
  import BookShelf from './BookShelf.svelte'
  import EmptyLibrary from './EmptyLibrary.svelte'
  import { settingsAt } from '../settings/settingsAt.svelte'
  import SettingsPage from '../settings/SettingsPage.svelte'
  import { packs, packName } from '../reader/voices.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import ExportDialog from './ExportDialog.svelte'
  import { closeExport, exporting } from './exportNotes.svelte'
  import SyncStatus from '../sync/SyncStatus.svelte'
  import NotesPage from './NotesPage.svelte'
  import StatsPage, { showBook } from '../stats/StatsPage.svelte'
  import { settings } from '../settings/settings.svelte'
  import { currentBook, isFinished, shelfItems, sortFolders, tileBooks, visibleBooks, type Sort, type Layout } from './libraryView'
  import { reorderChanges } from './customOrder'
  import { remindAbout } from '../settings/reminder'
  import { learn } from '../tabs/tabs.svelte'
  import PullToSync from '../sync/PullToSync.svelte'
  import { sync, autoSync, syncNow, syncSetUp, loadSyncStatus, placeNames } from '../sync/sync.svelte'
  import { pins, isPinned, togglePin } from './pins.svelte'
  import { selection, clearSelection, isSelected, pick, startSelecting } from './selection.svelte'
  import SelectionBar from './SelectionBar.svelte'
  import FolderBar from './FolderBar.svelte'
  import TagFilter from './TagFilter.svelte'
  import FolderNameDialog from './FolderNameDialog.svelte'
  import MoveDialog from './MoveDialog.svelte'
  import TagsDialog from './TagsDialog.svelte'
  import BookDetailsDialog from './BookDetailsDialog.svelte'
  import BookEditor from '../editor/BookEditor.svelte'
  import { bookEdit } from './bookEdit.svelte'
  import RuleDialog from '../rules/RuleDialog.svelte'
  import { planLibrary, type Rule } from '../rules/rules'
  import { applyPlans, loadRules, rulesState, runAutoRules, saveRulesList } from '../rules/rulesStore.svelte'
  import MergeTagsDialog from './MergeTagsDialog.svelte'
  import { folderUp, libraryNav } from './libraryNav.svelte'
  import { zoomFolder } from './folderZoom'
  import { pickFiles, supported } from './pickFiles'
  import ImportFolderDialog from './ImportFolderDialog.svelte'
  import { canImportFolder, canReopen, lookIn, pickFolder } from './folderSource'
  import { chosen, folderMaker, markOf, placeOf, together, type FoundFolder, type Options } from './importFolder'
  import { importAll, importing, libraryChanged, stopImporting } from './importRun.svelte'
  import { saveWatched, unwatch, watch, watched, type Watched } from './watchedFolders.svelte'
  import {
    listFolders,
    createFolder,
    renameFolder,
    deleteFolder,
    removeTrees,
    folderStore,
    putBack,
    clashing,
    emptyFolders,
    mergeFolders,
    moveFolders,
    type Places,
    setBookFolder,
    setFoldersOrder,
    setBookTags,
    changeTags,
    MAX_TAG_NAME,
    type TagAction,
    booksWithin,
    tagsOf,
    hasTag,
    subtree,
    childFolders,
    folderPath,
    fitsIn,
    MAX_DEPTH,
    type Folder,
  } from './folders'

  let {
    onOpen,
    page = $bindable('library'),
  }: { onOpen: (b: Book, at?: string) => void; page?: 'library' | 'notes' | 'settings' | 'book' | 'catalogs' | 'stats' } = $props()

  let books = $state<Book[]>([])
  let folders = $state<Folder[]>([])
  let pickedTags = $state<string[]>([])
  let dialog = $state<
    | { kind: 'add' }
    | { kind: 'link' }
    | { kind: 'folder'; found: FoundFolder; again?: Watched; into: string | null }
    | { kind: 'renameTag'; tag: string }
    | { kind: 'mergeTag'; tag: string }
    | { kind: 'new'; parent: string | null }
    | { kind: 'rename' | 'moveFolder'; folder: Folder }
    | { kind: 'moveBook' | 'tags'; book: Book }
    /** With `books`, those are deleted as well, though they are in none of the folders. With `removed`, it is settled
     *  that these books go, and only whether everywhere is asked. */
    | { kind: 'deleteFolders'; folders: Folder[]; books?: Book[]; removed?: Book[] }
    | { kind: 'group'; books: string[]; parent: string | null; name: string }
    /** `everywhere` unset: the choice is the reader's (when the book is synced). */
    | { kind: 'remove'; book: Book; everywhere?: boolean; done?: (removed: boolean) => void }
    | { kind: 'tagMany' | 'removeMany' | 'stopSync'; books: Book[] }
    | { kind: 'moveMany'; books: Book[]; folders: Folder[] }
    /** Folders of these names are already where these go. */
    | { kind: 'sameName'; ids: string[]; into: string | null; same: Folder[] }
    | { kind: 'mergeFolders' | 'deleteEmpty'; folders: Folder[] }
    | null
  >(null)
  let loaded = $state(false)
  arrive()
  /** The words searched for, without the filters written among them (LibrarySearch). */
  const words = $derived(read(search.text, names).words)
  let sort = $state<Sort>((localStorage.getItem('rh.sort') as Sort) || 'recent')
  let layout = $state<Layout>((localStorage.getItem('rh.layout') as Layout) || 'grid')
  /** Folders as tiles with their books' covers, among the books, not as chips above them. */
  let folderTiles = $state(localStorage.getItem('rh.folderTiles') === '1')
  let dragging = $state(false)
  // A page slides in when it is switched to, but not when the library first shows (at start, or back from a book).
  const firstPage = untrack(() => page)
  let moved = $state(false)
  $effect.pre(() => {
    if (page !== firstPage) moved = true
  })
  /** The book whose page is open. */
  const viewed = $derived(books.find((b) => b.id === libraryNav.book))
  /** The page a book's page was opened from, where Back goes. */
  let bookFrom: 'library' | 'notes' | 'stats' = 'library'
  function view(book: Book, from: typeof bookFrom = 'library') {
    libraryNav.book = book.id
    bookFrom = from
    if (from === 'stats') statsFrom = 'library' // back from there goes on to the library, not round in a circle
    page = 'book'
  }
  /** The widgets are being put in order, added and taken away. */
  let arranging = $state(false)
  // Also when another widget is turned on: it reads which ones are.
  $effect(() => {
    if (page === 'library') void loadWidgets()
    else arranging = false
  })
  /** From the settings: the library, at its top, with the widgets to arrange. A search or a tag would hide them. */
  function arrangeWidgets() {
    search.text = ''
    pickedTags = []
    libraryScroll = 0
    page = 'library'
    arranging = true
  }
  function openStats() {
    statsFrom = 'library'
    page = 'stats'
  }
  /** The statistics opened from a book's page go back to it. */
  let statsFrom: 'library' | 'book' = 'library'
  function bookStats(book: Book) {
    showBook(book.id)
    statsFrom = bookFrom === 'stats' ? 'library' : 'book'
    page = 'stats'
  }
  // The pages share one scrolling area (.home). Each other page (a book's, notes, settings) opens at its top; the
  // library comes back scrolled to where it was left.
  let home: HTMLDivElement
  let libraryScroll = 0
  /** What the area shows: the page, and on a book's page which book. */
  let shownKey = ''
  const pageKey = () => (page === 'book' ? `book ${libraryNav.book}` : page)
  $effect.pre(() => {
    const key = pageKey()
    untrack(() => {
      if (key !== shownKey && shownKey === 'library' && home) libraryScroll = home.scrollTop
    })
  })
  $effect(() => {
    const key = pageKey()
    untrack(() => {
      if (!home || key === shownKey) return
      home.scrollTop = key === 'library' ? libraryScroll : 0
      shownKey = key
    })
  })

  // Removed here or on another device: back to the library.
  $effect(() => {
    if (page === 'book' && loaded && !viewed) page = bookFrom
  })

  // The library may be shown a plugin's way (plugins.svelte.ts, libraryView): its frame is then laid over the area the
  // shelf is in, and the shelf is left out. An empty library is always the app's own, which says how to add a book.
  const pluginView = $derived(page === 'library' && (!loaded || books.length > 0) ? libraryViewNow() : null)
  $effect(() => {
    const view = pluginView
    if (view && view !== 'waiting') return untrack(() => showLibraryView(view))
  })
  $effect(() => {
    if (!pluginView) return
    const measure = () => {
      const { left, top, width, height } = home.getBoundingClientRect()
      libraryView.place = { left, top, width, height }
    }
    measure()
    // Its place too, not only its size: a banner over the title bar moves it down.
    const size = new ResizeObserver(measure)
    size.observe(home)
    addEventListener('resize', measure)
    return () => {
      size.disconnect()
      removeEventListener('resize', measure)
    }
  })
  onMount(() => {
    const offShow = setShower((book) => view(book))
    const offRemove = setRemover(
      (book) =>
        new Promise((done) => {
          if (dialog?.kind === 'remove') dialog.done?.(false)
          dialog = { kind: 'remove', book, done }
        }),
    )
    return () => {
      if (dialog?.kind === 'remove') dialog.done?.(false)
      offShow()
      offRemove()
    }
  })

  /** How many notes the notes page is showing, for its title. */
  let noteCount = $state(0)
  /** Esc leaves the notes or settings page, unless it is for a dialog or a text field there. */
  function onEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || page === 'library') return
    if (bookMenu.id || document.querySelector('[aria-modal="true"], [role="listbox"]') || (e.target as Element).closest?.('input, textarea, [contenteditable="true"]')) return
    goUp()
  }
  /** Up from the page that is open; inside a catalog, one catalog page at a time. */
  function goUp() {
    if (page === 'catalogs' && catalogBack()) return
    const to = page === 'book' ? bookFrom : page === 'stats' ? statsFrom : 'library'
    statsFrom = 'library'
    page = to
  }
  /** Phones get a sheet from the bottom; computers a menu under the button. */
  function addBooks(e?: MouseEvent) {
    if (isMobile || !e) dialog = { kind: 'add' }
    else toggleMenuAtButton('add', e)
  }
  function openCatalogs() {
    dialog = null
    catalogs.trail = []
    page = 'catalogs'
  }
  /** Looking through a folder. */
  let looking = $state(false)
  let toast = $state('')
  /** The message says something went through: it gets a tick. */
  let toastDone = $state(false)
  let toastTimer: ReturnType<typeof setTimeout> | undefined
  /** Takes back what the message is about, while it shows. */
  let toastUndo = $state<(() => void) | null>(null)

  $effect(() => localStorage.setItem('rh.sort', sort))
  $effect(() => localStorage.setItem('rh.layout', layout))
  $effect(() => localStorage.setItem('rh.folderTiles', folderTiles ? '1' : '0'))

  // The books of the folder being looked at, subfolders included, narrowed to the picked tags.
  const within = $derived(booksWithin(books, folders, libraryNav.folder))
  const tagged = $derived(within.filter((b) => pickedTags.every((t) => hasTag(b.tags, t))))
  // While searching or filtering by tag, matches from subfolders are listed too, instead of the folders.
  const narrowed = $derived(!!search.text.trim() || pickedTags.length > 0)
  const current = $derived(currentBook(books))
  // A phone's search is in the title bar.
  /** The open books stay in reach here, as in the reader; a group can bring some back. */
  // Until the library is read it is taken to have books, as it nearly always does, so that the bar does not change then.
  const barBrand = $derived(isMobile && page === 'library' && (!loaded || books.length > 0 || folders.length > 0))
  /** A phone has the statistics and the plugins beside the library's search. In the bar they would leave no room for the
   *  app's name, or another page's title, so they are there only when there is no search. */
  const allInBar = $derived(!isMobile || !!pluginView || (page === 'library' && !barBrand))
  /** The settings, at the plugins that are there and those that can be added. */
  function toPlugins() {
    settingsAt.tab = 'plugins'
    page = 'settings'
  }
  const shown = $derived(
    visibleBooks(
      narrowed ? tagged : books.filter((b) => b.folderId === libraryNav.folder),
      words,
      sort,
      pins.ids,
    ),
  )
  // A tag stays listed while picked, so it can be unpicked.
  const tagChoices = $derived.by(() => {
    const here = tagsOf(within)
    return [...here, ...pickedTags.filter((t) => !hasTag(here, t))]
  })

  function goTo(id: string | null) {
    const go = () => {
      libraryNav.folder = id
      pickedTags = []
    }
    // Into a folder here or further down, or out of one: the tile that opens out, or that the open folder closes into.
    const from = folderPath(folders, libraryNav.folder).map((f) => f.id)
    const to = folderPath(folders, id).map((f) => f.id)
    const opening = to.length > from.length
    const [outer, inner] = opening ? [from, to] : [to, from]
    const tile = outer.every((f, i) => inner[i] === f) ? inner[outer.length] : undefined
    // A search lists books only, with no folders.
    if (!tile || search.text.trim()) return go()
    zoomFolder(tile, folderTiles ? tileBooks(books, folders, tile, sort, pins.ids).map((b) => b.id) : [], opening, go)
  }
  onMount(() => {
    const plain = folderUp.go
    folderUp.go = () => goTo(libraryNav.parent)
    return () => {
      folderUp.go = plain
    }
  })

  /** Make a folder and open the one it is in, so it shows. */
  async function newFolder(name: string, parent: string | null) {
    await saveName(createFolder(name, parent))
    goTo(parent)
  }

  /** A folder in a sentence, “Novels”, or the library. */
  const placeName = (f: Folder | undefined) => (f ? t('quote', { text: f.name }) : t('home.toLibrary'))
  /** “Novels” for one folder, “Dune” for one book, “2 folders and 3 books” for more. */
  function what(folders: Folder[], books: Book[]): string {
    if (folders.length + books.length === 1) return t('quote', { text: folders[0]?.name ?? books[0]!.title })
    const parts = [folders.length && t('home.folders', { n: folders.length }), books.length && t('lib.books', { n: books.length })]
    return new Intl.ListFormat(locale).format(parts.filter((p) => !!p) as string[])
  }
  /** The names of folders, of many only the first. */
  const some = (list: Folder[]) => list.slice(0, 8).map((f) => t('quote', { text: f.name })).join(', ') + (list.length > 8 ? '…' : '')
  /** “Title” for one book, “3 books” for more. */
  const which = (list: Book[]) => (list.length === 1 ? t('quote', { text: list[0]!.title }) : t('lib.books', { n: list.length }))

  // A voice still downloading when Settings is left: how far it has got, then that it is there.
  const voiceDownload = $derived.by(() => {
    if (page === 'settings') return ''
    const [id, done] = Object.entries(packs.progress)[0] ?? []
    const pack = packs.list.find((p) => p.id === id)
    return pack ? t('voices.downloadingToast', { name: packName(pack), pct: Math.round((done ?? 0) * 100) }) : ''
  })
  $effect(() => {
    const id = packs.finished
    if (!id) return
    packs.finished = null
    const pack = packs.list.find((p) => p.id === id)
    if (pack && untrack(() => page) !== 'settings') say(t('voices.downloadedToast', { name: packName(pack) }), true)
  })

  function say(msg: string, done = false, undo: (() => void) | null = null) {
    toast = msg
    toastDone = done
    toastUndo = undo
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => ((toast = ''), (toastUndo = null)), undo ? 8000 : 3500)
  }

  function hideWidget(key: string, name: string) {
    showWidget(key, false)
    say(key === CONTINUE ? t('home.continueHidden') : t('home.widgetHidden', { name }))
  }

  async function refresh() {
    ;[books, folders] = await Promise.all([listBooks(), listFolders(), loadWidgets()])
    learn(books)
    // The open folder may be gone (deleted here or on another device).
    if (!folders.some((f) => f.id === libraryNav.folder)) libraryNav.folder = null
    loaded = true
    remindAbout(currentBook(books))
    tellPlugins('library', null)
    resumeMetadata(books, libraryChanged)
    fillMissingCovers(books, refresh)
  }

  $effect(() => {
    libraryNav.parent = folders.find((f) => f.id === libraryNav.folder)?.parentId ?? null
  })

  /**
   * Close the dialog and show the result of a folder or tag change. It takes the already started change: what it
   * is about is read from the dialog, which is gone once this runs.
   */
  async function organise(change: Promise<unknown>) {
    dialog = null
    toastUndo = null // it would take this back as well
    try {
      await change
    } catch (e) {
      say(String(e))
    }
    await refresh()
  }

  const placesNow = (): Places => ({ folders: $state.snapshot(folders), books: books.map(({ id, folderId }) => ({ id, folderId })) })

  /** Change where folders and books are, say what was done, and offer to put it all back. `made`: a folder just made for
   *  it, which goes again then. */
  async function rearrange(change: () => Promise<unknown>, done: string, made?: string) {
    dialog = null
    const before = placesNow()
    try {
      await change()
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
      return refresh()
    }
    clearSelection()
    await refresh()
    say(done, false, () => undo(before, made))
  }

  async function undo(before: Places, made?: string) {
    toastUndo = null
    try {
      const anew = await putBack(folderStore, before, placesNow())
      // A folder on this device whose new books went into one that was deleted: they go there again.
      for (const w of watched.list) w.into = (w.into && anew.get(w.into)) ?? w.into
      if (anew.size) saveWatched()
      if (made && folders.some((f) => f.id === made)) await deleteFolder(made)
      say(t('home.undone'), true)
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
    }
    await refresh()
  }

  /** For the name dialog, which stays open and shows why a name was refused. */
  async function saveName(change: Promise<unknown>) {
    await change
    dialog = null
    await refresh()
  }

  /** What is dragged with a book or a folder: all that is picked, if it is. */
  const draggedWith = (id: string) => (isSelected(id) ? [id, ...shownIds.filter((x) => x !== id && isSelected(x))] : [id])
  const foldersOf = (ids: string[]) => folders.filter((f) => ids.includes(f.id))
  const booksOf = (ids: string[]) => ids.flatMap((id) => books.find((b) => b.id === id) ?? [])

  /**
   * Move books and folders into a folder, or to the top level. Folders that would be too deep there stay. When there is
   * one of the same name, it is asked whether to `merge` the two.
   */
  async function moveInto(ids: string[], into: string | null, merge = false, made?: string) {
    const going = booksOf(ids).filter((b) => b.folderId !== into)
    const moving = foldersOf(ids).filter((f) => f.parentId !== into && f.id !== into)
    const fitting = moving.filter((f) => fitsIn(folders, f.id, into))
    if (!going.length && !fitting.length) {
      dialog = null
      if (moving.length) say(t('home.tooDeep', { n: MAX_DEPTH }))
      return
    }
    const same = clashing(folders, fitting.map((f) => f.id), into)
    if (same.length && !merge) {
      dialog = { kind: 'sameName', ids, into, same }
      return
    }
    const where = placeName(folders.find((f) => f.id === into))
    const stay = moving.length - fitting.length
    const done =
      fitting.length + going.length === 1 ? t('home.moved', { title: fitting[0]?.name ?? going[0]!.title, where })
      : fitting.length ? t('home.movedWhat', { what: what(fitting, going), where })
      : t('home.movedMany', { books: t('lib.books', { n: going.length }), where })
    await rearrange(async () => {
      await moveFolders(folderStore, placesNow(), fitting.map((f) => f.id), into)
      await Promise.all(going.map((b) => setBookFolder(b.id, into)))
    }, stay ? `${done}. ${t('home.notFit', { n: stay, max: MAX_DEPTH })}` : done, made)
  }

  /** Move them into a folder made for them. */
  async function moveIntoNew(ids: string[], name: string, parent: string | null) {
    const { id } = await createFolder(name, parent)
    folders = await listFolders()
    await moveInto(ids, id, false, id)
  }

  /** Whether any of them can go into it. */
  const canGo = (ids: string[], into: string | null) =>
    booksOf(ids).length > 0 || foldersOf(ids).some((f) => fitsIn(folders, f.id, into) || f.id === into)

  /** Books dragged onto another: ask what to call the folder that will hold them all. */
  function dropOnBook(ids: string[], other: string) {
    const target = books.find((b) => b.id === other)
    if (!target) return
    const parent = target.folderId
    if (folderPath(folders, parent).length >= MAX_DEPTH) return say(t('home.tooDeep', { n: MAX_DEPTH }))
    const taken = new Set(childFolders(folders, parent).map((f) => f.name.toLowerCase()))
    let name = t('home.folder')
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = t('home.folderN', { n })
    dialog = { kind: 'group', books: [other, ...ids], parent, name }
  }

  async function group(name: string, ids: string[], parent: string | null) {
    await saveName(
      createFolder(name, parent).then(async (folder) => {
        for (const id of ids) await setBookFolder(id, folder.id)
      }),
    )
    if (ids.some(isSelected)) clearSelection()
  }

  async function dropOnRead(ids: string[]) {
    const dropped = booksOf(ids)
    const read = !dropped.every(isFinished)
    if (dropped.length === 1) return markRead(dropped[0]!, read)
    const changed = dropped.filter((b) => isFinished(b) !== read)
    for (const b of changed) await setRead(b, read)
    clearSelection()
    await refresh()
    say(t(read ? 'home.areRead' : 'home.areUnread', { books: t('lib.books', { n: changed.length }) }))
    syncNow()
  }

  function dropOnBin(ids: string[]) {
    const dropped = booksOf(ids)
    const gone = foldersOf(ids)
    if (gone.length) removeFolders(gone, dropped)
    else if (dropped.length > 1) dialog = { kind: 'removeMany', books: dropped }
    else if (dropped[0]) remove(dropped[0])
  }

  async function flattenFolder(folder: Folder) {
    // Deepest first: removing a folder moves its books up a level, so they all end up in this one.
    const inside = [...subtree(folders, folder.id)].slice(1).reverse()
    const ok = await ask(
      t('home.flattenMsg', { name: folder.name, n: inside.length }),
      { title: t('lib.flatten'), kind: 'warning', okLabel: t('home.flatten'), cancelLabel: t('ui.cancel') },
    )
    if (!ok) return
    await rearrange(async () => {
      for (const id of inside) await deleteFolder(id)
    }, t('home.deleted', { what: t('home.folders', { n: inside.length }) }))
  }

  /** Rename, merge or delete tags on every book, keeping the filter on what they became. */
  async function retag(from: string[], to?: string) {
    await changeTags(books, from, to)
    if (pickedTags.some((t) => hasTag(from, t))) {
      const kept = pickedTags.filter((t) => !hasTag(from, t) && t.toLowerCase() !== to?.toLowerCase())
      pickedTags = to ? [...kept, to.trim().replace(/\s+/g, ' ')] : kept
    }
  }

  async function tagAction(action: TagAction, tag: string) {
    if (action === 'rename') dialog = { kind: 'renameTag', tag }
    else if (action === 'merge') dialog = { kind: 'mergeTag', tag }
    else {
      const count = books.filter((b) => hasTag(b.tags, tag)).length
      const ok = await ask(t('home.deleteTagMsg', { tag, books: t('lib.books', { n: count }) }), {
        title: t('home.deleteTag'),
        kind: 'warning',
        okLabel: t('home.deleteTag'),
        cancelLabel: t('ui.cancel'),
      })
      if (ok) await organise(retag([tag]))
    }
  }

  const deleteEmpty = (list: Folder[]) =>
    rearrange(() => removeTrees(folderStore, folders, list.map((f) => f.id)), t('home.deleted', { what: t('home.folders', { n: list.length }) }))

  /** Make the picked folders into one. */
  async function mergePicked(list: Folder[], name: string) {
    const wanted = name.trim().replace(/\s+/g, ' ')
    const others = childFolders(folders, list[0]!.parentId).filter((f) => !list.includes(f))
    // Checked before anything is moved.
    if (others.some((f) => f.name.toLowerCase() === wanted.toLowerCase())) throw t('home.nameTaken', { name: wanted })
    await rearrange(() => mergeFolders(folderStore, placesNow(), list.map((f) => f.id), wanted), t('home.mergedFolders', { what: t('home.folders', { n: list.length }), name: wanted }))
  }

  const removeFolders = (gone: Folder[], loose: Book[] = []) => (dialog = { kind: 'deleteFolders', folders: gone, books: loose })
  function removeItems(gone: Folder[], loose: Book[]) {
    if (gone.length) removeFolders(gone, loose)
    else dialog = { kind: 'removeMany', books: loose }
  }

  /** Delete folders and `removed` books. A book in one of the folders that is not among those moves up a level, and so
   *  do the folders inside then. */
  async function deleteFolders(gone: Folder[], removed: Book[], everywhere?: boolean) {
    const synced = syncOn && removed.some((b) => b.syncEnabled)
    if (synced && everywhere === undefined) {
      dialog = { kind: 'deleteFolders', folders: gone, removed }
      return
    }
    const done = t('home.deleted', { what: what(gone, removed) })
    if (!removed.length) {
      return rearrange(async () => {
        for (const f of gone) await deleteFolder(f.id)
      }, done)
    }
    await organise(
      (async () => {
        for (const b of removed) await removeBook(b.id, !!everywhere)
        const going = new Set(removed.map((b) => b.id))
        const inside = gone.flatMap((f) => booksWithin(books, folders, f.id))
        if (inside.length && inside.every((b) => going.has(b.id))) await removeTrees(folderStore, folders, gone.map((f) => f.id))
        else for (const f of gone) await deleteFolder(f.id)
        clearSelection()
        say(done)
      })(),
    )
    if (synced && !everywhere) loadSyncStatus()
    if (everywhere) syncNow()
  }

  async function importPaths(paths: string[]) {
    const files = supported(paths)
    if (!files.length) return say(t('home.noSupported'))
    // New books land in the folder being looked at.
    const into = libraryNav.folder
    await importAll(files.map((path) => ({ path, place: () => into })))
  }

  /** Files import at once; with a folder among them, what is in it is shown first. */
  async function importDropped(paths: string[]) {
    const files = supported(paths)
    const others = paths.filter((p) => !files.includes(p))
    looking = others.length > 0
    // What is neither a book nor a folder is passed by.
    const inside = (await Promise.all(others.map((p) => lookIn(p).catch(() => null)))).filter((f) => !!f)
    looking = false
    if (!inside.length) return importPaths(files)
    const loose = files.map((path) => ({ path, name: path.split(/[\\/]/).pop() ?? path, dirs: [], size: 0 }))
    showFound(together(inside, loose))
  }

  function showFound(found: FoundFolder) {
    if (!found.files.length) return say(t('folder.none'))
    page = 'library'
    dialog = { kind: 'folder', found, into: libraryNav.folder }
  }

  async function addFolder() {
    dialog = null
    try {
      const root = await pickFolder()
      if (!root) return
      looking = true
      showFound(await lookIn(root))
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
    } finally {
      looking = false
    }
  }

  /** Look for books that were not in a remembered folder the last time. */
  async function checkFolder(folder: Watched) {
    dialog = null
    looking = true
    // A folder that is gone, or not reachable now, can still be forgotten.
    let found: FoundFolder = { root: folder.root, name: folder.name, files: [], more: false }
    try {
      found = await lookIn(folder.root)
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
    }
    looking = false
    const seen = new Set(folder.seen)
    const into = folders.some((f) => f.id === folder.into) ? folder.into : null
    // The kinds of files left out the last time are not news.
    const files = chosen(found.files, folder.options).filter((f) => !seen.has(markOf(f)))
    dialog = { kind: 'folder', found: { ...found, files }, again: folder, into }
  }

  async function importFound(found: FoundFolder, into: string | null, options: Options, keep: boolean) {
    dialog = null
    const levels = MAX_DEPTH - folderPath(folders, into).length
    const entry = keep ? watch({ root: found.root, name: found.name, into, options }) : null
    const folderFor = folderMaker(await listFolders(), into, createFolder)
    await importAll(
      chosen(found.files, options).map((file) => ({
        path: file.path,
        place: () => folderFor(placeOf(file, found, options, levels)),
        done: () => entry?.seen.push(markOf(file)),
      })),
    )
    saveWatched()
  }

  /** What was at an address: into the folder being looked at, and opened if it is to be read now. */
  async function linkAdded(book: Book, isNew: boolean, read: boolean) {
    dialog = null
    if (isNew && libraryNav.folder) await setBookFolder(book.id, libraryNav.folder)
    await refresh()
    const it = books.find((b) => b.id === book.id) ?? book
    if (read) return onOpen(it)
    say(t(isNew ? 'article.added' : 'article.already', { title: it.title }), isNew)
  }

  async function addFiles() {
    const picked = await pickFiles()
    if (picked.length) await importPaths(picked)
  }

  // Picked books and folders (selection.svelte.ts): only those still shown count; another folder, a search or a page lets
  // go.
  const shownFolders = $derived(narrowed ? [] : sortFolders(childFolders(folders, libraryNav.folder), sort))
  /** Folders and books together on the shelf when folder tiles are on (interleaved in Custom sort). */
  const shelf = $derived(folderTiles && !narrowed ? shelfItems(shownFolders, shown, sort) : null)
  /** All that can be picked, in the order it is shown. */
  const shownIds = $derived(shelf ? shelf.map((x) => x.id) : [...shownFolders, ...shown].map((x) => x.id))
  const picked = $derived(shown.filter((b) => isSelected(b.id)))
  const pickedFolders = $derived(shownFolders.filter((f) => isSelected(f.id)))
  const pickedCount = $derived(picked.length + pickedFolders.length)
  /** The picked books, and those in the picked folders. */
  const pickedAll = $derived([...picked, ...pickedFolders.flatMap((f) => booksWithin(books, folders, f.id))])
  const pickOne = (id: string, range: boolean) => pick(id, shownIds, range)
  /** Picking: started with the Select button, or by picking one. */
  const selecting = $derived(selection.active || pickedCount > 0)
  $effect(() => {
    const here = new Set(shownIds)
    const keep = page === 'library' ? selection.ids.filter((id) => here.has(id)) : []
    if (page !== 'library') selection.active = false
    if (keep.length !== untrack(() => selection.ids.length)) {
      selection.ids = keep
      if (!keep.length) selection.anchor = null
    }
  })

  function pinPicked() {
    const all = picked.every((b) => isPinned(b.id))
    for (const b of picked) if (isPinned(b.id) === all) togglePin(b.id)
  }

  async function syncPicked() {
    if (pickedAll.every((b) => b.syncEnabled)) {
      dialog = { kind: 'stopSync', books: pickedAll }
      return
    }
    const books = pickedAll.filter((b) => !b.syncEnabled)
    for (const b of books) await setBookSync(b.id, true)
    await refresh()
    say(t('home.willSync', { books: t('lib.books', { n: books.length }) }))
    syncNow()
  }

  /** The books stay here. What is stored of them stays for the other devices, or is deleted. */
  async function stopSync(books: Book[], deleteStored: boolean) {
    dialog = null
    for (const b of books) await setBookSync(b.id, false, deleteStored)
    await refresh()
    const n = t('lib.books', { n: books.length })
    const [title, place] = [books.length === 1 ? books[0]!.title : '', placeNames()]
    if (deleteStored) say(title ? t('home.leftSyncOne', { title, place }) : t('home.leftSync', { books: n, place }))
    else say(title ? t('home.stayHereOne', { title }) : t('home.stayHere', { books: n }))
    if (deleteStored) syncNow() // delete it now rather than at the next sync
  }

  /** Tags for many books: those all of them have can be taken off, and any can be added to all. */
  function tagMany(books: Book[], common: string[], tags: string[]) {
    const dropped = common.filter((t) => !hasTag(tags, t))
    return Promise.all(
      books.map((b) => {
        const kept = b.tags.filter((t) => !hasTag(dropped, t))
        return setBookTags(b.id, [...kept, ...tags.filter((t) => !hasTag(kept, t))])
      }),
    )
  }

  async function removeMany(books: Book[], everywhere: boolean) {
    dialog = null
    const synced = syncOn && books.some((b) => b.syncEnabled)
    for (const b of books) await removeBook(b.id, everywhere)
    clearSelection()
    await refresh()
    if (synced && !everywhere) loadSyncStatus()
    const n = t('lib.books', { n: books.length })
    say(everywhere ? t('home.deletedManyEverywhere', { books: n }) : t('home.removedMany', { books: n }))
    if (everywhere && syncOn) syncNow()
  }

  // Ctrl+A picks every book shown, Ctrl+Alt+A the folders too, Esc lets them all go. Not while typing, nor over a dialog
  // or a menu.
  // The back button is also where one grabs the title bar: pressed and moved, it drags the window instead.
  let dragged = false
  function backPress(e: PointerEvent) {
    if (e.button !== 0 || e.pointerType === 'touch') return
    dragged = false
    const x = e.clientX
    const y = e.clientY
    const move = (m: PointerEvent) => {
      if (Math.hypot(m.clientX - x, m.clientY - y) < 4) return
      dragged = true
      stop()
      getCurrentWindow().startDragging().catch(console.warn)
    }
    const stop = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', stop)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', stop)
  }
  /** A click that ends a drag is not a click (one from the keyboard, detail 0, always is). */
  function backClick(e: MouseEvent) {
    const wasDrag = dragged && e.detail > 0
    dragged = false
    if (!wasDrag) goUp()
  }

  function selectionKeys(e: KeyboardEvent) {
    if (page !== 'library' || dialog || bookMenu.id) return
    // Ctrl+F: to the library's search, its text picked so typing replaces it.
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && isLetter(e, 'f')) {
      const find = document.querySelector<HTMLInputElement>(`input[type="search"][aria-label="${CSS.escape(t('lib.searchLabel'))}"]`)
      if (find && !document.querySelector('[aria-modal="true"]')) {
        e.preventDefault()
        find.focus()
        find.select()
      }
      return
    }
    const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]')
    if (typing || document.querySelector('[aria-modal="true"]')) return
    if (toastUndo && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && isLetter(e, 'z')) {
      e.preventDefault()
      toastUndo()
    } else if ((e.ctrlKey || e.metaKey) && isLetter(e, 'a')) {
      e.preventDefault()
      // With no books here, the folders are all there is.
      selection.ids = e.altKey || !shown.length ? shownIds : shown.map((b) => b.id)
    } else if (e.key === 'Escape' && (selection.ids.length || selection.active)) {
      e.preventDefault()
      clearSelection()
    }
  }

  /** Whether a sync service is set up: books then have a sync status and sync actions. */
  const syncOn = $derived(syncSetUp())

  /** Ask how a book goes (in a dialog of the app's own); a synced book may be removed from here only, or everywhere. */
  function remove(book: Book, everywhere?: boolean) {
    if (dialog?.kind === 'remove') dialog.done?.(false)
    dialog = { kind: 'remove', book, everywhere }
  }

  function cancelRemove() {
    if (dialog?.kind === 'remove') dialog.done?.(false)
    dialog = null
  }

  async function doRemove(book: Book, everywhere: boolean, done?: (removed: boolean) => void) {
    dialog = null
    const synced = syncOn && book.syncEnabled
    try {
      await removeBook(book.id, everywhere)
    } catch (e) {
      done?.(false)
      throw e
    }
    done?.(true)
    await refresh()
    if (synced && !everywhere) loadSyncStatus() // the "deleted here only" count changed
    say(everywhere ? t('home.deletedEverywhere', { title: book.title }) : t('home.removed', { title: book.title }))
    if (everywhere && syncOn) syncNow() // send the removal out now rather than at the next sync
  }

  async function share(book: Book) {
    try {
      await shareBook(book)
    } catch (e) {
      console.error(e)
      say(t('home.shareFailed', { title: book.title }))
    }
  }

  // Unread: a mark only for a book read to the end, which would count as read without one. Otherwise no mark, so
  // reaching the end later makes it read.
  const setRead = (book: Book, read: boolean) => setBookRead(book.id, read ? true : book.progress >= 0.995 ? false : null)

  async function markRead(book: Book, read: boolean) {
    await setRead(book, read)
    if (read) await runAutoRules(book.id, 'auto-finished').catch(console.warn)
    await refresh()
    say(read ? t('home.isRead', { title: book.title }) : t('home.isUnread', { title: book.title }))
    syncNow()
  }

  async function setSync(book: Book, enabled: boolean) {
    if (!enabled) {
      dialog = { kind: 'stopSync', books: [book] }
      return
    }
    await setBookSync(book.id, true)
    await refresh()
    say(t('home.willSyncOne', { title: book.title }))
    syncNow() // upload it now
  }

  let orderSyncTimer: ReturnType<typeof setTimeout> | undefined
  function syncOrderSoon() {
    if (!syncOn) return
    clearTimeout(orderSyncTimer)
    orderSyncTimer = setTimeout(() => void syncNow(), 1500)
  }

  async function reorderBooks(ids: string[], target: string, edge: 'before' | 'after') {
    const changes = reorderChanges(shown, ids, target, edge)
    if (!changes.length) return
    const next = new Map(changes.map((c) => [c.id, c.sortOrder]))
    books = books.map((b) => (next.has(b.id) ? { ...b, sortOrder: next.get(b.id)! } : b))
    try {
      await setBooksOrder(changes)
      syncOrderSoon()
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
      await refresh()
    }
  }

  async function reorderFolders(ids: string[], target: string, edge: 'before' | 'after') {
    const changes = reorderChanges(shownFolders, ids, target, edge)
    if (!changes.length) return
    const next = new Map(changes.map((c) => [c.id, c.sortOrder]))
    folders = folders.map((f) => (next.has(f.id) ? { ...f, sortOrder: next.get(f.id)! } : f))
    try {
      await setFoldersOrder(changes)
      syncOrderSoon()
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
      await refresh()
    }
  }

  async function reorderShelf(ids: string[], target: string, edge: 'before' | 'after') {
    if (!shelf) return
    const changes = reorderChanges(shelf, ids, target, edge)
    if (!changes.length) return
    const next = new Map(changes.map((c) => [c.id, c.sortOrder]))
    const bookIds = new Set(books.map((b) => b.id))
    const bookChanges = changes.filter((c) => bookIds.has(c.id))
    const folderChanges = changes.filter((c) => !bookIds.has(c.id))
    if (bookChanges.length) books = books.map((b) => (next.has(b.id) ? { ...b, sortOrder: next.get(b.id)! } : b))
    if (folderChanges.length) folders = folders.map((f) => (next.has(f.id) ? { ...f, sortOrder: next.get(f.id)! } : f))
    try {
      await Promise.all([
        bookChanges.length ? setBooksOrder(bookChanges) : undefined,
        folderChanges.length ? setFoldersOrder(folderChanges) : undefined,
      ])
      syncOrderSoon()
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
      await refresh()
    }
  }

  // A sync may have brought in books, progress, notes, or rules from other devices: show them.
  $effect(() => {
    if (sync.changes) {
      refresh()
      void loadRules()
    }
  })
  // So may an import, which goes on while a book is open.
  $effect(() => {
    if (importing.changed) refresh()
  })
  $effect(() => {
    if (!importing.outcome) return
    say(importing.outcome)
    importing.outcome = ''
  })

  onMount(() => {
    refresh()
    void loadRules()
    autoSync()
    // Drop book files anywhere on the window to import them.
    const unlisten = getCurrentWebview().onDragDropEvent((e) => {
      const p = e.payload
      if (p.type === 'enter' || p.type === 'over') dragging = true
      else if (p.type === 'leave') dragging = false
      else if (p.type === 'drop') {
        dragging = false
        importDropped(p.paths)
      }
    })
    // "Open a book…" from the taskbar's list (App).
    const pick = () => addFiles()
    addEventListener('readahead-add-books', pick)
    // A book read in its own window closed: show where it was left.
    const offClosed = getCurrentWindow().listen('book-window-closed', () => refresh())
    // A plugin added a book.
    const offAdded = getCurrentWindow().listen('library-changed', () => refresh())
    const offStats = getCurrentWindow().listen(CHANGED, () => loadWidgets())
    return () => {
      clearTimeout(orderSyncTimer)
      unlisten.then((f) => f())
      offClosed.then((f) => f())
      offAdded.then((f) => f())
      offStats.then((f) => f())
      removeEventListener('readahead-add-books', pick)
    }
  })
  // The taskbar's list follows the books read last.
  $effect(() => {
    if (loaded) showRecentBooks(books)
  })
</script>

{#snippet brand()}
  <div class="brand-room"><PageHeader bar /></div>
{/snippet}

{#snippet back()}
  <BarBack onclick={backClick} onpointerdown={backPress}>
    {#if page === 'notes'}
      {t('page.notes')} {#if noteCount}<span class="bar-count">{noteCount}</span>{/if}
    {:else if page === 'book'}
      {t('home.book')}
    {:else if page === 'catalogs'}
      {catalogs.trail.at(-1)?.title ?? t('add.catalogs')}
    {:else if page === 'stats'}
      {t('stats.title')}
    {:else}
      {t('home.settings')}
    {/if}
  </BarBack>
{/snippet}

<TitleBar brand={false} divider={false} leading={page === 'library' ? undefined : back} middle={barBrand || pluginView ? brand : undefined}>
  {#snippet actions()}
    {#if pluginView}
      <!-- The way back to the app's own shelf. -->
      {@const label = t(layout === 'grid' ? 'lib.asGrid' : 'lib.asList')}
      <button class="ghost nav" onclick={() => chooseLibraryView(null)} aria-label={label} title={label}><Icon name={layout} /></button>
    {/if}
    <button
      class="ghost nav"
      class:on={page === 'notes'}
      aria-pressed={page === 'notes'}
      aria-label={t('home.allNotes')}
      title={t('home.allNotesTitle')}
      onclick={() => (page = page === 'notes' ? 'library' : 'notes')}
    >
      <Icon name="notes" />
    </button>
    {#if settings.statsShown && allInBar}
      <button
        class="ghost nav"
        class:on={page === 'stats'}
        aria-pressed={page === 'stats'}
        aria-label={t('stats.title')}
        title={t('stats.title')}
        onclick={() => ((statsFrom = 'library'), (page = page === 'stats' ? 'library' : 'stats'))}
      >
        <Icon name="stats" />
      </button>
    {/if}
    <button class="add-outline" aria-haspopup="menu" onclick={addBooks} title={t('add.title')} aria-label={t('add.title')}>
      <Icon name="plus" size={18} />
    </button>
    <!-- A computer has a button for each page as well, unless there are many. -->
    {#if !isMobile && pagesHere().length <= IN_BAR}<PluginButton pages />{/if}
    {#if isMobile ? allInBar : pluginsHere}<PluginMenu bar onStore={pluginsHere ? toPlugins : undefined} />{/if}
    <SyncStatus />
    <button
      class="ghost nav"
      class:on={page === 'settings'}
      aria-pressed={page === 'settings'}
      aria-label={t('home.settings')}
      title={t('home.settings')}
      onclick={() => (page = page === 'settings' ? 'library' : 'settings')}
    >
      <Icon name="gear" />
    </button>
  {/snippet}
</TitleBar>

<!-- A new version: across the window, under the top bar. -->
<UpdateBanner />

<svelte:window onkeydown={(e) => (onEscape(e), selectionKeys(e))} />

<div class="home" bind:this={home}>
  {#if isMobile && page === 'library' && !pluginView}<PullToSync {say} />{/if}
  {#key page}
    <!-- Notes and settings come from the right; the library comes back from the left. -->
    <div
      class="view"
      class:ahead={moved && page !== 'library'}
      class:back={moved && page === 'library'}
      class:fill={page === 'library' && loaded && !books.length && !folders.length}
    >
      {#if page === 'notes'}
        <NotesPage
          {books}
          {onOpen}
          onView={(b) => view(b, 'notes')}
          {syncOn}
          onRemove={remove}
          onSync={setSync}
          onMove={(book) => (dialog = { kind: 'moveBook', book })}
          onTags={(book) => (dialog = { kind: 'tags', book })}
          onShare={share}
          onMarkRead={markRead}
          bind:count={noteCount}
        />
      {:else if page === 'settings'}
        <!-- An empty library has no widgets, nor has one that a plugin shows its own way. -->
        <SettingsPage onArrange={(books.length || folders.length) && !libraryViewNow() ? arrangeWidgets : undefined} />
      {:else if page === 'stats'}
        <StatsPage {books} onView={(b) => view(b, 'stats')} {say} />
      {:else if page === 'book'}
        {#if viewed}
          {#key viewed.id}
            <BookPage
              book={viewed}
              folder={folders.find((f) => f.id === viewed.folderId)?.name}
              {syncOn}
              onRead={onOpen}
              onTags={(book) => (dialog = { kind: 'tags', book })}
              onMove={(book) => (dialog = { kind: 'moveBook', book })}
              onRemove={remove}
              onSync={setSync}
              onShare={share}
          onMarkRead={markRead}
              canMerge={tagsOf(books).length > 1}
              onTag={tagAction}
              onStats={bookStats}
            />
          {/key}
        {/if}
      {:else if page === 'catalogs'}
        <CatalogPage onRead={onOpen} onAdded={refresh} {say} />
      {:else if pluginView}
        <!-- Nothing: the plugin's frame is over it, or about to be. -->
      {:else if loaded && books.length === 0 && folders.length === 0}
        <EmptyLibrary onAdd={addBooks} />
      {:else if loaded}
        <!-- A phone has the logo and name in the title bar, and the search here in their place. -->
        {#snippet find()}<LibrarySearch {books} {folders} {onOpen} onView={view} />{/snippet}
        {#if isMobile}<div class="find">{@render find()}{#if settings.statsShown}<button class="to-stats" aria-label={t('stats.title')} title={t('stats.title')} onclick={openStats}><Icon name="stats" size={20} /></button>{/if}<PluginMenu onStore={pluginsHere ? toPlugins : undefined} /></div>{:else}<PageHeader />{/if}
        {#if (arranging || homeWidgets(books).length) && !narrowed}
          <div transition:fold><HomeWidgets {books} go={{ open: onOpen, stats: openStats }} onHide={hideWidget} bind:arranging /></div>
        {/if}
        <LibraryControls
          search={isMobile ? undefined : find}
          bind:sort
          bind:layout
          bind:folderTiles
          hasFolders={!narrowed && childFolders(folders, libraryNav.folder).length > 0}
          hasTags={tagChoices.length > 0}
          {arranging}
          onArrange={narrowed ? undefined : () => (arranging = !arranging)}
          selecting={selecting}
          onSelect={selecting ? clearSelection : shownIds.length ? startSelecting : undefined}
          onNewFolder={!narrowed && folderPath(folders, libraryNav.folder).length < MAX_DEPTH
            ? () => (dialog = { kind: 'new', parent: libraryNav.folder })
            : undefined}
        />
        <TagFilter tags={tagChoices} bind:picked={pickedTags} canMerge={tagsOf(books).length > 1} onAct={tagAction} />
        <!-- With tiles, the folders live in the shelf itself (interleaved in Custom sort), and only the path stays above it. -->
        {#snippet folderBar(part: 'all' | 'bar' | 'tile', tile?: Folder)}
          <FolderBar
            {folders}
            {books}
            current={libraryNav.folder}
            showFolders={!narrowed}
            tiles={folderTiles}
            {layout}
            {sort}
            {part}
            {tile}
            onGo={goTo}
            onNew={(parent) => (dialog = { kind: 'new', parent })}
            onRename={(folder) => (dialog = { kind: 'rename', folder })}
            onMove={(folder) => (dialog = { kind: 'moveFolder', folder })}
            onFlatten={flattenFolder}
            onDelete={(folder) => removeFolders([folder])}
            onPick={pickOne}
            onDeleteEmpty={() => (dialog = { kind: 'deleteEmpty', folders: emptyFolders(folders, books) })}
          />
        {/snippet}
        {#snippet folderTileSlot(folder: Folder)}{@render folderBar('tile', folder)}{/snippet}
        {@render folderBar(folderTiles ? 'bar' : 'all')}
        <BookShelf
          books={shown}
          items={shelf ?? undefined}
          {layout}
          {syncOn}
          canAdd={!narrowed}
          {onOpen}
          onView={view}
          onRemove={remove}
          onSync={setSync}
          onMove={(book) => (dialog = { kind: 'moveBook', book })}
          onTags={(book) => (dialog = { kind: 'tags', book })}
          onShare={share}
          onMarkRead={markRead}
          onAdd={addBooks}
          onPick={pickOne}
          folderTile={folderTiles && !narrowed ? folderTileSlot : undefined}
        />
      {/if}
    </div>
  {/key}
</div>

{#if page === 'library'}<BookDrag
    together={draggedWith}
    onFolder={moveInto}
    onBook={dropOnBook}
    onRemove={dropOnBin}
    isRead={(ids) => booksOf(ids).every(isFinished)}
    onRead={dropOnRead}
    fits={canGo}
    canReorder={sort === 'custom' && !narrowed}
    mixed={folderTiles}
    {layout}
    onReorderBooks={reorderBooks}
    onReorderFolders={reorderFolders}
    onReorderShelf={reorderShelf}
  />{/if}

{#if page === 'library' && !pluginView && !isMobile}<DragSelect area={() => home} />{/if}

{#if page === 'library' && (pickedCount || selection.active)}
  <SelectionBar
    count={pickedCount}
    total={shownIds.length}
    allPinned={picked.every((b) => isPinned(b.id))}
    allSynced={pickedAll.every((b) => b.syncEnabled)}
    onPin={pickedFolders.length ? undefined : pinPicked}
    onMove={() => (dialog = { kind: 'moveMany', books: picked, folders: pickedFolders })}
    onMerge={pickedFolders.length > 1 && !picked.length ? () => (dialog = { kind: 'mergeFolders', folders: pickedFolders }) : undefined}
    onTags={pickedFolders.length ? undefined : () => (dialog = { kind: 'tagMany', books: picked })}
    onSync={syncOn && (pickedAll.length || !pickedCount) ? syncPicked : undefined}
    onRemove={() => removeItems(pickedFolders, picked)}
    onAll={() => (selection.ids = shownIds)}
    onClear={clearSelection}
  />
{/if}

{#if bookMenu.id === 'add'}
  <Menu>
    <button role="menuitem" onclick={menuAction(addFiles)}><Icon name="upload" size={14} /> {t('home.importFiles')}</button>
    {#if canImportFolder}
      <button role="menuitem" onclick={menuAction(addFolder)}><Icon name="folder" size={14} /> {t('add.folder')}…</button>
      {#each watched.list as w (w.root)}
        <button role="menuitem" title={w.root} onclick={menuAction(() => checkFolder(w))}><Icon name="refresh" size={14} /> {t('folder.check', { name: w.name })}</button>
      {/each}
    {/if}
    <button role="menuitem" onclick={menuAction(() => (dialog = { kind: 'link' }))}><Icon name="link" size={14} /> {t('add.link')}…</button>
    <button role="menuitem" onclick={menuAction(openCatalogs)}><Icon name="globe" size={14} /> {t('add.catalogs')}</button>
    {#if plugins.sources.length}
      <hr />
      {#each plugins.sources as s (`${s.plugin}/${s.id}`)}
        <button role="menuitem" title={s.about || s.from} onclick={menuAction(() => runSource(s))}><Icon name={iconOf(s)} size={14} /> {s.name}</button>
      {/each}
    {/if}
  </Menu>
{/if}

{#if exporting.books}
  <ExportDialog books={exporting.books} all={exporting.all} onClose={closeExport} onDone={(m) => say(m, true)} />
{/if}

{#if dialog?.kind === 'add'}
  <AddSheet
    onFiles={() => {
      dialog = null
      addFiles()
    }}
    onFolder={canImportFolder ? addFolder : undefined}
    onCheck={checkFolder}
    onLink={() => (dialog = { kind: 'link' })}
    onCatalogs={openCatalogs}
    onClose={() => (dialog = null)}
  />
{:else if dialog?.kind === 'link'}
  <LinkDialog onAdded={linkAdded} onClose={() => (dialog = null)} />
{:else if dialog?.kind === 'folder'}
  {@const d = dialog}
  <ImportFolderDialog
    folder={d.found}
    again={d.again}
    levels={MAX_DEPTH - folderPath(folders, d.into).length}
    into={folders.find((f) => f.id === d.into)?.name}
    canWatch={canReopen && !!d.found.root}
    onImport={(options, keep) => importFound(d.found, d.into, options, keep)}
    onForget={() => (unwatch(d.found.root), (dialog = null))}
    onClose={() => (dialog = null)}
  />
{:else if dialog?.kind === 'group'}
  {@const into = dialog}
  <FolderNameDialog
    title={t('lib.newFolder')}
    confirmLabel={t('home.create')}
    initial={into.name}
    onSave={(name) => group(name, into.books, into.parent)}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'new'}
  {@const parent = dialog.parent}
  <FolderNameDialog
    title={t('lib.newFolder')}
    confirmLabel={t('home.create')}
    onSave={(name) => newFolder(name, parent)}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'rename'}
  {@const folder = dialog.folder}
  <FolderNameDialog
    title={t('home.renameFolder')}
    confirmLabel={t('lib.rename')}
    initial={folder.name}
    onSave={(name) => saveName(renameFolder(folder.id, name))}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'moveFolder'}
  {@const folder = dialog.folder}
  <MoveDialog
    title={t('home.moveTo', { what: t('quote', { text: folder.name }) })}
    {folders}
    current={folder.parentId}
    moving={[folder.id]}
    onPick={(to) => moveInto([folder.id], to)}
    onNew={(name, parent) => moveIntoNew([folder.id], name, parent)}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'sameName'}
  {@const { ids, into, same } = dialog}
  {@const others = ids.filter((id) => !same.some((f) => f.id === id))}
  <ConfirmDialog
    title={t('home.sameName')}
    message={t('home.sameNameMsg', { names: new Intl.ListFormat(locale).format(same.map((f) => t('quote', { text: f.name }))) })}
    confirmLabel={t('tags.merge')}
    danger={false}
    altLabel={others.length ? t('home.moveOthers') : undefined}
    onConfirm={() => moveInto(ids, into, true)}
    onAlt={() => moveInto(others, into)}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'mergeFolders'}
  {@const list = dialog.folders}
  <FolderNameDialog
    title={t('home.mergeFolders', { what: t('home.folders', { n: list.length }) })}
    confirmLabel={t('tags.merge')}
    initial={list[0]!.name}
    onSave={(name) => mergePicked(list, name)}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'deleteEmpty'}
  {@const list = dialog.folders}
  <ConfirmDialog
    title={t('home.deleteEmpty', { n: list.length })}
    message={t('home.deleteEmptyMsg', { names: some(list) })}
    onConfirm={() => deleteEmpty(list)}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'deleteFolders'}
  {@const { folders: gone, books: loose = [], removed } = dialog}
  {@const inside = gone.flatMap((f) => booksWithin(books, folders, f.id))}
  {@const where = placeName(folders.find((f) => f.id === gone[0]!.parentId))}
  {@const title = gone.length + loose.length === 1 ? t('lib.deleteFolder') : t('home.deleteWhat', { what: what(gone, loose) })}
  {#if removed}
    <ConfirmDialog
      {title}
      message={t('home.deleteBooksSynced')}
      confirmLabel={t('home.removeEverywhere')}
      altLabel={t('home.removeFromDevice')}
      onConfirm={() => deleteFolders(gone, removed, true)}
      onAlt={() => deleteFolders(gone, removed, false)}
      onCancel={() => (dialog = null)}
    />
  {:else if inside.length}
    <ConfirmDialog
      title={t('home.deleteWhat', { what: what(gone, loose) })}
      message={(loose.length ? `${t('home.deleteLoose', { books: t('lib.books', { n: loose.length }) })} ` : '') + t('home.deleteFoldersAsk', { n: gone.length, books: inside.length, where })}
      confirmLabel={t(loose.length ? 'home.keepInside' : 'home.keepBooks')}
      danger={false}
      altLabel={t('home.deleteBooksToo', { books: t('lib.books', { n: inside.length + loose.length }) })}
      altDanger
      onConfirm={() => deleteFolders(gone, loose)}
      onAlt={() => deleteFolders(gone, [...loose, ...inside])}
      onCancel={() => (dialog = null)}
    />
  {:else}
    <ConfirmDialog
      {title}
      message={loose.length ? t('home.deleteLoose', { books: t('lib.books', { n: loose.length }) })
        : gone.length === 1 ? t('home.deleteFolderMsg', { name: gone[0]!.name, where })
        : t('home.deleteFoldersMsg', { where })}
      onConfirm={() => deleteFolders(gone, loose)}
      onCancel={() => (dialog = null)}
    />
  {/if}
{:else if dialog?.kind === 'moveBook'}
  {@const book = dialog.book}
  <MoveDialog
    title={t('home.moveTo', { what: t('quote', { text: book.title }) })}
    {folders}
    current={book.folderId}
    onPick={(to) => moveInto([book.id], to)}
    onNew={(name, parent) => moveIntoNew([book.id], name, parent)}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'renameTag'}
  {@const tag = dialog.tag}
  <FolderNameDialog
    title={t('home.renameTag', { tag })}
    confirmLabel={t('lib.rename')}
    initial={tag}
    label={t('home.tagName')}
    maxlength={MAX_TAG_NAME}
    onSave={async (name) => {
      await retag([tag], name)
      dialog = null
      await refresh()
    }}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'mergeTag'}
  {@const tag = dialog.tag}
  <MergeTagsDialog
    {tag}
    others={tagsOf(books).filter((t) => t.toLowerCase() !== tag.toLowerCase())}
    onMerge={(from, to) => organise(retag(from, to))}
    onCancel={() => (dialog = null)}
  />
{:else if rulesState.draft}
  {@const draft = rulesState.draft}
  <RuleDialog
    rule={draft}
    isNew
    {books}
    {folders}
    onSave={async (rule: Rule, runNow: boolean) => {
      rulesState.draft = null
      await loadRules()
      await saveRulesList([...rulesState.list, rule])
      if (runNow) {
        const plans = planLibrary(books, [rule], folders, pins.ids, 'manual', { uiLocale: locale })
        if (plans.length) {
          const res = await applyPlans(plans, books, folders)
          await refresh()
          say(t('rules.ran', { n: res.changed }), true, async () => {
            await res.undo()
            await refresh()
            say(t('home.undone'), true)
          })
          return
        }
      }
      say(t('rules.saved'), true)
    }}
    onClose={() => (rulesState.draft = null)}
  />
{:else if bookEdit.details}
  {@const book = bookEdit.details}
  <BookDetailsDialog
    {book}
    onClose={() => (bookEdit.details = null)}
    onSaved={async () => {
      bookEdit.details = null
      await runAutoRules(book.id, 'auto-edited').catch(console.warn)
      await refresh()
      syncNow()
    }}
  />
{:else if dialog?.kind === 'tags'}
  {@const book = dialog.book}
  <TagsDialog
    title={t('home.tagsFor', { what: t('quote', { text: book.title }) })}
    tags={book.tags}
    known={tagsOf(books)}
    onSave={(tags) => organise(setBookTags(book.id, tags))}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'moveMany'}
  {@const items = [...dialog.folders, ...dialog.books]}
  {@const places = new Set([...dialog.folders.map((f) => f.parentId), ...dialog.books.map((b) => b.folderId)])}
  <MoveDialog
    title={t('home.moveTo', { what: what(dialog.folders, dialog.books) })}
    {folders}
    current={places.size === 1 ? [...places][0] : undefined}
    moving={dialog.folders.map((f) => f.id)}
    withBooks={dialog.books.length > 0}
    onPick={(to) => moveInto(items.map((x) => x.id), to)}
    onNew={(name, parent) => moveIntoNew(items.map((x) => x.id), name, parent)}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'tagMany'}
  {@const books = dialog.books}
  {@const common = books[0]?.tags.filter((t) => books.every((b) => hasTag(b.tags, t))) ?? []}
  <TagsDialog
    title={t('home.tagsFor', { what: which(books) })}
    tags={common}
    known={tagsOf(books)}
    onSave={(tags) => organise(tagMany(books, common, tags))}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'stopSync'}
  {@const d = dialog}
  {@const place = placeNames()}
  {@const only = d.books.length === 1 ? d.books[0]!.title : ''}
  <ConfirmDialog
    title={only ? t('book.stopSync') : t('home.stopSyncing', { what: which(d.books) })}
    message={only ? t('home.stopSyncOneMsg', { title: only, place }) : t('home.stopSyncMsg', { place })}
    confirmLabel={t('home.deleteFrom', { place })}
    altLabel={t('home.keepIn', { place })}
    altDanger={false}
    onConfirm={() => stopSync(d.books, true)}
    onAlt={() => stopSync(d.books, false)}
    onCancel={() => (dialog = null)}
  />
{:else if dialog?.kind === 'removeMany'}
  {@const d = dialog}
  {@const n = which(d.books)}
  {@const synced = syncOn && d.books.some((b) => b.syncEnabled)}
  {#if synced}
    <ConfirmDialog
      title={t('home.removeWhat', { what: n })}
      message={t('home.removeManySynced')}
      confirmLabel={t('home.removeEverywhere')}
      altLabel={t('home.removeFromDevice')}
      onConfirm={() => removeMany(d.books, true)}
      onAlt={() => removeMany(d.books, false)}
      onCancel={() => (dialog = null)}
    />
  {:else}
    <ConfirmDialog
      title={t('home.removeWhat', { what: n })}
      message={t('home.removeManyMsg', { what: n })}
      confirmLabel={t('home.remove')}
      onConfirm={() => removeMany(d.books, false)}
      onCancel={() => (dialog = null)}
    />
  {/if}
{:else if dialog?.kind === 'remove'}
  {@const d = dialog}
  {@const synced = syncOn && d.book.syncEnabled}
  {@const title = d.book.title}
  {#if d.everywhere === undefined && synced}
    <ConfirmDialog
      title={t('home.removeBook')}
      message={t('home.removeSynced', { title })}
      confirmLabel={t('home.removeEverywhere')}
      altLabel={t('home.removeFromDevice')}
      onConfirm={() => doRemove(d.book, true, d.done)}
      onAlt={() => doRemove(d.book, false, d.done)}
      onCancel={cancelRemove}
    />
  {:else if d.everywhere}
    <ConfirmDialog
      title={t('home.deleteEverywhere')}
      message={t('home.deleteEverywhereMsg', { title })}
      confirmLabel={t('home.deleteEverywhere')}
      onConfirm={() => doRemove(d.book, true, d.done)}
      onCancel={cancelRemove}
    />
  {:else}
    <ConfirmDialog
      title={t('home.removeBook')}
      message={synced ? t('home.removeHereMsg', { title }) : t('home.removeMsg', { title })}
      confirmLabel={t('home.remove')}
      onConfirm={() => doRemove(d.book, false, d.done)}
      onCancel={cancelRemove}
    />
  {/if}
{/if}

{#if bookEdit.text}
  <BookEditor book={bookEdit.text} onClose={() => (bookEdit.text = null)} onSaved={async () => { await refresh(); syncNow() }} />
{/if}

{#if dragging}
  <div class="drop">
    <div><Icon name="upload" size={36} /><p>{t('home.dropToAdd')}</p></div>
  </div>
{/if}

{#if importing.left || looking || toast || voiceDownload}
  {@const busy = importing.left > 0 || looking}
  <div class="toast" class:done={toastDone && !busy} class:raised={page === 'library' && selecting} role="status">
    {#if toastDone && !busy}<span class="tick"><Icon name="check" size={14} /></span>{/if}
    {importing.left ? t('home.importing', { n: importing.left }) : looking ? t('folder.looking') : toast || voiceDownload}
    {#if importing.total > 1}
      <button onclick={stopImporting}>{t('folder.stop')}</button>
      <progress max={importing.total} value={importing.total - importing.left} aria-hidden="true"></progress>
    {:else if toastUndo && toast && !busy}
      <button onclick={toastUndo} title={isMobile ? undefined : 'Ctrl+Z'}>{t('home.undo')}</button>
    {/if}
  </div>
{/if}

<style>
  .bar-count { color: var(--muted); font-size: 0.85rem; font-family: system-ui, sans-serif; font-variant-numeric: tabular-nums; }
  /* The scrollbar's room is always reserved, so the page does not shift sideways when it grows tall enough to need one. */
  .home { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; scrollbar-gutter: stable; padding: 1.5rem 2rem 3rem; overflow-x: hidden; }
  /* Only while sliding does the page have a transform, so dialogs and menus inside it are placed as usual after. */
  .view.ahead { animation: from-right 240ms cubic-bezier(0.2, 0.8, 0.2, 1); }
  .view.back { animation: from-left 240ms cubic-bezier(0.2, 0.8, 0.2, 1); }
  .view.fill { height: 100%; }
  @keyframes from-right { from { opacity: 0; transform: translateX(48px); } }
  @keyframes from-left { from { opacity: 0; transform: translateX(-48px); } }

  :global(.ghost.nav.on) { color: var(--accent); }
  .find { position: relative; display: flex; gap: 0.6rem; margin-bottom: 1rem; }
  /* As tall as the search. It gives way to it, as the word on the plugins' button does, while something is searched for. */
  .to-stats {
    display: grid; place-items: center; flex-shrink: 0; width: 46px; height: 46px; min-height: 0; padding: 0; overflow: hidden; border: none; border-radius: 999px;
    color: var(--fg); background: color-mix(in srgb, var(--fg) 7%, transparent);
    transition: width 240ms cubic-bezier(0.2, 0.8, 0.2, 1), margin 240ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 160ms ease;
  }
  .find:has(:global(input:focus), :global(input:not(:placeholder-shown))) .to-stats { width: 0; margin-left: -0.6rem; opacity: 0; pointer-events: none; }
  /* What the buttons leave for the name: on a small phone with many of them the mark stands alone (PageHeader.svelte). */
  .brand-room { flex: 1; min-width: 0; container-type: inline-size; }

  /* An outlined + : fills with the accent on hover. */
  .add-outline {
    display: grid; place-items: center; width: 30px; height: 30px; padding: 0;
    border: 1.5px solid var(--accent); border-radius: 8px; color: var(--accent); background: transparent;
    transition: background-color 120ms ease, color 120ms ease;
  }
  .add-outline:hover { background: var(--accent); color: #fff; border-color: var(--accent); }
  .add-outline:active { filter: brightness(0.92); }
  /* Square on phones too (buttons there are at least 44px tall), with a tap area as big as its neighbours'. */
  :global(html.mobile) .add-outline { position: relative; width: 32px; height: 32px; min-height: 0; margin: 0 6px; }
  :global(html.mobile) .add-outline::after { content: ''; position: absolute; inset: -7px; }

  .drop {
    position: fixed; inset: 40px 0 0 0; z-index: 50; display: grid; place-items: center; text-align: center;
    color: var(--accent); background: color-mix(in srgb, var(--bg) 85%, transparent);
    border: 2px dashed var(--accent); border-radius: 16px; margin: 10px; backdrop-filter: blur(4px);
  }
  .drop p { margin: 0.5rem 0 0; font-weight: 600; }

  /* A pill above the bottom edge, as wide as its words. (Centred by margins: placed from the middle it could only be
     half the screen wide, and wrapped short messages.) */
  .toast {
    position: fixed; left: 1rem; right: 1rem; bottom: 1.5rem; z-index: 60; margin: 0 auto; width: fit-content; max-width: 28rem;
    display: flex; align-items: center; gap: 0.4rem; padding: 0.4rem 0.85rem; border-radius: 18px; font-size: 0.8rem; line-height: 1.35;
    background: color-mix(in srgb, var(--fg) 11%, var(--bg)); color: var(--fg);
    box-shadow: 0 6px 18px rgb(0 0 0 / 0.2), 0 0 0 1px color-mix(in srgb, var(--fg) 8%, transparent);
    animation: toast-up 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .toast.done { padding-left: 0.7rem; }
  /* Over the bar for what is selected (SelectionBar.svelte), which has two rows when narrow. */
  .toast.raised { bottom: 5rem; }
  .toast button { min-height: 0; height: auto; margin: -0.4rem -0.4rem -0.4rem 0.2rem; padding: 0.4rem; border: none; background: none; font-size: inherit; font-weight: 600; color: var(--accent); }
  :global(html.mobile) .toast button { padding-block: 0.75rem; margin-block: -0.75rem; }
  .toast progress { position: absolute; left: 1rem; right: 1rem; bottom: 0; width: calc(100% - 2rem); height: 2px; accent-color: var(--accent); }
  .tick { display: grid; flex-shrink: 0; color: var(--muted); }
  @keyframes toast-up { from { opacity: 0; translate: 0 12px; } }
  :global(html.mobile) .toast { bottom: calc(1.25rem + env(safe-area-inset-bottom)); font-size: 0.85rem; }
  :global(html.mobile) .toast.raised { bottom: calc(5rem + env(safe-area-inset-bottom)); }
  @media (max-width: 640px) { .toast.raised, :global(html.mobile) .toast.raised { bottom: calc(9.5rem + env(safe-area-inset-bottom)); } }
</style>
