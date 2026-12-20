<script lang="ts">
  import { t } from '../i18n'
  import { invoke } from '@tauri-apps/api/core'
  import { onDestroy, onMount, tick } from 'svelte'
  import Icon, { type IconName } from '../ui/Icon.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import Dialog from '../ui/Dialog.svelte'
  import { isMobile } from '../platform/platform'
  import type { Book } from '../library/library'
  import CodeEditor from './CodeEditor.svelte'
  import {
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
    type BookFile,
    type EditableBook,
    type FileKind,
    type TocEntry,
    renameFile,
  } from './bookFiles'
  import { buildPreview, paragraphAt, putBack, Resources, type Preview } from './preview'
  import type { Lang } from './codemirror'

  // Editing a book's text, as Calibre's "Edit book" does: the files it is made of on the left, the code of the one
  // open in the middle, and a preview of it on the right, which follows the code as it is typed.
  //
  // A phone has room for one of the three at a time: tabs at the bottom switch between them. Its preview is where most
  // of the editing is done: a tap on a paragraph lets it be changed in place, with no code in sight. A computer's
  // preview does the same on a double click.
  //
  // Nothing reaches the library until Save. The first save keeps the file as it came, to go back to.
  let { book, onClose, onSaved }: { book: Book; onClose: () => void; onSaved: () => void } = $props()

  let ebook = $state.raw<EditableBook | null>(null)
  let problem = $state('')
  /** Bumped on every change to a file's text, which the book's files do not tell by themselves. */
  let rev = $state(0)
  let current = $state.raw<BookFile | null>(null)
  /** The chapter last opened: what a style is previewed on. */
  let chapter = $state.raw<BookFile | null>(null)
  let tab = $state<'files' | 'text' | 'preview'>('preview')
  let showPreview = $state(true)
  let saving = $state(false)
  let note = $state('')
  let wasEdited = $state(false)
  let confirm = $state<'leave' | 'restore' | null>(null)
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
  let originals = new Map<string, string>()
  let res = $state.raw<Resources | null>(null)
  let code = $state<CodeEditor>()

  onMount(load)
  onDestroy(() => res?.dispose())

  async function load() {
    problem = ''
    try {
      const bytes = new Uint8Array(await invoke<ArrayBuffer>('read_library_book', { id: book.id }))
      const opened = openBook(bytes, book.format)
      res?.dispose()
      res = new Resources(opened)
      originals = new Map(opened.files.map((f) => [f.path, f.text ?? '']))
      deletedSome = false
      ebook = opened
      const first = listed(opened).find((f) => f.kind === 'text') ?? opened.files[0] ?? null
      open(first)
      wasEdited = await invoke<boolean>('book_was_edited', { id: book.id })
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
  const changed = $derived.by(() => {
    void rev
    return new Set(ebook?.files.filter((f) => !originals.has(f.path) || (f.text != null && f.text !== originals.get(f.path))).map((f) => f.path) ?? [])
  })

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

  function deleteFiles() {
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
  /** A file taken away is a change to save, though no text changed. */
  let deletedSome = $state(false)

  function open(file: BookFile | null) {
    stopEditing(false)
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
    current.text = text
    rev++
  }

  // ---- the preview --------------------------------------------------------------------------------------------------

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
    open(next)
    if (isMobile) tab = 'preview'
  }
  let preview = $state.raw<Preview | null>(null)
  let frame = $state<HTMLIFrameElement>()
  let keepScroll: { path: string; y: number } | null = null
  let previewTimer = 0
  let lastShown: BookFile | null = null

  $effect(() => {
    void rev
    const file = shown
    if (!ebook || !file || !res || !(showPreview || isMobile)) return
    const now = file !== lastShown
    lastShown = file
    clearTimeout(previewTimer)
    // At once for another file; while typing, once the typing pauses.
    previewTimer = window.setTimeout(() => rebuild(file), now ? 0 : 350)
  })

  function rebuild(file: BookFile) {
    if (!ebook || !res || editing) return
    const win = frame?.contentWindow
    keepScroll = win && lastBuilt === file.path ? { path: file.path, y: win.scrollY } : null
    lastBuilt = file.path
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
    if (preview.edit) doc.documentElement.classList.add('ra-can-edit')
    doc.addEventListener('click', (e) => clicked(e, false))
    doc.addEventListener('dblclick', (e) => clicked(e, true))
    doc.addEventListener('keydown', keyInFrame)
  }

  function clicked(e: MouseEvent, twice: boolean) {
    const target = e.target as Element | null
    if (!target || !ebook) return
    const link = target.closest('a[href]')
    if (link && !editing) {
      e.preventDefault()
      // A link to another chapter opens it, as a reader would follow it.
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
    const text = (target.closest('[data-p], [data-i]')?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
    if (!text || !shown || shown !== current) return
    // The code may write the words with line breaks or markup between them: the first few words are enough to find it.
    const words = text.split(' ').slice(0, 4).join(' ')
    code?.find(words)
  }

  // ---- editing in the preview ---------------------------------------------------------------------------------------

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
    if (!preview?.edit || !file) return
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
    // The cursor goes where the tap was, not to the paragraph's start.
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
    // Nothing kept: the preview again, without what was typed in it.
    if (shown) rebuild(shown)
  }

  function keyInFrame(e: KeyboardEvent) {
    if (!editing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      stopEditing(false)
    } else if (e.key === 'Enter' && !e.shiftKey) {
      // A paragraph stays one paragraph; Shift+Enter breaks the line within it.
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

  // ---- saving -------------------------------------------------------------------------------------------------------

  async function save() {
    if (!ebook || saving) return
    stopEditing(true)
    saving = true
    try {
      const bytes = saveBook(ebook)
      await invoke('replace_book_file', bytes, { headers: { 'x-book-id': book.id } })
      originals = new Map(ebook.files.map((f) => [f.path, f.text ?? '']))
      deletedSome = false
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

  async function restore() {
    confirm = null
    await invoke('restore_book_file', { id: book.id })
    await load()
    say(t('editor.restored'))
    onSaved()
  }

  /** Esc, and a phone's back: a step back at a time. On a phone, from a file's preview or code to the list of files,
   *  where it was opened from, and only from there out of the editor. (✕ closes it at once.) */
  function back() {
    if (editing) return stopEditing(false)
    if (picking) return stopPicking()
    if (isMobile && tab !== 'files') return void (tab = 'files')
    close()
  }

  function close() {
    if (editing) return stopEditing(false)
    if (picking) return stopPicking()
    if (changed.size || deletedSome) confirm = 'leave'
    else onClose()
  }

  let noteTimer = 0
  function say(text: string) {
    note = text
    clearTimeout(noteTimer)
    noteTimer = window.setTimeout(() => (note = ''), 2600)
  }

  function keydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      save()
    } else if (e.key === 'Escape' && !confirm && !deleting && !renaming && !paragraph && !document.querySelector('.cm-panel')) {
      back()
    }
  }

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

<svelte:window onkeydown={keydown} />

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
    {#if current?.text != null && (!isMobile || tab === 'text')}
      <button class="icon" title="{t('editor.undo')} (Ctrl+Z)" aria-label={t('editor.undo')} onclick={() => code?.undo()}><Icon name="undo" size={18} /></button>
      <button class="icon" title="{t('editor.redo')} (Ctrl+Y)" aria-label={t('editor.redo')} onclick={() => code?.redo()}><Icon name="redo" size={18} /></button>
      <button class="icon" title="{t('editor.search')} (Ctrl+F)" aria-label={t('editor.search')} onclick={() => code?.search()}><Icon name="search" size={18} /></button>
    {/if}
    {#if !isMobile}
      <button class="icon" class:on={showPreview} title={t('editor.preview')} aria-label={t('editor.preview')} aria-pressed={showPreview} onclick={() => (showPreview = !showPreview)}>
        <Icon name="layoutDouble" size={18} />
      </button>
    {/if}
    {#if wasEdited}
      <button class="icon" title={t('editor.restore')} aria-label={t('editor.restore')} onclick={() => (confirm = 'restore')}><Icon name="refresh" size={18} /></button>
    {/if}
    <button class="save" disabled={(!changed.size && !deletedSome) || saving} onclick={save} title="{t('ui.save')} (Ctrl+S)">
      {t('ui.save')}{#if changed.size}<span class="count">{changed.size}</span>{/if}
    </button>
  </header>
  {/if}

  {#if problem}
    <p class="problem">{problem}</p>
  {:else if !ebook}
    <p class="loading">{t('editor.loading')}</p>
  {:else}
    <div class="panes" class:no-preview={!showPreview} data-tab={tab}>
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

      <section class="code-pane">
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
          {#if preview.error}<p class="broken" role="status">{t('editor.broken', { error: preview.error })}</p>{/if}
          {#if editing}
            <div class="edit-bar">
              <span>{t('editor.editing')}</span>
              <button onclick={() => stopEditing(false)}>{t('ui.cancel')}</button>
              <button class="done" onclick={() => stopEditing(true)}>{t('edit.done')}</button>
            </div>
          {:else if preview.edit}
            <p class="hint">{isMobile ? t('editor.tapHint') : t('editor.dblHint')}</p>
          {/if}
          <iframe bind:this={frame} src={preview.url} title={t('editor.preview')} onload={wire}></iframe>
          {#if chapters.length > 1 && at >= 0 && !editing}
            <div class="steps">
              <button disabled={at <= 0} title={t('editor.previous')} aria-label={t('editor.previous')} onclick={() => step(-1)}><Icon name="back" size={20} /></button>
              <span class="where">
                <span class="where-name">{nameOf(chapters[at]!)}</span>
                <small>{t('editor.chapterOf', { n: at + 1, total: chapters.length })}</small>
              </span>
              <button disabled={at >= chapters.length - 1} title={t('editor.next')} aria-label={t('editor.next')} onclick={() => step(1)}><Icon name="chevron" size={20} /></button>
            </div>
          {/if}
        {:else}
          <p class="empty">{t('editor.noPreview')}</p>
        {/if}
      </section>
    </div>

    {#if isMobile}
      <nav class="tabs">
        <button class:on={tab === 'files'} onclick={() => (tab = 'files')}><Icon name="list" size={20} /><span>{t('editor.files')}</span></button>
        <!-- Not focused on its own: the phone's keyboard would cover the code. A tap in it brings the keyboard. -->
        <button class:on={tab === 'text'} onclick={() => (tab = 'text')}><Icon name="code" size={20} /><span>{t('editor.text')}</span></button>
        <button class:on={tab === 'preview'} onclick={() => (tab = 'preview')}><Icon name="book" size={20} /><span>{t('editor.preview')}</span></button>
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

<input
  bind:this={adder}
  type="file"
  multiple
  hidden
  accept=".xhtml,.html,.htm,.css,.jpg,.jpeg,.png,.gif,.svg,.webp,.ttf,.otf,.woff,.woff2"
  onchange={addFromDisk}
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
      <!-- The name before its ending is selected, so what is typed replaces it and the ending stays. -->
      <input
        class="filled"
        bind:value={newName}
        spellcheck="false"
        autocapitalize="off"
        onkeydown={(e) => e.key === 'Enter' && rename()}
        {@attach (el: HTMLInputElement) => {
          // A frame later: the dialog moves itself to the page's root once it is made, which takes focus away.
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
    confirmLabel={t('editor.leave')}
    danger
    altLabel={t('ui.save')}
    onAlt={async () => {
      confirm = null
      await save()
      if (!changed.size && !deletedSome) onClose()
    }}
    onConfirm={onClose}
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
  .save {
    display: inline-flex; align-items: center; gap: 0.4rem; margin-left: 0.3rem; padding: 0.5rem 1.1rem; border: none; border-radius: 999px;
    font-weight: 600; font-size: 0.92rem; color: color-mix(in srgb, var(--accent) 85%, var(--fg));
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  .save:disabled { opacity: 0.45; }
  .count { min-width: 1.2em; padding: 0 0.35em; border-radius: 999px; font-size: 0.75rem; color: var(--bg); background: var(--accent); }

  .panes { flex: 1; min-height: 0; display: grid; grid-template-columns: 250px minmax(0, 1fr) minmax(0, 1fr); }
  .panes.no-preview { grid-template-columns: 250px minmax(0, 1fr); }
  .panes.no-preview .preview-pane { display: none; }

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
  /* The name takes what is left, and shortens with an ellipsis: a long chapter title pushed the bin off the row. */
  .files li > button:first-child { flex: 1 1 0; min-width: 0; }
  /* A list to tap, not text to select: holding a row on a phone selected its words. */
  .files { -webkit-user-select: none; user-select: none; }
  /* A computer: a pencil and a bin over the row's end, under the pointer. */
  .row-tools { position: absolute; right: 0.3rem; display: flex; gap: 0.1rem; opacity: 0; }
  .files li:hover .row-tools, .files li:focus-within .row-tools { opacity: 1; }
  /* Under the pointer the name makes room for them, shortening with its ellipsis. */
  .files li:hover > button:first-child, .files li:focus-within > button:first-child { padding-right: 62px; }
  .files li .row-tools button {
    flex: none; display: grid; place-items: center; width: 26px; height: 26px; min-height: 0; padding: 0; border-radius: 50%;
    color: var(--muted); background: none;
  }
  .files li .row-tools button:hover { color: var(--fg); background: var(--fill); }
  .files li .row-tools .remove:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
  /* Picking: a round tick in place of the file's icon. */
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
  /* Under the preview: the chapter before and after, its name and place between them. Light, as the page above it. */
  .steps { flex-shrink: 0; display: flex; align-items: center; gap: 0.3rem; padding: 0.3rem 0.4rem; color: #2a2722; background: #f1efe9; border-top: 1px solid #e4e0d6; }
  .steps button {
    flex: none; display: grid; place-items: center; width: 40px; height: 40px; min-height: 0; padding: 0; border: none; border-radius: 50%;
    color: #2a2722; background: none;
  }
  .steps button:hover:not(:disabled) { background: rgb(0 0 0 / 0.06); }
  .steps button:disabled { opacity: 0.3; }
  .where { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; text-align: center; }
  .where-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.88rem; font-weight: 600; }
  .where small { font-size: 0.74rem; color: #6b665e; }
  .phone .steps button { width: 46px; height: 46px; }
  .preview-pane { position: relative; min-width: 0; min-height: 0; display: flex; flex-direction: column; border-left: 1px solid var(--line); background: #fbfaf6; }
  iframe { flex: 1; width: 100%; border: none; background: #fbfaf6; }
  .hint, .broken, .edit-bar { flex-shrink: 0; margin: 0; padding: 0.45rem 0.9rem; font-size: 0.82rem; }
  .hint { color: #6b665e; background: #f1efe9; }
  .broken { color: #b4232a; background: #fbe9e9; }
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
