<script lang="ts">
  import { t } from '../i18n'
  import { isLetter } from '../platform/keys'
  import { onDestroy, onMount, tick, untrack } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { isMobile } from '../platform/platform'
  import '../../../vendor/foliate-js/view.js'
  import { Overlayer } from '../../../vendor/foliate-js/overlayer.js'
  import type { FoliateView, FoliateRelocate, PageInfo, TocItem } from '../formats/foliate'
  import { ScreenPages, pageInfoFrom, scrolls } from './pageinfo'
  import { createReadingLeft } from './readingLeft.svelte'
  import { emptyLine } from './footerItems'
  import BookError from './BookError.svelte'
  import PageFooter from './PageFooter.svelte'
  import PageHeader from './PageHeader.svelte'
  import { onText, sleep, toWindowPoint } from './domGeom'
  import { computeTicks, computeTocPages, placeToc, type TocPlace } from './tocMetrics'
  import { createPanGesture } from './panGesture'
  import { createPullBookmark } from './pullBookmark.svelte'
  import { wanted } from '../library/searchState.svelte'
  import { createBookSearch, MATCH_COLOR } from './bookSearch.svelte'
  import { createBookmarkController } from './bookmarkController.svelte'
  import { joinCopies, type Notes } from './copies'
  import { createCharacterController } from '../characters/characterController.svelte'
  import { createHighlightController, hasTextLayer, wave, withMarks } from './highlightController.svelte'
  import { createZoomController } from './zoomController.svelte'
  import { createSelectionController } from './selectionController.svelte'
  import { createFootnoteLayout } from './footnoteLayout.svelte'
  import SelectionHandles from './SelectionHandles.svelte'
  import FootnotePopup from './FootnotePopup.svelte'
  import PageFootnotesOverlay from './PageFootnotesOverlay.svelte'
  import ReaderControls from './ReaderControls.svelte'
  import { bookCSS, onThemeChange } from './bookStyles'
  import { coverUrl, isPaged, readBookFile, type Book } from '../library/library'
  import { openLink } from '../platform/links'
  import LookupSheet from '../lookup/LookupSheet.svelte'
  import SettingsPanel from '../settings/SettingsPanel.svelte'
  import Sheet from '../ui/Sheet.svelte'
  import ImageViewer from '../ui/ImageViewer.svelte'
  import QuoteCardDialog from '../ui/QuoteCardDialog.svelte'
  import { pictureAt } from './pictures'
  import type { Picture } from '../ui/picture'
  import { baseLanguage, searchEngines, searchWith, translate } from '../lookup/lookup'
  import { fontOf } from '../settings/ownFonts.svelte'
  import { remindAbout } from '../settings/reminder'
  import { keepScreenOn, userActive } from '../platform/keepAwake'
  import { createTracker } from '../stats/tracker'
  import { saveSession } from '../stats/stats.svelte'
  import { screenBrightness } from '../platform/brightness'
  import { bookShown } from './openBook'
  import { bar } from '../ui/barHeight.svelte'
  import { bookMenu, closeBookMenu } from '../ui/menuState.svelte'
  import SplitButton from '../tabs/SplitButton.svelte'
  import { movedTo, savePlace, tabbed, tabs, takeBarUp } from '../tabs/tabs.svelte'
  import BarButtons from './BarButtons.svelte'
  import { readerBar } from './readerBar.svelte'
  import Icon, { type IconName } from '../ui/Icon.svelte'
  import HighlightToolbar from './HighlightToolbar.svelte'
  import StatusClock from './StatusClock.svelte'
  import { attachZoom } from './zoomGestures'
  import TocPanel from './TocPanel.svelte'
  import AnnotationsPanel, { type PanelTab } from './AnnotationsPanel.svelte'
  import SearchBar from './SearchBar.svelte'
  import ReadAloud from './ReadAloud.svelte'
  import Narration from './Narration.svelte'
  import NoteDialog from './NoteDialog.svelte'
  import BookmarkCorner from './BookmarkCorner.svelte'
  import CharacterSheet from '../characters/CharacterSheet.svelte'
  import CharacterDialog from '../characters/CharacterDialog.svelte'
  import { newCharacter, withAlias } from '../characters/characters'
  import { colorValue, type HighlightStyle } from './highlights'
  import { camera, escapeLeaves, exitFullscreen, fullscreen, leaveKeysToMenu, readingControls, readingStarts, toggleFullscreen } from '../platform/fullscreen.svelte'
  import { zoneAt, type TapAction } from './tapZones'
  import { createAutoScroll } from './autoScroll.svelte'
  import AutoScrollPill from './AutoScrollPill.svelte'
  import { settings, toggleTheme, marginValues, PAGE_TURNS, KEEP_AWAKE, pdfAcrossOf, type ReaderSettings } from '../settings/settings.svelte'
  import { coverAlone, cropMode, lookForCover, lookForTrim, pageCrop, pdfFor } from '../settings/pdfSettings.svelte'
  import type { PdfFile } from '../formats/pdfCover'
  import type { PdfPages } from '../formats/pdfCrop'
  import CropDialog from './CropDialog.svelte'
  import PluginButton from '../plugins/PluginButton.svelte'
  import { decoratePage } from '../plugins/decorations'
  import { closePanel, openSign, pluginKey, plugins, runAction, signsIn, tellPlugins, type Added } from '../plugins/plugins.svelte'
  import { reading, setReading, type Position, type Reading } from '../plugins/reading'

  const COVER_WAIT_MS = 1500

  let {
    tab,
    book,
    startAt = null,
    active = true,
    shown = true,
    split = false,
    clock = true,
    tabKey,
    onActivate,
    onTop,
    onShown,
    onBack,
  }: {
    /** The tab it is in. A book can be open in several. */
    tab: string
    book: Book
    startAt?: string | null
    /** With several books open (tabs/TabView.svelte): the one the top bar, the keys, the screen and the plugins are for. */
    active?: boolean
    /** On screen. A reader can be kept out of sight, to be back at once. */
    shown?: boolean
    /** There are others beside it. */
    split?: boolean
    /** The full screen clock is in its corner. */
    clock?: boolean
    /** Takes the keys that are for the tabs. */
    tabKey?: (e: KeyboardEvent) => boolean
    /** It was pressed. */
    onActivate?: () => void
    /** The pointer is at the top of the window (or no longer), over a book that is not the active one. */
    onTop?: (near: boolean) => void
    /** The book is up, or could not be opened. */
    onShown?: () => void
    onBack: () => void
  } = $props()

  let host: HTMLDivElement
  let view = $state.raw<FoliateView | null>(null)
  /** Fixed-layout books (PDFs, comics) can't change font/layout and don't use the Book theme's sheet. */
  let fixedLayout = $state(false)
  /** The Book theme sets reflowable pages like a printed book: a sheet of paper on a gray desk (see .host.sheet). */
  const onSheet = $derived(settings.theme === 'book' && settings.layout !== 'scroll' && !fixedLayout)
  const margins = $derived(marginValues(settings.margins))
  let screens: ScreenPages | null = null
  let chapter = $state('')
  let page = $state<PageInfo | null>(null)
  /** How much is left of the chapter and the book, for the line under the page. */
  const left = createReadingLeft({ getView: () => view, getPage: () => page, getScreens: () => screens })
  let error = $state('')
  let settingsOpen = $state(false)
  /** Where the pointer last was, in window coordinates. */
  let pointer = { x: 0, y: 0 }

  let notePopup = $state<{ handleLink(book: unknown, e: Event, fallbackHref: string): void; close(): void } | null>(null)
  let noteOpen = $state(false)

  const hlCtrl = createHighlightController({
    bookId: () => book.id,
    getView: () => view,
    getLastDetail: () => lastDetail,
    getPointer: () => pointer,
    onBeforeOpen: () => void (noteOpen && notePopup?.close()),
    getSigns: () => signsIn(book.id),
    onSign: openSign,
    onSaved: () => copies.tell('highlights'),
  })

  const zoomCtrl = createZoomController({
    getView: () => view,
    getStage: () => stage,
  })

  const selCtrl = createSelectionController({
    getView: () => view,
    getPointer: () => pointer,
    setPointer: (p) => (pointer = p),
    onOfferHighlight: hlCtrl.offer,
    onCloseToolbar: hlCtrl.closeToolbar,
  })

  /** Which panel is open at the right: one of the reader's, or a plugin's (drawn by plugins/PluginHost.svelte). */
  let drawer = $state<PanelTab | 'plugin' | null>(null)
  /** What the book is laid out in. */
  let bookArea: HTMLDivElement
  // The table of contents is its own panel, on the left.
  let tocOpen = $state(false)
  let tocHref = $state('')
  let toc = $state<TocItem[] | null>(null)
  let here = $state<{ cfi: string } | null>(null)

  const bookmarkCtrl = createBookmarkController({
    bookId: () => book.id,
    getLastDetail: () => lastDetail,
    getPage: () => page,
    getHere: () => here,
    onOpenDrawer: () => (drawer = 'bookmarks'),
    onSaved: () => copies.tell('bookmarks'),
  })

  // Pull the page down with one finger to bookmark it, or to remove its bookmark (phones).
  const pullMark = createPullBookmark({
    canPull(doc: Document): boolean {
      // Where the book scrolls, pulling down is scrolling back.
      if (!view || scrolls(view) || selCtrl.handles || drawer || tocOpen || zoomCtrl.isZoomed) return false
      if (doc.getSelection()?.isCollapsed === false || (globalThis.visualViewport?.scale ?? 1) > 1) return false
      // In vertical writing, pages turn with a vertical swipe.
      return !doc.body || !getComputedStyle(doc.body).writingMode.startsWith('vertical')
    },
    onTrigger: () => void bookmarkCtrl.bookmarkPage(false),
  })

  /** "p. 12" for a 0..1 position, from the current page count. */
  function pageOf(progress: number | null): string {
    if (progress == null || !page || page.total <= 0) return ''
    const n = Math.min(page.total, Math.max(1, Math.round(progress * page.total)))
    return t('reader.pageShort', { n: `${page.estimated ? '~' : ''}${n}` })
  }

  /** The read aloud player is up (ReadAloud.svelte). */
  let aloud = $state(false)
  /** One book is read aloud at a time: the other's voice stops before this one's starts. */
  async function setAloud(on: boolean) {
    if (on && tabs.voice !== tab) {
      tabs.voice = tab
      await tick()
    }
    aloud = on
  }
  $effect(() => {
    if (tabs.voice !== tab || !shown) untrack(() => (aloud = false))
  })
  /** The book moves by itself (AutoScrollPill.svelte); it waits while anything is open over the page. */
  const auto = createAutoScroll({
    getView: () => view,
    getDetail: () => lastDetail,
    waits: () =>
      !active || controlsVisible || settingsOpen || tocOpen || !!drawer || searchCtrl.open || noteOpen || !!hlCtrl.toolbar || !!hlCtrl.noting
      || !!selCtrl.handles || !!looking || !!viewing || !!quoting || cropping || !!charCtrl.picking || !!charCtrl.editing || !!bookMenu.id
      || !!held || (view?.renderer.getContents?.() ?? []).some((c) => c.doc?.getSelection()?.isCollapsed === false),
  })
  onDestroy(auto.stop)
  function setAuto(to: boolean) {
    if (!to) return auto.stop()
    aloud = false
    closeSettings()
    hideControls()
    auto.start()
  }
  $effect(() => {
    if (aloud) untrack(auto.stop)
  })
  $effect(() => {
    if (aloud) left.interrupt()
    else left.stopListening()
  })
  // The reading statistics: the book is read while it is on show and the one in use, or is read aloud.
  const tracker = untrack(() => createTracker({ book, save: saveSession }))
  /** The place the tracker knows of: `settle` may still find a better number for its page. */
  let tracked: FoliateRelocate | null = null
  /** The book is up. */
  let up = $state(false)
  let hidden = $state(document.hidden)
  $effect(() => {
    const how = !up || !settings.stats ? null : aloud ? 'listen' : active && shown && !hidden ? 'read' : null
    untrack(() => (how ? tracker.resume(how) : tracker.pause()))
  })
  onMount(() => {
    const beat = setInterval(tracker.beat, 30_000)
    return () => {
      clearInterval(beat)
      tracker.pause()
    }
  })
  /** The voice is about to say something. */
  const onPlace: typeof left.listen = (...said) => {
    left.listen(...said)
    tracker.here()
  }
  /** A narrated book (EPUB 3 media overlays): read it with the synthetic voice instead of its recording. */
  let synthetic = $state(false)
  /** Where the player starts when it opens from selected text; else at the page. */
  let aloudFrom = $state.raw<Range | null>(null)
  let player = $state<{ readFrom(range: Range): void; closePanel(): boolean } | null>(null)
  /** The same, for the recorded narration of a narrated book (Narration.svelte). */
  let narrator = $state<{ readFrom(range: Range): void; closePanel(): boolean } | null>(null)
  /** Close the settings over the player, if they are to be seen (the bars hide the player); says whether they were. */
  const closeAloudPanel = () => !controlsVisible && !!(player?.closePanel() || narrator?.closePanel())

  // Search the whole book. The line stays up, and the matches marked in the text, until it is closed.
  const searchCtrl = createBookSearch({
    getView: () => view,
    redrawHighlight: (cfi) => void hlCtrl.redraw(cfi),
    onOpen() {
      drawer = null
      tocOpen = false
      closeSettings()
      hideControls()
    },
  })

  // Opened from the library's search at a place in the text: its own search goes on from there, once the book is shown.
  $effect(() => {
    if (!here || !active || wanted.book !== book.id) return
    untrack(() => {
      wanted.book = ''
      searchCtrl.goOnFrom(wanted.words, wanted.cfi)
    })
  })

  function toggleDrawer(tab: PanelTab) {
    drawer = drawer === tab ? null : tab
  }

  /** Go to a place in the book (a note picked elsewhere). */
  export const jump = (cfi: string) => jumpTo(cfi)

  async function jumpTo(cfi: string) {
    drawer = null
    await view?.goTo(cfi) // recorded in the history, so Back returns here
  }

  /** Read aloud from the selected text: the player opens there, or moves there if it is open. */
  function readSelection() {
    const sel = hlCtrl.toolbar?.doc.getSelection()
    const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null
    sel?.removeAllRanges()
    hlCtrl.closeToolbar()
    if (!range) return
    range.collapse(true)
    const active = synthetic ? player : (narrator ?? player)
    if (aloud && active) active.readFrom(range)
    else {
      aloudFrom = range
      void setAloud(true)
    }
  }

  /** The words being searched for, while the sheet with the results is up. */
  let looking = $state<{ words: string; language: string } | null>(null)
  /** A picture from the book, opened over everything to look at closely (ImageViewer). */
  let viewing = $state<Picture | null>(null)
  /** A passage being turned into a shareable quote image (QuoteCardDialog). */
  let quoting = $state<string | null>(null)
  function closePicture() {
    if (viewing?.own) URL.revokeObjectURL(viewing.src)
    viewing = null
  }

  const language = () => baseLanguage((view?.book as { metadata?: { language?: unknown } } | undefined)?.metadata?.language)

  function searchSelection() {
    const words = hlCtrl.takeWords().slice(0, 200)
    if (!words) return
    if (settings.searchPreview) looking = { words, language: language() }
    else searchWith(searchEngines()[0]!, words, language())
  }
  function translateSelection() {
    const words = hlCtrl.takeWords()
    if (words) translate(words, language())
  }
  function shareQuoteSelection() {
    const text = hlCtrl.takeText()
    if (text) quoting = text
  }

  const charCtrl = createCharacterController({
    bookId: () => book.id,
    getToolbar: () => hlCtrl.toolbar,
    takeWords: hlCtrl.takeWords,
    getLastDetail: () => lastDetail,
    getHighlightAt: hlCtrl.find,
    onMarkPassage: hlCtrl.markPassage,
    onSaved: () => copies.tell('characters'),
  })

  /** The lists were changed elsewhere, by a plugin or in another tab of the book. */
  const readAgain = (kind: Notes) => ({ highlights: hlCtrl.reload, bookmarks: bookmarkCtrl.load, characters: charCtrl.load })[kind]().catch(console.error)
  const copies = joinCopies({
    get book() {
      return book.id
    },
    changed: readAgain,
  })
  onDestroy(copies.leave)

  // ---- Plugins (docs/plugins.md)

  // A plugin's panel takes the place of the reader's own, and goes when one of those opens or the page is pressed.
  $effect(() => {
    const on = active && !!plugins.panel
    untrack(() => {
      if (on) {
        drawer = 'plugin'
        closeSettings() // they would cover it
      }
      else if (drawer === 'plugin') drawer = null
    })
  })
  $effect(() => {
    if (active && drawer !== 'plugin') untrack(closePanel)
  })

  const whereNow = (): Position | null =>
    lastDetail && {
      cfi: lastDetail.cfi,
      progress: lastDetail.fraction,
      chapter: lastDetail.tocItem?.label ?? '',
      page: page ? page.current + 1 : null,
      pages: page?.total ?? null,
    }

  /** What plugins can do with the book, once it is up. */
  let forPlugins = $state.raw<Reading | null>(null)
  /** The book is the one plugins have. */
  const isReading = () => !!forPlugins && reading() === forPlugins
  $effect(() => {
    const mine = forPlugins
    if (!active || !mine) return
    untrack(() => setReading(mine))
    return () => untrack(() => reading() === mine && setReading(null))
  })
  function letPluginsIn(v: FoliateView) {
    forPlugins = {
      book,
      fixedLayout: v.isFixedLayout,
      position: whereNow,
      goTo: jumpTo,
      next: () => v.next(),
      previous: () => v.prev(),
      docs: () => (v.renderer.getContents?.() ?? []).map((c) => c.doc).filter(Boolean),
      pageText: () => lastDetail?.range?.toString() ?? '',
      changed: (kind) => {
        void readAgain(kind)
        copies.tell(kind)
      },
    }
  }
  // Each list as it changes, whoever changed it.
  $effect(() => {
    void hlCtrl.highlights
    untrack(() => isReading() && tellPlugins('highlights', { bookId: book.id }))
  })
  $effect(() => {
    void bookmarkCtrl.bookmarks
    untrack(() => isReading() && tellPlugins('bookmarks', { bookId: book.id }))
  })
  $effect(() => {
    void charCtrl.characters
    untrack(() => isReading() && tellPlugins('characters', { bookId: book.id }))
  })

  function pluginAction(a: Added) {
    const words = hlCtrl.selected()
    hlCtrl.takeWords() // the selection and its menu go
    if (words) runAction(a, { bookId: book.id, ...words })
  }

  /** What the pages are styled with: the settings, and what plugins add. */
  const pageStyles = (s: Parameters<typeof bookCSS>[0] = settings) =>
    bookCSS(s, { sheet: onSheet, plugins: Object.values(plugins.css).join('\n') })
  $effect(() => {
    void JSON.stringify(plugins.css)
    untrack(() => {
      if (!forPlugins) return // it opens with them
      view?.renderer.setStyles?.(pageStyles())
      relayout()
    })
  })

  // Jumping (footnote "Go to note", links) records where you were so you can come back.
  let canGoBack = $state(false)
  let canGoForward = $state(false)

  const fnLayout = createFootnoteLayout({
    getView: () => view,
    getHost: () => host,
    getStage: () => stage,
    isPopupOpen: () => noteOpen,
  })

  /** A link that leaves the book: left to the page engine, it would open over the app. */
  function openOutside(e: Event) {
    e.preventDefault()
    openLink((e as CustomEvent<{ href_: string }>).detail.href_)
  }

  // Progress is saved at most once a second, and once more on the way out.
  let pending: { progress: number } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  function queueSave(p: Parameters<typeof movedTo>[1]) {
    pending = p
    movedTo(tab, p)
    clearTimeout(timer)
    timer = setTimeout(flush, 1000)
  }
  function flush() {
    clearTimeout(timer)
    if (pending && savePlace(tab)) remindAbout({ title: book.title, progress: pending.progress })
    pending = null
  }

  let stage: HTMLDivElement
  let controlsVisible = $state(false)
  /** 0..1 position under the pointer while dragging the progress line, else null. */
  let scrub = $state<number | null>(null)
  /** Where the progress line was let go, until the book is there: the line stays at it, not at the old place meanwhile. */
  let sought = $state<number | null>(null)
  let hovering = false
  let hideTimer: ReturnType<typeof setTimeout> | undefined

  // The reading controls are an overlay that appears on a click in the middle
  // of the page or when the pointer nears the top or bottom edge, and hides
  // itself after a few idle seconds. The one a click brings up leaves out the
  // page number and percent (until the progress line is dragged).
  const HIDE_AFTER_MS = isMobile ? 6000 : 3000 // touching takes longer than pointing
  /** As tall as the bar itself (38px row + border), so it only appears when the pointer is on the spot it will occupy. */
  const EDGE_BOTTOM = 40
  const EDGE_TOP = 46

  /** The bar came up because the pointer touched the edge (it goes as soon as the pointer leaves), not from a click (it idles away). */
  let hoverShown = $state(false)
  const HOVER_HIDE_MS = 150

  /** The mouse is on the bar or on the tabs. They may have been under it already when this book took over (the tab of the
   *  last one was closed), so nothing has told of it. */
  const onBar = () => !isMobile && !!document.querySelector('.shell.overlay:hover, .pane-tabs:hover')

  function armHide() {
    clearTimeout(hideTimer)
    if (hovering || scrub !== null || settingsOpen) return
    hideTimer = setTimeout(
      () => {
        if (onBar()) armHide()
        else controlsVisible = false
      },
      hoverShown ? HOVER_HIDE_MS : HIDE_AFTER_MS,
    )
  }
  // Opening the contents or the notes takes the bottom bar away; the title bar stays for them.
  $effect(() => {
    if (tocOpen || drawer) untrack(hideControls)
  })
  function showControls() {
    controlsVisible = true
    hoverShown = false
    armHide()
  }
  function hideControls() {
    clearTimeout(hideTimer)
    controlsVisible = false
  }

  function closeSettings() {
    settingsOpen = false
    armHide()
  }

  function cropPages() {
    closeSettings()
    cropping = true
  }

  /** The controls come up without moving. */
  let atOnce = $state(false)
  // Another book takes over: what this one has open goes. The keyboard goes with it, or it would stay in this one's page.
  $effect(() => {
    if (!active) {
      untrack(() => {
        hideControls()
        settingsOpen = false
        hlCtrl.closeToolbar()
        bookmarkCtrl.cornerOpen = false
      })
      return
    }
    untrack(() => {
      const at = document.activeElement
      if (at?.closest('.stage') && !stage.contains(at)) (at as HTMLElement).blur()
      // The tab was picked in the bar, which stays up.
      if (takeBarUp()) {
        // Already up for the last book: there at once, not sliding in again.
        atOnce = true
        showControls()
        // It goes as the mouse leaves it.
        if (onBar()) {
          hoverShown = true
          armHide()
        }
        setTimeout(() => (atOnce = false), 60)
      }
    })
  })
  $effect(() => {
    if (shown) return
    untrack(() => {
      tocOpen = false
      drawer = null
      if (noteOpen) notePopup?.close()
      searchCtrl.close()
    })
  })

  const panGesture = createPanGesture(() => view)

  /** Pointer position in window coordinates, whether it came from the page or its iframe. */
  function onPoint(x: number, y: number) {
    if (tocOpen || drawer) return // a side panel is open: the bottom bar would cover its foot, and the title bar is up
    // Near the read aloud player or page footnotes, the bottom bar would cover them as the pointer reaches them.
    const player = aloud ? stage.querySelector('.aloud')?.getBoundingClientRect() : null
    if (player && x > player.left - 48 && x < player.right + 48 && y > player.top - 64) {
      if (controlsVisible && hoverShown) armHide()
      return
    }
    const fnBox = fnLayout.notesBand()
    if (fnBox && y >= fnBox.top - 8 && y <= fnBox.bottom) {
      if (controlsVisible && hoverShown) armHide()
      return
    }
    const r = stage.getBoundingClientRect()
    if (x < r.left || x > r.right) return
    // Its tabs are there, and the title bar comes up with them.
    const atTop = y < r.top + EDGE_TOP
    if (!active) onTop?.(atTop)
    if (y > r.bottom - EDGE_BOTTOM || (active && atTop)) showAtEdge()
    else if (controlsVisible) armHide()
  }
  /** At the edge: stay up for as long as the pointer is there; it goes when it leaves. */
  function showAtEdge() {
    controlsVisible = true
    hoverShown = true
    clearTimeout(hideTimer)
  }
  /** The pointer is over the bar or the tabs, or at the top of one of the other books (or has left it): the bar is this one's. */
  export function pointerAtTop(near: boolean) {
    if (near && !(tocOpen || drawer)) showAtEdge()
    else if (controlsVisible) armHide()
  }

  /** The pointer moving over the reader. A mouse near the top or bottom edge brings the bars up. */
  function onStageMove(e: PointerEvent) {
    // A finger resting or wobbling there is not a mouse at the edge: touching shows the bars on a tap only.
    if (e.pointerType === 'touch') return
    // The ribbon's corner has a menu of its own, which the bars would get in the way of.
    // So have the read aloud player and page footnotes, which the bottom bar would cover as the pointer reaches them.
    if (bookmarkCtrl.cornerOpen || (e.target as Element).closest('.corner, .aloud, .page-notes')) {
      if (controlsVisible && hoverShown) armHide()
      return
    }
    onPoint(e.clientX, e.clientY)
  }

  /** When the finger or button came down on the running head: holding it is not a tap, though it ends in a click. */
  let headPressedAt = 0
  const TAP_MS = 400

  function tapMiddle() {
    if (!closeOpen()) runTap('controls')
  }

  /** A tap on the running head does what a tap in the middle of the page does (phones; a mouse only has to go there). */
  function onHeadTap() {
    if (isMobile && performance.now() - headPressedAt <= TAP_MS) tapMiddle()
  }

  /** A click on the page just closes what is open over it: a note, a toolbar, a panel. True if there was something. */
  function closeOpen(): boolean {
    if (closeAloudPanel()) return true
    // The list of matches closes like the panels; the search line itself stays.
    if (searchCtrl.listOpen) {
      searchCtrl.listOpen = false
      return true
    }
    if (noteOpen || settingsOpen || hlCtrl.toolbar || drawer || tocOpen) {
      tocOpen = false
      notePopup?.close()
      closeSettings()
      hlCtrl.closeToolbar()
      drawer = null
      return true
    }
    return false
  }

  /** What a tap at a place on the page does (settings, "Taps on the page"). */
  function tapActionAt(x: number, y: number): TapAction {
    const r = stage.getBoundingClientRect()
    return settings.tapZones[zoneAt((x - r.left) / r.width, (y - r.top) / r.height, view?.book?.dir === 'rtl')] ?? 'controls'
  }

  function runTap(action: TapAction) {
    if (action === 'previous') void view?.prev()
    else if (action === 'next') void view?.next()
    else if (action === 'controls') {
      if (controlsVisible) hideControls()
      // While the book moves by itself, the first tap stops it where it is; the next one shows the controls.
      else if (auto.playing) auto.toggle()
      else showControls()
    }
    else if (action === 'contents') tocOpen = true
    else if (action === 'search') searchCtrl.openSearch()
    else if (action === 'notes') toggleDrawer('notes')
    else if (action === 'bookmark') void bookmarkCtrl.toggle()
    else if (action === 'aloud') void setAloud(!aloud)
    else if (action === 'auto') setAuto(!auto.on)
    else if (action === 'theme') toggleTheme()
    else if (action === 'fullscreen') void toggleFullscreen()
  }

  function onZoneClick(x: number, y: number) {
    if (!closeOpen()) runTap(tapActionAt(x, y))
  }

  // A mouse click on a word may be the first half of a double-click, which selects it: turning the page, or what else the
  // click is for, waits to see. A click beside the text does it at once, and so do the controls, which hide no words.
  const DOUBLE_CLICK_MS = 300
  let pendingClick: ReturnType<typeof setTimeout> | undefined

  function onPageClick(x: number, y: number, onWord: boolean) {
    if (!isMobile && onWord && tapActionAt(x, y) !== 'controls' && !(searchCtrl.listOpen || noteOpen || settingsOpen || hlCtrl.toolbar || drawer || tocOpen))
      pendingClick = setTimeout(() => onZoneClick(x, y), DOUBLE_CLICK_MS)
    else onZoneClick(x, y)
  }

  /** Where the progress line sits: first page at the left end, last page at the right end. */
  const position = $derived(sought ?? (page && page.total > 1 ? page.current / (page.total - 1) : 0))

  /** Chapter starts along the progress line. */
  const ticks = $derived(computeTicks(view, page, screens))

  // The page each chapter in the contents starts on. Where a chapter begins (which section, and how far into its text) is
  // worked out once, when the contents are first opened; the page number follows from the current page count.
  let tocPlaces = $state.raw<Map<string, TocPlace> | null>(null)

  $effect(() => {
    const v = view
    if (tocOpen && toc && v && !untrack(() => tocPlaces)) placeToc(v).then((places) => (tocPlaces = places))
  })

  const tocPages = $derived(computeTocPages(tocPlaces, view, page, screens))

  // On a phone, or in a narrow window, there is no room for anything beside the search.
  const narrow = new MediaQuery('max-width: 720px')
  const searchFillsBar = $derived(searchCtrl.open && (isMobile || narrow.current))
  /** The title bar is up with the controls and panels, and while searching, since the search is in it. */
  const titleUp = $derived(controlsVisible || tocOpen || !!drawer || searchCtrl.open)
  // After the effect that keeps the bar up for a tab picked in it: the bar never hears that it was to go.
  $effect(() => {
    if (active) readerBar.up = titleUp
  })
  // A phone's own bars go while the book is read, and come with the controls.
  $effect(() => (active ? readingStarts() : undefined))
  $effect(() => {
    if (active) readingControls(titleUp || settingsOpen)
  })

  /** The page the line points at while dragging and until the book is there, in the same shape as `page`. */
  const previewPage = $derived.by((): PageInfo | null => {
    const at = scrub ?? sought
    if (at === null || !page) return null
    return { ...page, current: Math.round(at * Math.max(0, page.total - 1)) }
  })

  let seeks = 0
  /** How many times the book has said where it is. */
  let relocates = 0
  async function seek(f: number) {
    const mine = ++seeks
    const before = relocates
    sought = f
    try {
      const p = await endPreview()
      if (p === 'again') return
      // Back returns to where the dragging began, not to a page it went by.
      if (p) view?.history.replaceState(p.start)
      await jumpAlong(f, p?.start)
      // A PDF that is at the page already does not say so again.
      if (p?.seen && relocates === before && view?.isFixedLayout) arrived(p.seen)
      // The new place can be told a moment after the jump; on the same page, never.
      for (let i = 0; i < 10 && relocates === before; i++) await sleep(30)
    } finally {
      if (mine === seeks) sought = null // else the line has been moved again since
    }
  }

  /** The progress line is being dragged, and the book goes along. Until it is let go, that is no reading: nothing of it is
   *  saved, counted or told. */
  interface Preview {
    /** Where the book was. */
    start: string
    /** The place it told of last. */
    seen: FoliateRelocate | null
    /** The page shown, so that the same one is not asked for twice. */
    at: number
    busy: Promise<void> | null
    /** Let go: the last page asked for may still be on its way. */
    over: boolean
  }
  let preview: Preview | null = null
  let aimed: number | null = null

  function onScrub(f: number | null) {
    scrub = f
    const v = view
    // Let go, `seek` follows at once. If it does not, the drag was taken away (a call, a gesture): back to where it was.
    if (f === null) return void queueMicrotask(() => preview && !preview.over && void dropPreview())
    // What moves the book by itself would pull it back.
    if (!v || !page || aloud || auto.on || !v.lastLocation?.cfi) return
    if (!preview) {
      preview = { start: v.lastLocation.cfi, seen: null, at: page.current, busy: null, over: false }
      settleToken++ // the page counted last is not the one on screen any more
      v.renderer.keepUntilReady = true
      hlCtrl.closeToolbar()
    }
    preview.over = false
    aimed = f
    preview.busy ??= follow(preview, v)
  }

  /** One page after another, always the one under the finger by then: those it went over meanwhile are left out. */
  async function follow(p: Preview, v: FoliateView) {
    await null
    while (aimed !== null && view === v) {
      const f = aimed
      // A PDF's page is slow to draw, and the small ones over the line come first: it waits for the finger to rest.
      if (pdfFile) {
        for (let i = 0; i < 4 && aimed === f; i++) await sleep(30)
        if (aimed !== f) continue
      }
      aimed = null
      const target = Math.round(f * Math.max(0, (page?.total ?? 1) - 1))
      if (target === p.at) continue
      p.at = target
      try {
        const where = v.isFixedLayout ? { index: target, fraction: undefined } : screens?.locate(target)
        const shown = v.renderer.scrolled && !v.isFixedLayout ? v.showFraction(f) : where && v.renderer.goTo({ index: where.index, anchor: where.fraction })
        // A chapter that another took the place of meanwhile (a page turned by a key) never tells that it is there.
        await Promise.race([shown, sleep(1500)])
      } catch (e) {
        console.warn(e)
      }
      await new Promise(requestAnimationFrame) // on screen, before the next one
    }
    p.busy = null
  }

  /** The line was let go. "again": it was taken up anew before the last page was there. */
  async function endPreview(): Promise<Preview | 'again' | null> {
    const p = preview
    if (!p) return null
    p.over = true
    aimed = null
    await p.busy
    if (!p.over) return 'again'
    preview = null
    if (view) view.renderer.keepUntilReady = false
    return p
  }

  async function dropPreview() {
    const p = await endPreview()
    const back = p && p !== 'again' && p.seen ? view?.resolveNavigation(p.start) : null
    if (back) await view?.renderer.goTo(back as { index: number })
  }

  /** `start`: where the book was, if it has gone along with the line since. */
  async function jumpAlong(f: number, start?: string) {
    const v = view
    if (!v || !page) return
    const target = Math.round(f * Math.max(0, page.total - 1))
    if (v.isFixedLayout) {
      await v.goTo(target)
      return
    }
    if (v.renderer.scrolled) {
      await v.goToFraction(f)
      return
    }
    const where = screens?.locate(target)
    if (!where) return
    const from = start ?? v.lastLocation?.cfi
    await v.renderer.goTo({ index: where.index, anchor: where.fraction })
    // Unlike goTo(), the renderer doesn't record the jump, so Back could not return from it.
    // The history entry for where you were is already kept up to date by page turns; add the new place.
    for (let i = 0; i < 10; i++) {
      const cfi = v.lastLocation?.cfi
      if (cfi && cfi !== from) return v.history.pushState(cfi)
      await sleep(30) // the relocate that reports the new place can land a moment after the jump
    }
  }

  let lastDetail: FoliateRelocate | null = null
  let settleToken = 0
  let relocatedAt = ''

  /** The book is at a place, and stays there to be read. */
  function arrived(detail: FoliateRelocate) {
    relocates++
    // A tap on a phone reports the same page again (it snaps into place): only a real move closes things.
    const moved = detail.cfi !== relocatedAt
    if (moved) {
      if (noteOpen) notePopup?.close() // the page moved on
      hlCtrl.closeToolbar()
    }
    relocatedAt = detail.cfi
    if (active) userActive() // the book's own frame does not pass touches up to the page
    settle(detail)
    if (moved && isReading()) tellPlugins('page', whereNow())
    if (!aloud) left.turned(detail)
    if (moved) tracker.moved({ ...left.spot(detail), page: page?.current ?? null, flows: !view?.isFixedLayout, progress: detail.fraction ?? 0 })
    tracked = detail
    fnLayout.arrangePage()
    if (selCtrl.handles) selCtrl.placeHandles()
  }

  function update(detail: FoliateRelocate) {
    const v = view
    if (!v) return
    page = pageInfoFrom(detail, v.isFixedLayout, v.renderer, screens)
    if (tracked === detail) tracker.renumbered(page?.current ?? null)
    chapter = detail.tocItem?.label ?? ''
    tocHref = detail.tocItem?.href ?? ''
    here = { cfi: detail.cfi }
    left.update(detail)
    queueSave({
      location: detail.cfi,
      progress: page && page.total > 0 ? (page.current + 1) / page.total : detail.fraction,
      page: page ? page.current + 1 : null,
      totalPages: page?.total ?? null,
    })
  }

  /**
   * Foliate resizes the page area after fonts and images load, and does not
   * fire another relocate when it does. So a count read at relocate time can
   * be too early. Show it right away, then re-read until the page count has
   * stopped changing (about 300 ms), so only settled counts stay recorded.
   */
  function settle(detail: FoliateRelocate) {
    lastDetail = detail
    const token = ++settleToken
    let last = -1
    let steady = 0
    let tries = 0
    const tick = () => {
      if (token !== settleToken || !view) return
      const pages = view.renderer.pages ?? 0
      steady = pages === last ? steady + 1 : 0
      last = pages
      update(detail)
      if (steady < 3 && ++tries < 30) setTimeout(tick, 100)
    }
    tick()
  }

  // A phone's keyboard shrinks the window. The book keeps its size while a field is typed in: paging it again for the
  // smaller screen, and once more afterwards, loses the reader's place.
  let held = $state<{ height: number; window: number; width: number } | null>(null)
  const typingIn = (el: EventTarget | Element | null) =>
    !!(el as Element | null)?.matches?.('textarea, [contenteditable="true"], input:not([type="range"], [type="checkbox"], [type="color"])')

  function holdPage(e: FocusEvent) {
    if (isMobile && !held && typingIn(e.target)) held = { height: bookArea.offsetHeight, window: innerHeight, width: innerWidth }
  }

  /** Once the typing is over and the keyboard gone (or the phone has been turned). */
  function releasePage() {
    if (held && (innerWidth !== held.width || (innerHeight >= held.window && !typingIn(document.activeElement)))) held = null
  }

  function onResize() {
    releasePage()
    relayout()
    if (selCtrl.handles) selCtrl.placeHandles()
    if (zoomCtrl.isZoomed) zoomCtrl.notePageZoom() // the fit changed with the window
  }

  /** Screen counts depend on the layout: remeasure everything. */
  function relayout() {
    screens?.reset()
    if (lastDetail) settle(lastDetail)
  }

  type LayoutSettings = Pick<
    ReaderSettings,
    'theme' | 'font' | 'fontSize' | 'layout' | 'margins' | 'lineHeight' | 'paragraphSpacing' | 'indent' | 'align' | 'pageTurn' | 'turnStyle' | 'animations' | 'bookCss'
  >

  /** For a page that curls as it turns (vendor/foliate-js/page-curl.js): the colour of its back. */
  function paperColor() {
    if (fixedLayout) return isPaged(book.format) && pdfNow.pdfInvert ? '#1b1b1b' : '#fff'
    return getComputedStyle(host).getPropertyValue('--bg').trim() || '#fff'
  }
  /** And where its paper is: the Book theme's sheet (.host.sheet), or the whole window. */
  function leafBox() {
    const all = { x: 0, y: 0, w: host.clientWidth, h: host.clientHeight }
    if (!onSheet) return all
    const sheet = getComputedStyle(host, '::before')
    const [y, w, h] = [sheet.top, sheet.width, sheet.height].map(parseFloat)
    return y! >= 0 && w! > 0 && h! > 0 ? { x: (all.w - w!) / 2, y: y!, w: w!, h: h! } : all
  }

  /** Push the theme, font and layout settings into the open book. */
  function applySettings(s: LayoutSettings) {
    const r = view?.renderer
    if (!view || !r) return
    r.setStyles?.(pageStyles(s))
    const ms = s.animations ? (PAGE_TURNS.find((p) => p.id === s.pageTurn)?.ms ?? 0) : 0
    if (ms) {
      r.setAttribute('animated', '')
      r.setAttribute('animation-duration', String(ms))
      r.setAttribute('animation', s.turnStyle)
      r.paperOf = paperColor
      r.leafOf = leafBox
    } else {
      r.removeAttribute('animated')
    }
    if (view.isFixedLayout) return
    const flow = s.layout === 'scroll' ? 'scrolled' : 'paginated'
    const columns = s.layout === 'double' ? '2' : '1'
    const m = marginValues(s.margins)
    // Two pages means two columns whatever the margins: see the `spread` patch in vendor/foliate-js/paginator.js.
    r.toggleAttribute('spread', s.layout === 'double')
    const wanted: Record<string, string> = {
      'max-column-count': columns,
      gap: m.gap,
      // On the Book theme's sheet (.host.sheet, 22px in from the top and the bottom, 6px on a phone) the text keeps
      // clear of the paper's edge, as on a printed page.
      margin: onSheet ? `${Math.max(parseFloat(m.margin), isMobile ? 16 : 38)}px` : m.margin,
      'max-inline-size': m.maxInlineSize,
    }
    // Most of these only set a CSS variable, so the layout must be re-run by hand.
    let needsRender = false
    for (const [name, value] of Object.entries(wanted)) {
      if (r.getAttribute(name) !== value) {
        r.setAttribute(name, value)
        needsRender = true
      }
    }
    if ((r.getAttribute('flow') ?? 'paginated') !== flow) r.setAttribute('flow', flow) // re-renders by itself
    else if (needsRender) r.render?.()
  }

  // Re-apply whenever a setting changes (the settings panel, or the saved
  // preferences on first load). The book's page counts are stale after that.
  $effect(() => {
    // A font the reader added comes a moment after the settings, or gets another file.
    void fontOf(settings.font)?.css
    const s = {
      theme: settings.theme,
      font: settings.font,
      fontSize: settings.fontSize,
      layout: settings.layout,
      margins: settings.margins,
      lineHeight: settings.lineHeight,
      paragraphSpacing: settings.paragraphSpacing,
      indent: settings.indent,
      align: settings.align,
      pageTurn: settings.pageTurn,
      turnStyle: settings.turnStyle,
      animations: settings.animations,
      bookCss: settings.bookCss,
    }
    untrack(() => {
      applySettings(s)
      relayout()
    })
  })

  /** A PDF page in dark colours, when wanted (the style is in vendor/foliate-js/pdf.js). */
  const darkenPage = (doc: Document, on: boolean) => {
    if (isPaged(book.format)) doc.documentElement.classList.toggle('readahead-invert', on)
  }
  $effect(() => {
    const on = pdfNow.pdfInvert
    untrack(() => view?.renderer.getContents?.().forEach((c) => c.doc && darkenPage(c.doc, on)))
  })

  /** What is chosen for this PDF, or for all of them. */
  const pdfId = $derived(isPaged(book.format) ? book.id : null)
  const pdfNow = $derived(pdfFor(pdfId))
  /** Whether it matters if the first page is a cover, and the PDF is to say. */
  const coverWanted = $derived(!!pdfId && pdfNow.pdfCover === 'auto' && pdfNow.pdfLayout !== 'single' && pdfAcrossOf(pdfNow) > 1)
  /** The PDF itself, once it is open (vendor/foliate-js/pdf.js). */
  let pdfFile = $state.raw<(PdfPages & PdfFile) | undefined>()
  const findCover = () => (coverWanted ? lookForCover(book.id, pdfFile) : undefined)
  /** Whether the margins are to be cropped by themselves, for which a few pages have to be looked at first. */
  const trimWanted = $derived(!!pdfId && cropMode(pdfId) === 'auto')
  const findTrim = () => (trimWanted ? lookForTrim(book.id, pdfFile) : undefined)
  /** The areas the pages are cropped to are being drawn. */
  let cropping = $state(false)
  // Asked for later, with the book open. (Opening, it is looked at before the first page shows.)
  $effect(() => {
    if (coverWanted && fixedLayout) untrack(() => void findCover())
  })
  $effect(() => {
    if (trimWanted && fixedLayout) untrack(() => void findTrim())
  })

  /** PDF pages: side by side or in a grid, one at a time and centred, or scrolling in rows; and the space around them. */
  const pdfOptions = () => ({
    across: pdfAcrossOf(pdfNow),
    cover: coverAlone(pdfId),
    gap: pdfNow.pdfGap,
    rowGap: pdfNow.pdfRowGap,
    sides: pdfNow.pdfSides,
    crop: pdfId ? pageCrop(pdfId, pdfFile) : null,
  })
  const pdfLayout = (mode: ReaderSettings['pdfLayout'], options?: ReturnType<typeof pdfOptions>) =>
    view?.renderer.setLayout?.(mode, options)
  let arranged = ''
  $effect(() => {
    const mode = pdfNow.pdfLayout
    const options = pdfOptions()
    untrack(() => {
      // Another arrangement is fitted to the window anew; more or less space keeps the zoom.
      const now = `${mode} ${options.across} ${options.cover} ${options.crop?.key}`
      if (view?.isFixedLayout && now !== arranged) zoomCtrl.fitPage(view)
      arranged = now
      pdfLayout(mode, isPaged(book.format) ? options : undefined)
    })
  })

  // The custom theme's colors change the look of the pages, not their layout: restyle without re-paginating.
  $effect(() => {
    const colors = settings.customTheme && `${settings.customTheme.bg}${settings.customTheme.fg}${settings.customTheme.accent}`
    void colors
    void fixedLayout
    untrack(() => view?.renderer.setStyles?.(pageStyles()))
  })

  onMount(() => {
    // On the book's own area (not window), so pinching or wheel-zooming a panel or the picture viewer does not zoom the book behind it.
    const offZoom = attachZoom(bookArea, zoomCtrl.zoomSteps, undefined, { onPinching: zoomCtrl.holdStill })
    const offTheme = onThemeChange(() => view?.renderer.setStyles?.(pageStyles()))
    open().catch((e) => {
      error = String(e)
      bookShown()
      onShown?.()
    })
    return () => {
      offZoom()
      panGesture.destroy()
      searchCtrl.destroy()
      zoomCtrl.destroy()
      selCtrl.destroy()
      clearTimeout(pendingClick)
      offTheme()
      settleToken++
      fnLayout.destroy()
      notePopup?.close()
      hlCtrl.closeToolbar()
      clearTimeout(hideTimer)
      flush()
      view?.close()
      view?.remove()
      // Its pictures, and the worker that draws a PDF or unpacks a comic.
      view?.book?.destroy?.()
    }
  })

  // A book may carry scripts, and its frames share the app's origin, so a script that ran could call the app's own
  // commands. The content security policy in tauri.conf.json is what stops them: it must not be loosened.
  async function open() {
    const file = await readBookFile(book)
    const v = document.createElement('foliate-view') as FoliateView
    v.style.cssText = 'display:block;width:100%;height:100%'
    host.append(v)
    view = v
    v.history.addEventListener('index-change', () => {
      canGoBack = v.history.canGoBack
      canGoForward = v.history.canGoForward
    })
    v.addEventListener('relocate', (e) => {
      const detail = (e as CustomEvent<FoliateRelocate>).detail
      // Readest also skips late relocates that carry no location.
      if (!detail.location && !v.isFixedLayout) return
      if (preview) preview.seen = detail
      else arrived(detail)
    })
    // Foliate asks us to draw each stored highlight once its chapter is on screen.
    v.addEventListener('create-overlay', (e) => {
      const { index } = (e as CustomEvent<{ index: number }>).detail
      hlCtrl.drawSection(index)
      searchCtrl.redrawCurrent()
    })
    v.addEventListener('draw-annotation', (e) => {
      const { draw: paint, annotation } = (
        e as CustomEvent<{
          draw: (shape: unknown, options: object) => void
          annotation: { color: string; style?: HighlightStyle; current?: boolean; noted?: boolean; sign?: IconName }
        }>
      ).detail
      if (annotation.current) return paint(Overlayer.highlight, { color: MATCH_COLOR })
      const color = colorValue(annotation.color)
      const underline = annotation.style === 'underline'
      // Without a style it is not highlighted: a plugin has something there.
      const shape = !annotation.style ? null : underline ? Overlayer.underline : annotation.style === 'squiggly' ? wave : Overlayer.highlight
      paint(withMarks(shape, annotation), underline ? { color, width: 2 } : { color })
    })
    v.addEventListener('show-annotation', (e) => {
      const { value, range, sign } = (e as CustomEvent<{ value: string; range: Range; sign?: boolean }>).detail
      hlCtrl.showAnnotation(value, range, sign)
    })
    v.addEventListener('external-link', openOutside)
    v.addEventListener('link', (e) => {
      const { href } = (e as CustomEvent<{ href: string }>).detail
      // Already shown in the page footer: clicking the marker jumps straight to the note at the end of the book.
      if (fnLayout.pageNotes.some((n) => n.href === href)) return
      notePopup?.handleLink(v.book, e, href)
    })
    // Keys pressed while the book itself has focus (after a click or a text
    // selection) go to the iframe, not the window, so forward them.
    v.addEventListener('load', (e) => {
      const { doc, index } = (e as CustomEvent<{ doc: Document; index: number }>).detail
      left.loaded(doc, index)
      leaveKeysToMenu(doc)
      doc.addEventListener('keydown', onKey)
      doc.addEventListener('keydown', pluginKey)
      if (active) {
        decoratePage(doc)
        tellPlugins('section', { section: index })
      }
      doc.addEventListener('pointerdown', () => (onActivate?.(), tracker.here()), true)
      for (const type of ['pointerdown', 'touchstart']) doc.addEventListener(type, auto.grab, { passive: true })
      for (const type of ['pointerup', 'touchend', 'touchcancel', 'wheel']) doc.addEventListener(type, auto.release, { passive: true })
      darkenPage(doc, pdfNow.pdfInvert)
      // Events inside the book's frame don't reach the window; its coordinates are the frame's own. A fixed page
      // (PDF) turns off the browser's own pinch in its CSS, so its listeners need not hold up scrolling.
      attachZoom(
        doc,
        zoomCtrl.zoomSteps,
        (x, y) => toWindowPoint(doc, x, y),
        { passive: v.isFixedLayout, onPinching: zoomCtrl.holdStill },
      )
      doc.addEventListener('keydown', (ev) => ev.key === 'F11' && toggleFullscreen())
      pullMark.attachDoc(doc, v.isFixedLayout)
      // Selecting across pages: see startDrag.
      doc.addEventListener('mousedown', (ev) => {
        clearTimeout(pendingClick) // pressed again: not a page turn after all
        if (ev.button === 0) selCtrl.onSelectStart(doc, ev)
      })
      panGesture.attachDoc(doc)
      doc.addEventListener('dragend', selCtrl.endDrag)
      doc.addEventListener('blur', selCtrl.endDrag)
      // A phone: no Copy/Share menu from Android over a selection, as the highlight bar (which has Copy) stands in for it.
      // Fixed pages without text (comics) have no bar, so they keep it.
      doc.addEventListener('contextmenu', (ev) => {
        if (!isMobile || (v.isFixedLayout && !hasTextLayer(doc))) return
        ev.preventDefault()
        // In scroll layout and on PDF pages the reader doesn't take the selection over (see onTouchSelection), so
        // offer the bar here.
        if (settings.layout === 'scroll' || v.isFixedLayout) setTimeout(() => hlCtrl.offer(doc, index), 0)
      })
      doc.addEventListener('mouseup', onSideButton)
      // Offer to highlight when a selection is finished with the mouse or the keyboard.
      doc.addEventListener('mouseup', (ev) => {
        selCtrl.endDrag()
        const at = toWindowPoint(doc, ev.clientX, ev.clientY)
        pointer = at
        setTimeout(() => hlCtrl.offer(doc, index, at), 0)
      })
      doc.addEventListener('keyup', (ev) => {
        if (ev.shiftKey || ev.key.startsWith('Arrow')) hlCtrl.offer(doc, index)
      })
      let settled: ReturnType<typeof setTimeout> | undefined
      doc.addEventListener('selectionchange', () => {
        if (hlCtrl.toolbar?.mode === 'new' && doc.getSelection()?.isCollapsed) hlCtrl.closeToolbar()
        selCtrl.onTouchSelection(doc, index)
        // A PDF page on a phone is selected with Android's own handles: offer the bar once they come to rest.
        if (!isMobile || !v.isFixedLayout) return
        clearTimeout(settled)
        settled = setTimeout(() => hlCtrl.offer(doc, index), 400)
      })
      // A tap (or click) that clears a selection only clears it: by the time of its click the selection is gone already.
      let selectedAtPress = false
      doc.addEventListener('pointerdown', () => (selectedAtPress = doc.getSelection()?.isCollapsed === false), true)
      doc.addEventListener('mousemove', (ev) => {
        const at = toWindowPoint(doc, ev.clientX, ev.clientY)
        pointer = at
        onPoint(at.x, at.y)
        if (ev.buttons === 1) selCtrl.updateSelection()
      })
      doc.addEventListener('click', (ev) => {
        const at = toWindowPoint(doc, ev.clientX, ev.clientY)
        pointer = at // where a clicked highlight's toolbar goes
        // Leave links, double-clicks and text selections alone.
        if (ev.defaultPrevented || ev.detail > 1) return
        if ((ev.target as Element | null)?.closest?.('a, button, input, select, textarea, summary')) return
        if (selectedAtPress || doc.getSelection()?.isCollapsed === false) return
        // With the player's settings open, a click anywhere on the page only closes them.
        if (closeAloudPanel()) return
        // A picture opens to be looked at closely; not in a comic or other fixed-layout book, where a tap turns the page
        // and the page itself zooms.
        const picture = v.isFixedLayout ? null : pictureAt(ev.target)
        if (picture) {
          viewing = picture
          return
        }
        const onWord = onText(doc, ev.clientX, ev.clientY)
        // Foliate reports a click on a highlight in its own listener, which runs
        // just after this one: wait for it, and leave highlight clicks to the toolbar.
        setTimeout(() => {
          if (Date.now() - hlCtrl.lastHitAt > 100) onPageClick(at.x, at.y, onWord)
        }, 0)
      })
    })
    await v.open(file)
    fixedLayout = !!v.isFixedLayout
    if (isPaged(book.format)) {
      pdfFile = (v.book as { pdf?: PdfPages & PdfFile }).pdf
      // Looked at once, before the first page shows, or it would jump. A slow phone does not wait for it long.
      await Promise.race([Promise.all([findCover(), findTrim()]), new Promise((done) => setTimeout(done, COVER_WAIT_MS))])
      await pdfLayout(pdfNow.pdfLayout, pdfOptions())
      fitScrollArea()
    }
    // The selection handles follow the page while it moves (a swipe, a turn).
    v.renderer.addEventListener('scroll', () => selCtrl.handles && selCtrl.placeHandles())
    v.renderer.addEventListener('refit', () => zoomCtrl.fitPage(v))
    toc = v.book.toc ?? null
    applySettings(settings)
    screens = new ScreenPages(v.book.sections)
    left.open(v)
    await hlCtrl.load()
    await bookmarkCtrl.load()
    await charCtrl.load()
    // `startAt`: a place picked elsewhere (a note in the library) wins over where the reader left off.
    const where = startAt ?? book.location
    await v.init({ lastLocation: where, showTextStart: !where })
    bookShown() // the cover that grew over the screen can go
    onShown?.()
    up = true
    hlCtrl.backfillProgress(v)
    if (v.isConnected) letPluginsIn(v) // unless it was closed while opening
  }

  // The screen stays on while a book is open, as long as the setting says.
  $effect(() => (active ? keepScreenOn(auto.playing ? -1 : (KEEP_AWAKE.find((k) => k.id === settings.keepAwake)?.minutes ?? 0)) : undefined))
  $effect(() => (active ? screenBrightness(settings.brightness) : undefined))

  // A PDF scrolling on a computer: its scrollbar is never under the title bar or the controls. The scrolling area always
  // leaves their room (making way only while they were up moved the scrollbar under the pointer, which hid them again),
  // and scrolls by as much as it moves, so the page itself does not.
  let controlsEl = $state<HTMLDivElement | undefined>()
  let insetTop = 0
  function fitScrollArea() {
    const v = view
    if (!v?.renderer || !host || !stage || !controlsEl) return
    const on = !isMobile && isPaged(book.format) && pdfNow.pdfLayout === 'scroll'
    const area = host.getBoundingClientRect()
    const top = on ? Math.max(0, bar.height - area.top) : 0
    const bottom = on ? Math.max(0, area.bottom - (stage.getBoundingClientRect().bottom - controlsEl.offsetHeight)) : 0
    v.style.marginTop = `${top}px`
    v.style.height = `calc(100% - ${top + bottom}px)`
    v.renderer.scrollTop += top - insetTop
    insetTop = top
  }
  $effect(() => {
    void pdfNow.pdfLayout
    void bar.height
    untrack(fitScrollArea)
  })
  /** The side panels start under the title bar, which is over the top of the book, or of those at the top of the window. */
  let place = $state({ top: 0, width: innerWidth, height: innerHeight })
  function measure() {
    const r = stage.getBoundingClientRect()
    place = { top: r.top, width: r.width, height: r.height }
  }
  /** In a phone's full screen the chapter's name is beside the camera, where the status bar was, and the clock on its other side. */
  const head = $derived.by(() => {
    const hole = fullscreen.on && place.top < 1 ? camera.hole : null
    if (!hole) return { height: undefined, left: undefined, right: undefined, clock: undefined }
    const height = `${Math.max(28, hole.height)}px`
    const middle = (hole.from + hole.to) / 2 / place.width
    const beside = place.width - hole.from + 8
    // The ribbon of a bookmarked page has the corner.
    const clock = middle > 2 / 3 ? beside : bookmarkCtrl.bookmarked ? 38 : 14
    if (middle < 1 / 3) return { height, left: `${hole.to + 8}px`, right: undefined, clock: `${clock}px` }
    return { height, left: undefined, right: `${middle > 2 / 3 ? beside + 120 : beside}px`, clock: `${clock}px` }
  })
  /** The full screen clock is in the line above the page. */
  const clockShown = $derived(fullscreen.on && settings.fullscreenInfo && clock)
  /** Nothing was chosen for the line above the page, or under it: the page has its room. Not under the camera, though. */
  const noHead = $derived(!split && !clockShown && !head.height && emptyLine(settings.headerLeft, isMobile ? 'none' : settings.headerMiddle, settings.headerRight))
  const noFoot = $derived(!aloud && !auto.on && emptyLine(settings.footerLeft, isMobile ? 'none' : settings.footerMiddle, settings.footerRight))
  // The bars change height with the window (the controls take two rows in a narrow one).
  $effect(() => {
    if (!controlsEl || !host) return
    const watch = new ResizeObserver(() => (fitScrollArea(), measure()))
    watch.observe(controlsEl)
    watch.observe(host)
    watch.observe(stage)
    return () => watch.disconnect()
  })

  // The phone's volume buttons, when wanted, turn pages; with the controls, a panel or the search open they set the volume again.
  const volumeKeys = (window as unknown as { ReadaheadKeys?: { volumeTurnsPages(on: boolean): void } }).ReadaheadKeys
  $effect(() => {
    if (!active) return
    volumeKeys?.volumeTurnsPages(settings.volumeKeys && !controlsVisible && !settingsOpen && !tocOpen && !drawer && !searchCtrl.open && !hlCtrl.noting && !looking && !charCtrl.picking && !charCtrl.editing && !viewing && !quoting && !cropping)
    return () => volumeKeys?.volumeTurnsPages(false)
  })
  const onVolume = (e: Event) => void (active && ((e as CustomEvent<number>).detail > 0 ? view?.next() : view?.prev()))
  onMount(() => {
    window.addEventListener('readahead-volume', onVolume)
    return () => window.removeEventListener('readahead-volume', onVolume)
  })

  /** The mouse's side buttons (3 = back, 4 = forward) go through where you have jumped from, like Alt+Left / Alt+Right. */
  function onSideButton(e: MouseEvent) {
    if (!active || (e.button !== 3 && e.button !== 4)) return
    e.preventDefault() // the browser's own back would leave the book
    if (e.button === 3) view?.history.back()
    else view?.history.forward()
  }

  function onKey(e: KeyboardEvent) {
    // A key is for one book, and not for the page under a question about the tabs.
    if (!active || cropping || tabs.asking || tabKey?.(e)) return
    // Alt+Left / Alt+Right: back and forward through where you have jumped from.
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'ArrowLeft') view?.history.back()
      else if (e.key === 'ArrowRight') view?.history.forward()
      else return
      e.preventDefault()
      return
    }
    // Ctrl+D: bookmark this page (or remove its bookmark).
    if ((e.ctrlKey || e.metaKey) && !e.altKey && isLetter(e, 'd')) {
      if ((e.target as Element | null)?.closest?.('input, textarea, [contenteditable="true"]')) return
      e.preventDefault()
      bookmarkCtrl.toggle()
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && isLetter(e, 'f')) {
      e.preventDefault()
      searchCtrl.openSearch()
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      // A key press is a wheel notch on a page, one pixel of type in a text book.
      const step = view?.isFixedLayout ? 3 : 1
      if (e.key === '=' || e.key === '+') zoomCtrl.zoomSteps(step)
      else if (e.key === '-') zoomCtrl.zoomSteps(-step)
      else if (e.key === '0') zoomCtrl.resetZoom()
      else return
      e.preventDefault()
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    // Let the settings panel's own controls (text size slider, buttons) keep their keys.
    const target = e.target as Element | null
    if (target?.closest?.('input, select, textarea, [contenteditable="true"]')) return
    if (e.key === ' ' && target?.closest?.('button')) return
    if (e.key === 'Escape') {
      if (bookMenu.id) closeBookMenu()
      else if (viewing) closePicture()
      else if (quoting) quoting = null
      else if (charCtrl.editing) charCtrl.editing = null
      else if (charCtrl.picking) charCtrl.picking = null
      else if (looking) looking = null
      else if (hlCtrl.noting) hlCtrl.noting = null
      else if (bookmarkCtrl.cornerOpen) bookmarkCtrl.cornerOpen = false
      else if (hlCtrl.toolbar) hlCtrl.closeToolbar()
      else if (settingsOpen && isMobile) closeSettings() // on top of everything below
      else if (closeAloudPanel()) return
      else if (auto.on && !controlsVisible && !drawer && !tocOpen && !searchCtrl.open) auto.stop()
      else if (tocOpen) tocOpen = false
      else if (drawer) drawer = null
      else if (searchCtrl.listOpen) searchCtrl.listOpen = false
      else if (searchCtrl.open) searchCtrl.close()
      else if (escapeLeaves()) exitFullscreen()
      else if (noteOpen) notePopup?.close()
      else if (fnLayout.pageNotes.length && !fnLayout.collapsed && !fnLayout.notesInPage) fnLayout.collapsed = true
      else if (settingsOpen) closeSettings()
      else onBack()
      return
    }
    if (!view) return
    if (e.key === ' ' && auto.on) {
      e.preventDefault()
      auto.toggle()
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
      e.preventDefault()
      view.goRight()
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
      e.preventDefault()
      view.goLeft()
    }
  }
