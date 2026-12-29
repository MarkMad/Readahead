<script lang="ts">
  import { t } from '../i18n'
  import { invoke } from '@tauri-apps/api/core'
  import { onDestroy, onMount } from 'svelte'
  import Icon, { type IconName } from '../ui/Icon.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import Dialog from '../ui/Dialog.svelte'
  import { isMobile } from '../platform/platform'
  import { isLetter } from '../platform/keys'
  import type { Book } from '../library/library'
  import { forgetText } from '../library/bookText'
  import CodeEditor from './CodeEditor.svelte'
  import BookToolbar from './BookToolbar.svelte'
  import PaneLine from './PaneLine.svelte'
  import FootnoteDialog from './FootnoteDialog.svelte'
  import {
    DETAILS_FORMATS,
    addFile,
    chapterName,
    folderFor,
    freePath,
    isEssential,
    listed,
    newChapter,
    openBook,
    removeFile,
    resolvePath,
    saveBook,
    tocOf,
    writeDetails,
    type BookFile,
    type EditableBook,
    type FileKind,
    type TocEntry,
    renameFile,
  } from './bookFiles'
  import { mergeInto, relinkSplit } from './chapters'
  import { addNote, inNote, isJump, labelOf, markerAt, noteAt, noteOf, readNote, removeNote, typedParagraphs, wordsStart, writeNote } from './footnotes'
  import { buildPreview, paragraphAt, putBack, Resources, type Preview } from './preview'
  import {
    BookHistory,
    EMPTY_FORMAT,
    applyAlign,
    applyBlock,
    applyInline,
    applyLink,
    applyList,
    countInXhtmlText,
    countWords,
    dropCopiedIds,
    epubHref,
    findInBody,
    insertImage,
    insertRule,
    keepStyles,
    prepareBookView,
    putBodyBack,
    readFormat,
    removeLink,
    replaceAllInBody,
    replaceInXhtmlText,
    replaceMatch,
    resolveChapterHref,
    restoreRange,
    sanitizePaste,
    saveRange,
    serializeWithProlog,
    selectMatch,
    splitBodyAtRange,
    type AlignKind,
    type BlockTag,
    type FindMatch,
    type FormatState,
    type InlineKind,
  } from './bookView'
  import type { Lang } from './codemirror'

  // Editing a book's files with both a full WYSIWYG Book View (for EPUB chapters, like Sigil's Book View)
  // and a Code View with live preview. Desktop switches between Book, Split (code + book), and Code;
  // mobile switches between Files, Code, and Book tabs.
  //
  // Supports replacing the book in the library, saving named version checkpoints, restoring older versions
  // or the original file, saving as a new book copy in the library, exporting to disk, replacing from a
  // file on disk, and finding/replacing within a chapter or across every chapter in the book.
  type EditorViewMode = 'book' | 'split' | 'code'

  interface BookVersion {
    id: string
    label: string
    savedAt: number
    size: number
  }

  let { book, onClose, onSaved }: { book: Book; onClose: () => void; onSaved: () => void } = $props()

  const storedView = localStorage.getItem('rh.editorView')
  let view = $state<EditorViewMode>(storedView === 'book' || storedView === 'split' || storedView === 'code' ? storedView : 'book')

  let ebook = $state.raw<EditableBook | null>(null)
  let problem = $state('')
  /** Bumped on every change to a file's text, which the book's files do not tell by themselves. */
  let rev = $state(0)
  let current = $state.raw<BookFile | null>(null)
  /** The chapter last opened: what a style is previewed on. */
  let chapter = $state.raw<BookFile | null>(null)
  let tab = $state<'files' | 'text' | 'preview'>('preview')
  let saving = $state(false)
  let note = $state('')
  let wasEdited = $state(false)
  let confirm = $state<'leave' | 'restore' | 'merge' | null>(null)
  /** The left side: the book's files, or its table of contents. */
  let side = $state<'files' | 'toc'>('files')
  /** The files asked about, to delete them. */
  let deleting = $state.raw<BookFile[] | null>(null)
  /** The file being renamed, and the name typed for it. */
  let renaming = $state.raw<BookFile | null>(null)
  let newName = $state('')
  // Picking files (a phone: hold one to start; a computer has a pencil and a bin on each instead). Back or ✕ stops.
  let picking = $state(false)
  let picked = $state.raw(new Set<string>())
  let naming = $state<string | null>(null)
  let adder: HTMLInputElement
  let imageAdder: HTMLInputElement
  let replacer: HTMLInputElement
  let originals = new Map<string, string>()
  let res = $state.raw<Resources | null>(null)
  let code = $state<CodeEditor>()
  let toolbar = $state<BookToolbar>()

  // ---- Save menu, versions, save-as-new-book ------------------------------------------------------------------------
  let saveMenuOpen = $state(false)
  let saveMenuEl = $state<HTMLElement>()
  let versions = $state<BookVersion[]>([])
  let versionsOpen = $state(false)
  let versionDialog = $state<{ label: string } | null>(null)
  let copyDialog = $state<{ title: string; bytes?: Uint8Array } | null>(null)
  /** True when the book was loaded from a version or external file and differs from the saved library copy. */
  let replacedBuffer = $state(false)
  /** A file taken away is a change to save, though no text changed. */
  let deletedSome = $state(false)

  // ---- Book View state ----------------------------------------------------------------------------------------------
  let format = $state<FormatState>({ ...EMPTY_FORMAT })
  let savedRange: Range | null = null
  /** The exact file currently mounted in the Book View iframe, so edits always flush to the right file. */
  let bookFile: BookFile | null = null
  /** Original & normalized XHTML at the moment Book View loaded, so undoing back to start leaves zero diff. */
  let bookBaseline: { file: BookFile; original: string; normalized: string } | null = null
  let bookDirty = false
  /** The open chapter's undo and redo. */
  let bookHistory: BookHistory | null = null
  let syncTimer = 0
  /** The exact text last flushed from Book View, so the preview effect does not reload the iframe over our cursor. */
  let lastSyncedText = ''
  let focusInCode = false
  let pastePlain = false
  let wasPreviewVisible = false
  let chapterWords = $state(0)

  // Book View Find & Replace bar
  let findOpen = $state(false)
  let findQuery = $state('')
  let replaceText = $state('')
  let matchCase = $state(false)
  let allChapters = $state(false)
  let findMatches = $state.raw<FindMatch[]>([])
  let matchIndex = $state(0)
  let totalMatches = $state(0)
  /** When stepping across chapters in All-Chapters Find, select first/last match once the target chapter loads. */
  let pendingFindJump: 'first' | 'last' | null = null

  // Book View Link & Image dialogs
  let linkDialog = $state<{ href: string; text: string; existing: boolean } | null>(null)
  let imageDialog = $state<{ path: string; alt: string } | null>(null)
  /** The footnote being written or changed; `marker` is its marker in the page, `file` where it is when not in this chapter. */
  let noteDialog = $state.raw<{ title: string; words: HTMLElement[]; marker?: Element; file?: BookFile; id?: string } | null>(null)
  let inMarker = $state(false)
  /** The marker a click went to a note from, to go back to: its chapter, and which of the links there it is. */
  let cameFrom = $state.raw<{ file: BookFile; link: number } | null>(null)
  /** Where to go once the chapter being opened is in the page. */
  let landing: { id: string } | { link: number } | null = null
  let jumpTimer = 0

  onMount(load)
  onDestroy(() => {
    clearTimeout(syncTimer)
    clearTimeout(previewTimer)
    clearTimeout(jumpTimer)
    res?.dispose()
  })

  function setView(next: EditorViewMode) {
    flushBookView()
    view = next
    localStorage.setItem('rh.editorView', next)
    if (next === 'code') findOpen = false
  }

  function toggleBookCode() {
    if (isMobile) {
      flushBookView()
      tab = tab === 'text' ? 'preview' : 'text'
    } else {
      setView(view === 'code' ? 'book' : 'code')
    }
  }

  /** Effective desktop pane mode: CSS falls back to Split when Book is selected, other XML falls back to Code. */
  const effectiveView = $derived.by((): EditorViewMode => {
    if (view !== 'book' || !current) return view
    if (current.kind === 'style') return 'split'
    if (current.kind === 'other') return 'code'
    return 'book'
  })
  const showCodePane = $derived(effectiveView !== 'book')
  const showPreviewPane = $derived(effectiveView !== 'code')

  // ---- the panes' widths (a computer) --------------------------------------------------------------------------------

  /** The list of files in pixels, and the code's part of what is left beside it. */
  const EVEN = { files: 250, code: 0.5 }
  let sizes = $state({ ...EVEN, ...storedSizes() })
  function storedSizes(): Partial<typeof EVEN> {
    try {
      const { files, code } = JSON.parse(localStorage.getItem('rh.editorPanes') ?? '{}')
      return { ...(files >= 170 && files <= 520 && { files }), ...(code > 0 && code < 1 && { code }) }
    } catch {
      return {}
    }
  }
  const keepSizes = () => localStorage.setItem('rh.editorPanes', JSON.stringify(sizes))
  /** In a small window the list takes no more than this, whatever width it was given. */
  const filesWidth = $derived(`min(${sizes.files}px, 40%)`)
  const filesIn = (width: number) => Math.min(sizes.files, width * 0.4)
  function sizeFiles(x: number, width: number) {
    sizes.files = Math.round(Math.max(170, Math.min(x, 520, width * 0.4)))
  }
  function sizeCode(x: number, width: number) {
    const rest = width - filesIn(width)
    const least = Math.min(0.5, 260 / rest)
    sizes.code = Math.max(least, Math.min(1 - least, (x - filesIn(width)) / rest))
  }

  async function refreshVersions() {
    try {
      versions = await invoke<BookVersion[]>('list_book_versions', { id: book.id })
    } catch {
      versions = []
    }
  }

  function loadBytesIntoEditor(bytes: Uint8Array, markDirty: boolean) {
    const opened = openBook(bytes, book.format)
    res?.dispose()
    res = new Resources(opened)
    if (!markDirty) {
      originals = new Map(opened.files.map((f) => [f.path, f.text ?? '']))
      deletedSome = false
      replacedBuffer = false
    } else {
      replacedBuffer = true
    }
    lastSyncedText = ''
    lastShown = null
    ebook = opened
    rev++
    const first = listed(opened).find((f) => f.kind === 'text') ?? opened.files[0] ?? null
    open(first)
  }

  async function load() {
    problem = ''
    try {
      const bytes = new Uint8Array(await invoke<ArrayBuffer>('read_library_book', { id: book.id }))
      loadBytesIntoEditor(bytes, false)
      wasEdited = await invoke<boolean>('book_was_edited', { id: book.id })
      await refreshVersions()
    } catch (e) {
      problem = t('editor.cantOpen', { error: String(e) })
    }
  }

  const groups = $derived.by(() => {
    void rev
    if (!ebook) return []
    const order: FileKind[] = ['text', 'style', 'image', 'font', 'other']
    const files = listed(ebook)
    return order.map((kind) => ({ kind, files: files.filter((f) => f.kind === kind) })).filter((g) => g.files.length)
  })
  const images = $derived.by(() => {
    void rev
    return ebook ? listed(ebook).filter((f) => f.kind === 'image') : []
  })
  const changed = $derived.by(() => {
    void rev
    return new Set(ebook?.files.filter((f) => !originals.has(f.path) || (f.text != null && f.text !== originals.get(f.path))).map((f) => f.path) ?? [])
  })
  const hasUnsaved = $derived(changed.size > 0 || deletedSome || replacedBuffer)

  const toc = $derived.by(() => {
    void rev
    try {
      return ebook ? tocOf(ebook) : []
    } catch {
      return []
    }
  })

  /** The open file's text: a file's text changes in place, so this follows `rev`. */
  const currentText = $derived.by(() => {
    void rev
    return current?.text ?? null
  })
  /** The entry of the contents last opened. */
  let atEntry = $state.raw<TocEntry | null>(null)
  /** A chapter's name in the list of files: its title in the book's contents, when it has one. */
  const tocNames = $derived(new Map([...toc].reverse().map((e) => [e.path, e.label])))

  /** Where the preview goes once the chapter is in it. */
  let pendingTarget: string | null = null
  function openAt(entry: TocEntry) {
    atEntry = entry
    const file = ebook?.files.find((f) => f.path === entry.path)
    if (!file) return
    if (file === shown && frame?.contentDocument && !editing) {
      if (isMobile) tab = 'preview'
      scrollTo(entry.target)
      return
    }
    pendingTarget = entry.target ?? ''
    open(file)
  }
  function scrollTo(target: string | null) {
    const doc = frame?.contentDocument
    if (!doc) return
    const el = target ? doc.querySelector(target) : null
    if (el) el.scrollIntoView({ block: 'start' })
    else frame!.contentWindow?.scrollTo(0, 0)
  }

  // ---- adding and taking away files ---------------------------------------------------------------------------------

  function addChapter() {
    flushBookView()
    const title = naming?.trim() || t('editor.untitled')
    naming = null
    if (!ebook) return
    // Latin letters only: some readers cannot open a book whose file names have others.
    const slug = title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'chapter'
    const path = freePath(ebook, folderFor(ebook, 'text'), `${slug}.xhtml`)
    const file = addFile(ebook, path, newChapter(ebook, path, title), chapter?.path)
    rev++
    open(file)
  }

  async function addFromDisk(e: Event) {
    const input = e.target as HTMLInputElement
    const picked = Array.from(input.files ?? [])
    input.value = ''
    if (!ebook || !picked.length) return
    let last: BookFile | null = null
    for (const f of picked) {
      const asText = /\.(x?html?|css)$/i.test(f.name)
      const kind: FileKind = /\.(x?html?)$/i.test(f.name) ? 'text' : /\.css$/i.test(f.name) ? 'style' : /\.(ttf|otf|woff2?)$/i.test(f.name) ? 'font' : 'image'
      const path = freePath(ebook, folderFor(ebook, kind), f.name)
      last = addFile(ebook, path, asText ? await f.text() : new Uint8Array(await f.arrayBuffer()), chapter?.path)
    }
    rev++
    say(t('editor.added', { n: picked.length }))
    open(last)
  }

  async function addImageForDialog(e: Event) {
    const input = e.target as HTMLInputElement
    const picked = input.files?.[0]
    input.value = ''
    if (!ebook || !picked) return
    const path = freePath(ebook, folderFor(ebook, 'image'), picked.name)
    addFile(ebook, path, new Uint8Array(await picked.arrayBuffer()))
    rev++
    if (imageDialog) imageDialog = { ...imageDialog, path }
  }

  async function replaceFromDisk(e: Event) {
    const input = e.target as HTMLInputElement
    const picked = input.files?.[0]
    input.value = ''
    if (!picked) return
    try {
      const bytes = new Uint8Array(await picked.arrayBuffer())
      loadBytesIntoEditor(bytes, true)
      say(t('editor.loadedReplacement'))
    } catch (err) {
      say(String(err))
    }
  }

  function deleteFiles() {
    flushBookView()
    const files = deleting ?? []
    deleting = null
    stopPicking()
    if (!ebook || !files.length) return
    for (const f of files) {
      removeFile(ebook, f.path)
      originals.delete(f.path)
    }
    deletedSome = true
    rev++
    if (chapter && files.includes(chapter)) chapter = null
    if ((current && files.includes(current)) || !chapter) open(listed(ebook).find((x) => x.kind === 'text') ?? null)
  }

  function startRename(f: BookFile) {
    flushBookView()
    renaming = f
    newName = f.path.split('/').pop() ?? f.path
  }

  function rename() {
    const f = renaming
    if (!ebook || !f) return
    const name = newName.trim()
    const old = f.path.split('/').pop() ?? f.path
    // The ending stays what it was when it is left out: "chapter-2" for "chapter-1.xhtml" is "chapter-2.xhtml".
    const ext = old.includes('.') ? old.slice(old.lastIndexOf('.')) : ''
    const wanted = name.includes('.') || !ext ? name : name + ext
    const to = renameFile(ebook, f.path, wanted)
    if (!to) return say(t('editor.nameTaken'))
    renaming = null
    stopPicking()
    lastSyncedText = ''
    rev++
    say(t('editor.renamed'))
  }

  // ---- picking files ------------------------------------------------------------------------------------------------

  const canPick = (f: BookFile) => ebook?.format === 'epub' && !isEssential(ebook, f)
  const pickable = $derived.by(() => {
    void rev
    return ebook ? listed(ebook).filter(canPick) : []
  })
  const pickedFiles = $derived(pickable.filter((f) => picked.has(f.path)))

  function togglePick(f: BookFile) {
    if (!canPick(f)) return
    const next = new Set(picked)
    if (next.has(f.path)) next.delete(f.path)
    else next.add(f.path)
    picked = next
  }
  function stopPicking() {
    picking = false
    picked = new Set()
  }
  const pickAll = () => (picked = pickedFiles.length === pickable.length ? new Set() : new Set(pickable.map((f) => f.path)))

  // A hold on a file starts picking, with it picked; the tap that ends the hold does nothing more.
  let holdTimer = 0
  let held = false
  let holdFrom = { x: 0, y: 0 }
  function holdStart(e: PointerEvent, f: BookFile) {
    held = false
    if (!isMobile || picking || !canPick(f)) return
    holdFrom = { x: e.clientX, y: e.clientY }
    holdTimer = window.setTimeout(() => {
      held = true
      picking = true
      picked = new Set([f.path])
      navigator.vibrate?.(15)
    }, 450)
  }
  function holdMove(e: PointerEvent) {
    if (holdTimer && Math.hypot(e.clientX - holdFrom.x, e.clientY - holdFrom.y) > 10) holdEnd()
  }
  function holdEnd() {
    clearTimeout(holdTimer)
    holdTimer = 0
  }
  function tapFile(f: BookFile) {
    if (held) return void (held = false)
    if (picking) togglePick(f)
    else open(f)
  }

  function open(file: BookFile | null, keepFind = false) {
    flushBookView()
    stopEditing(false)
    if (!keepFind) {
      findOpen = false
      findMatches = []
      matchIndex = 0
    }
    savedRange = null
    format = { ...EMPTY_FORMAT }
    clearTimeout(jumpTimer)
    if (!landing) cameFrom = null
    current = file
    if (file?.kind === 'text') chapter = file
    if (isMobile && file) tab = file.kind === 'text' || file.kind === 'image' || file.kind === 'font' ? 'preview' : 'text'
  }

  function langOf(f: BookFile): Lang {
    if (ebook?.format === 'md') return 'md'
    if (ebook?.format === 'txt') return 'txt'
    if (f.kind === 'style') return 'css'
    if (f.kind === 'text') return 'html'
    return 'xml'
  }

  function typed(text: string) {
    if (!current || current.text === text) return
    lastSyncedText = ''
    current.text = text
    rev++
  }

  // ---- the preview & Book View --------------------------------------------------------------------------------------

  /** What the preview shows: the open chapter, or for a style the chapter last opened. */
  const shown = $derived(current?.kind === 'style' ? chapter : current?.kind === 'text' ? current : null)

  // The chapters in reading order, to step through them under the preview.
  const chapters = $derived.by(() => {
    void rev
    return ebook ? listed(ebook).filter((f) => f.kind === 'text') : []
  })
  const at = $derived(shown ? chapters.indexOf(shown) : -1)
  function step(by: number) {
    const next = chapters[at + by]
    if (!next) return
    open(next, findOpen && allChapters)
    if (isMobile) tab = 'preview'
  }
  let preview = $state.raw<Preview | null>(null)
  let frame = $state<HTMLIFrameElement>()
  let keepScroll: { path: string; y: number } | null = null
  let previewTimer = 0
  let lastShown: BookFile | null = null

  /** True when the rendered pane is an active full-page Book View for an EPUB chapter. */
  const inBookView = $derived(!!shown && preview?.edit === 'book' && (isMobile ? tab === 'preview' : showPreviewPane))

  $effect(() => {
    void rev
    const file = shown
    const visible = showPreviewPane || isMobile
    if (!ebook || !file || !res || !visible) {
      wasPreviewVisible = false
      return
    }
    const justShown = !wasPreviewVisible
    wasPreviewVisible = true
    // Do not reload the iframe when the change came straight from Book View itself.
    if (file === lastShown && lastSyncedText && file.text === lastSyncedText) return
    const now = file !== lastShown || justShown
    lastShown = file
    clearTimeout(previewTimer)
    // At once for another file or when switching back from Code View; while typing in Split View, once typing pauses.
    previewTimer = window.setTimeout(() => rebuild(file), now ? 0 : 350)
  })

  function rebuild(file: BookFile) {
    if (!ebook || !res || editing) return
    const win = frame?.contentWindow
    keepScroll = win && lastBuilt === file.path ? { path: file.path, y: win.scrollY } : null
    lastBuilt = file.path
    bookFile = null
    bookDirty = false
    preview = buildPreview(ebook, file, res)
  }
  let lastBuilt = ''

  function wire() {
    const doc = frame?.contentDocument
    if (!doc || !preview) return
    if (pendingTarget != null) {
      scrollTo(pendingTarget || null)
      pendingTarget = null
    } else if (keepScroll && keepScroll.path === lastBuilt) frame!.contentWindow?.scrollTo(0, keepScroll.y)

    if (preview.edit === 'book' && shown) {
      bookFile = shown
      bookDirty = false
      prepareBookView(doc)
      const origText = shown.text ?? ''
      bookBaseline = { file: shown, original: origText, normalized: putBodyBack(origText, doc.body) ?? origText }
      chapterWords = countWords(doc.body?.textContent ?? '')
      bookHistory = new BookHistory(doc)
      let tidy: (() => void) | null = null
      doc.addEventListener('beforeinput', (e) => {
        // The menu's Undo and Redo, and a phone keyboard's.
        if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
          e.preventDefault()
          undoInBook(e.inputType === 'historyRedo')
          return
        }
        const deletes = e.inputType.startsWith('delete')
        bookHistory?.begin(deletes ? 'delete' : /^insert(Text|CompositionText)$/.test(e.inputType) ? 'type' : '')
        tidy = deletes || !doc.getSelection()?.isCollapsed ? keepStyles(doc) : null
      })
      doc.addEventListener('input', (e) => {
        tidy?.()
        tidy = null
        if ((e as InputEvent).inputType === 'insertParagraph') dropCopiedIds(doc)
        bookHistory?.done()
        bookDirty = true
        chapterWords = countWords(doc.body?.textContent ?? '')
        scheduleBookSync()
        refreshFormat()
        if (findOpen && findQuery) runBookFind(false)
      })
      doc.addEventListener('selectionchange', () => {
        savedRange = saveRange(doc) ?? savedRange
        refreshFormat()
      })
      doc.addEventListener('keyup', () => {
        savedRange = saveRange(doc) ?? savedRange
        refreshFormat()
      })
      doc.addEventListener('mouseup', () => {
        savedRange = saveRange(doc) ?? savedRange
        refreshFormat()
      })
      doc.addEventListener('focusin', () => {
        focusInCode = false
        saveMenuOpen = false
      })
      doc.defaultView?.addEventListener('blur', () => flushBookView())
      doc.addEventListener('paste', onBookPaste)
      doc.addEventListener('click', onBookClick)
      doc.addEventListener('mouseover', (e) => {
        const link = (e.target as Element | null)?.closest?.('a[href]')
        doc.documentElement.classList.toggle('ra-goes', !!link && isJump(link))
      })
      doc.addEventListener('dblclick', (e) => {
        clearTimeout(jumpTimer)
        // (Not by what is selected: that is the word before a raised number, with it.)
        const link = (e.target as Element | null)?.closest?.('a[href]')
        const marker = link && markerAt(rangeIn(link), doc.body)
        if (!marker) return
        e.preventDefault()
        doc.getSelection()?.collapse(marker, marker.childNodes.length)
        openFootnote(marker)
      })
      doc.addEventListener('keydown', keyInBookView)
      refreshFormat()
      const to = landing
      landing = null
      if (to) {
        const el = 'id' in to ? (noteAt(doc, to.id) ?? doc.getElementById(to.id)) : doc.querySelectorAll('a[href]')[to.link]
        if (el) land(el, false)
      }
      if (findOpen && findQuery) {
        const jump = pendingFindJump
        pendingFindJump = null
        runBookFind(true, jump)
      }
      return
    }

    chapterWords = countWords(doc.body?.textContent ?? '')
    if (preview.edit) doc.documentElement.classList.add('ra-can-edit')
    doc.addEventListener('click', (e) => clicked(e, false))
    doc.addEventListener('dblclick', (e) => clicked(e, true))
    doc.addEventListener('keydown', keyInFrame)
  }

  function scheduleBookSync() {
    clearTimeout(syncTimer)
    syncTimer = window.setTimeout(() => flushBookView(), 200)
  }

  function flushBookView() {
    clearTimeout(syncTimer)
    syncTimer = 0
    if (!bookDirty || !bookFile || !frame?.contentDocument?.body) return
    bookDirty = false
    const updated = putBodyBack(bookFile.text ?? '', frame.contentDocument.body)
    if (updated == null) {
      say(t('editor.notPut'))
      return
    }
    // If edits were undone back to the chapter's state when opened, restore the exact original text so no stray diff remains.
    const next = bookBaseline && bookBaseline.file === bookFile && updated === bookBaseline.normalized ? bookBaseline.original : updated
    if (next !== bookFile.text) {
      bookFile.text = next
      lastSyncedText = next
      rev++
    }
  }

  function refreshFormat() {
    const doc = frame?.contentDocument
    if (!doc || preview?.edit !== 'book') return
    format = readFormat(doc)
    inMarker = !!markerAt(saveRange(doc), doc.body)
  }

  function onBookPaste(e: ClipboardEvent) {
    const doc = frame?.contentDocument
    if (!doc || !e.clipboardData) return
    e.preventDefault()
    const asPlain = pastePlain
    pastePlain = false
    const plain = e.clipboardData.getData('text/plain')
    const html = asPlain ? '' : e.clipboardData.getData('text/html')
    bookHistory?.begin()
    const tidy = keepStyles(doc)
    const frag = sanitizePaste(doc, html, plain)
    const box = doc.createElement('div')
    box.append(frag)
    const inserted = doc.execCommand('insertHTML', false, box.innerHTML)
    if (!inserted) {
      const sel = doc.getSelection()
      if (sel?.rangeCount) {
        const range = sel.getRangeAt(0)
        range.deleteContents()
        range.insertNode(sanitizePaste(doc, html, plain))
        range.collapse(false)
      }
    }
    tidy()
    bookHistory?.done()
    bookDirty = true
    chapterWords = countWords(doc.body?.textContent ?? '')
    flushBookView()
    refreshFormat()
  }

  function onBookClick(e: MouseEvent) {
    saveMenuOpen = false
    const target = e.target as Element | null
    if (!target || !ebook) return
    const link = target.closest('a[href]')
    if (link) {
      e.preventDefault()
      // Ctrl/Cmd-click follows an internal chapter link; plain click puts the caret inside to edit its text.
      if (e.ctrlKey || e.metaKey) {
        const href = link.getAttribute('href') ?? ''
        const resolved = shown ? resolveChapterHref(shown.path, href) : null
        if (resolved) {
          const to = ebook.files.find((f) => f.path === resolved)
          if (to) open(to)
        }
      } else if (isJump(link) && !e.shiftKey && !e.altKey && frame?.contentDocument?.getSelection()?.isCollapsed) {
        // A little later, as the click may be the first of two, which open the note in a dialog.
        clearTimeout(jumpTimer)
        if (e.detail < 2) jumpTimer = window.setTimeout(() => follow(link), 260)
      }
      return
    }
    if (effectiveView === 'split' && (e.ctrlKey || e.metaKey)) showInCode(target)
  }

  function keyInBookView(e: KeyboardEvent) {
    if (footnoteKey(e)) return
    // (Ctrl and Alt together is AltGr, which types letters.)
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey
    if (mod && (isLetter(e, 'z') || (isLetter(e, 'y') && !e.shiftKey))) {
      e.preventDefault()
      undoInBook(e.shiftKey || isLetter(e, 'y'))
    } else if (mod && e.shiftKey && isLetter(e, 's')) {
      e.preventDefault()
      openSaveVersionDialog()
    } else if (mod && e.shiftKey && isLetter(e, 'e')) {
      e.preventDefault()
      exportToDisk()
    } else if (mod && isLetter(e, 's')) {
      e.preventDefault()
      save()
    } else if (mod && isLetter(e, 'f')) {
      e.preventDefault()
      openBookFind(false)
    } else if (mod && isLetter(e, 'h')) {
      e.preventDefault()
      openBookFind(true)
    } else if (mod && isLetter(e, 'k')) {
      e.preventDefault()
      openLinkDialog()
    } else if (mod && e.key === 'Enter') {
      e.preventDefault()
      splitChapterHere()
    } else if (mod && e.shiftKey && isLetter(e, 'v')) {
      pastePlain = true
    } else if (mod && !e.shiftKey && (isLetter(e, 'b') || isLetter(e, 'i') || isLetter(e, 'u'))) {
      e.preventDefault()
      runInline(isLetter(e, 'b') ? 'bold' : isLetter(e, 'i') ? 'italic' : 'underline')
    } else if (e.key === 'F2') {
      e.preventDefault()
      toggleBookCode()
    } else if (e.key === 'Escape') {
      if (saveMenuOpen) {
        e.preventDefault()
        saveMenuOpen = false
      } else if (findOpen) {
        e.preventDefault()
        closeBookFind()
      } else if (!confirm && !deleting && !renaming && !linkDialog && !imageDialog && !noteDialog && !versionsOpen && !versionDialog && !copyDialog) {
        e.preventDefault()
        back()
      }
    }
  }

  // ---- Book View toolbar commands -----------------------------------------------------------------------------------

  /** Do a command on the page. `styles`: it is one that sets styles, so what it writes in them stays. */
  function withBookDoc(run: (doc: Document) => void, styles = false) {
    const doc = frame?.contentDocument
    if (!doc || preview?.edit !== 'book') return
    restoreRange(doc, savedRange)
    bookHistory?.begin()
    const tidy = styles ? null : keepStyles(doc)
    run(doc)
    tidy?.()
    bookHistory?.done()
    savedRange = saveRange(doc) ?? savedRange
    bookDirty = true
    chapterWords = countWords(doc.body?.textContent ?? '')
    flushBookView()
    refreshFormat()
  }

  const runBlock = (tag: BlockTag) => withBookDoc((doc) => applyBlock(doc, tag))
  const runInline = (kind: InlineKind) => withBookDoc((doc) => applyInline(doc, kind), true)
  const runAlign = (align: Exclude<AlignKind, ''>) => withBookDoc((doc) => applyAlign(doc, align), true)
  const runList = (kind: 'ul' | 'ol') => withBookDoc((doc) => applyList(doc, kind))
  const runRule = () => withBookDoc((doc) => insertRule(doc))

  function openLinkDialog() {
    const doc = frame?.contentDocument
    if (!doc || preview?.edit !== 'book') return
    savedRange = saveRange(doc) ?? savedRange
    const cur = readFormat(doc)
    const selText = doc.getSelection()?.toString() ?? ''
    linkDialog = { href: cur.linkHref, text: selText, existing: cur.inLink }
  }

  function confirmLink() {
    const dlg = linkDialog
    linkDialog = null
    if (!dlg) return
    withBookDoc((doc) => applyLink(doc, dlg.href, dlg.text))
  }

  function clearLink() {
    linkDialog = null
    withBookDoc((doc) => removeLink(doc))
  }

  function openImageDialog() {
    const doc = frame?.contentDocument
    if (!doc || preview?.edit !== 'book') return
    savedRange = saveRange(doc) ?? savedRange
    imageDialog = { path: images[0]?.path ?? '', alt: '' }
  }

  function confirmImage() {
    const dlg = imageDialog
    imageDialog = null
    if (!dlg || !dlg.path || !shown || !res) return
    const url = res.url(dlg.path)
    if (!url) return
    const rel = epubHref(shown.path, dlg.path)
    withBookDoc((doc) => insertImage(doc, rel, url, dlg.alt))
  }

  /** Ctrl+Alt+F, as in Word; not AltGr+F, which types a letter on some keyboards. */
  function footnoteKey(e: KeyboardEvent): boolean {
    if (!(e.ctrlKey || e.metaKey) || !e.altKey || e.shiftKey || e.getModifierState('AltGraph') || !isLetter(e, 'f')) return false
    e.preventDefault()
    openFootnote()
    return true
  }

  /** Go where a marker leads, or from a note back to its marker. */
  function follow(link: Element) {
    const doc = frame?.contentDocument
    if (!doc?.body.contains(link) || !shown || !ebook) return
    const href = link.getAttribute('href') ?? ''
    let id = href.slice(href.indexOf('#') + 1)
    try {
      id = decodeURIComponent(id)
    } catch {
      /* as it is written */
    }
    const path = href.startsWith('#') ? shown.path : resolveChapterHref(shown.path, href)
    const file = ebook.files.find((f) => f.path === path)
    if (!file?.text) return
    const from = markerAt(rangeIn(link), doc.body) ? { file: shown, link: Array.from(doc.querySelectorAll('a[href]')).indexOf(link) } : null
    if (file === shown) {
      const el = (from && noteAt(doc, id)) ?? doc.getElementById(id)
      if (!el) return
      cameFrom = from
      land(el)
      return
    }
    landing = { id }
    open(file)
    cameFrom = from
  }
  function rangeIn(el: Element): Range {
    const range = el.ownerDocument.createRange()
    range.selectNodeContents(el)
    return range
  }

  function goBack() {
    const to = cameFrom
    cameFrom = null
    if (!to || !ebook?.files.includes(to.file)) return
    if (to.file === shown) {
      const el = frame?.contentDocument?.querySelectorAll('a[href]')[to.link]
      if (el) land(el)
      return
    }
    landing = { link: to.link }
    open(to.file)
  }

  /** Bring a note or a marker into sight, lit for a moment, with the cursor at its words, or after it. */
  function land(el: Element, smooth = true) {
    const doc = el.ownerDocument
    el.scrollIntoView({ block: 'center', behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' })
    // (An animation, not a class: nothing of it gets into the chapter.)
    el.animate([{ backgroundColor: 'rgb(245 197 66 / 0.55)' }, { backgroundColor: 'rgb(245 197 66 / 0)' }], { duration: 1600, easing: 'ease-in' })
    const range = doc.createRange()
    const words = el.closest('a') ? null : wordsStart(el)
    if (words) range.setStart(...words)
    else range.setStartAfter(el.closest('a') ?? el)
    range.collapse(true)
    if (!isMobile) doc.body.focus({ preventScroll: true })
    const sel = doc.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
    savedRange = saveRange(doc) ?? savedRange
    refreshFormat()
  }

  /** At a marker, its note, wherever in the book it is; elsewhere, a new one. */
  function openFootnote(at?: Element) {
    const doc = frame?.contentDocument
    if (!doc?.body || preview?.edit !== 'book' || !shown || !ebook) return
    savedRange = saveRange(doc) ?? savedRange
    const marker = at ?? markerAt(savedRange, doc.body)
    if (!marker) {
      if (!savedRange || inNote(savedRange, doc.body)) return say(t('editor.footnoteNotHere'))
      noteDialog = { title: t('editor.footnoteNew'), words: [] }
      return
    }
    const title = t('editor.footnoteN', { n: labelOf(marker) })
    const here = noteOf(marker)
    if (here) {
      const words = readNote(here, document)
      if (words) noteDialog = { title, words, marker }
      else here.scrollIntoView({ block: 'center' })
      return
    }
    // In a file of its own, or in one with the book's other notes.
    const href = marker.getAttribute('href') ?? ''
    const path = resolveChapterHref(shown.path, href)
    const file = path && path !== shown.path ? ebook.files.find((f) => f.path === path) : null
    if (!file?.text) return
    let id = href.slice(href.indexOf('#') + 1)
    try {
      id = decodeURIComponent(id)
    } catch {
      /* as it is written */
    }
    const other = new DOMParser().parseFromString(file.text, 'application/xml')
    const note = other.getElementsByTagName('parsererror')[0] ? null : noteAt(other, id)
    const words = note && readNote(note, document)
    if (words) noteDialog = { title, words, file, id }
    else {
      pendingTarget = `[id="${CSS.escape(id)}"]`
      open(file)
      say(t('editor.footnoteOpened'))
    }
  }

  /** Back to the text, with the cursor where it was: else what is typed next goes nowhere. */
  function closeFootnote() {
    noteDialog = null
    const doc = frame?.contentDocument
    if (!doc?.body || preview?.edit !== 'book') return
    doc.body.focus({ preventScroll: true })
    restoreRange(doc, savedRange)
  }

  function saveFootnote(box: HTMLElement) {
    const dlg = noteDialog
    noteDialog = null
    if (!dlg) return
    if (dlg.file) {
      const other = new DOMParser().parseFromString(dlg.file.text ?? '', 'application/xml')
      const note = noteAt(other, dlg.id ?? '')
      if (!note || !writeNote(note, typedParagraphs(box, other))) return say(t('editor.notPut'))
      dlg.file.text = serializeWithProlog(other, dlg.file.text ?? '')
      rev++
      closeFootnote()
      return
    }
    withBookDoc((doc) => {
      if (dlg.marker) {
        const note = noteOf(dlg.marker)
        if (note) writeNote(note, typedParagraphs(box, doc))
        return
      }
      const range = saveRange(doc)
      const opf = ebook?.files.find((f) => f.path === ebook?.opf)?.text ?? ''
      const marker = range && addNote(doc.body, range, typedParagraphs(box, doc), !/<package\b[^>]*\bversion\s*=\s*["'][12]\b/.test(opf))
      if (!marker) return say(t('editor.footnoteNotHere'))
      const sel = doc.getSelection()
      const after = doc.createRange()
      after.setStartAfter(marker)
      sel?.removeAllRanges()
      sel?.addRange(after)
    }, true)
  }

  function deleteFootnote() {
    const marker = noteDialog?.marker
    noteDialog = null
    if (marker) withBookDoc((doc) => void removeNote(doc.body, marker), true)
  }

  function splitChapterHere() {
    const doc = frame?.contentDocument
    if (!doc?.body || !ebook || !bookFile || ebook.format !== 'epub') return
    const range = saveRange(doc) ?? savedRange
    if (!range) return say(t('editor.cantSplit'))
    const split = splitBodyAtRange(bookFile.text ?? '', doc.body, range)
    if (!split) return say(t('editor.cantSplit'))

    bookDirty = false
    clearTimeout(syncTimer)
    bookFile.text = split.first
    const slug = (split.title || 'chapter').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'chapter'
    const path = freePath(ebook, folderFor(ebook, 'text'), `${slug}.xhtml`)
    const added = addFile(ebook, path, split.second, bookFile.path)
    relinkSplit(ebook, bookFile, added)
    lastSyncedText = ''
    rev++
    open(added)
    say(t('editor.splitDone'))
  }

  function mergeWithPrevious() {
    confirm = null
    flushBookView()
    if (!ebook || ebook.format !== 'epub' || !shown || at <= 0) return
    const prev = chapters[at - 1]
    if (!prev?.text || !shown.text) return
    const gone = shown.path
    if (!mergeInto(ebook, prev, shown)) return say(t('editor.notPut'))
    originals.delete(gone)
    deletedSome = true
    lastSyncedText = ''
    rev++
    open(prev)
    say(t('editor.merged'))
  }

  // ---- Book View Find & Replace (current chapter or all chapters) ---------------------------------------------------

  function openBookFind(focusRep = false) {
    const doc = frame?.contentDocument
    const selected = doc?.getSelection()?.toString().trim() ?? ''
    if (selected && selected.length <= 80 && !selected.includes('\n')) findQuery = selected
    findOpen = true
    runBookFind(true)
    if (focusRep) toolbar?.focusReplace()
    else toolbar?.focusFind()
  }

  function closeBookFind() {
    findOpen = false
    findMatches = []
    matchIndex = 0
    totalMatches = 0
    pendingFindJump = null
    frame?.contentDocument?.body?.focus({ preventScroll: true })
  }

  function countBookMatches(currentCount: number): number {
    if (!findQuery || !allChapters || !ebook) return currentCount
    let sum = currentCount
    for (const ch of chapters) {
      if (ch === shown || !ch.text) continue
      sum += countInXhtmlText(ch.text, findQuery, matchCase)
    }
    return sum
  }

  function runBookFind(scroll = true, jump: 'first' | 'last' | null = null) {
    const doc = frame?.contentDocument
    if (!doc || !findQuery) {
      findMatches = []
      matchIndex = 0
      totalMatches = 0
      return
    }
    const found = findInBody(doc, findQuery, matchCase)
    findMatches = found
    if (jump === 'first') matchIndex = 0
    else if (jump === 'last') matchIndex = Math.max(0, found.length - 1)
    else matchIndex = found.length ? Math.min(matchIndex, found.length - 1) : 0
    totalMatches = countBookMatches(found.length)
    if (scroll && found[matchIndex]) selectMatch(doc, found[matchIndex]!)
  }

  function jumpToChapterMatch(dir: 1 | -1) {
    if (!allChapters || !findQuery || chapters.length <= 1 || at < 0) return false
    for (let stepBy = 1; stepBy < chapters.length; stepBy++) {
      const idx = (at + dir * stepBy + chapters.length) % chapters.length
      const target = chapters[idx]!
      if (target.text && countInXhtmlText(target.text, findQuery, matchCase) > 0) {
        pendingFindJump = dir > 0 ? 'first' : 'last'
        open(target, true)
        return true
      }
    }
    return false
  }

  function stepBookFind(dir: 1 | -1) {
    const doc = frame?.contentDocument
    if (!doc) return
    if (!findMatches.length) {
      jumpToChapterMatch(dir)
      return
    }
    const next = matchIndex + dir
    if (allChapters && (next < 0 || next >= findMatches.length)) {
      if (jumpToChapterMatch(dir)) return
    }
    matchIndex = (next + findMatches.length) % findMatches.length
    selectMatch(doc, findMatches[matchIndex]!)
  }

  function replaceOneInBook() {
    const doc = frame?.contentDocument
    const m = findMatches[matchIndex]
    if (!doc || !m) return
    bookHistory?.begin()
    if (!replaceMatch(doc, m, replaceText)) return
    bookHistory?.done()
    bookDirty = true
    chapterWords = countWords(doc.body?.textContent ?? '')
    flushBookView()
    runBookFind(true)
  }

  function replaceAllInBook() {
    const doc = frame?.contentDocument
    if (!doc || !findQuery) return
    bookHistory?.begin()
    if (!allChapters || chapters.length <= 1) {
      const count = replaceAllInBody(doc, findQuery, replaceText, matchCase)
      if (!count) return
      bookHistory?.done()
      bookDirty = true
      chapterWords = countWords(doc.body?.textContent ?? '')
      flushBookView()
      runBookFind(false)
      say(t('editor.replaced', { n: count }))
      return
    }
    // Replace across all chapters: update live iframe for current chapter, and XML-safe text walk for all others.
    let total = 0
    let filesTouched = 0
    const here = replaceAllInBody(doc, findQuery, replaceText, matchCase)
    if (here > 0) {
      bookHistory?.done()
      total += here
      filesTouched++
      bookDirty = true
      chapterWords = countWords(doc.body?.textContent ?? '')
      flushBookView()
    }
    for (const ch of chapters) {
      if (ch === shown || !ch.text) continue
      const res = replaceInXhtmlText(ch.text, findQuery, replaceText, matchCase)
      if (res.count > 0) {
        ch.text = res.text
        total += res.count
        filesTouched++
      }
    }
    if (!total) return
    rev++
    runBookFind(false)
    say(t('editor.replacedAcross', { n: total, chapters: filesTouched }))
  }

  // ---- Header Undo / Redo / Search (works in both Book View and Code View) -----------------------------------------

  const useBookActions = $derived(inBookView && (effectiveView === 'book' || (isMobile && tab === 'preview') || !focusInCode))

  function undoInBook(redo = false) {
    const doc = frame?.contentDocument
    if (!doc?.body || !bookHistory) return
    doc.body.focus({ preventScroll: true })
    if (redo ? bookHistory.redo() : bookHistory.undo()) {
      savedRange = saveRange(doc)
      bookDirty = true
      chapterWords = countWords(doc.body.textContent ?? '')
      flushBookView()
      if (findOpen && findQuery) runBookFind(false)
    }
    refreshFormat()
  }

  function headerUndo() {
    if (useBookActions) undoInBook()
    else code?.undo()
  }

  function headerRedo() {
    if (useBookActions) undoInBook(true)
    else code?.redo()
  }

  function headerSearch() {
    if (useBookActions) openBookFind(false)
    else code?.search()
  }

  // ---- FB2 / Text / Markdown inline paragraph editing (kept for non-EPUB formats) ----------------------------------

  function clicked(e: MouseEvent, twice: boolean) {
    saveMenuOpen = false
    const target = e.target as Element | null
    if (!target || !ebook) return
    const link = target.closest('a[href]')
    if (link && !editing) {
      e.preventDefault()
      const href = link.getAttribute('href') ?? ''
      if (shown && !/^[a-z]+:/i.test(href) && !href.startsWith('#')) {
        const to = ebook.files.find((f) => f.path === resolvePath(shown!.path, href))
        if (to) open(to)
      }
      return
    }
    if (editing?.el.contains(target)) return
    if (isMobile || twice) startEditing(target, e.clientX, e.clientY)
    else showInCode(target)
  }

  /** A computer: a click in the preview finds the paragraph in the code. */
  function showInCode(target: Element) {
    const text = (target.closest('[data-p], [data-i]')?.textContent ?? target.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
    if (!text || !shown || shown !== current) return
    const words = text.split(' ').slice(0, 4).join(' ')
    code?.find(words)
  }

  let editing = $state.raw<{ el: HTMLElement; path: string; file: BookFile } | null>(null)
  let paragraph = $state<{ file: BookFile; start: number; end: number; text: string } | null>(null)

  /** The paragraph-like element a tap is on: the nearest one shown as a block. */
  function blockOf(target: Element): HTMLElement | null {
    const win = frame?.contentWindow
    for (let el: Element | null = target; el; el = el.parentElement) {
      if (!el.hasAttribute('data-p') || /^(html|body|section)$/i.test(el.localName)) continue
      if (win?.getComputedStyle(el).display !== 'inline') return el as HTMLElement
    }
    return null
  }

  function startEditing(target: Element, x: number, y: number) {
    const file = shown
    if (!preview?.edit || preview.edit === 'book' || !file) return
    if (preview.edit === 'paragraph') {
      const id = target.closest('[data-i]')?.getAttribute('data-i')
      const at = id != null ? paragraphAt(file.text ?? '', id) : null
      if (at) paragraph = { file, ...at, text: (file.text ?? '').slice(at.start, at.end) }
      return
    }
    stopEditing(true)
    const el = blockOf(target)
    if (!el) return
    el.setAttribute('contenteditable', 'true')
    el.classList.add('ra-editing')
    el.focus()
    const doc = el.ownerDocument
    const range = doc.caretRangeFromPoint?.(x, y)
    if (range && el.contains(range.startContainer)) {
      const sel = doc.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    }
    editing = { el, path: el.getAttribute('data-p') ?? '', file }
  }

  /** Done with the paragraph being edited: `keep` puts it in the code; otherwise it goes back as it was. */
  function stopEditing(keep: boolean) {
    const e = editing
    if (!e) return
    editing = null
    if (keep && ebook) {
      const text = putBack(ebook, e.file.text ?? '', e.path, e.el)
      if (text == null) note = t('editor.notPut')
      else if (text !== e.file.text) {
        e.file.text = text
        rev++
        return
      }
    }
    if (shown) rebuild(shown)
  }

  function keyInFrame(e: KeyboardEvent) {
    if (!editing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      stopEditing(false)
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      stopEditing(true)
    }
  }

  function keepParagraph() {
    const p = paragraph
    if (!p) return
    paragraph = null
    const text = p.file.text ?? ''
    p.file.text = text.slice(0, p.start) + p.text + text.slice(p.end)
    rev++
  }

  // ---- saving, versions, save-as-new-book, export to disk, restore --------------------------------------------------

  const safeName = (title: string) => (title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() || 'book').slice(0, 80)
  const fileExt = () => (book.format === 'markdown' ? 'md' : book.format)

  function currentBytes(): Uint8Array | null {
    if (!ebook) return null
    flushBookView()
    stopEditing(true)
    return saveBook(ebook)
  }

  /** Replace the book's file in the library (keeps `.original` the first time). */
  async function save() {
    if (!ebook || saving) return
    saveMenuOpen = false
    const bytes = currentBytes()
    if (!bytes) return
    saving = true
    try {
      await invoke('replace_book_file', bytes, { headers: { 'x-book-id': book.id } })
      forgetText(book.id)
      originals = new Map(ebook.files.map((f) => [f.path, f.text ?? '']))
      if (bookFile && frame?.contentDocument?.body) {
        const savedText = bookFile.text ?? ''
        bookBaseline = { file: bookFile, original: savedText, normalized: putBodyBack(savedText, frame.contentDocument.body) ?? savedText }
      }
      deletedSome = false
      replacedBuffer = false
      rev++
      wasEdited = true
      say(t('editor.saved'))
      onSaved()
    } catch (e) {
      say(String(e))
    } finally {
      saving = false
    }
  }

  function openSaveVersionDialog() {
    saveMenuOpen = false
    const nextNum = versions.length + 1
    versionDialog = { label: t('editor.defaultVersionLabel', { n: nextNum }) }
  }

  async function confirmSaveVersion() {
    const dlg = versionDialog
    versionDialog = null
    if (!dlg || saving) return
    const bytes = currentBytes()
    if (!bytes) return
    saving = true
    try {
      const label = dlg.label.trim() || t('editor.defaultVersionLabel', { n: versions.length + 1 })
      await invoke<BookVersion>('save_book_version', bytes, {
        headers: { 'x-book-id': book.id, 'x-version-label': encodeURIComponent(label) },
      })
      await refreshVersions()
      say(t('editor.versionSaved'))
    } catch (e) {
      say(String(e))
    } finally {
      saving = false
    }
  }

  async function loadVersionIntoEditor(v: BookVersion) {
    try {
      const bytes = new Uint8Array(await invoke<ArrayBuffer>('read_book_version', { id: book.id, versionId: v.id }))
      versionsOpen = false
      loadBytesIntoEditor(bytes, true)
      say(t('editor.versionLoaded', { label: v.label || formatDate(v.savedAt) }))
    } catch (e) {
      say(String(e))
    }
  }

  async function exportVersionToDisk(v: BookVersion) {
    try {
      const bytes = new Uint8Array(await invoke<ArrayBuffer>('read_book_version', { id: book.id, versionId: v.id }))
      const suffix = v.label ? ` - ${safeName(v.label)}` : ''
      const fileName = `${safeName(book.title)}${suffix}.${fileExt()}`
      const saved = await invoke<string | null>('export_book', bytes, { headers: { 'x-book-name': encodeURIComponent(fileName) } })
      if (saved !== null) say(t('editor.exported'))
    } catch (e) {
      say(String(e))
    }
  }

  async function saveVersionAsNewBook(v: BookVersion) {
    try {
      const bytes = new Uint8Array(await invoke<ArrayBuffer>('read_book_version', { id: book.id, versionId: v.id }))
      versionsOpen = false
      copyDialog = { title: `${book.title} (${v.label || t('editor.copySuffix')})`, bytes }
    } catch (e) {
      say(String(e))
    }
  }

  async function deleteVersion(v: BookVersion) {
    try {
      await invoke('delete_book_version', { id: book.id, versionId: v.id })
      await refreshVersions()
      say(t('editor.versionDeleted'))
    } catch (e) {
      say(String(e))
    }
  }

  function openSaveCopyDialog() {
    saveMenuOpen = false
    copyDialog = { title: `${book.title} (${t('editor.copySuffix')})` }
  }

  async function confirmSaveCopy() {
    const dlg = copyDialog
    copyDialog = null
    if (!dlg || saving) return
    const title = dlg.title.trim() || book.title
    const sourceBytes = dlg.bytes ?? currentBytes()
    if (!sourceBytes) return
    saving = true
    try {
      // Update title metadata inside the new copy (without mutating the open editor's buffer) so it shows under its new name.
      let bytes = sourceBytes
      if (DETAILS_FORMATS.includes(book.format)) {
        const clone = openBook(sourceBytes, book.format)
        writeDetails(clone, { title, author: book.author, ...book.details })
        bytes = saveBook(clone)
      }
      const fileName = `${safeName(title)}.${fileExt()}`
      await invoke('import_book_bytes', bytes, { headers: { 'x-book-name': encodeURIComponent(fileName) } })
      say(t('editor.savedAsBook', { title }))
      onSaved()
    } catch (e) {
      say(String(e))
    } finally {
      saving = false
    }
  }

  async function exportToDisk() {
    saveMenuOpen = false
    const bytes = currentBytes()
    if (!bytes) return
    try {
      const fileName = `${safeName(book.title)}.${fileExt()}`
      const saved = await invoke<string | null>('export_book', bytes, { headers: { 'x-book-name': encodeURIComponent(fileName) } })
      if (saved !== null) say(t('editor.exported'))
    } catch (e) {
      say(String(e))
    }
  }

  async function restore() {
    confirm = null
    versionsOpen = false
    saveMenuOpen = false
    await invoke('restore_book_file', { id: book.id })
    lastSyncedText = ''
    await load()
    say(t('editor.restored'))
    onSaved()
  }

  /** Esc, and a phone's back: a step back at a time. On a phone, from a file's preview or code to the list of files,
   *  where it was opened from, and only from there out of the editor. (✕ closes it at once.) */
  function back() {
    if (saveMenuOpen) return void (saveMenuOpen = false)
    if (findOpen) return closeBookFind()
    if (editing) return stopEditing(false)
    if (picking) return stopPicking()
    if (isMobile && tab !== 'files') return void (tab = 'files')
    close()
  }

  function close() {
    saveMenuOpen = false
    flushBookView()
    if (editing) return stopEditing(false)
    if (picking) return stopPicking()
    if (hasUnsaved) confirm = 'leave'
    else onClose()
  }

  let noteTimer = 0
  function say(text: string) {
    note = text
    clearTimeout(noteTimer)
    noteTimer = window.setTimeout(() => (note = ''), 2800)
  }

  function keydown(e: KeyboardEvent) {
    const modalOpen = !!(confirm || deleting || renaming || paragraph || linkDialog || imageDialog || noteDialog || naming != null || versionsOpen || versionDialog || copyDialog)
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey
    if (mod && e.shiftKey && isLetter(e, 's') && !modalOpen) {
      e.preventDefault()
      openSaveVersionDialog()
    } else if (mod && e.shiftKey && isLetter(e, 'e') && !modalOpen) {
      e.preventDefault()
      exportToDisk()
    } else if (mod && isLetter(e, 's') && !modalOpen) {
      e.preventDefault()
      save()
    } else if (mod && isLetter(e, 'f') && !modalOpen && useBookActions) {
      e.preventDefault()
      openBookFind(false)
    } else if (mod && isLetter(e, 'h') && !modalOpen && useBookActions) {
      e.preventDefault()
      openBookFind(true)
    } else if (e.key === 'F2' && !modalOpen) {
      e.preventDefault()
      toggleBookCode()
    } else if (e.key === 'Escape' && !modalOpen && !document.querySelector('.cm-panel')) {
      back()
    }
  }

  function windowClick(e: MouseEvent) {
    if (saveMenuOpen && saveMenuEl && !saveMenuEl.contains(e.target as Node)) saveMenuOpen = false
  }

  const formatDate = (ms: number) =>
    new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const formatSize = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

  const label: Record<FileKind, string> = {
    text: t('editor.groupText'),
    style: t('editor.groupStyle'),
    image: t('editor.groupImage'),
    font: t('editor.groupFont'),
    other: t('editor.groupOther'),
  }
  const icon: Record<FileKind, IconName> = { text: 'book', style: 'palette', image: 'image', font: 'font', other: 'code' }
  const nameOf = (f: BookFile) =>
    f.kind === 'text' && ebook?.format === 'epub' ? (tocNames.get(f.path) ?? chapterName(f)) : (f.path.split('/').pop() ?? f.path)

  // A font's preview: the font itself, with a line of text in it.
  let fontFamily = $state('')
  $effect(() => {
    const f = current
    if (f?.kind !== 'font' || !res) return
    const url = res.url(f.path)
    if (!url) return
    const face = new FontFace(`ra-font-${f.path.length}-${Date.now()}`, `url("${url}")`)
    face.load().then(
      (loaded) => {
        document.fonts.add(loaded)
        fontFamily = loaded.family
      },
      () => (fontFamily = ''),
    )
    return () => document.fonts.delete(face)
  })
</script>

<svelte:window onkeydown={keydown} onclick={windowClick} onbeforeunload={(e) => { if (hasUnsaved) e.preventDefault() }} />

<!-- A window over the app: a phone's back comes here as Esc (see App), and leaves picking, then the editor. -->
<div class="editor" class:phone={isMobile} role="dialog" aria-modal="true" aria-label={t('editor.heading', { title: book.title })}>
  {#if picking}
  <header class="picking">
    <button class="icon" title={t('editor.stopPicking')} aria-label={t('editor.stopPicking')} onclick={stopPicking}><Icon name="close" size={20} /></button>
    <div class="name"><strong>{t('editor.picked', { n: pickedFiles.length })}</strong></div>
    <button class="icon" class:on={pickedFiles.length === pickable.length} title={t('editor.pickAll')} aria-label={t('editor.pickAll')} onclick={pickAll}><Icon name="checkAll" size={19} /></button>
    <button class="icon" disabled={pickedFiles.length !== 1} title={t('editor.rename')} aria-label={t('editor.rename')} onclick={() => startRename(pickedFiles[0]!)}><Icon name="pencil" size={18} /></button>
    <button class="icon danger" disabled={!pickedFiles.length} title={t('editor.delete')} aria-label={t('editor.delete')} onclick={() => (deleting = pickedFiles)}><Icon name="trash" size={19} /></button>
  </header>
  {:else}
  <header>
    <button class="icon" title="{t('ui.close')} (Esc)" aria-label={t('ui.close')} onclick={close}><Icon name="close" size={20} /></button>
    <div class="name">
      <strong>{book.title}</strong>
      {#if current}<small>{current.path}</small>{/if}
    </div>
    {#if (current?.text != null && (!isMobile || tab === 'text')) || inBookView}
      <button class="icon" title="{t('editor.undo')} (Ctrl+Z)" aria-label={t('editor.undo')} onmousedown={(e) => useBookActions && e.preventDefault()} onclick={headerUndo}><Icon name="undo" size={18} /></button>
      <button class="icon" title="{t('editor.redo')} (Ctrl+Y)" aria-label={t('editor.redo')} onmousedown={(e) => useBookActions && e.preventDefault()} onclick={headerRedo}><Icon name="redo" size={18} /></button>
      <button class="icon" class:on={findOpen} title="{t('editor.search')} (Ctrl+F)" aria-label={t('editor.search')} onclick={headerSearch}><Icon name="search" size={18} /></button>
    {/if}
    {#if !isMobile}
      <div class="modes" role="tablist" aria-label={t('editor.bookView')}>
        <button role="tab" aria-selected={view === 'book'} class:on={view === 'book'} title="{t('editor.bookView')} (F2)" onclick={() => setView('book')}>
          <Icon name="book" size={15} /><span>{t('editor.bookView')}</span>
        </button>
        <button role="tab" aria-selected={view === 'split'} class:on={view === 'split'} title={t('editor.splitView')} onclick={() => setView('split')}>
          <Icon name="layoutDouble" size={15} /><span>{t('editor.splitView')}</span>
        </button>
        <button role="tab" aria-selected={view === 'code'} class:on={view === 'code'} title="{t('editor.text')} (F2)" onclick={() => setView('code')}>
          <Icon name="code" size={15} /><span>{t('editor.text')}</span>
        </button>
      </div>
    {/if}
    <div class="save-group" bind:this={saveMenuEl}>
      <button class="save" disabled={!hasUnsaved || saving} onclick={save} title="{t('editor.replaceBook')} (Ctrl+S)">
        {t('ui.save')}
      </button>
      <button
        class="save-more"
        aria-haspopup="menu"
        aria-expanded={saveMenuOpen}
        aria-label={t('editor.saveOptions')}
        title={t('editor.saveOptions')}
        disabled={!ebook || saving}
        onclick={(e) => {
          e.stopPropagation()
          saveMenuOpen = !saveMenuOpen
        }}
      >
        <Icon name="chevronDown" size={16} />
      </button>
      {#if changed.size}<span class="count" aria-hidden="true">{changed.size}</span>{:else if replacedBuffer}<span class="count" aria-hidden="true">•</span>{/if}

      {#if saveMenuOpen}
        <div class="save-menu" role="menu">
          <button role="menuitem" disabled={!hasUnsaved || saving} onclick={save}>
            <Icon name="save" size={16} />
            <span class="mlabel">{t('editor.replaceBook')}</span>
            <kbd>Ctrl+S</kbd>
          </button>
          <button role="menuitem" onclick={openSaveVersionDialog}>
            <Icon name="bookmark" size={16} />
            <span class="mlabel">{t('editor.saveVersion')}</span>
            <kbd>Ctrl+Shift+S</kbd>
          </button>
          <button
            role="menuitem"
            onclick={() => {
              saveMenuOpen = false
              versionsOpen = true
              refreshVersions()
            }}
          >
            <Icon name="history" size={16} />
            <span class="mlabel">{t('editor.versions')}</span>
            {#if versions.length}<span class="mbadge">{versions.length}</span>{/if}
          </button>
          <hr />
          <button role="menuitem" onclick={openSaveCopyDialog}>
            <Icon name="copy" size={16} />
            <span class="mlabel">{t('editor.saveAsBook')}</span>
          </button>
          <button role="menuitem" onclick={exportToDisk}>
            <Icon name="download" size={16} />
            <span class="mlabel">{t('editor.saveToFile')}</span>
            <kbd>Ctrl+Shift+E</kbd>
          </button>
          <button
            role="menuitem"
            onclick={() => {
              saveMenuOpen = false
              replacer.click()
            }}
          >
            <Icon name="upload" size={16} />
            <span class="mlabel">{t('editor.replaceFromFile')}</span>
          </button>
          {#if wasEdited}
            <hr />
            <button
              role="menuitem"
              class="danger"
              onclick={() => {
                saveMenuOpen = false
                confirm = 'restore'
              }}
            >
              <Icon name="refresh" size={16} />
              <span class="mlabel">{t('editor.restore')}</span>
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </header>
  {/if}

  {#if problem}
    <p class="problem">{problem}</p>
  {:else if !ebook}
    <p class="loading">{t('editor.loading')}</p>
  {:else}
    <div class="panes" class:no-preview={!showPreviewPane} class:book-only={!showCodePane} data-tab={tab} style:--files={filesWidth} style:--code="{sizes.code}fr" style:--book="{1 - sizes.code}fr">
      <nav class="files" aria-label={t('editor.files')}>
        <div class="switch" role="tablist">
          <button role="tab" aria-selected={side === 'files'} class:on={side === 'files'} onclick={() => (side = 'files')}>{t('editor.files')}</button>
          <button role="tab" aria-selected={side === 'toc'} class:on={side === 'toc'} onclick={() => (side = 'toc')}>{t('editor.contents')}</button>
        </div>
        {#if side === 'toc'}
          {#if toc.length}
            <ul class="toc">
              {#each toc as entry, i (i)}
                <li style:--depth={entry.depth}>
                  <button class:current={entry === atEntry} class:here={entry.path === shown?.path} onclick={() => openAt(entry)}>{entry.label || entry.path}</button>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="none">{t('editor.noContents')}</p>
          {/if}
        {:else}
        {#if ebook.format === 'epub'}
          <div class="adds">
            <button onclick={() => (naming = '')}><Icon name="plus" size={15} /> {t('editor.newChapter')}</button>
            <button onclick={() => adder.click()}><Icon name="upload" size={15} /> {t('editor.addFiles')}</button>
          </div>
        {/if}
        {#each groups as g (g.kind)}
          <h3>{label[g.kind]} <span>{g.files.length}</span></h3>
          <ul>
            {#each g.files as f (f.path)}
              <li class:picked={picking && picked.has(f.path)}>
                <button
                  class:current={!picking && f === current}
                  class:unpickable={picking && !canPick(f)}
                  onclick={() => tapFile(f)}
                  onpointerdown={(e) => holdStart(e, f)}
                  onpointermove={holdMove}
                  onpointerup={holdEnd}
                  onpointercancel={holdEnd}
                  oncontextmenu={(e) => isMobile && e.preventDefault()}
                  title={f.path}
                  aria-pressed={picking ? picked.has(f.path) : undefined}
                >
                  {#if picking}
                    <span class="tick" class:on={picked.has(f.path)}><Icon name="check" size={13} /></span>
                  {:else}
                    <Icon name={icon[f.kind]} size={15} />
                  {/if}
                  <span class="file-name">{nameOf(f)}</span>
                  {#if changed.has(f.path)}<span class="dot" title={t('editor.changed')}></span>{/if}
                </button>
                {#if !isMobile && canPick(f)}
                  <span class="row-tools">
                    <button class="rename" title={t('editor.rename')} aria-label={t('editor.rename')} onclick={() => startRename(f)}><Icon name="pencil" size={13} /></button>
                    <button class="remove" title={t('editor.delete')} aria-label={t('editor.delete')} onclick={() => (deleting = [f])}><Icon name="trash" size={14} /></button>
                  </span>
                {/if}
              </li>
            {/each}
          </ul>
        {/each}
        {/if}
      </nav>

      <section class="code-pane" onfocusin={() => { focusInCode = true; saveMenuOpen = false }}>
        {#if current?.text != null}
          {#key current}
            <CodeEditor bind:this={code} text={currentText ?? ''} lang={langOf(current)} onChange={typed} />
          {/key}
        {:else if current}
          <p class="empty">{t('editor.binary')}</p>
        {/if}
      </section>

      <section class="preview-pane">
        {#if current?.kind === 'image' && res}
          <div class="picture"><img src={res.url(current.path)} alt={current.path} /></div>
        {:else if current?.kind === 'font'}
          <div class="font-sample" style:font-family={fontFamily ? `"${fontFamily}"` : undefined}>
            <p class="big">Aa Бб Ăă</p>
            <p>{t('editor.fontSample')}</p>
          </div>
        {:else if shown && preview}
          {#if preview.error}
            <p class="broken" role="status">
              <span>{t('editor.broken', { error: preview.error })}</span>
              {#if !showCodePane}
                <button class="fix-code" onclick={() => setView('split')}>{t('editor.openCode')}</button>
              {/if}
            </p>
          {/if}
          {#if preview.edit === 'book'}
            <BookToolbar
              bind:this={toolbar}
              {format}
              mobile={isMobile}
              canSplit={ebook.format === 'epub'}
              canMerge={ebook.format === 'epub' && at > 0}
              multiChapter={chapters.length > 1}
              {findOpen}
              bind:findQuery
              bind:replaceText
              bind:matchCase
              bind:allChapters
              {matchIndex}
              matchCount={findMatches.length}
              {totalMatches}
              onBlock={runBlock}
              onInline={runInline}
              onAlign={runAlign}
              onList={runList}
              onLink={openLinkDialog}
              onImage={openImageDialog}
              onRule={runRule}
              onFootnote={() => openFootnote()}
              {inMarker}
              onSplit={splitChapterHere}
              onMerge={() => (confirm = 'merge')}
              onFindInput={() => runBookFind(true)}
              onFindStep={stepBookFind}
              onReplaceOne={replaceOneInBook}
              onReplaceAll={replaceAllInBook}
              onCloseFind={closeBookFind}
            />
          {:else if editing}
            <div class="edit-bar">
              <span>{t('editor.editing')}</span>
              <button onclick={() => stopEditing(false)}>{t('ui.cancel')}</button>
              <button class="done" onclick={() => stopEditing(true)}>{t('edit.done')}</button>
            </div>
          {:else if preview.edit}
            <p class="hint">{isMobile ? t('editor.tapHint') : t('editor.dblHint')}</p>
          {/if}
          <iframe bind:this={frame} src={preview.url} title={t('editor.bookView')} onload={wire}></iframe>
          {#if cameFrom}
            <div class="came">
              <button onclick={goBack}><Icon name="undo" size={15} /> {t('editor.footnoteBack')}</button>
              <button class="no" title={t('ui.close')} aria-label={t('ui.close')} onclick={() => (cameFrom = null)}><Icon name="close" size={14} /></button>
            </div>
          {/if}
          {#if at >= 0 && !editing}
            <div class="steps">
              {#if chapters.length > 1}
                <button disabled={at <= 0} title={t('editor.previous')} aria-label={t('editor.previous')} onclick={() => step(-1)}><Icon name="back" size={20} /></button>
              {/if}
              <span class="where">
                <span class="where-name">{nameOf(chapters[at]!)}</span>
                <small>
                  {#if chapters.length > 1}{t('editor.chapterOf', { n: at + 1, total: chapters.length })}{' · '}{/if}{t('editor.wordCount', { n: chapterWords.toLocaleString() })}
                </small>
              </span>
              {#if chapters.length > 1}
                <button disabled={at >= chapters.length - 1} title={t('editor.next')} aria-label={t('editor.next')} onclick={() => step(1)}><Icon name="chevron" size={20} /></button>
              {/if}
            </div>
          {/if}
        {:else}
          <p class="empty">{t('editor.noPreview')}</p>
        {/if}
      </section>

      {#if !isMobile}
        <PaneLine
          at="var(--files)"
          value={(sizes.files / window.innerWidth) * 100}
          onmove={sizeFiles}
          onstep={(by, width) => sizeFiles(filesIn(width) + by * 20, width)}
          onreset={() => (sizes.files = EVEN.files)}
          ondone={keepSizes}
        />
        {#if showCodePane && showPreviewPane}
          <PaneLine
            at="calc(var(--files) + (100% - var(--files)) * {sizes.code})"
            value={sizes.code * 100}
            onmove={sizeCode}
            onstep={(by, width) => sizeCode(filesIn(width) + (width - filesIn(width)) * (sizes.code + by * 0.03), width)}
            onreset={() => (sizes.code = EVEN.code)}
            ondone={keepSizes}
          />
        {/if}
      {/if}
    </div>

    {#if isMobile}
      <nav class="tabs">
        <button class:on={tab === 'files'} onclick={() => { flushBookView(); tab = 'files' }}><Icon name="list" size={20} /><span>{t('editor.files')}</span></button>
        <button class:on={tab === 'text'} onclick={() => { flushBookView(); tab = 'text' }}><Icon name="code" size={20} /><span>{t('editor.text')}</span></button>
        <button class:on={tab === 'preview'} onclick={() => (tab = 'preview')}><Icon name="book" size={20} /><span>{t('editor.bookView')}</span></button>
      </nav>
    {/if}
  {/if}

  {#if note}<div class="note" role="status">{note}</div>{/if}
</div>

{#if paragraph}
  <Dialog title={t('editor.paragraph')} onClose={() => (paragraph = null)} width={620} action={{ label: t('edit.done'), run: keepParagraph }}>
    <!-- svelte-ignore a11y_autofocus -->
    <textarea class="filled paragraph" bind:value={paragraph.text} autofocus></textarea>
  </Dialog>
{/if}

{#if versionDialog}
  <Dialog
    title={t('editor.saveVersion')}
    compact
    onClose={() => (versionDialog = null)}
    action={{ label: t('ui.save'), run: confirmSaveVersion, disabled: saving }}
  >
    <label class="named">
      <span class="field-label">{t('editor.versionLabel')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="filled"
        bind:value={versionDialog.label}
        placeholder={t('editor.versionPlaceholder')}
        autofocus
        onkeydown={(e) => e.key === 'Enter' && confirmSaveVersion()}
      />
      <span class="rename-note">{t('editor.versionNote')}</span>
    </label>
  </Dialog>
{/if}

{#if copyDialog}
  <Dialog
    title={t('editor.saveAsBook')}
    compact
    onClose={() => (copyDialog = null)}
    action={{ label: t('ui.save'), run: confirmSaveCopy, disabled: saving || !copyDialog.title.trim() }}
  >
    <label class="named">
      <span class="field-label">{t('editor.newBookTitle')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="filled"
        bind:value={copyDialog.title}
        autofocus
        onkeydown={(e) => e.key === 'Enter' && copyDialog?.title.trim() && confirmSaveCopy()}
      />
      <span class="rename-note">{t('editor.saveAsBookNote')}</span>
    </label>
  </Dialog>
{/if}

{#if versionsOpen}
  <Dialog title={t('editor.versions')} width={540} onClose={() => (versionsOpen = false)}>
    <div class="ver-wrap">
      <div class="ver-head">
        <span class="rename-note">{t('editor.versionsHint')}</span>
        <button
          class="img-add"
          onclick={() => {
            versionsOpen = false
            openSaveVersionDialog()
          }}
        >
          <Icon name="plus" size={14} /> {t('editor.saveVersion')}
        </button>
      </div>

      {#if versions.length}
        <ul class="ver-list">
          {#each versions as v (v.id)}
            <li class="ver-row">
              <div class="ver-info">
                <strong>{v.label || t('editor.untitledVersion')}</strong>
                <small>{formatDate(v.savedAt)} · {formatSize(v.size)}</small>
              </div>
              <div class="ver-actions">
                <button class="vbtn primary" onclick={() => loadVersionIntoEditor(v)}>{t('editor.loadVersion')}</button>
                <button class="vicon" title={t('editor.saveAsBook')} aria-label={t('editor.saveAsBook')} onclick={() => saveVersionAsNewBook(v)}><Icon name="copy" size={15} /></button>
                <button class="vicon" title={t('editor.saveToFile')} aria-label={t('editor.saveToFile')} onclick={() => exportVersionToDisk(v)}><Icon name="download" size={15} /></button>
                <button class="vicon danger" title={t('editor.delete')} aria-label={t('editor.delete')} onclick={() => deleteVersion(v)}><Icon name="trash" size={15} /></button>
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="none">{t('editor.noVersions')}</p>
      {/if}

      {#if wasEdited}
        <div class="ver-original">
          <div class="ver-info">
            <strong>{t('editor.originalFile')}</strong>
            <small>{t('editor.originalHint')}</small>
          </div>
          <button
            class="vbtn danger"
            onclick={() => {
              versionsOpen = false
              confirm = 'restore'
            }}
          >{t('editor.restoreOriginalBtn')}</button>
        </div>
      {/if}
    </div>
  </Dialog>
{/if}

{#if linkDialog}
  <Dialog
    title={t('editor.link')}
    compact
    onClose={() => (linkDialog = null)}
    action={{ label: t('edit.done'), run: confirmLink }}
  >
    <div class="link-form">
      <label class="named">
        <span class="field-label">{t('editor.linkAddress')}</span>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          class="filled"
          bind:value={linkDialog.href}
          placeholder="https://… or chapter.xhtml"
          autofocus
          onkeydown={(e) => e.key === 'Enter' && confirmLink()}
        />
      </label>
      {#if chapters.length > 1 && shown}
        <label class="named">
          <span class="field-label">{t('editor.linkChapter')}</span>
          <select
            class="filled"
            value=""
            onchange={(e) => {
              const target = (e.currentTarget as HTMLSelectElement).value
              if (target && shown && linkDialog) linkDialog.href = epubHref(shown.path, target)
            }}
          >
            <option value="">—</option>
            {#each chapters as ch (ch.path)}
              <option value={ch.path}>{nameOf(ch)}</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if linkDialog.existing || !linkDialog.text}
        <label class="named">
          <span class="field-label">{t('editor.linkText')}</span>
          <input class="filled" bind:value={linkDialog.text} onkeydown={(e) => e.key === 'Enter' && confirmLink()} />
        </label>
      {/if}
      {#if linkDialog.existing}
        <button class="unlink" onclick={clearLink}>{t('editor.linkRemove')}</button>
      {/if}
    </div>
  </Dialog>
{/if}

{#if noteDialog}
  <FootnoteDialog
    title={noteDialog.title}
    words={noteDialog.words}
    elsewhere={noteDialog.file?.path.split('/').pop()}
    onSave={saveFootnote}
    onDelete={noteDialog.marker ? deleteFootnote : undefined}
    onClose={closeFootnote}
  />
{/if}

{#if imageDialog && res}
  <Dialog
    title={t('editor.insertImage')}
    onClose={() => (imageDialog = null)}
    width={540}
    action={{ label: t('editor.insert'), run: confirmImage, disabled: !imageDialog.path }}
  >
    <div class="img-form">
      <div class="img-head">
        <span class="field-label">{t('editor.pickImage')}</span>
        <button class="img-add" onclick={() => imageAdder.click()}><Icon name="upload" size={14} /> {t('editor.addImage')}</button>
      </div>
      {#if images.length}
        <div class="img-grid">
          {#each images as img (img.path)}
            <button
              class="img-card"
              class:picked={imageDialog.path === img.path}
              onclick={() => imageDialog && (imageDialog.path = img.path)}
              title={img.path}
            >
              <img src={res.url(img.path)} alt={img.path} />
              <span>{img.path.split('/').pop()}</span>
            </button>
          {/each}
        </div>
      {:else}
        <p class="none">{t('editor.noImages')}</p>
      {/if}
      <label class="named">
        <span class="field-label">{t('editor.altText')}</span>
        <input class="filled" bind:value={imageDialog.alt} onkeydown={(e) => e.key === 'Enter' && imageDialog?.path && confirmImage()} />
      </label>
    </div>
  </Dialog>
{/if}

<input
  bind:this={adder}
  type="file"
  multiple
  hidden
  accept=".xhtml,.html,.htm,.css,.jpg,.jpeg,.png,.gif,.svg,.webp,.ttf,.otf,.woff,.woff2"
  onchange={addFromDisk}
/>

<input
  bind:this={imageAdder}
  type="file"
  hidden
  accept=".jpg,.jpeg,.png,.gif,.svg,.webp"
  onchange={addImageForDialog}
/>

<input
  bind:this={replacer}
  type="file"
  hidden
  accept={`.${fileExt()}`}
  onchange={replaceFromDisk}
/>

{#if naming != null}
  <Dialog title={t('editor.newChapter')} compact onClose={() => (naming = null)} action={{ label: t('editor.add'), run: addChapter }}>
    <label class="named">
      <span class="field-label">{t('editor.chapterTitle')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input class="filled" bind:value={naming} placeholder={t('editor.untitled')} autofocus onkeydown={(e) => e.key === 'Enter' && addChapter()} />
    </label>
  </Dialog>
{/if}

{#if deleting}
  <ConfirmDialog
    title={deleting.length === 1
      ? t('editor.deleteTitle', { name: deleting[0]!.path.split('/').pop() ?? deleting[0]!.path })
      : t('editor.deleteManyTitle', { n: deleting.length })}
    message={t('editor.deleteMessage')}
    confirmLabel={t('editor.delete')}
    danger
    onConfirm={deleteFiles}
    onCancel={() => (deleting = null)}
  />
{/if}

{#if renaming}
  <Dialog title={t('editor.rename')} compact onClose={() => (renaming = null)} action={{ label: t('editor.rename'), run: rename }}>
    <label class="named">
      <span class="field-label">{t('editor.fileName')}</span>
      <input
        class="filled"
        bind:value={newName}
        spellcheck="false"
        autocapitalize="off"
        onkeydown={(e) => e.key === 'Enter' && rename()}
        {@attach (el: HTMLInputElement) => {
          requestAnimationFrame(() => {
            el.focus()
            const dot = el.value.lastIndexOf('.')
            el.setSelectionRange(0, dot > 0 ? dot : el.value.length)
          })
        }}
      />
      <span class="rename-note">{t('editor.renameNote')}</span>
    </label>
  </Dialog>
{/if}

{#if confirm === 'leave'}
  <ConfirmDialog
    title={t('editor.leaveTitle')}
    message={t('editor.leaveMessage')}
    confirmLabel={t('ui.save')}
    danger={false}
    altLabel={t('editor.leave')}
    altDanger
    row
    onConfirm={async () => {
      confirm = null
      await save()
      if (!hasUnsaved) onClose()
    }}
    onAlt={onClose}
    onCancel={() => (confirm = null)}
  />
{:else if confirm === 'restore'}
  <ConfirmDialog
    title={t('editor.restoreTitle')}
    message={t('editor.restoreMessage')}
    confirmLabel={t('editor.restore')}
    danger
    onConfirm={restore}
    onCancel={() => (confirm = null)}
  />
{:else if confirm === 'merge'}
  <ConfirmDialog
    title={t('editor.mergeTitle')}
    message={t('editor.mergeMessage')}
    confirmLabel={t('editor.mergeConfirm')}
    danger={false}
    onConfirm={mergeWithPrevious}
    onCancel={() => (confirm = null)}
  />
{/if}

<style>
  .editor {
    --fill: color-mix(in srgb, var(--fg) 6%, transparent);
    --line: color-mix(in srgb, var(--fg) 9%, transparent);
    position: fixed; inset: 0; z-index: 90; display: flex; flex-direction: column; color: var(--fg); background: var(--bg);
    padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom);
  }
  header { display: flex; align-items: center; gap: 0.2rem; flex-shrink: 0; padding: 0.45rem 0.6rem; border-bottom: 1px solid var(--line); }
  .name { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 0 0.4rem; }
  .name strong, .name small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .name strong { font-size: 0.98rem; }
  .name small { font-size: 0.76rem; color: var(--muted); }
  .icon {
    display: grid; place-items: center; flex-shrink: 0; width: 38px; height: 38px; min-height: 0; padding: 0; border: none; border-radius: 50%;
    color: var(--fg); background: none;
  }
  .icon:hover, .icon.on { background: var(--fill); }

  /* Desktop 3-way switcher: Book View | Split | Code */
  .modes { display: inline-flex; gap: 2px; margin: 0 0.25rem; padding: 3px; border-radius: 999px; background: var(--fill); flex-shrink: 0; }
  .modes button {
    display: inline-flex; align-items: center; gap: 0.32rem; height: 30px; min-height: 0; padding: 0 0.7rem; border: none; border-radius: 999px;
    font-size: 0.82rem; color: var(--muted); background: none;
  }
  .modes button:hover { color: var(--fg); }
  .modes button.on { color: var(--fg); font-weight: 600; background: var(--bg); box-shadow: 0 1px 3px rgb(0 0 0 / 0.14); }

  /* Save split button + dropdown menu */
  .save-group { position: relative; display: inline-flex; align-items: stretch; margin-left: 0.3rem; flex-shrink: 0; }
  .save {
    display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.5rem 0.95rem 0.5rem 1.05rem; border: none; border-radius: 999px 0 0 999px;
    font-weight: 600; font-size: 0.92rem; color: color-mix(in srgb, var(--accent) 85%, var(--fg));
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  .save-more {
    display: grid; place-items: center; width: 32px; min-height: 0; padding: 0 4px 0 2px; border: none;
    border-left: 1px solid color-mix(in srgb, var(--accent) 22%, transparent); border-radius: 0 999px 999px 0;
    color: color-mix(in srgb, var(--accent) 85%, var(--fg));
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  .save:hover:not(:disabled), .save-more:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 22%, transparent); }
  .save:disabled, .save-more:disabled { opacity: 0.45; }
  /* Overlay badge so appearing/changing count never shifts header buttons sideways. */
  .count {
    position: absolute; top: -5px; right: -5px; z-index: 1; pointer-events: none;
    display: grid; place-items: center; min-width: 1.45em; height: 1.45em; padding: 0 0.32em;
    border-radius: 999px; font-size: 0.7rem; font-weight: 700; line-height: 1;
    color: var(--bg); background: var(--accent); box-shadow: 0 0 0 2px var(--bg);
  }

  .save-menu {
    position: absolute; top: calc(100% + 6px); right: 0; z-index: 105; min-width: 265px;
    display: flex; flex-direction: column; padding: 4px; border-radius: 12px;
    background: var(--bg); border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent);
    box-shadow: 0 12px 32px rgb(0 0 0 / 0.24);
  }
  .save-menu button {
    display: flex; align-items: center; gap: 0.6rem; padding: 0.52rem 0.7rem; border: none; border-radius: 8px;
    text-align: left; font-size: 0.87rem; color: var(--fg); background: none;
  }
  .save-menu button :global(svg) { flex-shrink: 0; color: var(--muted); }
  .save-menu button:hover:not(:disabled) { background: var(--fill); }
  .save-menu button:hover:not(:disabled) :global(svg) { color: var(--fg); }
  .save-menu button:disabled { opacity: 0.4; }
  .save-menu button.danger:hover, .save-menu button.danger:hover :global(svg) { color: var(--danger); }
  .save-menu button.danger:hover { background: color-mix(in srgb, var(--danger) 10%, transparent); }
  .save-menu .mlabel { flex: 1; white-space: nowrap; }
  .save-menu kbd { font-family: inherit; font-size: 0.74rem; color: var(--muted); }
  .save-menu .mbadge {
    min-width: 1.35em; padding: 0.05rem 0.4rem; border-radius: 999px; text-align: center;
    font-size: 0.74rem; font-weight: 600; color: var(--fg); background: var(--fill);
  }
  .save-menu hr { margin: 4px 6px; border: none; border-top: 1px solid var(--line); }

  .panes { position: relative; flex: 1; min-height: 0; display: grid; grid-template-columns: var(--files) minmax(0, var(--code)) minmax(0, var(--book)); }
  .panes.no-preview { grid-template-columns: var(--files) minmax(0, 1fr); }
  .panes.no-preview .preview-pane { display: none; }
  .panes.book-only { grid-template-columns: var(--files) minmax(0, 1fr); }
  .panes.book-only .code-pane { display: none; }
  .panes.book-only .preview-pane { border-left: none; }

  .files { overflow-y: auto; padding: 0.6rem 0.5rem 2rem; border-right: 1px solid var(--line); }
  .files h3 {
    display: flex; justify-content: space-between; margin: 0.9rem 0.5rem 0.3rem; font-size: 0.74rem; font-weight: 700;
    letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted);
  }
  .files h3:first-child { margin-top: 0.2rem; }
  .files ul { list-style: none; margin: 0; padding: 0; }
  .files li { position: relative; display: flex; align-items: center; }
  .switch { display: flex; gap: 0.2rem; margin: 0 0.2rem 0.6rem; padding: 0.2rem; border-radius: 12px; background: var(--fill); }
  .switch button { flex: 1; padding: 0.4rem 0; border: none; border-radius: 9px; font-size: 0.84rem; color: var(--muted); background: none; }
  .switch button.on { color: var(--fg); font-weight: 600; background: var(--bg); box-shadow: 0 1px 3px rgb(0 0 0 / 0.12); }
  .adds { display: flex; flex-wrap: wrap; gap: 0.3rem; margin: 0 0.2rem 0.3rem; }
  .adds button {
    display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.35rem 0.7rem; border: none; border-radius: 999px; font-size: 0.8rem;
    color: var(--fg); background: var(--fill);
  }
  .adds button:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .toc li button { padding-left: calc(0.6rem + var(--depth) * 0.9rem); white-space: normal; }
  .toc li button { display: block; width: 100%; min-height: 32px; padding-top: 0.35rem; padding-bottom: 0.35rem; border: none; border-radius: 10px; text-align: left; font-size: 0.86rem; color: var(--fg); background: none; }
  .toc li button:hover { background: var(--fill); }
  .toc li button.here { color: color-mix(in srgb, var(--accent) 70%, var(--fg)); }
  .toc li button.current { font-weight: 600; background: color-mix(in srgb, var(--accent) 13%, transparent); }
  .phone .toc li button { min-height: 44px; font-size: 0.98rem; }
  .none { margin: 1rem 0.6rem; font-size: 0.86rem; color: var(--muted); }
  .named { display: flex; flex-direction: column; gap: 0.35rem; }
  .files li button {
    display: flex; align-items: center; gap: 0.55rem; width: 100%; min-height: 34px; padding: 0.35rem 0.6rem; border: none; border-radius: 10px;
    text-align: left; font-size: 0.86rem; color: var(--fg); background: none;
  }
  .files li button:hover { background: var(--fill); }
  .files li button.current { color: color-mix(in srgb, var(--accent) 85%, var(--fg)); background: color-mix(in srgb, var(--accent) 13%, transparent); }
  .files li button :global(svg) { flex-shrink: 0; opacity: 0.7; }
  .file-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { flex-shrink: 0; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
  .files li > button:first-child { flex: 1 1 0; min-width: 0; }
  .files { -webkit-user-select: none; user-select: none; }
  .row-tools { position: absolute; right: 0.3rem; display: flex; gap: 0.1rem; opacity: 0; }
  .files li:hover .row-tools, .files li:focus-within .row-tools { opacity: 1; }
  .files li:hover > button:first-child, .files li:focus-within > button:first-child { padding-right: 62px; }
  .files li .row-tools button {
    flex: none; display: grid; place-items: center; width: 26px; height: 26px; min-height: 0; padding: 0; border-radius: 50%;
    color: var(--muted); background: none;
  }
  .files li .row-tools button:hover { color: var(--fg); background: var(--fill); }
  .files li .row-tools .remove:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
  .tick {
    flex: none; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; color: transparent;
    border: 2px solid color-mix(in srgb, var(--fg) 35%, transparent);
  }
  .tick.on { color: #fff; border-color: var(--accent); background: var(--accent); }
  .files li .tick :global(svg) { opacity: 1; }
  .files li.picked > button:first-child { background: color-mix(in srgb, var(--accent) 12%, transparent); }
  .unpickable { opacity: 0.45; }
  header .icon.danger { color: var(--danger); }
  header .icon:disabled { opacity: 0.35; }
  .rename-note { font-size: 0.8rem; color: var(--muted); }

  .code-pane { min-width: 0; min-height: 0; overflow: hidden; }
  .steps { flex-shrink: 0; display: flex; align-items: center; gap: 0.3rem; padding: 0.3rem 0.6rem; color: var(--fg); background: color-mix(in srgb, var(--fg) 4%, var(--bg)); border-top: 1px solid var(--line); }
  .steps button {
    flex: none; display: grid; place-items: center; width: 40px; height: 40px; min-height: 0; padding: 0; border: none; border-radius: 50%;
    color: var(--fg); background: none;
  }
  .steps button:hover:not(:disabled) { background: var(--fill); }
  .steps button:disabled { opacity: 0.3; }
  /* Over the page, by its bottom: the way back from a note. */
  .came {
    align-self: center; display: flex; align-items: center; height: 36px; margin: -48px 0 12px; z-index: 1; border-radius: 999px; overflow: hidden;
    color: var(--fg); background: color-mix(in srgb, var(--fg) 6%, var(--bg)); border: 1px solid color-mix(in srgb, var(--fg) 16%, transparent);
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.22);
  }
  .came button { display: inline-flex; align-items: center; gap: 0.4rem; height: 100%; min-height: 0; padding: 0 0.4rem 0 0.9rem; border: none; border-radius: 0; font-size: 0.85rem; color: inherit; background: none; }
  .came .no { padding: 0 0.7rem 0 0.5rem; color: var(--muted); }
  .came button:hover { background: var(--fill); }
  .where { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 0.15rem 0; }
  .where-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.88rem; font-weight: 600; }
  .where small { font-size: 0.74rem; color: var(--muted); }
  .phone .steps button { width: 46px; height: 46px; }
  .preview-pane { position: relative; min-width: 0; min-height: 0; display: flex; flex-direction: column; border-left: 1px solid var(--line); background: #fbfaf6 padding-box; }
  iframe { flex: 1; width: 100%; border: none; background: #fbfaf6; }
  .hint, .broken, .edit-bar { flex-shrink: 0; margin: 0; padding: 0.45rem 0.9rem; font-size: 0.82rem; }
  .hint { color: #6b665e; background: #f1efe9; }
  .broken { display: flex; align-items: center; gap: 0.6rem; color: #b4232a; background: #fbe9e9; }
  .broken span { flex: 1; }
  .fix-code { flex: none; padding: 0.3rem 0.75rem; border: none; border-radius: 999px; font-size: 0.8rem; font-weight: 600; color: #fff; background: #b4232a; }
  .edit-bar { display: flex; align-items: center; gap: 0.5rem; color: #1e3a8a; background: #e6eefc; }
  .edit-bar span { flex: 1; font-weight: 600; }
  .edit-bar button { padding: 0.35rem 0.9rem; border: none; border-radius: 999px; font-size: 0.85rem; color: #1e3a8a; background: rgb(37 99 235 / 0.1); }
  .edit-bar .done { color: #fff; background: #2563eb; }
  .picture { flex: 1; display: grid; place-items: center; padding: 1rem; overflow: auto; }
  .picture img { max-width: 100%; max-height: 100%; box-shadow: 0 4px 18px rgb(0 0 0 / 0.15); }
  .font-sample { flex: 1; padding: 1.5rem; color: #1d1b18; overflow: auto; }
  .font-sample .big { font-size: 3.2rem; margin: 0 0 1rem; }
  .font-sample p { font-size: 1.25rem; line-height: 1.5; }
  .empty, .loading, .problem { margin: 2rem auto; padding: 0 1.5rem; max-width: 32rem; text-align: center; color: var(--muted); }
  .problem { color: var(--danger); }
  .paragraph { min-height: 40vh; resize: vertical; line-height: 1.55; }

  /* Versions dialog */
  .ver-wrap { display: flex; flex-direction: column; gap: 0.75rem; }
  .ver-head { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; flex-wrap: wrap; }
  .ver-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.4rem; max-height: 46vh; overflow-y: auto; }
  .ver-row, .ver-original {
    display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; padding: 0.6rem 0.75rem; border-radius: 12px;
    background: var(--fill);
  }
  .ver-original { background: color-mix(in srgb, var(--fg) 4%, transparent); border: 1px dashed color-mix(in srgb, var(--muted) 35%, transparent); }
  .ver-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
  .ver-info strong { font-size: 0.9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ver-info small { font-size: 0.76rem; color: var(--muted); }
  .ver-actions { display: inline-flex; align-items: center; gap: 0.25rem; flex-shrink: 0; }
  .vbtn {
    padding: 0.35rem 0.75rem; border: none; border-radius: 999px; font-size: 0.8rem; font-weight: 600;
    color: var(--fg); background: color-mix(in srgb, var(--fg) 10%, transparent);
  }
  .vbtn.primary { color: color-mix(in srgb, var(--accent) 85%, var(--fg)); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .vbtn.danger { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
  .vicon {
    display: grid; place-items: center; width: 30px; height: 30px; min-height: 0; padding: 0; border: none; border-radius: 50%;
    color: var(--muted); background: none;
  }
  .vicon:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .vicon.danger:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }

  .link-form, .img-form { display: flex; flex-direction: column; gap: 0.75rem; }
  .unlink { align-self: flex-start; padding: 0.35rem 0.75rem; border: none; border-radius: 999px; font-size: 0.84rem; color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
  .img-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
  .img-add { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.35rem 0.75rem; border: none; border-radius: 999px; font-size: 0.82rem; color: var(--fg); background: var(--fill); }
  .img-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); gap: 0.5rem; max-height: 240px; overflow-y: auto; padding: 2px; }
  .img-card {
    display: flex; flex-direction: column; align-items: center; gap: 0.3rem; padding: 0.4rem; border: 2px solid transparent; border-radius: 10px;
    background: var(--fill); color: var(--fg);
  }
  .img-card.picked { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
  .img-card img { width: 100%; height: 74px; object-fit: contain; border-radius: 4px; }
  .img-card span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.74rem; color: var(--muted); }

  .note {
    position: fixed; left: 50%; bottom: calc(1.4rem + env(safe-area-inset-bottom)); translate: -50% 0; z-index: 95; max-width: calc(100% - 2rem);
    padding: 0.6rem 1.1rem; border-radius: 999px; font-size: 0.88rem; color: var(--bg); background: color-mix(in srgb, var(--fg) 88%, transparent);
  }

  /* A phone: one pane at a time, the tabs below them. */
  .phone .panes { display: block; position: relative; }
  .phone .panes > * { position: absolute; inset: 0; display: none; border: none; }
  .phone .panes[data-tab='files'] .files, .phone .panes[data-tab='text'] .code-pane, .phone .panes[data-tab='preview'] .preview-pane { display: flex; }
  .phone .files { flex-direction: column; padding: 0.4rem 0.6rem 2rem; }
  .phone .files li button { min-height: 48px; font-size: 1rem; }
  .phone .code-pane { flex-direction: column; }
  .phone .code-pane :global(.code) { flex: 1; }
  .phone .note { bottom: calc(5rem + env(safe-area-inset-bottom)); }
  .tabs { display: flex; flex-shrink: 0; border-top: 1px solid var(--line); background: color-mix(in srgb, var(--fg) 3%, var(--bg)); }
  .tabs button {
    flex: 1; display: flex; flex-direction: column; align-items: center; gap: 0.15rem; padding: 0.5rem 0 0.55rem; border: none; border-radius: 0;
    font-size: 0.75rem; color: var(--muted); background: none;
  }
  .tabs button.on { color: color-mix(in srgb, var(--accent) 85%, var(--fg)); font-weight: 600; }
</style>
