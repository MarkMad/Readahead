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
  import { chapterName, listed, openBook, resolvePath, saveBook, type BookFile, type EditableBook, type FileKind } from './bookFiles'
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
      originals = new Map(opened.files.filter((f) => f.text != null).map((f) => [f.path, f.text!]))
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
    return new Set(ebook?.files.filter((f) => f.text != null && f.text !== originals.get(f.path)).map((f) => f.path) ?? [])
  })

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
    if (keepScroll && keepScroll.path === lastBuilt) frame!.contentWindow?.scrollTo(0, keepScroll.y)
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
      originals = new Map(ebook.files.filter((f) => f.text != null).map((f) => [f.path, f.text!]))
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

  function close() {
    if (editing) return stopEditing(false)
    if (changed.size) confirm = 'leave'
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
    } else if (e.key === 'Escape' && !confirm && !paragraph && !document.querySelector('.cm-panel')) {
      close()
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
  const nameOf = (f: BookFile) => (f.kind === 'text' && ebook?.format === 'epub' ? chapterName(f) : (f.path.split('/').pop() ?? f.path))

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

  async function focusCode() {
    await tick()
    code?.focus()
  }
</script>

<svelte:window onkeydown={keydown} />

<div class="editor" class:phone={isMobile} role="application" aria-label={t('editor.heading', { title: book.title })}>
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
    <button class="save" disabled={!changed.size || saving} onclick={save} title="{t('ui.save')} (Ctrl+S)">
      {t('ui.save')}{#if changed.size}<span class="count">{changed.size}</span>{/if}
    </button>
  </header>

  {#if problem}
    <p class="problem">{problem}</p>
  {:else if !ebook}
    <p class="loading">{t('editor.loading')}</p>
  {:else}
    <div class="panes" class:no-preview={!showPreview} data-tab={tab}>
      <nav class="files" aria-label={t('editor.files')}>
        {#each groups as g (g.kind)}
          <h3>{label[g.kind]} <span>{g.files.length}</span></h3>
          <ul>
            {#each g.files as f (f.path)}
              <li>
                <button class:current={f === current} onclick={() => open(f)} title={f.path}>
                  <Icon name={icon[f.kind]} size={15} />
                  <span class="file-name">{nameOf(f)}</span>
                  {#if changed.has(f.path)}<span class="dot" title={t('editor.changed')}></span>{/if}
                </button>
              </li>
            {/each}
          </ul>
        {/each}
      </nav>

      <section class="code-pane">
        {#if current?.text != null}
          {#key current}
            <CodeEditor bind:this={code} text={current.text} lang={langOf(current)} onChange={typed} />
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
        {:else}
          <p class="empty">{t('editor.noPreview')}</p>
        {/if}
      </section>
    </div>

    {#if isMobile}
      <nav class="tabs">
        <button class:on={tab === 'files'} onclick={() => (tab = 'files')}><Icon name="list" size={20} /><span>{t('editor.files')}</span></button>
        <button class:on={tab === 'text'} onclick={() => ((tab = 'text'), focusCode())}><Icon name="code" size={20} /><span>{t('editor.text')}</span></button>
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
      if (!changed.size) onClose()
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
  .files li button {
    display: flex; align-items: center; gap: 0.55rem; width: 100%; min-height: 34px; padding: 0.35rem 0.6rem; border: none; border-radius: 10px;
    text-align: left; font-size: 0.86rem; color: var(--fg); background: none;
  }
  .files li button:hover { background: var(--fill); }
  .files li button.current { color: color-mix(in srgb, var(--accent) 85%, var(--fg)); background: color-mix(in srgb, var(--accent) 13%, transparent); }
  .files li button :global(svg) { flex-shrink: 0; opacity: 0.7; }
  .file-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { flex-shrink: 0; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }

  .code-pane { min-width: 0; min-height: 0; overflow: hidden; }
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
  .problem { color: #e5484d; }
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