</script>

<svelte:document onvisibilitychange={() => (left.interrupt(), (hidden = document.hidden))} />
<svelte:window
  onkeydown={onKey}
  onfocusin={holdPage}
  onfocusout={() => setTimeout(releasePage, 300)}
  onresize={onResize}
  onclick={(e) => {
    // Beside the player, where there is no page to click. (What was pressed may be gone from the player by now.)
    if (aloud && !e.composedPath().some((el) => el instanceof Element && el.matches('.aloud-slot'))) closeAloudPanel()
  }}
  onmousedown={(e) => host?.contains(e.target as Node) && panGesture.start(e)}
  oncontextmenu={panGesture.menu}
  onmousemove={(e) => {
    panGesture.move(e)
    if (selCtrl.isDragging) {
      pointer = { x: e.clientX, y: e.clientY } // the drag has left the book's frame
      if (e.buttons === 1) selCtrl.updateSelection()
    }
  }}
  onmouseup={(e) => {
    if (e.button === 2) panGesture.end()
    selCtrl.endDrag() // a selection drag that ended outside the book
    onSideButton(e)
  }}
/>

<!-- The book's name is in the bar at the bottom. -->
{#snippet searchLine()}
  <SearchBar
    query={searchCtrl.query}
    results={searchCtrl.results}
    searching={searchCtrl.searching}
    at={searchCtrl.at}
    listOpen={searchCtrl.listOpen}
    matchCase={searchCtrl.matchCase}
    wholeWords={searchCtrl.wholeWords}
    onOptions={searchCtrl.setOptions}
    onSubmit={searchCtrl.submit}
    onStep={searchCtrl.stepMatch}
    onPick={searchCtrl.goToMatch}
    onToggleList={() => (searchCtrl.listOpen = !searchCtrl.listOpen)}
    onClose={searchCtrl.close}
  />
{/snippet}

<!-- Searching on a phone or in a narrow window takes the whole bar. -->
<BarButtons {active} onleave={armHide} middle={searchFillsBar ? searchLine : undefined}>
  {#snippet leading()}
    {#if !searchFillsBar}
    <button class="ghost to-library" onclick={onBack} title="{t('reader.backToLibrary')} (Esc)" aria-label={t('reader.library')}>
      <Icon name="back" />
      <span>{t('reader.library')}</span>
    </button>
    <button
      class="ghost nav"
      class:on={tocOpen}
      aria-pressed={tocOpen}
      onclick={() => (tocOpen = !tocOpen)}
      title={t('reader.toc')}
      aria-label={t('reader.toc')}
    >
      <Icon name="toc" />
    </button>
    {/if}
  {/snippet}
  {#snippet actions()}
    {#if !searchFillsBar}
    {#if fixedLayout && !isMobile && !searchCtrl.open}
      <div class="zoom" role="group" aria-label={t('reader.zoom')}>
        <button class="ghost nav" onclick={() => zoomCtrl.zoomSteps(-3)} title="{t('reader.zoomOut')} (Ctrl+−)" aria-label={t('reader.zoomOut')}>
          <Icon name="minus" size={18} />
        </button>
        <button class="ghost pct" onclick={zoomCtrl.resetZoom} title="{t('reader.fit')} (Ctrl+0)" aria-label={t('reader.fit')}>{zoomCtrl.zoomPercent}%</button>
        <button class="ghost nav" onclick={() => zoomCtrl.zoomSteps(3)} title="{t('reader.zoomIn')} (Ctrl++)" aria-label={t('reader.zoomIn')}>
          <Icon name="plus" size={18} />
        </button>
      </div>
    {:else if tabbed() && !searchCtrl.open}
      <!-- The tabs beside it do not move as a book without zoom takes over from one with it. -->
      <div class="no-zoom"></div>
    {/if}
    <SplitButton bar />
    {#if searchCtrl.open}
      {@render searchLine()}
    {:else}
      <button
        class="ghost nav"
        onclick={searchCtrl.openSearch}
        title="{t('reader.searchInBook')} (Ctrl+F)"
        aria-label={t('reader.search')}
      >
        <Icon name="search" />
      </button>
    {/if}
    <button
      class="ghost nav"
      class:on={aloud}
      aria-pressed={aloud}
      onclick={() => setAloud(!aloud)}
      title={t('reader.readAloud')}
      aria-label={t('reader.readAloud')}
    >
      <Icon name="listen" />
    </button>
    {#if !isMobile}
      <button class="ghost nav" class:on={auto.on} aria-pressed={auto.on} onclick={() => setAuto(!auto.on)} title={t('auto.title')} aria-label={t('auto.title')}>
        <Icon name="autoScroll" />
      </button>
    {/if}
    <PluginButton />
    <button
      class="ghost nav"
      class:open={drawer === 'notes'}
      aria-pressed={drawer === 'notes'}
      onclick={() => toggleDrawer('notes')}
      title={t('reader.notes')}
      aria-label={t('reader.notes')}
    >
      <Icon name="notes" />
    </button>
    <button
      class="ghost nav"
      class:open={drawer === 'bookmarks'}
      aria-pressed={drawer === 'bookmarks'}
      onclick={() => toggleDrawer('bookmarks')}
      title={t('reader.bookmarksTitle')}
      aria-label={t('reader.bookmarks')}
    >
      <Icon name="bookmark" filled={bookmarkCtrl.bookmarked} />
    </button>
    {#if settings.characters}
      <button
        class="ghost nav"
        class:open={drawer === 'characters'}
          aria-pressed={drawer === 'characters'}
        onclick={() => toggleDrawer('characters')}
        title={t('reader.characters')}
        aria-label={t('reader.characters')}
      >
        <Icon name="person" />
      </button>
    {/if}
    {/if}
  {/snippet}
</BarButtons>
<div
  class="stage"
  style:--bar-room="{Math.max(0, bar.height - place.top) + bar.strip}px"
  style:--stage-height="{place.height}px"
  style:--head-h={noHead ? '0px' : (head.height ?? '28px')}
  style:--footer-h={noFoot ? (settings.footerLine === 'off' ? '0px' : '3px') : undefined}
  style:--clock-right={head.clock}
  role="presentation"
  bind:this={stage}
  onpointermove={onStageMove}
>
  <!-- Clicks on the page margins reach us here; clicks on the text arrive via the iframe handler. -->
  <!-- The running head: the chapter being read, or what else was chosen for it, above the page. -->
  <PageHeader
    {page}
    {left}
    {chapter}
    title={book.title}
    named={split}
    besideClock={clockShown}
    padLeft={head.left}
    padRight={head.right}
    onpointerdown={() => (headPressedAt = performance.now())}
    onclick={onHeadTap}
  />
  <!-- "corner": as at the bookmark's, the mouse resting here does not bring the title bar over it. -->
  <button class="corner theme-corner" aria-label={t('reader.lightDark')} title={t('reader.lightOrDark')} onclick={toggleTheme}></button>
  <div class="pull" class:ready={pullMark.ready} class:settling={!pullMark.pulling} style:height="{pullMark.pull}px" aria-hidden="true">
    <span class="pull-tag"><Icon name="bookmark" filled={bookmarkCtrl.bookmarked !== pullMark.ready} size={18} /></span>
    <span>{pullMark.ready ? (bookmarkCtrl.bookmarked ? t('reader.releaseRemove') : t('reader.releaseAdd')) : bookmarkCtrl.bookmarked ? t('reader.pullRemove') : t('reader.pullAdd')}</span>
  </div>
  {#if here}
    <BookmarkCorner
      bookmarked={bookmarkCtrl.bookmarked}
      name={bookmarkCtrl.pageBookmarks[0]?.name || bookmarkCtrl.pageBookmarks[0]?.label || t('notes.bookmark')}
      bind:open={bookmarkCtrl.cornerOpen}
      onAdd={() => bookmarkCtrl.bookmarkPage(false)}
      onAddNamed={bookmarkCtrl.addNamedFromCorner}
      onTap={tapMiddle}
      onRename={bookmarkCtrl.renameFromCorner}
      onRemove={() => bookmarkCtrl.bookmarkPage(false)}
    />
  {/if}
  <div
    class="reader"
    bind:this={bookArea}
    class:settling={!pullMark.pulling}
    class:aloud={aloud || auto.on}
    onpointerdown={auto.grab}
    onpointerup={auto.release}
    onpointercancel={auto.release}
    onwheel={auto.release}
    style:flex={held ? 'none' : undefined}
    style:height={held ? `${held.height}px` : undefined}
    style:transform={pullMark.pull ? `translateY(${pullMark.pull}px)` : undefined}
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget || (e.target as Element).tagName === 'FOLIATE-VIEW') onZoneClick(e.clientX, e.clientY)
    }}
  >
    <div
      class="host"
      class:sheet={onSheet}
      class:two={settings.layout === 'double'}
      style:--cols={settings.layout === 'double' ? 2 : 1}
      style:--max-inline={margins.maxInlineSize}
      style:--page-gap={margins.gap}
      bind:this={host}
    ></div>
  </div>
  {#if fnLayout.pageNotes.length && !fnLayout.collapsed && !noteOpen && !fnLayout.notesInPage}
    <PageFootnotesOverlay
      notes={fnLayout.pageNotes}
      {aloud}
      {onSheet}
      {margins}
      onGo={(href) => view?.goTo(href)}
      onCollapse={() => (fnLayout.collapsed = true)}
    />
  {/if}
  {#if error}<BookError {error} />{/if}
  {#if clockShown}<StatusClock />{/if}

  {#if tocOpen}
    <TocPanel
      {toc}
      current={tocHref}
      pages={tocPages}
      onGo={(href) => {
        tocOpen = false
        view?.goTo(href) // recorded in the history, so Back returns here
      }}
      onClose={() => (tocOpen = false)}
    />
  {/if}

  {#if drawer && drawer !== 'plugin'}
    <AnnotationsPanel
      tab={drawer}
      bookId={book.id}
      bookmarks={bookmarkCtrl.sorted}
      highlights={hlCtrl.sorted}
      bookmarked={bookmarkCtrl.bookmarked}
      renameCfi={bookmarkCtrl.renameCfi}
      {pageOf}
      onRename={bookmarkCtrl.rename}
      onRenameShown={() => (bookmarkCtrl.renameCfi = null)}
      onToggleBookmark={bookmarkCtrl.toggle}
      onJump={jumpTo}
      onDeleteBookmark={bookmarkCtrl.remove}
      onDeleteHighlight={hlCtrl.removeAt}
      onEditNote={(cfi) => (hlCtrl.noting = hlCtrl.find(cfi) ?? null)}
      onShareHighlight={(h) => (quoting = h.text)}
      characters={charCtrl.sorted}
      onAddCharacter={(name) => (charCtrl.editing = { character: newCharacter(name), isNew: true, quote: '' })}
      onEditCharacter={(c) => (charCtrl.editing = { character: c, isNew: false, quote: '' })}
    />
  {/if}
  {#if aloud && view}
    <div class="aloud-slot" class:hidden={controlsVisible}>
      {#if view.mediaOverlay && !synthetic}
        <Narration
          bind:this={narrator}
          {view}
          {book}
          {chapter}
          time={left.voiceTime}
          startAt={aloudFrom}
          onClose={() => ((aloud = false), (aloudFrom = null))}
          onSwitch={(from) => ((aloudFrom = from), (synthetic = true))}
          {onPlace} wordsAt={left.wordsAt}
        />
      {:else}
        <ReadAloud
          bind:this={player}
          {view}
          {book}
          {chapter}
          time={left.voiceTime}
          startAt={aloudFrom}
          onClose={() => ((aloud = false), (aloudFrom = null))}
          onSwitch={view.mediaOverlay ? (from) => ((aloudFrom = from), (synthetic = false)) : undefined}
          {onPlace} wordsAt={left.wordsAt}
        />
      {/if}
    </div>
  {/if}
  {#if auto.on}
    <div class="aloud-slot" class:hidden={controlsVisible}>
      <AutoScrollPill playing={auto.playing} share={auto.share} onToggle={auto.toggle} onClose={auto.stop} />
    </div>
  {/if}
  <FootnotePopup
    bind:this={notePopup}
    bind:open={noteOpen}
    raised={controlsVisible}
    onGoTo={(href) => view?.goTo(href)}
    onExternalLink={openOutside}
  />
  {#snippet foldedNotes()}
    {#if fnLayout.pageNotes.length && fnLayout.collapsed && !noteOpen && !fnLayout.notesInPage}
      <button type="button" class="fn-pill" onclick={() => (fnLayout.collapsed = false)}>
        {fnLayout.pageNotes.map((n) => `[${n.marker}]`).join(' ')}
      </button>
    {/if}
  {/snippet}
  <PageFooter {page} {left} {chapter} title={book.title} faded={controlsVisible} bare={noFoot} lead={foldedNotes} />

  <ReaderControls
    {book}
    narrow={place.width <= 640}
    {split}
    {atOnce}
    visible={controlsVisible}
    {settingsOpen}
    {canGoBack}
    {canGoForward}
    {position}
    {ticks}
    {hoverShown}
    {scrub}
    {page}
    {previewPage}
    {fixedLayout}
    pdf={pdfFile}
    invert={pdfNow.pdfInvert}
    bind:el={controlsEl}
    onBackHistory={() => view?.history.back()}
    onForwardHistory={() => view?.history.forward()}
    {onScrub}
    onSeek={seek}
    onToggleSettings={() => {
      settingsOpen = !settingsOpen
      armHide()
    }}
    onCrop={cropPages}
    onAuto={() => setAuto(true)}
    onPointerEnter={() => {
      hovering = true
      clearTimeout(hideTimer)
    }}
    onPointerLeave={() => {
      hovering = false
      armHide()
    }}
  />
</div>

{#if selCtrl.handles}
  <SelectionHandles handles={selCtrl.handles} onGrab={selCtrl.grabHandle} onDrag={selCtrl.dragHandle} onRelease={selCtrl.releaseHandle} />
{/if}

{#if hlCtrl.toolbar}
  {@const tb = hlCtrl.toolbar}
  <HighlightToolbar
    anchor={tb.anchor}
    mode={tb.mode}
    style={tb.style}
    color={tb.color}
    onStyle={hlCtrl.chooseStyle}
    onColor={hlCtrl.chooseColor}
    words={{ bookId: book.id, cfi: tb.cfi }}
    onSign={hlCtrl.closeToolbar}
    note={tb.mode === 'edit' ? (hlCtrl.find(tb.cfi)?.note ?? '') : ''}
    onNote={hlCtrl.writeNote}
    onCopy={hlCtrl.copySelection}
    onRead={readSelection}
    onSearch={searchSelection}
    onTranslate={translateSelection}
    onQuote={shareQuoteSelection}
    onCharacter={settings.characters ? charCtrl.addFromSelection : undefined}
    who={charCtrl.selectedWho}
    onPlugin={pluginAction}
    onDelete={hlCtrl.removeCurrent}
  />
{/if}

{#if charCtrl.picking}
  <CharacterSheet
    characters={charCtrl.characters}
    words={charCtrl.picking.words}
    {pageOf}
    onAdd={charCtrl.startNew}
    onEdit={(c) => (charCtrl.editing = { character: c, isNew: false, quote: '' })}
    onAlias={(c, w) => charCtrl.store(withAlias(c, w))}
    onPassage={charCtrl.addPassage}
    onJump={(cfi) => ((charCtrl.picking = null), jumpTo(cfi))}
    onClose={() => (charCtrl.picking = null)}
  />
{/if}
{#if charCtrl.editing}
  {@const c = charCtrl.editing.character}
  <CharacterDialog
    character={c}
    isNew={charCtrl.editing.isNew}
    quote={charCtrl.editing.quote}
    onSave={charCtrl.store}
    onDelete={charCtrl.editing.isNew ? undefined : () => charCtrl.remove(c.id)}
    onCancel={() => (charCtrl.editing = null)}
  />
{/if}

{#if viewing}
  <ImageViewer picture={viewing} name="{book.title} - picture" onClose={closePicture} />
{/if}

{#if quoting}
  <QuoteCardDialog
    quote={{ text: quoting, title: book.title, author: book.author, coverUrl: coverUrl(book) }}
    onClose={() => (quoting = null)}
  />
{/if}

{#if settingsOpen && isMobile}
  <Sheet label={t('set.title')} tall escape={false} layer={46} onClose={closeSettings}>
    <SettingsPanel placement="sheet" {fixedLayout} pdf={isPaged(book.format) ? book.id : null} onCrop={cropPages} onAuto={() => setAuto(true)} />
  </Sheet>
{/if}

{#if looking}
  <LookupSheet words={looking.words} language={looking.language} onClose={() => (looking = null)} />
{/if}

{#if cropping && pdfFile}
  <CropDialog id={book.id} pdf={pdfFile} at={(page?.current ?? 0) + 1} onClose={() => (cropping = false)} />
{/if}
{#if hlCtrl.noting}
  <NoteDialog quote={hlCtrl.noting.text} initial={hlCtrl.noting.note ?? ''} onSave={hlCtrl.saveNote} onCancel={() => (hlCtrl.noting = null)} />
{/if}

<style>
  /* overflow: hidden keeps the off-screen controls from making the page scrollable. */
  :global(.ghost.nav) { width: 36px; padding: 0; justify-content: center; }
  :global(.ghost.nav.on) { color: var(--accent); }
  /* The button of the open list (notes, bookmarks, characters): one lit circle. */
  :global(.ghost.nav.open) {
    color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, transparent); border-radius: 999px;
    transition: background 200ms ease, color 200ms ease;
  }
  :global(.ghost.nav.open:hover) { color: var(--accent); background: color-mix(in srgb, var(--accent) 26%, transparent); }
  /* The zoom buttons: minus, the size (a click fits the page again), plus. */
  .zoom { display: flex; align-items: center; margin-right: 0.35rem; }
  .zoom .pct {
    display: grid; place-items: center; text-align: center;
    min-width: 3.4rem; height: 30px; padding: 0 0.3rem; border-radius: 8px; font-size: 0.8rem;
    font-variant-numeric: tabular-nums; color: var(--muted);
  }
  .zoom .pct:hover { color: var(--fg); }
  .no-zoom { display: none; }
  @media (min-width: 1200px) { .no-zoom { display: block; width: calc(3.4rem + 72px + 0.35rem); } }
  /* A narrow window (down to the smallest, 480 px): the same, closer together. */
  @media (max-width: 720px) {
    .zoom { margin-right: 0.15rem; }
    .zoom :global(.ghost.nav) { width: 28px; padding: 0; }
    .zoom .pct { min-width: 2.6rem; padding: 0; font-size: 0.75rem; }
  }
  /* With something in them, the line above the page and the one under it each take --footer-h, so the margin above the text and
     below it come out equal. */
  .stage { --footer-h: calc(28px + var(--foot-room, 0px)); flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; overflow: hidden; }
  .reader { flex: 1; min-height: 0; position: relative; }
  .theme-corner, .theme-corner:hover {
    position: absolute; top: 0; left: 0; z-index: 7; width: 96px; height: 52px; padding: 0; border: none;
    background: transparent; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  }
  /* `contain`: as a page begins to curl, the browser shows a picture of this. A chapter is as wide as all its pages, and
     on Android that picture was all of it, drawn over the window as white stripes for two frames. */
  .host { position: absolute; inset: 0; contain: paint; }
  /* The Book theme: the page is a sheet of grained paper lying on a gray desk, with the edges of the leaves showing, and
     in two-page layout a shadow down the spine. The book's own frames are see-through then (reader/bookStyles.ts), so the
     sheet is drawn here, sized like the paginator sizes its text column. */
  .host.sheet {
    container-type: size;
    background-color: #b4afa5;
    background-image: radial-gradient(ellipse at 50% 45%, transparent 50%, rgb(40 30 20 / 0.28) 100%), var(--paper-grain);
  }
  .host.sheet::before {
    content: ''; position: absolute; z-index: 0; top: 22px; bottom: 22px; left: 50%; translate: -50% 0;
    /* The desk shows less as the margins shrink, so the text never runs past the edge of the paper. */
    --inset: min(24px, calc(var(--page-gap) * 0.4));
    width: min(calc(100% - 2 * var(--inset)), calc(var(--cols) * var(--max-inline) + var(--page-gap)));
    border-radius: 3px;
    background-color: var(--bg);
    background-image:
      linear-gradient(90deg, rgb(120 80 30 / 0.1), transparent 6%, transparent 94%, rgb(120 80 30 / 0.1)),
      var(--paper-grain);
    box-shadow:
      1px 1px 0 #e4dac2, 2px 2px 0 #d3c8aa, 3px 3px 0 #e1d7bd, 4px 4px 0 #cfc3a4, 5px 5px 0 #ddd2b6,
      0 14px 30px rgb(30 20 10 / 0.38), 0 2px 5px rgb(30 20 10 / 0.3);
  }
  @container (orientation: portrait) { .host.sheet::before { --cols: 1; } }
  /* A phone has no room to spare for a desk. */
  :global(html.mobile) .host.sheet::before { --inset: min(6px, calc(var(--page-gap) * 0.4)); top: 6px; bottom: 6px; width: min(calc(100% - 2 * var(--inset)), calc(var(--cols) * var(--max-inline) + var(--page-gap))); }
  :global(html.mobile) .host.sheet.two::after { top: 6px; bottom: 6px; }
  .host.sheet.two::after {
    content: ''; display: none; position: absolute; z-index: 2; top: 22px; bottom: 22px; left: 50%; translate: -50% 0;
    width: 70px; pointer-events: none; mix-blend-mode: multiply;
    background: linear-gradient(90deg, transparent, rgb(90 60 25 / 0.16) 46%, rgb(60 38 15 / 0.34) 50%, rgb(90 60 25 / 0.16) 54%, transparent);
  }
  @container (orientation: landscape) { .host.sheet.two::after { display: block; } }
  .host.sheet > :global(foliate-view) { position: relative; z-index: 1; }
  /* The read aloud player gets a strip of its own under the page, so it never covers the line being read. */
  .reader.aloud { margin-bottom: 52px; }
  .reader.settling { transition: transform 0.2s ease-out; }
  .fn-pill {
    flex-shrink: 0; min-height: 0; padding: 0.05rem 0.45rem; border: none; border-radius: 999px;
    background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent);
    font: inherit; font-size: 0.75rem; font-weight: 600; font-variant-numeric: tabular-nums; cursor: pointer;
  }
  .fn-pill:hover { background: color-mix(in srgb, var(--accent) 22%, transparent); }
  /* What a pull down on the page will do, in the space it opens above the page. */
  .pull {
    position: absolute; top: var(--head-h); left: 0; right: 0; z-index: 2; overflow: hidden;
    display: flex; align-items: center; justify-content: center; gap: 0.4rem;
    color: var(--muted); font-size: 0.8rem; pointer-events: none;
  }
  .pull.settling { transition: height 0.2s ease-out; }
  .pull.ready { color: var(--accent); }
  .pull-tag { display: flex; transition: transform 0.15s; }
  .pull.ready .pull-tag { transform: scale(1.2); }
  /* The read aloud player floats above the page numbers, and hides while the bottom bar is up. */
  .aloud-slot { position: absolute; left: 0; right: 0; bottom: calc(var(--footer-h) - 4px); z-index: 30; pointer-events: none; transition: opacity 160ms ease; }
  .aloud-slot.hidden { opacity: 0; }
  .aloud-slot.hidden :global(.aloud > *) { pointer-events: none; }
  /* Its parts, not the room beside them: with its settings open it is wider than the player. */
  .aloud-slot :global(.aloud > *) { pointer-events: auto; }
  /* A narrow window: the arrow alone. */
  @media (max-width: 800px) {
    :global(html:not(.mobile)) .to-library span { display: none; }
  }
</style>
