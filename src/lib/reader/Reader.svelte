<script lang="ts">
  import { t } from '../i18n'
  import { isLetter } from '../platform/keys'
  import { onMount, tick, untrack } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { isMobile } from '../platform/platform'
  import '../../../vendor/foliate-js/view.js'
  import { FootnoteHandler } from '../../../vendor/foliate-js/footnotes.js'
  import { Overlayer } from '../../../vendor/foliate-js/overlayer.js'
  import * as CFI from '../../../vendor/foliate-js/epubcfi.js'
  import type { FoliateView, FoliateRelocate, PageInfo, TocItem } from '../formats/foliate'
  import { ScreenPages, pageInfoFrom, formatPage, formatPercent } from './pageinfo'
  import { bookCSS, onThemeChange } from './bookStyles'
  import { findFootnotesIn, findVisibleFootnotes, type FootnoteDocCache, type PageFootnote } from './pageFootnotes'
  import { NOTES_ATTR, clearAll, clearFrom, columnArea, columnMade, hasInjected, layoutKey, pageGeometry, setColumn, type NotesText, type PageGeometry } from './footnoteSpace'
  import { coverUrl, readBookFile, saveProgress, type Book } from '../library/library'
  import { openLink } from '../platform/links'
  import LookupSheet from '../lookup/LookupSheet.svelte'
  import ImageViewer from '../ui/ImageViewer.svelte'
  import QuoteCardDialog from '../ui/QuoteCardDialog.svelte'
  import { pictureAt } from './pictures'
  import type { Picture } from '../ui/picture'
  import { baseLanguage, searchEngines, searchWith, translate } from '../lookup/lookup'
  import { remindAbout } from '../settings/reminder'
  import { keepScreenOn, userActive } from '../platform/keepAwake'
  import { screenBrightness } from '../platform/brightness'
  import { bookShown } from './openBook'
  import TitleBar from '../ui/TitleBar.svelte'
  import Icon from '../ui/Icon.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import SettingsPanel from '../settings/SettingsPanel.svelte'
  import HighlightToolbar from './HighlightToolbar.svelte'
  import StatusClock from './StatusClock.svelte'
  import { attachZoom, type ZoomPoint } from './zoomGestures'
  import TocPanel from './TocPanel.svelte'
  import AnnotationsPanel, { type PanelTab } from './AnnotationsPanel.svelte'
  import SearchBar, { type SearchGroup } from './SearchBar.svelte'
  import ReadAloud from './ReadAloud.svelte'
  import Narration from './Narration.svelte'
  import NoteDialog from './NoteDialog.svelte'
  import { deleteBookmark, listBookmarks, renameBookmark, saveBookmark, type Bookmark } from './bookmarks'
  import BookmarkCorner from './BookmarkCorner.svelte'
  import CharacterSheet from '../characters/CharacterSheet.svelte'
  import CharacterDialog from '../characters/CharacterDialog.svelte'
  import { byAppearance, deleteCharacter, findCharacters, isPassage, listCharacters, newCharacter, saveCharacter, withAlias, withQuote, type Character } from '../characters/characters'
  import {
    colorValue,
    deleteHighlight,
    HIGHLIGHT_COLORS,
    listHighlights,
    saveHighlight,
    setHighlightProgress,
    type Highlight,
    type HighlightColor,
    type HighlightStyle,
  } from './highlights'
  import { exitFullscreen, fullscreen, toggleFullscreen } from '../platform/fullscreen.svelte'
  import { settings, updateSettings, toggleTheme, marginValues, FONTS, DEFAULT_FONT_SIZE, PAGE_TURNS, KEEP_AWAKE, type ReaderSettings } from '../settings/settings.svelte'

  let { book, startAt = null, onBack }: { book: Book; startAt?: string | null; onBack: () => void } = $props()

  let host: HTMLDivElement
  let view: FoliateView | null = null
  /** The open book has fixed pages (a PDF, a comic): the Book theme's sheet of paper is for reflowable text only. */
  let fixedBook = $state(false)
  /** The Book theme sets the pages like a printed book: a sheet of paper on a gray desk (see .host.sheet). */
  const sheetOn = () => settings.theme === 'book' && settings.layout !== 'scroll' && !fixedBook
  let screens: ScreenPages | null = null
  let chapter = $state('')
  let page = $state<PageInfo | null>(null)
  let error = $state('')
  let settingsOpen = $state(false)
  /** Comics and other fixed-layout books can't change font or layout. */
  let fixedLayout = $state(false)
  // Highlights. Selecting text opens a toolbar to highlight or underline it in one
  // of five colours; clicking an existing highlight opens the same toolbar to
  // change or remove it. They are stored per book and redrawn when it opens.
  let highlights = $state<Highlight[]>([])
  type Anchor = { left: number; right: number; top: number; bottom: number }
  let toolbar = $state<{
    mode: 'new' | 'edit'
    anchor: Anchor
    style: HighlightStyle
    color: HighlightColor | null
    doc: Document
    cfi: string
    /** Only for a new selection. */
    index?: number
    text?: string
  } | null>(null)
  /** When a click last landed on an existing highlight (so the page-click handler can stand aside). */
  let highlightHitAt = 0

  function closeToolbar() {
    toolbar = null
  }

  /** Where the pointer last was, in window coordinates. */
  let pointer = { x: 0, y: 0 }

  /** How far a touch selection's handle reaches below its line. */
  const HANDLE_DROP = 24

  /**
   * Where to put the toolbar: above the line the pointer was on, centred on the
   * pointer. A range's own coordinates are relative to the book's iframe, so the
   * frame's offset is added. Without a pointer (keyboard selection) it goes at
   * the end of the selection. On a phone it keeps clear of all of the selection
   * that is on the page, so it hides none of it.
   */
  function anchorOf(doc: Document, range: Range, at?: { x: number; y: number }): Anchor | null {
    const rects = Array.from(range.getClientRects())
    if (!rects.length) return null
    const f = doc.defaultView?.frameElement?.getBoundingClientRect()
    const dx = f?.left ?? 0
    const dy = f?.top ?? 0
    if (isMobile) {
      // The selection may run on to other pages, which lie off this one sideways.
      const page = view?.renderer.getBoundingClientRect()
      const shown = rects.filter((r) => r.width > 0 && (!page || (r.left + dx >= page.left - 1 && r.right + dx <= page.right + 1)))
      if (shown.length) {
        const x = at?.x ?? (Math.min(...shown.map((r) => r.left)) + Math.max(...shown.map((r) => r.right))) / 2 + dx
        const top = Math.min(...shown.map((r) => r.top)) + dy
        // Below, it also has to clear the handle that hangs under the end of the selection.
        const bottom = Math.max(...shown.map((r) => r.bottom)) + dy + HANDLE_DROP
        return { left: x, right: x, top, bottom }
      }
    }
    const last = rects[rects.length - 1]!
    if (!at) return { left: last.right + dx, right: last.right + dx, top: last.top + dy, bottom: last.bottom + dy }
    const y = at.y - dy
    const line = rects.reduce((best, r) =>
      Math.abs((r.top + r.bottom) / 2 - y) < Math.abs((best.top + best.bottom) / 2 - y) ? r : best,
    )
    return { left: at.x, right: at.x, top: line.top + dy, bottom: line.bottom + dy }
  }

  const hasTextLayer = (doc: Document) => !!doc.querySelector('.textLayer')

  /** A highlight with a written note: a dot at the end of its last line. */
  const withDot =
    (shape: (rects: DOMRect[], options: never) => Element) => (rects: DOMRect[], options: { color: string }) => {
      const svg = (name: string) => document.createElementNS('http://www.w3.org/2000/svg', name)
      const group = svg('g')
      group.append(shape(rects, options as never))
      const last = Array.from(rects).at(-1)
      if (last) {
        const dot = svg('circle')
        for (const [name, value] of Object.entries({ cx: last.right, cy: last.top, r: 4, fill: options.color }))
          dot.setAttribute(name, String(value))
        group.append(dot)
      }
      return group
    }

  /** Called after a mouse or keyboard selection finishes. */
  function offerHighlight(doc: Document, index: number, at?: { x: number; y: number }) {
    const v = view
    const sel = doc.getSelection()
    // Of the fixed pages only PDF's have a text layer to anchor a highlight to.
    if (!v || (v.isFixedLayout && !hasTextLayer(doc)) || !sel || sel.isCollapsed || sel.rangeCount === 0) return
    const text = sel.toString().trim()
    const range = sel.getRangeAt(0)
    const anchor = anchorOf(doc, range, at)
    if (!text || !anchor) return
    note && closeNote()
    toolbar = {
      mode: 'new',
      anchor,
      style: settings.highlightStyle,
      color: null,
      doc,
      cfi: v.getCFI(index, range),
      index,
      text,
    }
  }

  async function draw(h: Highlight) {
    await view?.addAnnotation({ value: h.cfi, color: h.color, style: h.style, noted: !!h.note } as never)
  }

  /** The highlight a note is being written on; one not yet saved when the note started from a selection. */
  let noting = $state.raw<Highlight | null>(null)

  function writeNote() {
    const t = toolbar
    if (!t) return
    noting = highlights.find((h) => h.cfi === t.cfi) ?? {
      cfi: t.cfi,
      section: t.index ?? 0,
      color: t.color ?? HIGHLIGHT_COLORS[0].id,
      style: t.style,
      text: t.text ?? '',
      progress: lastDetail?.fraction ?? null,
      createdAt: Date.now(),
    }
    t.doc.getSelection()?.removeAllRanges()
    closeToolbar()
  }

  async function saveNote(text: string) {
    const h = noting
    noting = null
    const note = text.trim()
    // Nothing written on a passage that was not highlighted: leave it alone.
    if (!h || (!note && !highlights.some((x) => x.cfi === h.cfi))) return
    const next = { ...h, note }
    highlights = [...highlights.filter((x) => x.cfi !== h.cfi), next]
    await saveHighlight(book.id, next)
    await draw(next)
  }

  async function chooseColor(color: HighlightColor) {
    const t = toolbar
    const v = view
    if (!t || !v) return
    if (t.mode === 'new') {
      const h: Highlight = {
        cfi: t.cfi,
        section: t.index ?? 0,
        color,
        style: t.style,
        text: t.text ?? '',
        progress: lastDetail?.fraction ?? null,
        createdAt: Date.now(),
        note: highlights.find((x) => x.cfi === t.cfi)?.note, // the same words highlighted again keep their note
      }
      highlights = [...highlights.filter((x) => x.cfi !== h.cfi), h]
      t.doc.getSelection()?.removeAllRanges()
      closeToolbar()
      await saveHighlight(book.id, h)
      await draw(h)
    } else {
      const h = highlights.find((x) => x.cfi === t.cfi)
      if (!h) return
      await restyle(h, { color })
      closeToolbar()
    }
  }

  async function chooseStyle(style: HighlightStyle) {
    const t = toolbar
    if (!t) return
    updateSettings({ highlightStyle: style })
    t.style = style
    if (t.mode === 'edit') {
      const h = highlights.find((x) => x.cfi === t.cfi)
      if (h) await restyle(h, { style }) // stays open so the colour can be changed too
    }
  }

  async function restyle(h: Highlight, patch: Partial<Pick<Highlight, 'color' | 'style'>>) {
    const next = { ...h, ...patch }
    highlights = highlights.map((x) => (x.cfi === h.cfi ? next : x))
    await saveHighlight(book.id, next)
    await draw(next)
  }

  // New shades chosen in the settings: paint the highlights on screen again.
  $effect(() => {
    void settings.highlightColors.join()
    untrack(() => highlights.forEach((h) => void draw(h)))
  })

  async function removeHighlightAt(cfi: string) {
    highlights = highlights.filter((x) => x.cfi !== cfi)
    await view?.deleteAnnotation({ value: cfi })
    await deleteHighlight(book.id, cfi)
  }

  async function removeHighlight() {
    const t = toolbar
    if (!t) return
    closeToolbar()
    await removeHighlightAt(t.cfi)
  }

  // Bookmarks and notes. The title bar's two buttons open one side panel on
  // either tab. A bookmark is the address of the first character on a page, and
  // a page counts as bookmarked when a bookmark falls within the text on screen.
  let bookmarks = $state<Bookmark[]>([])
  let drawer = $state<PanelTab | null>(null)
  /** What the book is laid out in. */
  let bookArea: HTMLDivElement
  // The table of contents is its own panel, on the left.
  let tocOpen = $state(false)
  let tocHref = $state('')
  let toc = $state<TocItem[] | null>(null)
  let here = $state<{ cfi: string } | null>(null)

  const byBook = <T extends { cfi: string }>(xs: T[]) =>
    [...xs].sort((a, b) => {
      try {
        return CFI.compare(a.cfi, b.cfi)
      } catch {
        return 0
      }
    })
  const sortedBookmarks = $derived(byBook(bookmarks))
  const sortedHighlights = $derived(byBook(highlights))

  const pageBookmarks = $derived.by(() => {
    if (!here) return []
    const start: string = CFI.collapse(here.cfi)
    const end: string = CFI.collapse(here.cfi, true)
    return bookmarks.filter((b) => {
      try {
        // A page with no extent (comics) matches only its own address.
        return start === end ? b.cfi === start : CFI.compare(b.cfi, start) >= 0 && CFI.compare(b.cfi, end) < 0
      } catch {
        return false
      }
    })
  })
  const bookmarked = $derived(pageBookmarks.length > 0)

  /** The menu behind the ribbon. It closes when the page it is about changes. */
  let cornerOpen = $state(false)
  const hereCfi = $derived(here?.cfi)
  $effect(() => {
    void [hereCfi, bookmarked] // run again when either changes
    cornerOpen = false
  })

  async function addNamedFromCorner() {
    bookmarkPage(false)
    await tick() // for the page to count as bookmarked
    renameFromCorner()
  }

  function renameFromCorner() {
    cornerOpen = false
    renameCfi = pageBookmarks[0].cfi
    drawer = 'bookmarks'
  }

  const toggleBookmark = () => bookmarkPage(true)

  /** Bookmark this page, or remove its bookmarks. With `openList` a new one opens the list, its name ready to type over. */
  async function bookmarkPage(openList: boolean) {
    const d = lastDetail
    if (!d) return
    if (pageBookmarks.length) {
      const gone = pageBookmarks.map((b) => b.cfi)
      bookmarks = bookmarks.filter((b) => !gone.includes(b.cfi))
      await Promise.all(gone.map((cfi) => deleteBookmark(book.id, cfi)))
      return
    }
    const b: Bookmark = {
      cfi: CFI.collapse(d.cfi),
      name: d.tocItem?.label?.trim() || (page ? t('reader.page', { n: page.current + 1 }) : ''),
      section: d.section?.current ?? 0,
      label: d.tocItem?.label ?? '',
      excerpt: (d.range?.toString() ?? '').replace(/\s+/g, ' ').trim().slice(0, 140),
      progress: d.fraction,
      createdAt: Date.now(),
    }
    bookmarks = [...bookmarks, b]
    if (openList) {
      drawer = 'bookmarks'
      renameCfi = b.cfi
    }
    await saveBookmark(book.id, b)
  }

  // Pull the page down with one finger to bookmark it, or to remove its bookmark (phones; as in Readest). The page
  // follows the finger at half speed; let go past PULL_AT to do it.
  const PULL_AT = 64
  const PULL_MAX = 110
  let pull = $state(0)
  /** The finger is on the page: no easing while the page follows it. */
  let pulling = $state(false)
  const pullReady = $derived(pull >= PULL_AT)

  /** Whether a downward swipe may bookmark: paginated, nothing selected or zoomed, no panel open, pages side by side. */
  function canPull(doc: Document): boolean {
    const r = view?.renderer
    if (!r || r.scrolled || handles || drawer || tocOpen || pageZoom != null) return false
    if (doc.getSelection()?.isCollapsed === false || (globalThis.visualViewport?.scale ?? 1) > 1) return false
    // In vertical writing, pages turn with a vertical swipe.
    return !doc.body || !getComputedStyle(doc.body).writingMode.startsWith('vertical')
  }

  /**
   * Watch a book page for a pull. It listens before the paginator, and keeps the moves of a pull from it. A fixed page
   * (PDF) has no paginator and nothing to scroll while it fits, so there it only listens, which keeps scrolling smooth.
   */
  function attachPull(doc: Document, fixed: boolean) {
    let from: { x: number; y: number } | null = null
    let engaged = false
    const reset = () => {
      from = null
      engaged = false
      pulling = false
    }
    doc.addEventListener(
      'touchstart',
      (e) => {
        reset()
        const t = e.touches[0]
        if (e.touches.length === 1 && t) from = { x: t.screenX, y: t.screenY }
      },
      { capture: true, passive: true },
    )
    doc.addEventListener(
      'touchmove',
      (e) => {
        if (!from) return
        const t = e.touches[0]
        if (e.touches.length !== 1 || !t) {
          pull = 0
          return reset()
        }
        const dx = t.screenX - from.x
        const dy = t.screenY - from.y
        if (!engaged) {
          if (Math.hypot(dx, dy) < 12) return
          // Only a clear downward swipe; anything else (a page turn, a pinch) is left to the book.
          if (dy < Math.abs(dx) * 1.5 || !canPull(doc)) return void (from = null)
          engaged = true
          pulling = true
        }
        if (!fixed) {
          e.preventDefault()
          e.stopPropagation()
        }
        pull = Math.min(PULL_MAX, Math.max(0, dy) / 2)
      },
      { capture: true, passive: fixed },
    )
    const release = () => {
      const done = engaged && pullReady
      reset()
      pull = 0
      if (done) bookmarkPage(false)
    }
    doc.addEventListener('touchend', release, { capture: true })
    doc.addEventListener('touchcancel', () => {
      reset()
      pull = 0
    }, { capture: true })
  }

  /** A bookmark just made, which the panel opens for naming. */
  let renameCfi = $state<string | null>(null)

  async function rename(cfi: string, name: string) {
    bookmarks = bookmarks.map((b) => (b.cfi === cfi ? { ...b, name } : b))
    await renameBookmark(book.id, cfi, name)
  }

  /** "p. 12" for a 0..1 position, from the current page count. */
  function pageOf(progress: number | null): string {
    if (progress == null || !page || page.total <= 0) return ''
    const n = Math.min(page.total, Math.max(1, Math.round(progress * page.total)))
    return t('reader.pageShort', { n: `${page.estimated ? '~' : ''}${n}` })
  }

  // Search the whole book. The line stays up, and the matches marked in the text, until it is closed.
  let searchOpen = $state(false)
  /** The read aloud player is up (ReadAloud.svelte). */
  let aloud = $state(false)
  /** A narrated book (EPUB 3 media overlays): read it with the synthetic voice instead of its recording. */
  let synthetic = $state(false)
  /** Where the player starts when it opens from selected text; else at the page. */
  let aloudFrom = $state.raw<Range | null>(null)
  let player = $state<{ readFrom(range: Range): void } | null>(null)
  /** The same, for the recorded narration of a narrated book (Narration.svelte). */
  let narrator = $state<{ readFrom(range: Range): void } | null>(null)
  const openView = () => view
  let listOpen = $state(false)
  let searchQuery = $state('')
  let searching = $state(false)
  let searchCase = $state(false) // only matches with the same capital letters
  let searchWords = $state(false) // only whole words
  let results = $state<SearchGroup[]>([])
  /** The match gone to, counted through all the results; -1 before the first. */
  let searchAt = $state(-1)
  let searchToken = 0
  const matches = $derived(results.flatMap((g) => g.items))

  // Every match is tinted faintly in the text; the one gone to is tinted again, to tell it from the others on the page.
  const MATCH_COLOR = '#ffb020'
  const faintMark = (rects: DOMRect[], options: { color: string }) => {
    const mark = (Overlayer.highlight as (r: DOMRect[], o: { color: string }) => SVGElement)(rects, options)
    mark.style.opacity = '0.16'
    return mark
  }
  let marked: string | null = null
  const drawMark = (cfi: string) => view?.addAnnotation({ value: cfi, current: true } as never)
  function markMatch(cfi: string | null) {
    const old = marked
    marked = cfi
    if (old && old !== cfi) {
      const own = highlights.find((h) => h.cfi === old) // a highlight made on the same words stays
      view?.deleteAnnotation({ value: old }).then(() => own && draw(own))
    }
    if (cfi) drawMark(cfi)
  }

  async function runSearch(q: string) {
    const v = view
    const token = ++searchToken
    results = []
    searchAt = -1
    markMatch(null)
    v?.clearSearch()
    if (!v || q.length < 2) {
      searching = false
      return
    }
    searching = true
    try {
      const opts = { query: q, matchCase: searchCase, matchWholeWords: searchWords, draw: faintMark, drawOptions: { color: MATCH_COLOR } }
      for await (const r of v.search(opts as { query: string })) {
        if (token !== searchToken) return // a newer search took over
        const item = r as { label?: string; subitems?: SearchGroup['items'] }
        if (!item.subitems) continue
        let label = item.label ?? ''
        // A PDF's matches go by page: it may have no chapters at all.
        if (v.isFixedLayout) {
          const to = v.resolveNavigation(item.subitems[0]!.cfi) as { index: number }
          label = `${t('reader.page', { n: to.index + 1 })}${label ? ` · ${label}` : ''}`
        }
        results = [...results, { label, items: item.subitems }]
      }
    } catch (err) {
      console.warn('Search failed', err)
    }
    if (token === searchToken) searching = false
  }

  function submitSearch(q: string) {
    listOpen = true
    // The same words again only bring the list back.
    if (q === searchQuery && matches.length) return
    searchQuery = q
    runSearch(q)
  }

  /** Turning an option on or off searches again for the same words. */
  function setSearchOptions(o: { matchCase: boolean; wholeWords: boolean }) {
    searchCase = o.matchCase
    searchWords = o.wholeWords
    if (searchQuery) runSearch(searchQuery)
  }

  async function goToMatch(i: number) {
    const v = view
    const match = matches[i]
    if (!v || !match) return
    const first = searchAt < 0
    searchAt = i
    if (isMobile) listOpen = false // the list covers the page
    // Only the first jump goes into the history, so Back returns to where you were reading, not match by match.
    if (first) await v.goTo(match.cfi)
    else await v.renderer.goTo(v.resolveNavigation(match.cfi) as { index: number })
    markMatch(match.cfi)
    await showOnPage(match.cfi)
  }

  /** A zoomed-in PDF page does not move by itself: bring the match into view. */
  async function showOnPage(cfi: string) {
    const v = view
    if (!v?.isFixedLayout) return
    const { index, anchor } = v.resolveNavigation(cfi) as unknown as { index: number; anchor: (doc: Document) => Range }
    // The page's text arrives a moment after its picture.
    for (let i = 0; i < 20; i++) {
      const doc = v.renderer.getContents?.().find((c) => c.index === index)?.doc
      const frame = doc?.defaultView?.frameElement?.getBoundingClientRect()
      if (doc && frame && doc.querySelector('.textLayer span')) {
        const r = anchor(doc).getBoundingClientRect()
        const box = v.renderer.getBoundingClientRect()
        const x = frame.left + r.left + r.width / 2
        const y = frame.top + r.top + r.height / 2
        if (x < box.left || x > box.right || y < box.top || y > box.bottom)
          v.renderer.scrollBy({ left: x - box.left - box.width / 2, top: y - box.top - box.height / 2 })
        return
      }
      await new Promise((done) => setTimeout(done, 100))
    }
  }

  function stepMatch(by: 1 | -1) {
    const n = matches.length
    if (n) goToMatch(searchAt < 0 ? (by > 0 ? 0 : n - 1) : (searchAt + by + n) % n)
  }

  function openSearch() {
    drawer = null
    tocOpen = false
    closeSettings()
    hideControls()
    searchOpen = true
    tick().then(() => document.querySelector<HTMLInputElement>('[role="search"] input')?.focus())
  }

  function closeSearch() {
    searchToken++
    searchOpen = false
    listOpen = false
    searching = false
    searchQuery = ''
    searchAt = -1
    results = []
    markMatch(null)
    view?.clearSearch()
  }

  async function removeBookmark(cfi: string) {
    bookmarks = bookmarks.filter((b) => b.cfi !== cfi)
    await deleteBookmark(book.id, cfi)
  }

  function toggleDrawer(tab: PanelTab) {
    drawer = drawer === tab ? null : tab
  }

  async function jumpTo(cfi: string) {
    drawer = null
    await view?.goTo(cfi) // recorded in the history, so Back returns here
  }

  /** Read aloud from the selected text: the player opens there, or moves there if it is open. */
  function readSelection() {
    const sel = toolbar?.doc.getSelection()
    const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null
    sel?.removeAllRanges()
    closeToolbar()
    if (!range) return
    range.collapse(true)
    if (aloud && (synthetic ? player : narrator ?? player)) (synthetic ? player : narrator ?? player)!.readFrom(range)
    else {
      aloudFrom = range
      aloud = true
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

  /** The words the menu is over, put away with it. */
  function takeWords(): string {
    const t = toolbar
    const words = (t?.text ?? highlights.find((h) => h.cfi === t?.cfi)?.text ?? '').replace(/\s+/g, ' ').trim()
    t?.doc.getSelection()?.removeAllRanges()
    closeToolbar()
    return words
  }
  const language = () => baseLanguage((view?.book as { metadata?: { language?: unknown } } | undefined)?.metadata?.language)

  function searchSelection() {
    const words = takeWords().slice(0, 200)
    if (!words) return
    if (settings.searchPreview) looking = { words, language: language() }
    else searchWith(searchEngines()[0]!, words, language())
  }
  function translateSelection() {
    const words = takeWords()
    if (words) translate(words, language())
  }
  function shareQuoteSelection() {
    const t = toolbar
    // Keep paragraph breaks intact (unlike takeWords, which flattens them for search/translate).
    const text = (t?.text ?? highlights.find((h) => h.cfi === t?.cfi)?.text ?? '').trim()
    t?.doc.getSelection()?.removeAllRanges()
    closeToolbar()
    if (text) quoting = text
  }

  // The book's characters (characters.ts). The person button over a selection shows who the words could be
  // (`picking`), or straight away adds them if there is nobody yet; `editingChar` is the dialog to add or change one.
  let characters = $state<Character[]>([])
  type Place = { cfi: string; progress: number | null; section: number }
  let picking = $state<{ words: string; at: Place } | null>(null)
  /** `passage`: one added to them, highlighted in the book once they are saved. */
  let editingChar = $state<{ character: Character; isNew: boolean; quote: string; passage?: { words: string; at: Place } } | null>(null)
  const sortedCharacters = $derived([...characters].sort(byAppearance))
  /** Who a selected name is: shown in the menu over it. Only for a few words, and only a close match. */
  const selectedWho = $derived.by(() => {
    const t = toolbar
    if (!t || !settings.characters || !characters.length) return null
    const text = t.text ?? highlights.find((h) => h.cfi === t.cfi)?.text ?? ''
    return text.length <= 60 ? (findCharacters(text, characters, 0.7)[0] ?? null) : null
  })

  function addCharacter() {
    const t = toolbar
    if (!t) return
    const lit = highlights.find((h) => h.cfi === t.cfi)
    const at = { cfi: t.cfi, progress: lit?.progress ?? lastDetail?.fraction ?? null, section: lit?.section ?? t.index ?? 0 }
    const words = takeWords().slice(0, 2000)
    if (!words) return
    if (characters.length) picking = { words, at }
    else startCharacter('', { words, at })
  }

  /** A new character from the sheet: named by what is in its box, or the words selected. */
  function startCharacter(name: string, p = picking) {
    if (!p) return
    // A passage is a quote of theirs, not their name.
    const long = isPassage(p.words)
    const c = newCharacter(name || (long ? '' : p.words), p.at)
    if (!long) return void (editingChar = { character: c, isNew: true, quote: p.words })
    editingChar = { character: withQuote(c, quoteOf(p)), isNew: true, quote: '', passage: p }
  }

  const quoteOf = (p: { words: string; at: Place }) => ({ cfi: p.at.cfi, text: p.words, progress: p.at.progress })

  /** The selected passage added to someone as a quote, and highlighted in the book so it is easy to find again. */
  async function addPassage(c: Character) {
    const p = picking
    if (!p) return
    picking = null
    await storeCharacter(withQuote(c, quoteOf(p)))
    await markPassage(p)
  }

  async function markPassage(p: { words: string; at: Place }) {
    if (highlights.some((h) => h.cfi === p.at.cfi)) return
    const h: Highlight = {
      cfi: p.at.cfi,
      section: p.at.section,
      color: HIGHLIGHT_COLORS[0].id,
      style: settings.highlightStyle,
      text: p.words,
      progress: p.at.progress,
      createdAt: Date.now(),
    }
    highlights = [...highlights, h]
    await saveHighlight(book.id, h).catch((e) => console.error('Could not highlight the passage', e))
    await draw(h)
  }

  async function storeCharacter(c: Character) {
    const next = { ...c, updatedAt: Date.now() }
    const passage = editingChar?.passage
    if (editingChar?.isNew) picking = null // added: back to the book
    editingChar = null
    characters = [...characters.filter((x) => x.id !== c.id), next]
    await saveCharacter(book.id, next).catch((e) => console.error('Could not save the character', e))
    if (passage) await markPassage(passage)
  }

  async function removeCharacter(id: string) {
    editingChar = null
    characters = characters.filter((x) => x.id !== id)
    await deleteCharacter(book.id, id).catch((e) => console.error('Could not delete the character', e))
  }

  function copySelection() {
    const text = toolbar?.text
    if (text) navigator.clipboard?.writeText(text).catch(console.error)
    toolbar?.doc.getSelection()?.removeAllRanges()
    closeToolbar()
  }

  // Jumping (footnote "Go to note", links) records where you were so you can come back.
  let canGoBack = $state(false)
  let canGoForward = $state(false)

  // Footnotes: clicking a note marker (^1, [16], a superscript link, an epub noteref)
  // opens the note in a panel at the bottom instead of jumping to the notes page.
  // Notes referenced on the current page are also shown automatically in the page footer.
  let note = $state<{ label: string; href: string } | null>(null)
  let noteHost: HTMLDivElement
  let noteView: FoliateView | null = null
  let pageNotes = $state<PageFootnote[]>([])
  let pageNotesCollapsed = $state(false)
  /** The page's notes are set in the page itself (footnoteSpace.ts), not in the panel over it. */
  let notesInPage = $state(false)
  const footnoteDocs: FootnoteDocCache = new Map()
  const footnoteMargins = $derived(marginValues(settings.margins))
  const notesFont = $derived(Math.max(12, Math.min(15, Math.round(settings.fontSize * 0.8))))
  const onSheet = $derived(settings.theme === 'book' && settings.layout !== 'scroll' && !fixedBook)

  // The notes of a page are set in the page, as in a printed book (footnoteSpace.ts): at the foot of each column, the text
  // that would be under them moved on to the next page. Being part of the page, they turn with it; the next page is set
  // while this one is read, so turning to it changes nothing on screen. Scrolled books, and text set right to left or
  // downwards, keep the panel over the page.
  let arrangeToken = 0
  const spacerLayout = new WeakMap<Document, string>()
  const sameNotes = (a: PageFootnote[], b: PageFootnote[]) => a.length === b.length && a.every((n, i) => n.key === b[i]?.key)
  const notesText: NotesText = {
    get label() {
      return t('reader.footnote')
    },
    get goTo() {
      return t('reader.goToNote')
    },
    open: (href) => view?.goTo(href), // recorded in the history, so Back returns here
  }

  /** Sets the columns of page `g` for their notes, in order, since setting one moves text into the next. Its notes. */
  async function setPage(v: FoliateView, g: PageGeometry, stale: () => boolean): Promise<PageFootnote[] | null> {
    const shown: PageFootnote[] = []
    for (const col of g.columns) {
      const find = () => findFootnotesIn(v, columnArea(g, col), footnoteDocs)
      let found = await find()
      if (stale()) return null
      if (!columnMade(g, col, found)) {
        if (clearFrom(g.doc, col.left)) {
          found = await find() // what the column holds with nothing set in it
          if (stale()) return null
        }
        found = setColumn(g, col, found, notesText)
      }
      shown.push(...found)
    }
    return shown
  }

  function showNotes(found: PageFootnote[]) {
    if (sameNotes(found, pageNotes)) return
    pageNotes = found
    pageNotesCollapsed = false
  }

  async function arrangePage() {
    const v = view
    if (!v || !host || v.isFixedLayout) {
      pageNotes = []
      return
    }
    const token = ++arrangeToken
    const stale = () => token !== arrangeToken || view !== v
    const doc = v.renderer.getContents?.()[0]?.doc
    if (doc) await doc.fonts?.ready // text measured before its font is in would be cut in the wrong place
    if (stale()) return
    const g = doc && !v.renderer.scrolled ? pageGeometry(doc, host) : null
    if (!doc || !g) {
      notesInPage = false
      if (doc && hasInjected(doc)) {
        // Set for pages, they would leave gaps in scrolled text: take them out, and come back to the text on screen.
        const frame = doc.defaultView?.frameElement?.getBoundingClientRect()
        const area = host.getBoundingClientRect()
        const start = frame && doc.caretRangeFromPoint?.(area.left - frame.left + 8, area.top - frame.top + 8)
        clearAll(doc)
        spacerLayout.delete(doc)
        if (start) {
          await v.renderer.scrollToAnchor?.(start)
          return
        }
      }
      const found = await findVisibleFootnotes(v, host, footnoteDocs)
      if (!stale()) showNotes(found)
      return
    }
    const key = layoutKey(g)
    if (spacerLayout.get(doc) !== key) {
      spacerLayout.set(doc, key)
      if (hasInjected(doc)) {
        // Set for another page size or text size: take them out, and come back to the text that is on screen.
        const start = doc.caretRangeFromPoint?.(g.columns[0]!.left + 2, 2)
        clearAll(doc)
        if (start) {
          await v.renderer.scrollToAnchor?.(start) // its relocate arranges the page again
          return
        }
      }
    }
    const shown = await setPage(v, g, stale)
    if (!shown) return
    notesInPage = true
    showNotes(shown)
    // The next page, out of sight.
    const next = pageGeometry(doc, host, 1)
    if (next) await setPage(v, next, stale)
  }

  /** Where the page's notes are on screen (app coordinates), to keep the bottom bar off them. */
  function notesBand(): { top: number; bottom: number } | null {
    if (!pageNotes.length || note) return null
    if (!notesInPage) return stage.querySelector('.page-notes')?.getBoundingClientRect() ?? null
    const doc = view?.renderer.getContents?.()[0]?.doc
    const frame = doc?.defaultView?.frameElement?.getBoundingClientRect()
    if (!doc || !frame || !host) return null
    const area = host.getBoundingClientRect()
    let top = Infinity
    let bottom = -Infinity
    for (const box of doc.querySelectorAll(`[${NOTES_ATTR}]`)) {
      const r = box.getBoundingClientRect()
      const left = frame.left + r.left
      if (!r.height || left + r.width < area.left || left > area.right) continue
      top = Math.min(top, frame.top + r.top)
      bottom = Math.max(bottom, frame.top + r.bottom)
    }
    return top < bottom ? { top, bottom } : null
  }
  /** A link that leaves the book: left to the page engine, it would open over the app. */
  function openOutside(e: Event) {
    e.preventDefault()
    openLink((e as CustomEvent<{ href_: string }>).detail.href_)
  }

  const footnotes = new FootnoteHandler()
  const NOTE_LABELS: Record<string, string> = {
    footnote: t('reader.footnote'),
    endnote: t('reader.endnote'),
    note: t('reader.note'),
    biblioentry: t('reader.reference'),
    definition: t('reader.definition'),
  }

  function closeNote() {
    note = null
    noteView?.close()
    noteView?.remove()
    noteView = null
  }

  // The note is rendered by a second, small foliate view. It must be attached
  // to the page before it can load, so that happens in "before-render".
  footnotes.addEventListener('before-render', (e: Event) => {
    const { view: nv } = (e as CustomEvent<{ view: FoliateView }>).detail
    closeNote()
    noteView = nv
    nv.addEventListener('external-link', openOutside)
    nv.style.cssText = 'display:block;width:100%;height:100%'
    noteHost.replaceChildren(nv)
    const r = nv.renderer
    r.setAttribute('flow', 'scrolled')
    r.setAttribute('gap', '3%')
    r.setAttribute('max-inline-size', '760px')
    r.setStyles?.(bookCSS({ font: settings.font, fontSize: Math.max(12, Math.round(settings.fontSize * 0.85)) }, { note: true }))
    // Links inside a note do nothing, so a back-link can't carry the panel off to another chapter.
    nv.addEventListener('link', (ev) => ev.preventDefault())
    nv.addEventListener('load', (ev) => {
      const { doc } = (ev as CustomEvent<{ doc: Document }>).detail
      doc.addEventListener('keydown', (k) => k.key === 'Escape' && closeNote())
    })
  })
  footnotes.addEventListener('render', (e: Event) => {
    const { view: nv, type, href } = (e as CustomEvent<{ view: FoliateView; type: string | null; href: string }>).detail
    if (nv !== noteView) return
    note = { label: NOTE_LABELS[type ?? ''] ?? t('reader.note'), href }
  })
  function goToNote() {
    const href = note?.href
    if (href) view?.goTo(href) // the relocation closes the panel
  }

  // Progress is saved at most once a second, and once more on the way out.
  let pending: Parameters<typeof saveProgress>[1] | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  function queueSave(p: NonNullable<typeof pending>) {
    pending = p
    clearTimeout(timer)
    timer = setTimeout(flush, 1000)
  }
  function flush() {
    clearTimeout(timer)
    if (pending) {
      saveProgress(book.id, pending).catch(console.error)
      remindAbout({ title: book.title, progress: pending.progress })
    }
    pending = null
  }

  let stage: HTMLDivElement
  let controlsVisible = $state(false)
  /** 0..1 position under the pointer while dragging the progress line, else null. */
  let scrub = $state<number | null>(null)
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

  function armHide() {
    clearTimeout(hideTimer)
    if (hovering || scrub !== null || settingsOpen) return
    hideTimer = setTimeout(() => (controlsVisible = false), hoverShown ? HOVER_HIDE_MS : HIDE_AFTER_MS)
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

  // Selecting text across pages. Dragging a selection to an edge used to let the
  // browser autoscroll, which left the page half-turned. Instead the browser's
  // scrolling is held off, and while the pointer rests at the right or left edge
  // (or the bottom or top, in the last or first column) the reader turns a whole
  // page by itself and stretches the selection to the pointer, repeating while
  // it stays there. A chapter is one document, so a selection ends at the
  // chapter's last page.
  let drag: {
    doc: Document
    /** Where the selection began; null when the browser is handling the selection (double click, shift+click). */
    anchor: { node: Node; offset: number } | null
    /** A finger on one of the reader's selection handles (phones), not the mouse. */
    touch: boolean
    since: number
    turning: boolean
    timer: ReturnType<typeof setInterval>
  } | null = null
  const EDGE = 36 // px from an edge that counts as "at the edge"
  const DWELL = 450 // ms before the first turn
  const REPEAT = 750 // ms between further turns

  function startDrag(doc: Document, anchor: { node: Node; offset: number } | null, touch = false) {
    endDrag()
    view?.renderer.pinScroll?.(true)
    drag = { doc, anchor, touch, since: 0, turning: false, timer: setInterval(dragTick, 80) }
  }

  /**
   * Take over a plain mouse-down on text so the browser never extends the
   * selection itself: past the last line it would select to the end of the
   * column, and painting that for a moment before correcting it flickers.
   * Double and triple clicks, shift+click, links and scrolled layouts stay native.
   */
  function onSelectStart(doc: Document, ev: MouseEvent) {
    const native = ev.detail !== 1 || ev.shiftKey || settings.layout === 'scroll' || view?.isFixedLayout
    const interactive = (ev.target as Element | null)?.closest?.('a, button, input, select, textarea, summary, img, svg')
    const at = !native && !interactive ? doc.caretRangeFromPoint(ev.clientX, ev.clientY) : null
    if (!at || !caretBox(doc, at)) return startDrag(doc, null)
    ev.preventDefault() // no native selection or text drag from here on
    doc.defaultView?.focus() // keep keyboard shortcuts working
    doc.getSelection()?.collapse(at.startContainer, at.startOffset)
    startDrag(doc, { node: at.startContainer, offset: at.startOffset })
  }

  // On a computer, holding the right button and moving drags a fixed page (PDF) about, like a hand. Screen coordinates,
  // as the page moves under the pointer and the pointer goes from one page's frame to another's.
  let pan: { x: number; y: number; moved: boolean } | null = null
  let panned = false // the right button's menu, which comes as it is let go, is not wanted after a drag
  function panStart(ev: MouseEvent) {
    if (isMobile || ev.button !== 2 || !view?.isFixedLayout) return
    pan = { x: ev.screenX, y: ev.screenY, moved: false }
  }
  function panMove(ev: MouseEvent) {
    if (!pan || !view) return
    if (!(ev.buttons & 2)) return panEnd()
    const dx = ev.screenX - pan.x
    const dy = ev.screenY - pan.y
    if (!pan.moved) {
      if (Math.hypot(dx, dy) < 4) return // a right-click that wobbled
      pan.moved = true
      panCursor(true)
    }
    view.renderer.scrollLeft -= dx
    view.renderer.scrollTop -= dy
    pan.x = ev.screenX
    pan.y = ev.screenY
  }
  function panEnd() {
    if (!pan) return
    if (pan.moved) {
      panned = true
      setTimeout(() => (panned = false), 300)
      panCursor(false)
    }
    pan = null
  }
  function panMenu(ev: MouseEvent) {
    if (pan?.moved || panned) ev.preventDefault()
  }
  function panCursor(on: boolean) {
    const docs = [document, ...(view?.renderer.getContents?.() ?? []).map((c) => c.doc)]
    for (const d of docs) d.documentElement.style.cursor = on ? 'grabbing' : ''
  }

  function endDrag() {
    if (!drag) return
    clearInterval(drag.timer)
    drag = null
    view?.renderer.pinScroll?.(false)
  }

  /** The box of the character at a caret position, or null if it isn't on a text line. */
  function caretBox(doc: Document, at: Range): DOMRect | null {
    const n = at.startContainer
    if (n.nodeType !== Node.TEXT_NODE) return null
    const len = n.nodeValue?.length ?? 0
    const o = at.startOffset
    const r = doc.createRange()
    if (o < len) {
      r.setStart(n, o)
      r.setEnd(n, o + 1)
    } else if (len) {
      r.setStart(n, o - 1)
      r.setEnd(n, o)
    } else return null
    return r.getClientRects()[0] ?? null
  }

  /**
   * The text position a dragged selection should end at. Normally that is just
   * the pointer. Over blank space (below the last line of a column, above the
   * first) the browser answers "the end of the column" and selects everything up
   * to it, so then the probe walks back toward the text until it lands on a line
   * the point is really on. `exact` says whether the pointer itself was on text.
   */
  function textPosition(doc: Document): { at: Range; exact: boolean } | null {
    const frame = doc.defaultView?.frameElement?.getBoundingClientRect()
    const x = pointer.x - (frame?.left ?? 0)
    const y = pointer.y - (frame?.top ?? 0)
    const r = view?.renderer.getBoundingClientRect()
    const step = r && pointer.y < r.top + r.height / 2 ? 8 : -8 // toward the text
    for (let i = 0; i <= 20; i++) {
      const py = y + i * step
      const at = doc.caretRangeFromPoint(x, py)
      const box = at && caretBox(doc, at)
      if (at && box && py >= box.top - 1 && py <= box.bottom + 1) return { at, exact: i === 0 }
    }
    return null
  }

  /** Stretch the selection from where it began to the pointer (called as the pointer moves). */
  function updateSelection() {
    const d = drag
    if (!d?.anchor || d.turning) return
    const found = textPosition(d.doc)
    if (!found) return
    select(d.doc, d.anchor.node, d.anchor.offset, found.at.startContainer, found.at.startOffset)
  }

  /** Which way the pointer is pushing, if it is at an edge: 1 forward, -1 back, 0 neither. */
  function edgeDirection(): 1 | -1 | 0 {
    const r = view?.renderer.getBoundingClientRect()
    if (!r) return 0
    const { x, y } = pointer
    const columns = settings.layout === 'double' ? 2 : 1
    const inLast = columns === 1 || x > r.left + r.width / 2
    const inFirst = columns === 1 || x < r.left + r.width / 2
    if (drag?.touch) {
      // A handle pushes on when it is dragged below the last line (or the finger reaches the bottom of the screen: the
      // handle hangs below its line, so with small margins the finger is there already) or above the first line. Not at
      // the sides: with small margins the end of every line is at the side, and that is where Android's back gesture is.
      const f = drag.doc.defaultView?.frameElement?.getBoundingClientRect()
      if (!f) return 0
      if (inLast && (y > Math.min(f.bottom, r.bottom) - 2 || finger.y > innerHeight - SCREEN_BOTTOM)) return 1
      if (inFirst && y < Math.max(f.top, r.top)) return -1
      return 0
    }
    if (x > r.right - EDGE || (y > r.bottom - EDGE && inLast)) return 1
    if (x < r.left + EDGE || (y < r.top + EDGE && inFirst)) return -1
    return 0
  }

  async function dragTick() {
    const d = drag
    const v = view
    if (!d || !v || d.turning || settings.layout === 'scroll') return
    const sel = d.doc.getSelection()
    if (!sel || sel.isCollapsed) return
    updateSelection() // also while the pointer is held still at an edge
    const dir = edgeDirection()
    const r = v.renderer
    // Only within the chapter: turning past its last page would leave the selection behind.
    const canTurn = dir > 0 ? (r.page ?? 0) < (r.pages ?? 2) - 2 : dir < 0 ? (r.page ?? 0) > 1 : false
    if (!dir || !canTurn) {
      d.since = 0
      return
    }
    const now = Date.now()
    if (!d.since) d.since = now
    if (now - d.since < DWELL) return
    d.turning = true
    // A selection drag turns the page by itself while the pointer is held: no slide then,
    // so the browser's own selection handling sees the new page at once.
    const animated = r.hasAttribute('animated')
    r.removeAttribute('animated')
    try {
      await (dir > 0 ? v.next() : v.prev())
    } finally {
      if (animated) r.setAttribute('animated', '')
      r.pinScroll?.(true) // the turn released it; hold the new page
      d.since = Date.now() + (REPEAT - DWELL)
      d.turning = false
    }
    // The page moved under a still pointer, so the browser won't move the end
    // of the selection by itself: put it where the pointer now is.
    if (drag === d) updateSelection()
  }

  // Selecting on a phone. Android's own selection handles can't be worked with: dragging one sends the page no events,
  // and below the last line of a page Chrome picks text a page or two back and scrolls there. So the reader takes a
  // touch selection over as soon as Android makes one (a long press): it sets the same selection again itself, which
  // takes Android's handles away, and shows two handles of its own. Dragging one of those is the same drag as with the
  // mouse (see startDrag): the page is held still and the selection follows the finger. Held below the last line (or
  // above the first), the handle turns the page, and the selection carries on there.
  type Spot = { x: number; top: number; bottom: number }
  const ENDS = ['start', 'end'] as const
  /** Where each end of the selection is on screen; null for an end on another page. */
  let handles = $state<{ start: Spot | null; end: Spot | null } | null>(null)
  /** The chapter the handles' selection is in. */
  let handleDoc: { doc: Document; index: number } | null = null
  /** The selection the reader set last, so one that Android makes can be told from it. */
  let ownSelection: { a: Node; ao: number; f: Node; fo: number } | null = null
  /** The finger during a handle drag, and how far the end of the selection is from it (the handle hangs below the line). */
  let finger = { x: 0, y: 0 }
  let grab = { dx: 0, dy: 0 }
  const SCREEN_BOTTOM = 6 // px from the bottom of the screen where a finger on a handle turns the page
  let placing = false

  function select(doc: Document, a: Node, ao: number, f: Node, fo: number) {
    ownSelection = { a, ao, f, fo }
    doc.getSelection()?.setBaseAndExtent(a, ao, f, fo)
  }

  function isOwn(sel: Selection): boolean {
    const o = ownSelection
    return !!o && sel.anchorNode === o.a && sel.anchorOffset === o.ao && sel.focusNode === o.f && sel.focusOffset === o.fo
  }

  /** The box of one character of a text node, or null. */
  function charBox(doc: Document, node: Node, offset: number): DOMRect | null {
    if (node.nodeType !== Node.TEXT_NODE || offset < 0 || offset >= (node.nodeValue?.length ?? 0)) return null
    const r = doc.createRange()
    r.setStart(node, offset)
    r.setEnd(node, offset + 1)
    const rects = r.getClientRects()
    return rects[rects.length - 1] ?? null
  }

  /**
   * Put the handles at the ends of the selection. Done once for any number of calls in a row, after the code that
   * moved the selection or the page has run but before the screen is drawn, so the handles move with the text.
   */
  function placeHandles() {
    if (placing) return
    placing = true
    queueMicrotask(() => {
      placing = false
      const h = handleDoc
      const sel = h?.doc.getSelection()
      const f = h?.doc.defaultView?.frameElement?.getBoundingClientRect()
      const page = view?.renderer.getBoundingClientRect()
      if (!h || !sel || sel.isCollapsed || !sel.rangeCount || !f || !page) {
        handles = null
        return
      }
      const range = sel.getRangeAt(0)
      const boxes = [...range.getClientRects()].filter((b) => b.width > 0 && b.height > 0)
      // The first and last selected characters; the range's own boxes if an end is not inside text.
      const first = charBox(h.doc, range.startContainer, range.startOffset) ?? boxes[0]
      const last = charBox(h.doc, range.endContainer, range.endOffset - 1) ?? boxes[boxes.length - 1]
      const spot = (x: number | undefined, box: DOMRect | undefined): Spot | null => {
        if (x === undefined || !box) return null
        const at = x + f.left
        // Text on the pages either side lies off the page, sideways.
        return at >= page.left - 1 && at <= page.right + 1 ? { x: at, top: box.top + f.top, bottom: box.bottom + f.top } : null
      }
      handles = { start: spot(first?.left, first), end: spot(last?.right, last) }
    })
  }

  function dropHandles() {
    handleDoc = null
    handles = null
  }

  /** The selection changed in a chapter: take it over if Android made it, and move the handles. */
  function onTouchSelection(doc: Document, index: number) {
    if (!isMobile || view?.isFixedLayout || settings.layout === 'scroll') return
    const sel = doc.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) {
      if (handleDoc?.doc === doc && !drag?.touch) dropHandles()
      return
    }
    handleDoc = { doc, index }
    if (!drag && !isOwn(sel)) {
      // Cleared and set again: two real changes, so Chrome drops its handles and its Copy/Share menu (setting the same
      // selection again might count as no change).
      const range = sel.getRangeAt(0).cloneRange()
      sel.removeAllRanges()
      select(doc, range.startContainer, range.startOffset, range.endContainer, range.endOffset)
      offerHighlight(doc, index)
    }
    placeHandles()
  }

  function moveFinger(e: PointerEvent) {
    finger = { x: e.clientX, y: e.clientY }
    pointer = { x: e.clientX + grab.dx, y: e.clientY + grab.dy }
  }

  function grabHandle(which: 'start' | 'end', e: PointerEvent) {
    const h = handleDoc
    const sel = h?.doc.getSelection()
    const spot = handles?.[which]
    if (!h || !spot || !sel?.rangeCount) return
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    // The other end stays where it is. This one follows the finger at the distance it was picked up at: on the middle
    // of its line, just inside the selected text (a point in the right half of a letter means after it).
    const range = sel.getRangeAt(0)
    const anchor =
      which === 'end'
        ? { node: range.startContainer, offset: range.startOffset }
        : { node: range.endContainer, offset: range.endOffset }
    grab = { dx: spot.x + (which === 'end' ? -1 : 1) - e.clientX, dy: (spot.top + spot.bottom) / 2 - e.clientY }
    moveFinger(e)
    closeToolbar()
    startDrag(h.doc, anchor, true)
  }

  function dragHandle(e: PointerEvent) {
    if (!drag?.touch) return
    e.stopPropagation()
    moveFinger(e)
    updateSelection()
  }

  function releaseHandle(e: PointerEvent) {
    if (!drag?.touch) return
    e.stopPropagation()
    endDrag()
    const h = handleDoc
    if (h) offerHighlight(h.doc, h.index, pointer)
    placeHandles()
  }

  /** Pointer position in window coordinates, whether it came from the page or its iframe. */
  function onPoint(x: number, y: number) {
    if (tocOpen || drawer) return // a side panel is open: the bottom bar would cover its foot, and the title bar is up
    // Near the read aloud player or page footnotes, the bottom bar would cover them as the pointer reaches them.
    const player = aloud ? stage.querySelector('.aloud')?.getBoundingClientRect() : null
    if (player && x > player.left - 48 && x < player.right + 48 && y > player.top - 64) {
      if (controlsVisible && hoverShown) armHide()
      return
    }
    const fnBox = notesBand()
    if (fnBox && y >= fnBox.top - 8 && y <= fnBox.bottom) {
      if (controlsVisible && hoverShown) armHide()
      return
    }
    const r = stage.getBoundingClientRect()
    if (x < r.left || x > r.right) return
    if (y > r.bottom - EDGE_BOTTOM || y < r.top + EDGE_TOP) {
      // At the edge: stay up for as long as the pointer is here; it goes when it leaves.
      controlsVisible = true
      hoverShown = true
      clearTimeout(hideTimer)
    }
    else if (controlsVisible) armHide()
  }

  /** The pointer moving over the reader. A mouse near the top or bottom edge brings the bars up. */
  function onStageMove(e: PointerEvent) {
    // A finger resting or wobbling there is not a mouse at the edge: touching shows the bars on a tap only.
    if (e.pointerType === 'touch') return
    // The ribbon's corner has a menu of its own, which the bars would get in the way of.
    // So have the read aloud player and page footnotes, which the bottom bar would cover as the pointer reaches them.
    if (cornerOpen || (e.target as Element).closest('.corner, .aloud, .page-notes')) {
      if (controlsVisible && hoverShown) armHide()
      return
    }
    onPoint(e.clientX, e.clientY)
  }

  /** When the finger or button came down on the running head: holding it is not a tap, though it ends in a click. */
  let headPressedAt = 0
  const TAP_MS = 400

  function tapMiddle() {
    const r = stage.getBoundingClientRect()
    onZoneClick(r.left + r.width / 2)
  }

  /** A tap on the running head does what a tap in the middle of the page does (phones; a mouse only has to go there). */
  function onHeadTap() {
    if (isMobile && performance.now() - headPressedAt <= TAP_MS) tapMiddle()
  }

  /** Left quarter: previous page. Right quarter: next page. Middle: show or hide controls. */
  function onZoneClick(x: number) {
    // The list of matches closes like the panels; the search line itself stays.
    if (listOpen) {
      listOpen = false
      return
    }
    // A click on the page just closes an open note, toolbar or the settings panel.
    if (note || settingsOpen || toolbar || drawer || tocOpen) {
      tocOpen = false
      closeNote()
      closeSettings()
      closeToolbar()
      drawer = null
      return
    }
    const r = stage.getBoundingClientRect()
    const f = (x - r.left) / r.width
    if (f < 0.25) view?.goLeft()
    else if (f > 0.75) view?.goRight()
    else if (controlsVisible) hideControls()
    else showControls()
  }

  // A mouse click on a word in the left or right quarter may be the first half of a double-click, which selects it:
  // the page turn waits to see. A click beside the text turns at once.
  const DOUBLE_CLICK_MS = 300
  let pendingClick: ReturnType<typeof setTimeout> | undefined

  function onPageClick(x: number, onWord: boolean) {
    const r = stage.getBoundingClientRect()
    const side = Math.abs((x - r.left) / r.width - 0.5) > 0.25
    if (!isMobile && onWord && side && !(listOpen || note || settingsOpen || toolbar || drawer || tocOpen))
      pendingClick = setTimeout(() => onZoneClick(x), DOUBLE_CLICK_MS)
    else onZoneClick(x)
  }

  /** Whether a point (in the frame's own coordinates) is on a line of text. */
  function onText(doc: Document, x: number, y: number) {
    const node = doc.caretRangeFromPoint(x, y)?.startContainer
    if (node?.nodeType !== Node.TEXT_NODE) return false
    const r = doc.createRange()
    r.selectNodeContents(node)
    return [...r.getClientRects()].some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
  }

  // Foliate uses null (not undefined) for "no sub-chapters", so guard both.
  const flattenToc = (items: TocItem[] | null | undefined): string[] =>
    (items ?? []).flatMap((i) => [...(i.href ? [i.href] : []), ...flattenToc(i.subitems)])

  /** Where the progress line sits: first page at the left end, last page at the right end. */
  const position = $derived(page && page.total > 1 ? page.current / (page.total - 1) : 0)

  /** Chapter marks on the progress line closer than this (a share of its length) to the one before are left out. */
  const MIN_TICK_GAP = 0.002

  /** The section each contents entry leads to, worked out once per book: a book can have thousands of them. */
  const tocSections = new WeakMap<FoliateView, number[]>()
  function sectionsOfToc(v: FoliateView): number[] {
    let indices = tocSections.get(v)
    if (!indices) {
      indices = []
      for (const href of flattenToc(v.book.toc)) {
        const index = v.resolveNavigation(href)?.index
        if (typeof index === 'number') indices.push(index)
      }
      tocSections.set(v, indices)
    }
    return indices
  }

  /** Chapter starts along the progress line. */
  const ticks = $derived.by(() => {
    const p = page // re-measure whenever the page info (and so the chapter sizes) changes
    const v = view
    if (!p || !v || !screens || v.isFixedLayout || p.total < 3) return []
    const scrolled = v.renderer.scrolled
    const fractions = scrolled ? v.getSectionFractions() : []
    const found = new Set<number>()
    for (const index of sectionsOfToc(v)) {
      // Scrolling has no screens: a chapter's place is its share of the book's text.
      const at = scrolled
        ? fractions[index]
        : (screens.startOf(index) ?? NaN) / (p.total - 1)
      if (at !== undefined && at > 0 && at < 1) found.add(at)
    }
    // A mark is 2px wide, so marks nearer each other than this would be drawn over one another anyway. Leaving those
    // out keeps a book of thousands of chapters from putting thousands of marks on the line.
    const ticks: number[] = []
    for (const at of [...found].sort((a, b) => a - b)) {
      if (!ticks.length || at - ticks[ticks.length - 1]! >= MIN_TICK_GAP) ticks.push(at)
    }
    return ticks
  })

  // The page each chapter in the contents starts on. Where a chapter begins (which section, and how far into its text) is
  // worked out once, when the contents are first opened; the page number follows from the current page count.
  let tocPlaces = $state.raw<Map<string, { index: number; within: number }> | null>(null)

  $effect(() => {
    const v = view
    if (tocOpen && toc && v && !untrack(() => tocPlaces)) placeToc(v).then((places) => (tocPlaces = places))
  })

  async function placeToc(v: FoliateView) {
    const places = new Map<string, { index: number; within: number }>()
    /** Per section: the share of its text before each element. */
    const sections = new Map<number, { doc: Document; before: Map<Node, number> }>()
    for (const href of flattenToc(v.book.toc)) {
      try {
        const to = (await v.resolveNavigation(href)) as { index?: number; anchor?: unknown } | undefined
        if (typeof to?.index !== 'number') continue
        let within = 0
        const section = v.book.sections[to.index] as { createDocument?: () => Document | Promise<Document> }
        if (!v.isFixedLayout && typeof to.anchor === 'function' && section.createDocument) {
          let read = sections.get(to.index)
          if (!read) {
            const doc = await section.createDocument()
            const before = new Map<Node, number>()
            const walker = doc.createTreeWalker(doc.body ?? doc.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
            let length = 0
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (node.nodeType === Node.TEXT_NODE) length += node.textContent!.length
              else before.set(node, length)
            }
            for (const [node, at] of before) before.set(node, length ? at / length : 0)
            sections.set(to.index, (read = { doc, before }))
          }
          const target = to.anchor(read.doc) as Node | Range | number | null
          if (target && typeof target === 'object') {
            const node = 'startContainer' in target ? target.startContainer : target
            within = read.before.get(node) ?? read.before.get(node.parentNode!) ?? 0
          }
        }
        places.set(href, { index: to.index, within })
      } catch {
        // an entry that leads nowhere gets no number
      }
    }
    return places
  }

  const tocPages = $derived.by(() => {
    const pages = new Map<string, number>()
    const p = page
    const v = view
    if (!tocPlaces || !p || !v || p.total <= 0) return pages
    const fractions = !v.isFixedLayout && v.renderer.scrolled ? v.getSectionFractions() : null
    for (const [href, { index, within }] of tocPlaces) {
      let at: number | null
      if (v.isFixedLayout) at = index
      else if (fractions) {
        const from = fractions[index] ?? 0
        at = Math.floor((from + within * ((fractions[index + 1] ?? 1) - from)) * p.total)
      } else {
        const start = screens?.startOf(index) ?? null
        const count = screens?.countOf(index) ?? 0
        at = start === null ? null : start + Math.min(count - 1, Math.floor(within * count))
      }
      if (at !== null) pages.set(href, Math.min(p.total, Math.max(1, at + 1)))
    }
    return pages
  })

  // On a phone, or in a narrow window, there is no room for anything beside the search.
  const narrow = new MediaQuery('max-width: 720px')
  const searchFillsBar = $derived(searchOpen && (isMobile || narrow.current))
  /** The title bar is up with the controls and panels, and while searching, since the search is in it. */
  const titleUp = $derived(controlsVisible || tocOpen || !!drawer || searchOpen)

  /** The page the line points at while dragging, in the same shape as `page`. */
  const previewPage = $derived.by((): PageInfo | null => {
    if (scrub === null || !page) return null
    return { ...page, current: Math.round(scrub * Math.max(0, page.total - 1)) }
  })

  async function seek(f: number) {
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
    const from = v.lastLocation?.cfi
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

  function update(detail: FoliateRelocate) {
    const v = view
    if (!v) return
    page = pageInfoFrom(detail, v.isFixedLayout, v.renderer, screens)
    chapter = detail.tocItem?.label ?? ''
    tocHref = detail.tocItem?.href ?? ''
    here = { cfi: detail.cfi }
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
    !!(el as Element | null)?.matches?.('textarea, input:not([type="range"], [type="checkbox"], [type="color"])')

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
    if (handles) placeHandles()
    if (pageZoom != null) notePageZoom() // the fit changed with the window
  }

  /** Screen counts depend on the layout: remeasure everything. */
  function relayout() {
    screens?.reset()
    if (lastDetail) settle(lastDetail)
  }

  /** Push the theme, font and layout settings into the open book. */
  function applySettings(s: Omit<ReaderSettings, 'lightTheme' | 'darkTheme' | 'highlightStyle' | 'fullscreenInfo' | 'showContinue' | 'bookWindows' | 'marginsChosen' | 'customTheme' | 'appCss' | 'highlightColors' | 'volumeKeys' | 'pdfInvert' | 'pdfLayout' | 'keepAwake' | 'speechRate' | 'speechPitch' | 'speechVoices' | 'aloudColor' | 'speechEngine' | 'brightness' | 'searchEngine' | 'searchCustom' | 'searchPreview' | 'translator' | 'translateApp' | 'translateCustom' | 'translateTo' | 'characters' | 'detailsToFile'>) {
    const r = view?.renderer
    if (!view || !r) return
    r.setStyles?.(bookCSS(s, { sheet: sheetOn() }))
    const ms = s.animations ? (PAGE_TURNS.find((p) => p.id === s.pageTurn)?.ms ?? 0) : 0
    if (ms) {
      r.setAttribute('animated', '')
      r.setAttribute('animation-duration', String(ms))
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
      margin: sheetOn() ? `${Math.max(parseFloat(m.margin), isMobile ? 16 : 38)}px` : m.margin,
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
    if (book.format === 'pdf') doc.documentElement.classList.toggle('readahead-invert', on)
  }
  $effect(() => {
    const on = settings.pdfInvert
    untrack(() => view?.renderer.getContents?.().forEach((c) => c.doc && darkenPage(c.doc, on)))
  })

  /** PDF pages side by side (a wide window shows two), one at a time and centred, or in one scrolling column. */
  const pdfLayout = (mode: ReaderSettings['pdfLayout']) => view?.renderer.setLayout?.(mode)
  $effect(() => {
    const mode = settings.pdfLayout
    untrack(() => {
      if (view?.isFixedLayout) fitPage(view) // a layout is fitted to the window anew
      pdfLayout(mode)
    })
  })

  // The custom theme's colors change the look of the pages, not their layout: restyle without re-paginating.
  $effect(() => {
    const colors = settings.customTheme && `${settings.customTheme.bg}${settings.customTheme.fg}${settings.customTheme.accent}`
    void colors
    void fixedBook
    untrack(() => view?.renderer.setStyles?.(bookCSS(settings, { sheet: sheetOn() })))
  })

  // Zoom: Ctrl + wheel, trackpad pinch, touch pinch and Ctrl + / - / 0. Text
  // books change the font size; fixed pages (PDF, comics) change the page scale.
  // Either way the zoom is toward the pointer: the text (or the spot of the page)
  // under it stays under it.
  let pageZoom: number | null = null // null: fit the page
  let zoomPercent = $state(100) // the page's size against fitting it, shown by the zoom buttons
  /** Note the zoom for the buttons, once a frame at most. */
  let zoomNoted = 0
  function notePageZoom() {
    zoomNoted ||= requestAnimationFrame(() => {
      zoomNoted = 0
      const v = view
      const fit = v && pageZoom != null ? fitZoom(v) : 0
      zoomPercent = fit ? Math.round((pageZoom! / fit) * 100) : 100
    })
  }
  const ZOOM_STEP = 1.06 // per step of a fixed page; a wheel notch is about three steps
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  // One zoom at a time: each waits for the previous layout to settle. Steps that
  // arrive meanwhile are added up and applied together.
  let zoomChain: Promise<unknown> = Promise.resolve()
  let queued: { steps: number; at?: ZoomPoint } | null = null

  let textSteps = 0 // fractions of a step not yet applied to the font size

  function zoomSteps(steps: number, at?: ZoomPoint, pinch?: number) {
    // A pinch makes the page follow the fingers exactly, as in a browser.
    if (view?.isFixedLayout) return zoomPage(pinch ? Math.log(pinch) / Math.log(ZOOM_STEP) : Math.max(-4, Math.min(4, steps)), at ?? centre(), !pinch) // a wheel never jumps more than 4 steps at once
    // Font sizes are whole pixels: gather fractions (a trackpad pinch) until they make one.
    textSteps += steps
    const whole = Math.trunc(textSteps)
    if (!whole) return
    textSteps -= whole
    steps = whole
    if (queued) {
      queued.steps += steps
      queued.at = at ?? queued.at
      return
    }
    queued = { steps, at }
    zoomChain = zoomChain
      .then(() => {
        const q = queued!
        queued = null
        if (q.steps) return doZoom(q.steps, q.at)
      })
      .catch(console.error)
  }

  function resetZoom() {
    zoomChain = zoomChain
      .then(async () => {
        const v = view
        if (!v) return
        if (v.isFixedLayout) {
          cancelAnimationFrame(gliding)
          gliding = 0
          zoomTo = null
          fitPage(v)
        } else {
          await zoomText(v, DEFAULT_FONT_SIZE - settings.fontSize, centre())
        }
      })
      .catch(console.error)
  }

  /** The middle of the reading area, for zooming with the keyboard. */
  function centre(): ZoomPoint {
    const r = stage.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }

  async function doZoom(steps: number, at: ZoomPoint = centre()) {
    const v = view
    if (!v) return
    await zoomText(v, steps, at)
  }

  /** The text under a window point, as a range in its book frame. */
  function textAt(v: FoliateView, at: ZoomPoint): { doc: Document; range: Range } | null {
    for (const { doc } of v.renderer.getContents?.() ?? []) {
      const f = doc.defaultView?.frameElement?.getBoundingClientRect()
      const range = doc.caretRangeFromPoint(at.x - (f?.left ?? 0), at.y - (f?.top ?? 0))
      if (range && caretBox(doc, range)) return { doc, range }
    }
    return null
  }

  async function zoomText(v: FoliateView, steps: number, at: ZoomPoint) {
    const anchor = textAt(v, at)
    updateSettings({ fontSize: settings.fontSize + steps })
    await tick()
    await sleep(180) // the new size is applied, then the book re-lays itself out
    if (!anchor || view !== v) return
    const r = v.renderer
    // Bring the page that now holds that text into view...
    await r.scrollToAnchor?.(anchor.range)
    // ...and in a scrolling layout, put the text back under the pointer.
    if (r.scrolled) {
      const box = caretBox(anchor.doc, anchor.range)
      const f = anchor.doc.defaultView?.frameElement?.getBoundingClientRect()
      if (box) r.scrollBy?.(0, box.top + (f?.top ?? 0) - at.y)
    }
  }


  // Fixed pages zoom as in a browser: every frame of the gesture resizes the page for real, at once. pdf.js stretches
  // what it has drawn (in CSS, so the GPU does it) and draws it sharp once the zooming pauses. Zooming out so shows the
  // whole page straight away, never a shrunken picture of what was on screen with nothing around it.
  /** The scale the page is shown at (pdf.js records it on the page). */
  function shownZoom(v: FoliateView): number {
    if (pageZoom != null) return pageZoom
    if (v.renderer.scale) return v.renderer.scale
    const doc = v.renderer.getContents?.()[0]?.doc
    return parseFloat(doc?.documentElement.style.getPropertyValue('--scale-factor') ?? '') / devicePixelRatio || 1
  }

  /** The scale at which the page (or both pages of a spread) just fits the view: what no zoom shows. */
  function fitZoom(v: FoliateView): number {
    const r = v.renderer
    if (r.fitScale) return r.fitScale // the scrolling layout: a page fits the width, whatever else is on screen
    const area = r.getBoundingClientRect()
    let w = 0
    let h = 0
    for (const { doc } of r.getContents?.() ?? []) {
      const b = doc.defaultView?.frameElement?.getBoundingClientRect()
      if (b && b.width > 0) {
        w += b.width
        h = Math.max(h, b.height)
      }
    }
    return w && h ? shownZoom(v) * Math.min(area.width / w, area.height / h) : 0
  }

  // A pinch follows the fingers frame by frame; a wheel notch or a key (a big step at once) glides there in a few frames.
  let zoomTo: { zoom: number; at: ZoomPoint; fit: number; min: number; glide: boolean } | null = null
  let gliding = 0
  const GLIDE = 0.4 // share of the remaining way covered per frame (~100 ms for a wheel notch)

  function zoomPage(steps: number, at: ZoomPoint, smooth: boolean) {
    const v = view
    if (!v) return
    const fit = zoomTo?.fit ?? fitZoom(v)
    // Smaller than fitting the page shows nothing more; the scrolling layout fits the width, and may go below it until a
    // whole page and more is in view.
    const min = zoomTo?.min ?? (v.renderer.minScale || fit || 0.3)
    const from = zoomTo?.zoom ?? shownZoom(v)
    let zoom = Math.min(6, Math.max(min, from * ZOOM_STEP ** steps))
    if (fit && from > fit * 1.001 && zoom < fit) zoom = fit // zooming out stops at the fit before going past it
    zoomTo = { zoom, at, fit, min, glide: settings.animations && smooth }
    gliding ||= requestAnimationFrame(glide)
  }

  function glide() {
    gliding = 0
    const v = view
    const z = zoomTo
    if (!v?.isFixedLayout || !z) return
    const now = shownZoom(v)
    const ratio = z.zoom / now
    const zoom = !z.glide || Math.abs(ratio - 1) < 0.004 ? z.zoom : now * ratio ** GLIDE
    // Back at the fit: no zoom at all, so the page fits again when the window changes.
    if (z.fit && Math.abs(zoom / z.fit - 1) < 0.001) {
      if (pageZoom != null) keepSpot(v, z.at, () => fitPage(v))
    } else setPageZoom(v, zoom, z.at)
    if (zoom === z.zoom) zoomTo = null
    else gliding = requestAnimationFrame(glide)
  }

  /** On-screen box of the page being shown. */
  function pageBox(v: FoliateView): DOMRect | null {
    for (const { doc } of v.renderer.getContents?.() ?? []) {
      const rect = doc.defaultView?.frameElement?.getBoundingClientRect()
      if (rect && rect.width > 0) return rect
    }
    return null
  }

  /** Show the page fitting the view, as when the book opens. */
  function fitPage(v: FoliateView) {
    pageZoom = null
    v.renderer.setAttribute('zoom', 'fit-page')
    notePageZoom()
  }

  /** Show the page at `zoom`, keeping the spot under `at` where it is. */
  function setPageZoom(v: FoliateView, zoom: number, at: ZoomPoint) {
    keepSpot(v, at, () => {
      pageZoom = zoom
      v.renderer.setAttribute('zoom', String(zoom))
    })
    notePageZoom()
  }

  /** Change the zoom with `change`, keeping the spot of the page under `at` where it is. */
  function keepSpot(v: FoliateView, at: ZoomPoint, change: () => void) {
    const r = v.renderer
    const before = pageBox(v)
    const spot = before && { u: (at.x - before.left) / before.width, v: (at.y - before.top) / before.height }
    change()
    // The page grew or shrank around its own corner; scroll so the same spot is under the pointer.
    const after = pageBox(v)
    if (spot && after) {
      r.scrollLeft += after.left + spot.u * after.width - at.x
      r.scrollTop += after.top + spot.v * after.height - at.y
    }
  }

  onMount(() => {
    // On the book's own area (not window), so pinching or wheel-zooming a panel or the picture viewer does not zoom the book behind it.
    const offZoom = attachZoom(bookArea, zoomSteps)
    const offTheme = onThemeChange(() => view?.renderer.setStyles?.(bookCSS(settings, { sheet: sheetOn() })))
    open().catch((e) => {
      error = String(e)
      bookShown()
    })
    return () => {
      offZoom()
      cancelAnimationFrame(gliding)
      offTheme()
      settleToken++
      arrangeToken++
      pageNotes = []
      pageNotesCollapsed = false
      footnoteDocs.clear()
      closeNote()
      closeToolbar()
      clearTimeout(hideTimer)
      flush()
      view?.close()
      view?.remove()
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
    let relocatedAt = ''
    v.addEventListener('relocate', (e) => {
      const detail = (e as CustomEvent<FoliateRelocate>).detail
      // Readest also skips late relocates that carry no location.
      if (!detail.location && !v.isFixedLayout) return
      // A tap on a phone reports the same page again (it snaps into place): only a real move closes things.
      if (detail.cfi !== relocatedAt) {
        if (note) closeNote() // the page moved on
        closeToolbar()
      }
      relocatedAt = detail.cfi
      userActive() // the book's own frame does not pass touches up to the page
      settle(detail)
      arrangePage()
      if (handles) placeHandles()
    })
    // Foliate asks us to draw each stored highlight once its chapter is on screen.
    v.addEventListener('create-overlay', (e) => {
      const { index } = (e as CustomEvent<{ index: number }>).detail
      for (const h of highlights) if (h.section === index) draw(h).catch(console.error)
      if (marked) drawMark(marked)?.catch(console.error)
    })
    v.addEventListener('draw-annotation', (e) => {
      const { draw: paint, annotation } = (
        e as CustomEvent<{
          draw: (shape: unknown, options: object) => void
          annotation: { color: string; style: HighlightStyle; current?: boolean; noted?: boolean }
        }>
      ).detail
      if (annotation.current) return paint(Overlayer.highlight, { color: MATCH_COLOR })
      const color = colorValue(annotation.color)
      const underline = annotation.style === 'underline'
      const shape = underline ? Overlayer.underline : Overlayer.highlight
      paint(annotation.noted ? withDot(shape) : shape, underline ? { color, width: 2 } : { color })
    })
    v.addEventListener('show-annotation', (e) => {
      highlightHitAt = Date.now()
      const { value, range } = (e as CustomEvent<{ value: string; range: Range }>).detail
      const h = highlights.find((x) => x.cfi === value)
      const doc = range.commonAncestorContainer.ownerDocument
      const anchor = doc && anchorOf(doc, range, pointer)
      if (!h || !doc || !anchor) return
      note && closeNote()
      // Clicking the highlight whose menu is open puts the menu away.
      if (toolbar?.mode === 'edit' && toolbar.cfi === h.cfi) return closeToolbar()
      toolbar = { mode: 'edit', anchor, style: h.style, color: h.color, doc, cfi: h.cfi }
    })
    v.addEventListener('external-link', openOutside)
    v.addEventListener('link', (e) => {
      const { href } = (e as CustomEvent<{ href: string }>).detail
      // Already shown in the page footer: clicking the marker jumps straight to the note at the end of the book.
      if (pageNotes.some((n) => n.href === href)) return
      // handle() returns nothing for ordinary links, which then navigate as usual.
      footnotes.handle(v.book, e)?.catch((err: unknown) => {
        // Couldn't pull the note out of its chapter: follow the link instead.
        console.warn('Could not show footnote', err)
        // Keep the half-built note view until the next note: tearing it down now
        // would break its pending work. The panel stays hidden meanwhile.
        note = null
        v.goTo(href)
      })
    })
    // Keys pressed while the book itself has focus (after a click or a text
    // selection) go to the iframe, not the window, so forward them.
    v.addEventListener('load', (e) => {
      const { doc, index } = (e as CustomEvent<{ doc: Document; index: number }>).detail
      doc.addEventListener('keydown', onKey)
      darkenPage(doc, settings.pdfInvert)
      // Events inside the book's frame don't reach the window; its coordinates are the frame's own. A fixed page
      // (PDF) turns off the browser's own pinch in its CSS, so its listeners need not hold up scrolling.
      attachZoom(
        doc,
        zoomSteps,
        (x, y) => {
          const f = doc.defaultView?.frameElement?.getBoundingClientRect()
          return { x: x + (f?.left ?? 0), y: y + (f?.top ?? 0) }
        },
        { passive: v.isFixedLayout },
      )
      doc.addEventListener('keydown', (ev) => ev.key === 'F11' && toggleFullscreen())
      attachPull(doc, v.isFixedLayout)
      // Selecting across pages: see startDrag.
      doc.addEventListener('mousedown', (ev) => {
        clearTimeout(pendingClick) // pressed again: not a page turn after all
        if (ev.button === 0) onSelectStart(doc, ev)
      })
      doc.addEventListener('mousedown', panStart)
      doc.addEventListener('mousemove', panMove)
      doc.addEventListener('mouseup', (ev) => ev.button === 2 && panEnd())
      doc.addEventListener('contextmenu', panMenu)
      doc.addEventListener('dragend', endDrag)
      doc.addEventListener('blur', endDrag)
      // A phone: no Copy/Share menu from Android over a selection, as the highlight bar (which has Copy) stands in for it.
      // Fixed pages without text (comics) have no bar, so they keep it.
      doc.addEventListener('contextmenu', (ev) => {
        if (!isMobile || (v.isFixedLayout && !hasTextLayer(doc))) return
        ev.preventDefault()
        // In scroll layout and on PDF pages the reader doesn't take the selection over (see onTouchSelection), so
        // offer the bar here.
        if (settings.layout === 'scroll' || v.isFixedLayout) setTimeout(() => offerHighlight(doc, index), 0)
      })
      // Offer to highlight when a selection is finished with the mouse or the keyboard.
      doc.addEventListener('mouseup', (ev) => {
        endDrag()
        const at = { x: toWindow(ev)[0], y: toWindow(ev)[1] }
        pointer = at
        setTimeout(() => offerHighlight(doc, index, at), 0)
      })
      doc.addEventListener('keyup', (ev) => {
        if (ev.shiftKey || ev.key.startsWith('Arrow')) offerHighlight(doc, index)
      })
      let settled: ReturnType<typeof setTimeout> | undefined
      doc.addEventListener('selectionchange', () => {
        if (toolbar?.mode === 'new' && doc.getSelection()?.isCollapsed) closeToolbar()
        onTouchSelection(doc, index)
        // A PDF page on a phone is selected with Android's own handles: offer the bar once they come to rest.
        if (!isMobile || !v.isFixedLayout) return
        clearTimeout(settled)
        settled = setTimeout(() => offerHighlight(doc, index), 400)
      })
      // A tap (or click) that clears a selection only clears it: by the time of its click the selection is gone already.
      let selectedAtPress = false
      doc.addEventListener('pointerdown', () => (selectedAtPress = doc.getSelection()?.isCollapsed === false), true)
      // Pointer events inside the iframe have iframe-relative coordinates;
      // add the frame's own offset to get window coordinates.
      const toWindow = (ev: MouseEvent): [number, number] => {
        const r = doc.defaultView?.frameElement?.getBoundingClientRect()
        return [ev.clientX + (r?.left ?? 0), ev.clientY + (r?.top ?? 0)]
      }
      doc.addEventListener('mousemove', (ev) => {
        const [x, y] = toWindow(ev)
        pointer = { x, y }
        onPoint(x, y)
        if (ev.buttons === 1) updateSelection()
      })
      doc.addEventListener('click', (ev) => {
        const [px, py] = toWindow(ev)
        pointer = { x: px, y: py } // where a clicked highlight's toolbar goes
        // Leave links, double-clicks and text selections alone.
        if (ev.defaultPrevented || ev.detail > 1) return
        if ((ev.target as Element | null)?.closest?.('a, button, input, select, textarea, summary')) return
        if (selectedAtPress || doc.getSelection()?.isCollapsed === false) return
        // A picture opens to be looked at closely; not in a comic or other fixed-layout book, where a tap turns the page
        // and the page itself zooms.
        const picture = v.isFixedLayout ? null : pictureAt(ev.target)
        if (picture) {
          viewing = picture
          return
        }
        const x = toWindow(ev)[0]
        const onWord = onText(doc, ev.clientX, ev.clientY)
        // Foliate reports a click on a highlight in its own listener, which runs
        // just after this one: wait for it, and leave highlight clicks to the toolbar.
        setTimeout(() => {
          if (Date.now() - highlightHitAt > 100) onPageClick(x, onWord)
        }, 0)
      })
    })
    await v.open(file)
    fixedBook = !!v.isFixedLayout
    if (book.format === 'pdf') {
      await pdfLayout(settings.pdfLayout) // before the first page shows
      fitScrollArea()
    }
    // The selection handles follow the page while it moves (a swipe, a turn).
    v.renderer.addEventListener('scroll', () => handles && placeHandles())
    fixedLayout = v.isFixedLayout
    toc = v.book.toc ?? null
    applySettings(settings)
    screens = new ScreenPages(v.book.sections)
    highlights = await listHighlights(book.id)
    bookmarks = await listBookmarks(book.id)
    characters = await listCharacters(book.id).catch((e) => (console.error('No characters', e), []))
    // `startAt`: a place picked elsewhere (a note in the library) wins over where the reader left off.
    const where = startAt ?? book.location
    await v.init({ lastLocation: where, showTextStart: !where })
    bookShown() // the cover that grew over the screen can go
    // Highlights saved before positions were tracked: use where their chapter starts.
    const starts = v.getSectionFractions()
    for (const h of highlights) {
      if (h.progress != null) continue
      const p = starts[h.section]
      if (p == null) continue
      h.progress = p
      setHighlightProgress(book.id, h.cfi, p).catch(console.error)
    }
    highlights = [...highlights]
  }

  // The screen stays on while a book is open, as long as the setting says.
  $effect(() => keepScreenOn(KEEP_AWAKE.find((k) => k.id === settings.keepAwake)?.minutes ?? 0))
  $effect(() => screenBrightness(settings.brightness))

  // A PDF scrolling on a computer: its scrollbar is never under the title bar or the controls. The scrolling area always
  // leaves their room (making way only while they were up moved the scrollbar under the pointer, which hid them again),
  // and scrolls by as much as it moves, so the page itself does not.
  let controlsEl: HTMLDivElement
  let insetTop = 0
  function fitScrollArea() {
    const v = view
    if (!v || !host || !stage || !controlsEl) return
    const on = !isMobile && book.format === 'pdf' && settings.pdfLayout === 'scroll'
    const area = host.getBoundingClientRect()
    const bar = document.querySelector<HTMLElement>('.shell.overlay')
    const top = on && bar ? Math.max(0, bar.offsetHeight - area.top) : 0
    const bottom = on ? Math.max(0, area.bottom - (stage.getBoundingClientRect().bottom - controlsEl.offsetHeight)) : 0
    v.style.marginTop = `${top}px`
    v.style.height = `calc(100% - ${top + bottom}px)`
    v.renderer.scrollTop += top - insetTop
    insetTop = top
  }
  $effect(() => {
    void settings.pdfLayout
    untrack(fitScrollArea)
  })
  // The bars change height with the window (the controls take two rows in a narrow one).
  $effect(() => {
    if (!controlsEl || !host) return
    const watch = new ResizeObserver(() => fitScrollArea())
    watch.observe(controlsEl)
    watch.observe(host)
    return () => watch.disconnect()
  })

  // The phone's volume buttons, when wanted, turn pages; with a panel or the search open they set the volume again.
  const volumeKeys = (window as unknown as { ReadaheadKeys?: { volumeTurnsPages(on: boolean): void } }).ReadaheadKeys
  $effect(() => {
    volumeKeys?.volumeTurnsPages(settings.volumeKeys && !settingsOpen && !tocOpen && !drawer && !searchOpen && !noting && !looking && !picking && !editingChar && !viewing && !quoting)
    return () => volumeKeys?.volumeTurnsPages(false)
  })
  const onVolume = (e: Event) => void ((e as CustomEvent<number>).detail > 0 ? view?.next() : view?.prev())
  onMount(() => {
    window.addEventListener('readahead-volume', onVolume)
    return () => window.removeEventListener('readahead-volume', onVolume)
  })

  function onKey(e: KeyboardEvent) {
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
      if ((e.target as Element | null)?.closest?.('input, textarea')) return
      e.preventDefault()
      toggleBookmark()
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && isLetter(e, 'f')) {
      e.preventDefault()
      openSearch()
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      // A key press is a wheel notch on a page, one pixel of type in a text book.
      const step = view?.isFixedLayout ? 3 : 1
      if (e.key === '=' || e.key === '+') zoomSteps(step)
      else if (e.key === '-') zoomSteps(-step)
      else if (e.key === '0') resetZoom()
      else return
      e.preventDefault()
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    // Let the settings panel's own controls (text size slider, buttons) keep their keys.
    const target = e.target as Element | null
    if (target?.closest?.('input, select, textarea')) return
    if (e.key === ' ' && target?.closest?.('button')) return
    if (e.key === 'Escape') {
      if (viewing) closePicture()
      else if (quoting) quoting = null
      else if (editingChar) editingChar = null
      else if (picking) picking = null
      else if (looking) looking = null
      else if (noting) noting = null
      else if (cornerOpen) cornerOpen = false
      else if (toolbar) closeToolbar()
      else if (tocOpen) tocOpen = false
      else if (drawer) drawer = null
      else if (listOpen) listOpen = false
      else if (searchOpen) closeSearch()
      else if (fullscreen.on) exitFullscreen()
      else if (note) closeNote()
      else if (pageNotes.length && !pageNotesCollapsed && !notesInPage) pageNotesCollapsed = true
      else if (settingsOpen) closeSettings()
      else onBack()
      return
    }
    if (!view) return
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
      e.preventDefault()
      view.goRight()
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
      e.preventDefault()
      view.goLeft()
    }
  }
</script>

<!-- Mouse side buttons (3 = back, 4 = forward) navigate like Alt+Left / Alt+Right. -->
<svelte:window
  onkeydown={onKey}
  onfocusin={holdPage}
  onfocusout={() => setTimeout(releasePage, 300)}
  onresize={onResize}
  onmousedown={(e) => host?.contains(e.target as Node) && panStart(e)}
  oncontextmenu={panMenu}
  onmousemove={(e) => {
    panMove(e)
    if (drag) {
      pointer = { x: e.clientX, y: e.clientY } // the drag has left the book's frame
      if (e.buttons === 1) updateSelection()
    }
  }}
  onmouseup={(e) => {
    if (e.button === 2) panEnd()
    endDrag() // a selection drag that ended outside the book
    if (e.button === 3 || e.button === 4) {
      e.preventDefault()
      if (e.button === 3) view?.history.back()
      else view?.history.forward()
    }
  }}
/>

<!-- The book's name is in the bar at the bottom. -->
{#snippet searchLine()}
  <SearchBar
    query={searchQuery}
    {results}
    {searching}
    at={searchAt}
    {listOpen}
    matchCase={searchCase}
    wholeWords={searchWords}
    onOptions={setSearchOptions}
    onSubmit={submitSearch}
    onStep={stepMatch}
    onPick={goToMatch}
    onToggleList={() => (listOpen = !listOpen)}
    onClose={closeSearch}
  />
{/snippet}

<!-- Searching on a phone or in a narrow window takes the whole bar. -->
<TitleBar brand={false} reveal={titleUp} overlay fullscreenButton={false} onleave={armHide} middle={searchFillsBar ? searchLine : undefined}>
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
    {#if fixedLayout && !isMobile && !searchOpen}
      <div class="zoom" role="group" aria-label={t('reader.zoom')}>
        <button class="ghost nav" onclick={() => zoomSteps(-3)} title="{t('reader.zoomOut')} (Ctrl+−)" aria-label={t('reader.zoomOut')}>
          <Icon name="minus" size={18} />
        </button>
        <button class="ghost pct" onclick={resetZoom} title="{t('reader.fit')} (Ctrl+0)" aria-label={t('reader.fit')}>{zoomPercent}%</button>
        <button class="ghost nav" onclick={() => zoomSteps(3)} title="{t('reader.zoomIn')} (Ctrl++)" aria-label={t('reader.zoomIn')}>
          <Icon name="plus" size={18} />
        </button>
      </div>
    {/if}
    {#if searchOpen}
      {@render searchLine()}
    {:else}
      <button
        class="ghost nav"
        class:on={searchOpen}
        aria-pressed={searchOpen}
        onclick={() => (searchOpen ? closeSearch() : openSearch())}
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
      onclick={() => (aloud = !aloud)}
      title={t('reader.readAloud')}
      aria-label={t('reader.readAloud')}
    >
      <Icon name="listen" />
    </button>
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
      <Icon name="bookmark" filled={bookmarked} />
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
</TitleBar>
<div
  class="stage"
  role="presentation"
  bind:this={stage}
  onpointermove={onStageMove}
>
  <!-- Clicks on the page margins reach us here; clicks on the text arrive via the iframe handler. -->
  <!-- The running head: the chapter being read, above the page. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (keys have their own) -->
  <header class="chapter" class:beside-clock={fullscreen.on && settings.fullscreenInfo} onpointerdown={() => (headPressedAt = performance.now())} onclick={onHeadTap}>{chapter}</header>
  <!-- "corner": as at the bookmark's, the mouse resting here does not bring the title bar over it. -->
  <button class="corner theme-corner" aria-label={t('reader.lightDark')} title={t('reader.lightOrDark')} onclick={toggleTheme}></button>
  <div class="pull" class:ready={pullReady} class:settling={!pulling} style:height="{pull}px" aria-hidden="true">
    <span class="pull-tag"><Icon name="bookmark" filled={bookmarked !== pullReady} size={18} /></span>
    <span>{pullReady ? (bookmarked ? t('reader.releaseRemove') : t('reader.releaseAdd')) : bookmarked ? t('reader.pullRemove') : t('reader.pullAdd')}</span>
  </div>
  {#if here}
    <BookmarkCorner
      {bookmarked}
      name={pageBookmarks[0]?.name || pageBookmarks[0]?.label || t('notes.bookmark')}
      bind:open={cornerOpen}
      onAdd={() => bookmarkPage(false)}
      onAddNamed={addNamedFromCorner}
      onTap={tapMiddle}
      onRename={renameFromCorner}
      onRemove={() => bookmarkPage(false)}
    />
  {/if}
  <div
    class="reader"
    bind:this={bookArea}
    class:settling={!pulling}
    class:aloud
    style:flex={held ? 'none' : undefined}
    style:height={held ? `${held.height}px` : undefined}
    style:transform={pull ? `translateY(${pull}px)` : undefined}
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget || (e.target as Element).tagName === 'FOLIATE-VIEW') onZoneClick(e.clientX)
    }}
  >
    <div
      class="host"
      class:sheet={settings.theme === 'book' && settings.layout !== 'scroll' && !fixedBook}
      class:two={settings.layout === 'double'}
      style:--cols={settings.layout === 'double' ? 2 : 1}
      style:--max-inline={marginValues(settings.margins).maxInlineSize}
      style:--page-gap={marginValues(settings.margins).gap}
      bind:this={host}
    ></div>
  </div>
  {#if pageNotes.length && !pageNotesCollapsed && !note && !notesInPage}
    <aside
      class="page-notes"
      class:aloud
      class:sheet={onSheet}
      style:--cols-set={settings.layout === 'double' ? 2 : 1}
      style:--max-inline={marginValues(settings.margins).maxInlineSize}
      style:--page-gap={marginValues(settings.margins).gap}
      style:--fn-gap={footnoteMargins.gap}
      style:--fn-max={settings.layout === 'double'
        ? `calc(${footnoteMargins.maxInlineSize} * 2 - ${footnoteMargins.gap})`
        : `calc(${footnoteMargins.maxInlineSize} - ${footnoteMargins.gap})`}
      style:font-family={FONTS.find((f) => f.id === settings.font)?.stack ?? 'Georgia, serif'}
      style:font-size="{notesFont}px"
      aria-label={t('reader.footnote')}
    >
      <div class="page-notes-inner">
        <ol>
          {#each pageNotes as fn (fn.key)}
            <li>
              <button type="button" class="fn-item" title={t('reader.goToNote')} onclick={() => view?.goTo(fn.href)}>
                <span class="fn-ref">{fn.marker}</span>
                <span class="fn-text">{fn.text}</span>
              </button>
            </li>
          {/each}
        </ol>
        <button type="button" class="fn-hide" aria-label={t('reader.closeNote')} title="{t('reader.closeNote')} (Esc)" onclick={() => (pageNotesCollapsed = true)}>
          <Icon name="close" size={14} />
        </button>
      </div>
    </aside>
  {/if}
  {#if error}<p class="error">{error}</p>{/if}
  {#if fullscreen.on && settings.fullscreenInfo}<StatusClock />{/if}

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

  {#if drawer}
    <AnnotationsPanel
      tab={drawer}
      bookmarks={sortedBookmarks}
      highlights={sortedHighlights}
      {bookmarked}
      {renameCfi}
      {pageOf}
      onRename={rename}
      onRenameShown={() => (renameCfi = null)}
      onToggleBookmark={toggleBookmark}
      onJump={jumpTo}
      onDeleteBookmark={removeBookmark}
      onDeleteHighlight={removeHighlightAt}
      onEditNote={(cfi) => (noting = highlights.find((h) => h.cfi === cfi) ?? null)}
      onShareHighlight={(h) => (quoting = h.text)}
      characters={sortedCharacters}
      onAddCharacter={(name) => (editingChar = { character: newCharacter(name), isNew: true, quote: '' })}
      onEditCharacter={(c) => (editingChar = { character: c, isNew: false, quote: '' })}
    />
  {/if}
  {#if aloud && openView()}
    <div class="aloud-slot" class:hidden={controlsVisible}>
      {#if openView()!.mediaOverlay && !synthetic}
        <Narration
          bind:this={narrator}
          view={openView()!}
          startAt={aloudFrom}
          onClose={() => ((aloud = false), (aloudFrom = null))}
          onSwitch={(from) => ((aloudFrom = from), (synthetic = true))}
        />
      {:else}
        <ReadAloud
          bind:this={player}
          view={openView()!}
          startAt={aloudFrom}
          onClose={() => ((aloud = false), (aloudFrom = null))}
          onSwitch={openView()!.mediaOverlay ? (from) => ((aloudFrom = from), (synthetic = false)) : undefined}
        />
      {/if}
    </div>
  {/if}
  <div class="note" class:open={!!note} class:raised={controlsVisible} aria-hidden={!note} role="region" aria-label={t('reader.note')}>
    <div class="note-head">
      <span class="note-label">{note?.label ?? ''}</span>
      <button class="ghost" onclick={goToNote}>{t('reader.goToNote')}</button>
      <button class="close" aria-label={t('reader.closeNote')} onclick={closeNote}><Icon name="close" size={16} /></button>
    </div>
    <div class="note-body" bind:this={noteHost}></div>
  </div>
  <footer class:faded={controlsVisible}>
    {#if pageNotes.length && pageNotesCollapsed && !note && !notesInPage}
      <button type="button" class="fn-pill" onclick={() => (pageNotesCollapsed = false)}>
        {pageNotes.map((n) => `[${n.marker}]`).join(' ')}
      </button>
    {/if}
    <span class="num">{formatPage(page)}</span>
    <span class="num pct">{formatPercent(page)}</span>
  </footer>

  <div
    class="controls"
    bind:this={controlsEl}
    class:visible={controlsVisible}
    class:settings={settingsOpen}
    role="toolbar"
    tabindex="-1"
    aria-label={t('reader.controls')}
    aria-hidden={!controlsVisible}
    onpointerenter={() => {
      hovering = true
      clearTimeout(hideTimer)
    }}
    onpointerleave={() => {
      hovering = false
      armHide()
    }}
  >
    <div class="labels">
      <div class="side left">
      <div class="hist">
        <button disabled={!canGoBack} onclick={() => view?.history.back()} title="{t('reader.goBackTitle')} (Alt+Left)" aria-label={t('reader.goBack')}>
          <Icon name="undo" size={16} />
        </button>
        <button disabled={!canGoForward} onclick={() => view?.history.forward()} title="{t('reader.goForwardTitle')} (Alt+Right)" aria-label={t('reader.goForward')}>
          <Icon name="redo" size={16} />
        </button>
      </div>
      <div class="about" title={book.author ? `${book.author} - ${book.title}` : book.title}>
        <span class="book-title">{book.title}</span>
        {#if book.author}<span class="book-author">{book.author}</span>{/if}
      </div>
      </div>
      <div class="track-slot">
        <ProgressBar
          value={position}
          {ticks}
          onScrub={(v) => (scrub = v)}
          onSeek={seek}
        />
      </div>
      <div class="side right">
      {#if hoverShown || scrub !== null}
        <span class="num">{formatPage(previewPage ?? page)}</span>
        <span class="num pct">{formatPercent(previewPage ?? page)}</span>
      {/if}
      <button
        class="aa"
        class:active={settingsOpen}
        aria-label={t('reader.settings')}
        aria-expanded={settingsOpen}
        title={t('reader.settingsTitle')}
        onclick={() => {
          settingsOpen = !settingsOpen
          armHide()
        }}
      >
        <Icon name="gear" size={18} />
      </button>
      </div>
    </div>
    {#if settingsOpen}<SettingsPanel {fixedLayout} pdf={book.format === 'pdf'} />{/if}
  </div>
</div>

<!-- A touch selection's handles (phones, see onTouchSelection). Both stay in the page while the selection is on, so a
     dragged one keeps the finger even when the other end is on another page. -->
{#if handles}
  {#each ENDS as which (which)}
    {@const spot = handles[which]}
    <div
      class="handle {which}"
      style:visibility={spot ? 'visible' : 'hidden'}
      style:left="{spot?.x ?? 0}px"
      style:top="{spot?.bottom ?? 0}px"
      role="presentation"
      onpointerdown={(e) => grabHandle(which, e)}
      onpointermove={dragHandle}
      onpointerup={releaseHandle}
      onpointercancel={releaseHandle}
    ></div>
  {/each}
{/if}

{#if toolbar}
  <HighlightToolbar
    anchor={toolbar.anchor}
    mode={toolbar.mode}
    style={toolbar.style}
    color={toolbar.color}
    onStyle={chooseStyle}
    onColor={chooseColor}
    note={toolbar.mode === 'edit' ? (highlights.find((h) => h.cfi === toolbar?.cfi)?.note ?? '') : ''}
    onNote={writeNote}
    onCopy={copySelection}
    onRead={readSelection}
    onSearch={searchSelection}
    onTranslate={translateSelection}
    onQuote={shareQuoteSelection}
    onCharacter={settings.characters ? addCharacter : undefined}
    who={selectedWho}
    onDelete={removeHighlight}
  />
{/if}

{#if picking}
  <CharacterSheet
    {characters}
    words={picking.words}
    {pageOf}
    onAdd={startCharacter}
    onEdit={(c) => (editingChar = { character: c, isNew: false, quote: '' })}
    onAlias={(c, w) => storeCharacter(withAlias(c, w))}
    onPassage={addPassage}
    onJump={(cfi) => ((picking = null), jumpTo(cfi))}
    onClose={() => (picking = null)}
  />
{/if}
{#if editingChar}
  {@const c = editingChar.character}
  <CharacterDialog
    character={c}
    isNew={editingChar.isNew}
    quote={editingChar.quote}
    onSave={storeCharacter}
    onDelete={editingChar.isNew ? undefined : () => removeCharacter(c.id)}
    onCancel={() => (editingChar = null)}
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

{#if looking}
  <LookupSheet words={looking.words} language={looking.language} onClose={() => (looking = null)} />
{/if}

{#if noting}
  <NoteDialog quote={noting.text} initial={noting.note ?? ''} onSave={saveNote} onCancel={() => (noting = null)} />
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
  /* A narrow window (down to the smallest, 480 px): the same, closer together. */
  @media (max-width: 720px) {
    .zoom { margin-right: 0.15rem; }
    .zoom :global(.ghost.nav) { width: 28px; padding: 0; }
    .zoom .pct { min-width: 2.6rem; padding: 0; font-size: 0.75rem; }
  }
  /* The chapter name above the page and the status line under it each take --footer-h, so the margin above the text and
     below it come out equal. */
  .stage { --footer-h: 28px; flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; overflow: hidden; }
  .reader { flex: 1; min-height: 0; position: relative; }
  /* Padded clear of the bookmark ribbon in the corner, and of the full screen clock when that is shown. */
  header.chapter {
    height: var(--footer-h); line-height: var(--footer-h); flex-shrink: 0; padding: 0 2.75rem 0 1rem;
    font-size: 0.8rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    user-select: none; -webkit-user-select: none; /* holding it must not select the chapter's name */
  }
  header.chapter.beside-clock { padding-right: 9.5rem; }
  .theme-corner, .theme-corner:hover {
    position: absolute; top: 0; left: 0; z-index: 7; width: 96px; height: 52px; padding: 0; border: none;
    background: transparent; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  }
  .host { position: absolute; inset: 0; }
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
  /* Footnotes referenced on the current page: floated over the foot of the stage so .reader never resizes or shifts pagination. */
  .page-notes {
    position: absolute; left: 0; right: 0; bottom: var(--footer-h); z-index: 6;
    box-sizing: border-box; max-height: min(22vh, 148px); overflow-y: auto; overscroll-behavior: contain;
    padding: 0.45rem calc(var(--fn-gap, 7%) / 2) 0.4rem;
    background: color-mix(in srgb, var(--bg) 96%, transparent);
    backdrop-filter: blur(8px);
    border-top: 1px solid color-mix(in srgb, var(--muted) 22%, transparent);
    box-shadow: 0 -8px 24px rgb(0 0 0 / 0.14);
    color: var(--fg);
  }
  .page-notes.aloud { bottom: calc(var(--footer-h) + 52px); }
  /* The Book theme: the notes are the foot of the paper, as in a printed book: on the sheet (same width as in .host.sheet),
     in the paper's own colour and grain, under a thin rule the width of the text. */
  .page-notes.sheet {
    --cols: var(--cols-set); --inset: min(24px, calc(var(--page-gap) * 0.4));
    left: 50%; right: auto; translate: -50% 0; bottom: calc(var(--footer-h) + 22px);
    width: min(calc(100% - 2 * var(--inset)), calc(var(--cols) * var(--max-inline) + var(--page-gap)));
    background-color: var(--bg); background-image: var(--paper-grain);
    backdrop-filter: none; border-top: none; box-shadow: none; border-radius: 0 0 3px 3px;
  }
  .page-notes.sheet.aloud { bottom: calc(var(--footer-h) + 52px + 22px); }
  .page-notes.sheet .page-notes-inner { border-top: 1px solid color-mix(in srgb, var(--fg) 32%, transparent); padding-top: 0.35rem; }
  @media (orientation: portrait) { .page-notes.sheet { --cols: 1; } }
  :global(html.mobile) .page-notes.sheet { --inset: min(6px, calc(var(--page-gap) * 0.4)); bottom: calc(var(--footer-h) + 6px); }
  .page-notes-inner {
    display: flex; align-items: flex-start; gap: 0.4rem; max-width: var(--fn-max, 720px); margin: 0 auto;
  }
  .page-notes ol {
    flex: 1; min-width: 0; list-style: none; margin: 0; padding: 0;
    display: flex; flex-direction: column; gap: 0.25rem;
  }
  .page-notes li { margin: 0; }
  .page-notes .fn-item {
    display: flex; align-items: baseline; gap: 0.45rem; width: 100%; min-height: 0;
    padding: 0.12rem 0.25rem; margin: 0 -0.25rem; border: none; border-radius: 6px;
    background: none; font: inherit; line-height: 1.42; text-align: left; cursor: pointer;
  }
  .page-notes .fn-item:hover { background: color-mix(in srgb, var(--fg) 6%, transparent); }
  .page-notes .fn-ref {
    flex-shrink: 0; font-size: 0.85em; font-weight: 600; font-variant-numeric: tabular-nums;
    color: var(--accent);
  }
  .page-notes .fn-item:hover .fn-ref { text-decoration: underline; text-underline-offset: 2px; }
  .page-notes .fn-text {
    min-width: 0; white-space: pre-line; overflow-wrap: anywhere;
    color: color-mix(in srgb, var(--fg) 84%, var(--bg));
  }
  .page-notes .fn-hide {
    flex-shrink: 0; display: grid; place-items: center; width: 24px; height: 24px; min-height: 0; padding: 0;
    border: none; border-radius: 6px; background: none; color: var(--muted); cursor: pointer;
  }
  .page-notes .fn-hide:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--fg); }
  footer .fn-pill {
    margin-right: auto; min-height: 0; padding: 0.05rem 0.45rem; border: none; border-radius: 999px;
    background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent);
    font: inherit; font-size: 0.75rem; font-weight: 600; font-variant-numeric: tabular-nums; cursor: pointer;
  }
  footer .fn-pill:hover { background: color-mix(in srgb, var(--accent) 22%, transparent); }
  :global(html.mobile) .page-notes { padding: 0.4rem calc(var(--fn-gap, 4%) / 2) 0.35rem; max-height: min(24vh, 150px); }
  :global(html.mobile) .page-notes .fn-hide { width: 32px; height: 32px; }
  /* What a pull down on the page will do, in the space it opens above the page. */
  .pull {
    position: absolute; top: var(--footer-h); left: 0; right: 0; z-index: 2; overflow: hidden;
    display: flex; align-items: center; justify-content: center; gap: 0.4rem;
    color: var(--muted); font-size: 0.8rem; pointer-events: none;
  }
  .pull.settling { transition: height 0.2s ease-out; }
  .pull.ready { color: var(--accent); }
  .pull-tag { display: flex; transition: transform 0.15s; }
  .pull.ready .pull-tag { transform: scale(1.2); }
  footer { display: flex; align-items: center; justify-content: flex-end; gap: 1rem; height: var(--footer-h); flex-shrink: 0; padding: 0 1rem; font-size: 0.8rem; color: var(--muted); }
  .num { font-variant-numeric: tabular-nums; }
  .pct { min-width: 3.5em; text-align: right; }
  .error { position: absolute; top: 0.5rem; left: 1rem; right: 1rem; z-index: 5; margin: 0; color: var(--danger); }
  /* The note panel covers the footer. It is always laid out (just invisible)
     so its view has a real size to load into. */
  .note {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 8; height: 200px;
    display: flex; flex-direction: column;
    background: var(--bg); border-top: 1px solid color-mix(in srgb, var(--muted) 25%, transparent);
    box-shadow: 0 -10px 28px rgb(0 0 0 / 0.1);
    visibility: hidden; opacity: 0; transform: translateY(12px);
    transition: opacity 150ms ease, transform 150ms ease, bottom 150ms ease, visibility 0s 150ms;
  }
  .note.open { visibility: visible; opacity: 1; transform: none; transition-delay: 0s; }
  .note.raised { bottom: 72px; } /* stay clear of the controls bar */
  /* The read aloud player floats above the page numbers, and above the controls bar when that is up. */
  /* It stays where it is: the bottom bar, when it comes up, takes its place for a moment rather than pushing it. */
  .aloud-slot { position: absolute; left: 0; right: 0; bottom: calc(var(--footer-h) - 4px); z-index: 30; pointer-events: none; transition: opacity 160ms ease; }
  .aloud-slot.hidden { opacity: 0; }
  .aloud-slot.hidden :global(.aloud) { pointer-events: none; }
  .aloud-slot :global(.aloud) { pointer-events: auto; }
  .note-head { display: flex; align-items: center; gap: 0.5rem; padding: 0.35rem 0.75rem 0.1rem 1rem; }
  .note-label { flex: 1; font-size: 0.7rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
  .note-head .close {
    display: grid; place-items: center; width: 26px; height: 26px; padding: 0; border: none; border-radius: 7px;
  }
  .note-head .close:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--fg); }
  .note-body { flex: 1; min-height: 0; position: relative; }
  footer { transition: opacity 150ms ease; }
  footer.faded { opacity: 0; }

  .controls {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 10;
    padding: 0 0.9rem; /* one slim row, so the last line of text stays free to select */
    background: color-mix(in srgb, var(--bg) 92%, transparent);
    backdrop-filter: blur(10px);
    border-top: 1px solid color-mix(in srgb, var(--muted) 22%, transparent);
    box-shadow: 0 -10px 28px rgb(0 0 0 / 0.08);
    opacity: 0; transform: translateY(10px); pointer-events: none;
    transition: opacity 150ms ease, transform 150ms ease;
  }
  .controls.visible { opacity: 1; transform: none; pointer-events: auto; }
  /* Three parts: history at the left, the progress line exactly in the middle, the page and settings at the right. */
  .labels {
    display: grid; grid-template-columns: minmax(0, 1fr) minmax(200px, 520px) minmax(0, 1fr);
    align-items: center; gap: 0.75rem; height: 38px; font-size: 0.85rem; color: var(--muted);
  }
  .side { display: flex; align-items: center; gap: 0.75rem; min-width: 0; }
  .side.right { justify-content: flex-end; }
  .hist { display: flex; gap: 2px; margin-right: -0.25rem; }
  .hist button {
    display: grid; place-items: center; width: 34px; height: 30px; padding: 0;
    border: none; border-radius: 8px; color: var(--fg);
  }
  .hist button:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
  .hist button:disabled { opacity: 0.3; cursor: default; }
  .track-slot { min-width: 0; }
  .about { flex: 1; display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
  .about span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .book-title { color: var(--fg); font-size: 0.82rem; }
  .book-author { font-size: 0.72rem; }
  .labels .num { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .aa {
    display: grid; place-items: center; width: 36px; height: 30px; padding: 0; margin-right: -6px;
    border: none; border-radius: 8px; color: var(--fg);
  }
  .hist :global(svg) { width: 20px; height: 20px; }
  .aa :global(svg) { width: 22px; height: 22px; }
  .aa:hover, .aa.active { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }

  /* A selection handle: a drop hanging from the end of the selection, its point on the end. The element around it is a bigger,
     invisible target for the finger. Below the controls bar, which covers it while it is up. */
  .handle { position: fixed; z-index: 9; width: 44px; height: 44px; touch-action: none; -webkit-user-select: none; user-select: none; }
  .handle.end { margin-left: -10px; }
  .handle.start { margin-left: -34px; }
  .handle::before { content: ''; position: absolute; top: 0; width: 22px; height: 22px; background: var(--accent); }
  .handle.end::before { left: 10px; border-radius: 0 50% 50% 50%; }
  .handle.start::before { right: 10px; border-radius: 50% 0 50% 50%; }

  /* Phones: full-width bar in two rows (the progress line on its own row, then history, page, text settings) with big buttons. */
  :global(html.mobile) .controls { padding: 0 0.6rem; }
  /* A phone's settings take the room: the progress bar steps aside. */
  :global(html.mobile) .controls.settings .track-slot { display: none; }
  :global(html.mobile) .labels { display: flex; flex-wrap: wrap; height: auto; gap: 0 0.6rem; padding: 0.1rem 0 0.3rem; font-size: 0.95rem; }
  :global(html.mobile) .side { display: contents; }
  :global(html.mobile) .track-slot { order: -1; flex: 1 1 100%; }
  :global(html.mobile) .hist { gap: 0.25rem; margin-right: 0; }
  /* Between the history buttons and the settings one. */
  :global(html.mobile) .about { align-items: center; }
  :global(html.mobile) .about span { max-width: 100%; }
  :global(html.mobile) .book-title { font-size: 0.95rem; }
  :global(html.mobile) .book-author { font-size: 0.8rem; }
  :global(html.mobile) .hist button, :global(html.mobile) .aa { width: 46px; height: 46px; margin: 0; }
  :global(html.mobile) .note.raised { bottom: 120px; }
  /* A narrow window: the arrow alone. */
  @media (max-width: 800px) {
    :global(html:not(.mobile)) .to-library span { display: none; }
  }
  /* A narrow window has no room for three parts side by side: the progress line gets a row of its own, as on a phone. */
  @media (max-width: 640px) {
    :global(html:not(.mobile)) .labels { display: flex; flex-wrap: wrap; height: auto; gap: 0 0.6rem; padding: 0.15rem 0 0.25rem; }
    :global(html:not(.mobile)) .side { display: contents; }
    :global(html:not(.mobile)) .track-slot { order: -1; flex: 1 1 100%; }
    :global(html:not(.mobile)) .hist { margin-right: 0; }
  }
</style>
