<script lang="ts">
  import { t } from '../i18n'
  import { onDestroy, onMount, tick, untrack } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { fade } from 'svelte/transition'
  import { DETAILS_FORMATS, EDITABLE_FORMATS, openBook, saveBook, writeDetails } from '../editor/bookFiles'
  import { invoke } from '@tauri-apps/api/core'
  import { settings } from '../settings/settings.svelte'
  import { editText } from './bookEdit.svelte'
  import { forgetText } from './bookText'
  import { isMobile } from '../platform/platform'
  import {
    changeCover,
    coverInFile,
    coverUrl,
    detailsFromFile,
    languageLabel,
    NO_DETAILS,
    removeCover,
    setBookDetails,
    type Book,
    type BookDetails,
  } from './library'

  // Editing what is known about a book, as Calibre's "Edit metadata" does: its cover on the left, the fields on the
  // right. On a phone the fields are a list, as in a phone's contacts: a tap on one opens a page with it alone, so a
  // field is never typed in under the keyboard with the others crowding it. Nothing is kept until Save.
  let { book, onClose, onSaved }: { book: Book; onClose: () => void; onSaved: () => void } = $props()

  type TextDetailField = 'series' | 'seriesIndex' | 'publisher' | 'language' | 'published' | 'isbn' | 'description'
  type Field = 'title' | 'author' | TextDetailField
  type Cover = { kind: 'keep' } | { kind: 'picture'; blob: Blob; url: string } | { kind: 'remove' }

  const start = untrack(() => book)
  let title = $state(start.title)
  let author = $state(start.author)
  let details = $state<BookDetails>({ ...NO_DETAILS, ...start.details })
  let cover = $state<Cover>({ kind: 'keep' })
  let busy = $state(false)
  /** The cover's buttons, shown on it. */
  let coverMenu = $state(false)
  let coverBox = $state<HTMLElement>()
  // The cover's menu closes on a tap anywhere else, and on Esc (a phone's back) before the dialog would.
  $effect(() => {
    if (!coverMenu) return
    // A tap elsewhere only closes the menu: the click it makes is swallowed, so the row under it does not open.
    const away = (e: PointerEvent) => {
      if (coverBox?.contains(e.target as Node)) return
      coverMenu = false
      const swallow = (c: MouseEvent) => (c.stopPropagation(), c.preventDefault())
      document.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 600)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      coverMenu = false
    }
    document.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', esc, true)
    }
  })
  let confirmRemove = $state(false)
  let problem = $state('')
  /** On a phone: the field open on a page of its own. */
  let page = $state<Field | null>(null)
  let picker: HTMLInputElement

  const LANGUAGES = ['ru', 'en', 'uk', 'be', 'ro', 'fr', 'de', 'es', 'it', 'pt', 'pl', 'cs', 'nl', 'sv', 'tr', 'ja', 'zh', 'ko', 'ar', 'he']

  const labels: Record<Field, string> = {
    title: t('edit.title'),
    author: t('edit.author'),
    series: t('edit.series'),
    seriesIndex: t('edit.seriesIndex'),
    publisher: t('edit.publisher'),
    language: t('edit.language'),
    published: t('edit.published'),
    isbn: t('edit.isbn'),
    description: t('edit.description'),
  }
  const hints: Partial<Record<Field, string>> = {
    author: t('edit.authorHint'),
    seriesIndex: '2',
    language: 'ru, en-GB',
    published: t('edit.publishedHint'),
    isbn: '978-5-17-090000-0',
  }

  const shownCover = $derived(cover.kind === 'picture' ? cover.url : cover.kind === 'remove' ? null : coverUrl(book))

  // A book never edited starts from what its file says, which may say more than the library kept on adding it.
  onMount(async () => {
    const hasDetails = (['series', 'seriesIndex', 'publisher', 'language', 'published', 'isbn', 'description'] as const).some((k) => !!start.details[k])
    if (hasDetails && (start.details.genres?.length ?? 0) > 0) return
    try {
      const fromFile = await detailsFromFile(start)
      details = { ...fromFile.details, ...pickFilled(details), genres: details.genres?.length ? details.genres : (fromFile.details.genres ?? []) }
      if (!author) author = fromFile.author
      // What the file filled in is where the form starts from, not a change.
      shown = now()
    } catch (e) {
      console.warn('Could not read the book file', e)
    }
  })

  onDestroy(() => {
    if (cover.kind === 'picture') URL.revokeObjectURL(cover.url)
  })

  const pickFilled = (d: BookDetails) =>
    Object.fromEntries(Object.entries(d).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : !!v))) as Partial<BookDetails>

  const valueOf = (f: Field) => (f === 'title' ? title : f === 'author' ? author : details[f])
  function setValue(f: Field, v: string) {
    if (f === 'title') title = v
    else if (f === 'author') author = v
    else details[f] = v
  }

  function setCover(next: Cover) {
    if (cover.kind === 'picture') URL.revokeObjectURL(cover.url)
    cover = next
  }

  function choosePicture(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0]
    ;(e.target as HTMLInputElement).value = ''
    if (file?.type.startsWith('image/')) setCover({ kind: 'picture', blob: file, url: URL.createObjectURL(file) })
  }

  async function coverFromBook() {
    busy = true
    try {
      const blob = await coverInFile(book)
      if (blob) setCover({ kind: 'picture', blob, url: URL.createObjectURL(blob) })
      else problem = t('edit.noCoverInFile')
    } catch (e) {
      problem = String(e)
    } finally {
      busy = false
    }
  }

  /** Back to what the book's file says, for every field. */
  async function fromFile() {
    busy = true
    problem = ''
    try {
      const f = await detailsFromFile(book)
      title = f.title
      author = f.author
      details = f.details
    } catch (e) {
      problem = String(e)
    } finally {
      busy = false
    }
  }

  function swap() {
    ;[title, author] = [author, title]
  }

  // Into the book's file too (an EPUB, an FB2), for other apps: as the settings say, or asked.
  const canWriteFile = DETAILS_FORMATS.includes(start.format)
  let askFile = $state(false)
  let afterSave: (() => void) | undefined

  /** Saves (asking first whether into the file too, when the settings say to ask), closes, then `then`. */
  async function save(then?: () => void) {
    if (!title.trim()) {
      page = isMobile ? 'title' : null
      problem = t('edit.needsTitle')
      return
    }
    const intoFile = canWriteFile && changed && settings.detailsToFile !== 'never'
    if (intoFile && settings.detailsToFile === 'ask') {
      afterSave = then
      askFile = true
      return
    }
    if (await commit(intoFile)) then?.()
  }

  /** The book's file with these details (and a chosen cover) in it, kept as it came the first time. */
  async function writeIntoFile(trimmed: BookDetails) {
    const ebook = openBook(new Uint8Array(await invoke<ArrayBuffer>('read_library_book', { id: book.id })), start.format)
    const picture = cover.kind === 'picture' ? { bytes: new Uint8Array(await cover.blob.arrayBuffer()), mediaType: cover.blob.type || 'image/jpeg' } : undefined
    writeDetails(ebook, { title: title.trim(), author: author.trim(), ...trimmed }, picture)
    await invoke('replace_book_file', saveBook(ebook), { headers: { 'x-book-id': book.id } })
    forgetText(book.id)
  }

  /** Saves, then closes; says whether it saved. */
  async function commit(intoFile: boolean): Promise<boolean> {
    busy = true
    problem = ''
    try {
      const trimmed: BookDetails = {
        series: details.series.trim(),
        seriesIndex: details.seriesIndex.trim(),
        publisher: details.publisher.trim(),
        language: details.language.trim(),
        published: details.published.trim(),
        isbn: details.isbn.trim(),
        description: details.description.trim(),
        genres: details.genres ?? [],
      }
      await setBookDetails(book.id, title, author, trimmed)
      if (cover.kind === 'picture') await changeCover(book, cover.blob)
      else if (cover.kind === 'remove') await removeCover(book.id)
      if (intoFile) await writeIntoFile(trimmed)
      onSaved()
      return true
    } catch (e) {
      problem = String(e)
      busy = false
      return false
    }
  }

  // The text editor opens from here, in place of this window. With changes not saved yet, it asks first.
  const canEditText = EDITABLE_FORMATS.includes(start.format)
  const now = () => JSON.stringify({ title, author, details })
  /** The form as it was first shown. */
  let shown = $state(untrack(now))
  const changed = $derived(cover.kind !== 'keep' || now() !== shown)
  let askLeave = $state(false)
  function openText() {
    if (changed) askLeave = true
    else {
      onClose()
      editText(start)
    }
  }

  /** How far down the list of fields was scrolled, to come back to it from a field's page. */
  let listScroll = 0
  /** An element at the top of the list of fields: the dialog's scrolling body is around it (the field's page may still
   *  be on its way out, so it is not found by looking it up). */
  let listTop = $state<HTMLElement>()
  const body = () => listTop?.closest<HTMLElement>('.body')

  async function closePage() {
    page = null
    await tick()
    const el = body()
    if (el) el.scrollTop = listScroll
  }

  async function openPage(f: Field) {
    listScroll = body()?.scrollTop ?? 0
    page = f
    await tick()
    const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('.page-field')
    el?.focus({ preventScroll: true })
  }
</script>

<input bind:this={picker} type="file" accept="image/*" hidden onchange={choosePicture} />

{#snippet coverBlock()}
  <!-- The cover's own buttons are on it: a tap on it (or a pointer over it) shows them over its lower part. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="cover-col" onmouseleave={() => !isMobile && (coverMenu = false)}>
    <div class="cover-box" bind:this={coverBox}>
      <button
        type="button"
        class="cover"
        aria-label={t('edit.coverActions')}
        aria-expanded={coverMenu}
        onmouseenter={() => !isMobile && (coverMenu = true)}
        onclick={() => (coverMenu = !coverMenu)}
      >
        {#if shownCover}
          <img src={shownCover} alt="" />
        {:else}
          <span class="blank"><Icon name="book" size={34} /><span>{title}</span></span>
        {/if}
        {#if !coverMenu}<span class="change"><Icon name="pencil" size={16} /></span>{/if}
      </button>
      {#if coverMenu}
        <div class="cover-menu" role="menu" transition:fade={{ duration: 120 }}>
          <button type="button" role="menuitem" onclick={() => ((coverMenu = false), picker.click())}><Icon name="image" size={16} /> {t('edit.choosePicture')}</button>
          <button type="button" role="menuitem" disabled={busy} onclick={() => ((coverMenu = false), coverFromBook())}><Icon name="book" size={16} /> {t('edit.coverFromBook')}</button>
          {#if shownCover}
            <button type="button" role="menuitem" class="danger" onclick={() => ((coverMenu = false), (confirmRemove = true))}><Icon name="trash" size={16} /> {t('edit.removeCover')}</button>
          {/if}
        </div>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet input(f: Field, cls = 'filled')}
  {#if f === 'description'}
    <textarea class="{cls} description" rows="8" value={valueOf(f)} oninput={(e) => setValue(f, e.currentTarget.value)} maxlength="20000"></textarea>
  {:else}
    <input
      class={cls}
      type="text"
      value={valueOf(f)}
      oninput={(e) => setValue(f, e.currentTarget.value)}
      placeholder={hints[f] ?? ''}
      list={f === 'language' ? 'edit-languages' : undefined}
      inputmode={f === 'seriesIndex' ? 'decimal' : undefined}
      maxlength={f === 'title' ? 500 : 300}
      enterkeyhint="done"
      onkeydown={(e) => e.key === 'Enter' && page && (e.preventDefault(), closePage())}
    />
  {/if}
{/snippet}

<datalist id="edit-languages">
  {#each LANGUAGES as code (code)}<option value={code}>{languageLabel(code)}</option>{/each}
</datalist>

{#snippet tools()}
  <button type="button" class="tool" title={t('edit.fromFile')} aria-label={t('edit.fromFile')} disabled={busy} onclick={fromFile}>
    <Icon name="undo" size={19} />
  </button>
  {#if canEditText && !isMobile}
    <button type="button" class="to-text" title={t('book.editTextHint')} onclick={openText}>
      <Icon name="code" size={16} /> {t('book.editText')}
    </button>
  {/if}
{/snippet}

<!-- A phone's field opens on a page of its own inside the same dialog: the dialog stays, its bar and content change. -->
<Dialog
  title={isMobile && page ? labels[page] : t('edit.heading')}
  onClose={isMobile && page ? closePage : onClose}
  onBack={isMobile && page ? closePage : undefined}
  width={780}
  tools={isMobile && page ? undefined : tools}
  action={isMobile && page ? { label: t('edit.done'), run: closePage } : { label: t('ui.save'), run: save, disabled: busy || !changed }}
>
  {#if isMobile && page}
    {#if page === 'series'}
      <label class="field stack"><span class="field-label">{labels.series}</span>{@render input('series', 'filled page-field')}</label>
      <label class="field stack"><span class="field-label">{labels.seriesIndex}</span>{@render input('seriesIndex')}</label>
    {:else}
      {@render input(page, 'filled page-field')}
    {/if}
    {#if page === 'language' && details.language}<p class="note">{languageLabel(details.language)}</p>{/if}
    {#if page === 'title' || page === 'author'}
      <button type="button" class="soft" onclick={swap}><Icon name="swap" size={15} /> {t('edit.swap')}</button>
    {/if}
  {:else}
    <span bind:this={listTop} hidden></span>
    {#if isMobile}
      {@render coverBlock()}
      <!-- A phone: the fields as rows in groups, as a phone's settings are; a tap opens one on its own page. -->
      {#each [['title', 'author'], ['series', 'publisher', 'published', 'language', 'isbn'], ['description']] as const as group, g (g)}
        <ul class="rows">
          {#each group as f (f)}
            {@const value = f === 'series' && details.series && details.seriesIndex ? t('details.seriesBook', { series: details.series, n: details.seriesIndex }) : f === 'language' ? languageLabel(details.language) : valueOf(f)}
            <li>
              <button type="button" class="row" class:main={f === 'title'} onclick={() => openPage(f)}>
                <span class="row-text">
                  <span class="row-label">{labels[f]}</span>
                  <span class="row-value" class:empty={!value} class:long={f === 'description'}>{value || t('edit.add')}</span>
                </span>
                <span class="row-go"><Icon name="chevron" size={14} /></span>
              </button>
            </li>
          {/each}
        </ul>
      {/each}
      {#if canEditText}
        <ul class="rows">
          <li>
            <button type="button" class="row" onclick={openText}>
              <span class="row-icon"><Icon name="code" size={18} /></span>
              <span class="row-text">
                <span class="row-value">{t('book.editText')}</span>
                <span class="row-label">{t('book.editTextHint')}</span>
              </span>
              <span class="row-go"><Icon name="chevron" size={14} /></span>
            </button>
          </li>
        </ul>
      {/if}
    {:else}
      <div class="grid">
        {@render coverBlock()}
        <div class="fields">
          <div class="pair">
            <label class="field"><span class="field-label">{labels.title}</span>{@render input('title')}</label>
            <button type="button" class="swap" title={t('edit.swap')} aria-label={t('edit.swap')} onclick={swap}><Icon name="swap" size={16} /></button>
            <label class="field"><span class="field-label">{labels.author}</span>{@render input('author')}</label>
          </div>
          <div class="pair series">
            <label class="field"><span class="field-label">{labels.series}</span>{@render input('series')}</label>
            <label class="field index"><span class="field-label">{labels.seriesIndex}</span>{@render input('seriesIndex')}</label>
          </div>
          <div class="pair">
            <label class="field"><span class="field-label">{labels.publisher}</span>{@render input('publisher')}</label>
            <label class="field"><span class="field-label">{labels.published}</span>{@render input('published')}</label>
          </div>
          <div class="pair">
            <label class="field">
              <span class="field-label">{labels.language}{#if details.language}{` · ${languageLabel(details.language)}`}{/if}</span>
              {@render input('language')}
            </label>
            <label class="field"><span class="field-label">{labels.isbn}</span>{@render input('isbn')}</label>
          </div>
          <label class="field"><span class="field-label">{labels.description}</span>{@render input('description')}</label>
        </div>
      </div>
    {/if}

    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  {/if}
</Dialog>

{#if askFile}
  <ConfirmDialog
    title={t('edit.fileAskTitle')}
    message={t('edit.fileAskMessage')}
    confirmLabel={t('edit.fileAskYes')}
    altLabel={t('edit.fileAskNo')}
    onConfirm={async () => {
      askFile = false
      if (await commit(true)) afterSave?.()
    }}
    onAlt={async () => {
      askFile = false
      if (await commit(false)) afterSave?.()
    }}
    onCancel={() => (askFile = false)}
  />
{/if}

{#if askLeave}
  <ConfirmDialog
    title={t('edit.textLeaveTitle')}
    message={t('edit.textLeaveMessage')}
    confirmLabel={t('edit.saveAndOpen')}
    altLabel={t('edit.openWithoutSaving')}
    onConfirm={() => {
      askLeave = false
      save(() => editText(start))
    }}
    onAlt={() => ((askLeave = false), onClose(), editText(start))}
    onCancel={() => (askLeave = false)}
  />
{/if}

{#if confirmRemove}
  <ConfirmDialog
    title={t('edit.removeCoverTitle')}
    message={t('edit.removeCoverMessage')}
    confirmLabel={t('edit.removeCover')}
    danger
    onConfirm={() => ((confirmRemove = false), setCover({ kind: 'remove' }))}
    onCancel={() => (confirmRemove = false)}
  />
{/if}

<style>
  .grid { display: grid; grid-template-columns: 190px 1fr; gap: 1.4rem; align-items: start; }
  .fields { display: flex; flex-direction: column; gap: 0.9rem; min-width: 0; }
  .field { display: flex; flex-direction: column; gap: 0.35rem; flex: 1; min-width: 0; }
  .pair { display: flex; align-items: flex-end; gap: 0.6rem; }
  .pair.series .index { flex: 0 0 5.5rem; }
  .field.stack { flex: none; }
  .to-text {
    display: inline-flex; align-items: center; gap: 0.4rem; height: 34px; padding: 0 0.8rem; margin-right: 0.3rem; border: none;
    border-radius: 999px; font-size: 0.86rem; color: var(--fg); background: var(--fill);
  }
  .to-text:hover { background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .to-text :global(svg) { color: var(--muted); }
  .row-icon { display: grid; place-items: center; color: var(--muted); margin-right: 0.15rem; }
  .cover-box { position: relative; }
  /* Over the cover's lower part, as wide as its words need: past the cover's edges if they must. */
  .cover-menu {
    position: absolute; z-index: 2; left: 50%; bottom: 8px; translate: -50% 0; width: max-content; min-width: 75%;
    display: flex; flex-direction: column; padding: 4px; border-radius: 10px; white-space: nowrap;
    background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(10px); box-shadow: 0 6px 22px rgb(0 0 0 / 0.3);
  }
  .cover-menu button {
    display: flex; align-items: center; gap: 0.55rem; min-height: 36px; padding: 0.4rem 0.6rem; border: none; border-radius: 7px;
    text-align: left; font-size: 0.85rem; color: var(--fg); background: none;
  }
  .cover-menu button:hover:not(:disabled) { background: color-mix(in srgb, var(--fg) 9%, transparent); }
  .cover-menu button:disabled { opacity: 0.5; }
  .cover-menu .danger { color: var(--danger); }
  .cover-menu :global(svg) { flex-shrink: 0; }
  .description { min-height: 9em; resize: vertical; line-height: 1.5; }

  .swap {
    display: grid; place-items: center; flex-shrink: 0; width: 34px; height: 34px; min-height: 0; margin-bottom: 0.4rem; padding: 0;
    border: none; border-radius: 50%; color: var(--muted); background: none;
  }
  .swap:hover { color: var(--fg); background: var(--fill); }

  .cover-col { display: flex; flex-direction: column; gap: 0.6rem; align-items: stretch; }
  .cover {
    position: relative; display: block; width: 100%; aspect-ratio: 2 / 3; padding: 0; border: none; border-radius: 10px; overflow: hidden;
    background: var(--fill); box-shadow: 0 6px 20px rgb(0 0 0 / 0.18); cursor: pointer;
  }
  .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .blank {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.6rem; height: 100%; padding: 1rem;
    color: var(--muted); font-size: 0.9rem; text-align: center; overflow-wrap: anywhere;
  }
  .change {
    position: absolute; right: 8px; bottom: 8px; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%;
    color: #fff; background: rgb(0 0 0 / 0.5);
  }

  .soft {
    display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; padding: 0.5rem 0.8rem; border: none; border-radius: 12px;
    font-size: 0.86rem; color: var(--fg); background: var(--fill);
  }
  .soft:hover:not(:disabled) { background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .soft:disabled { opacity: 0.5; }
  .problem { margin: 0; padding: 0.6rem 0.8rem; border-radius: 12px; font-size: 0.88rem; color: var(--danger); background: color-mix(in srgb, var(--danger) 9%, transparent); }
  .note { margin: -0.4rem 0 0 0.2rem; color: var(--muted); font-size: 0.9rem; }

  /* A phone: the cover in the middle, small, its buttons a row of chips; the fields rows in groups below it. Nothing in
     the dialog shrinks to fit: its body scrolls instead. */
  :global(html.mobile) .cover-col, .rows { flex-shrink: 0; }
  :global(html.mobile) .cover-col { align-items: center; gap: 0.75rem; }
  :global(html.mobile) .cover-box { width: 46%; max-width: 190px; }
  :global(html.mobile) .cover { border-radius: 8px; }
  :global(html.mobile) .cover-menu button { min-height: 40px; font-size: 0.9rem; }
  :global(html.mobile) .change { opacity: 1; width: 28px; height: 28px; right: 6px; bottom: 6px; }

  .rows { list-style: none; margin: 0; padding: 0; border-radius: 18px; overflow: hidden; background: var(--fill); }
  .rows li + li { border-top: 1px solid color-mix(in srgb, var(--fg) 7%, transparent); }
  .row {
    display: flex; align-items: center; gap: 0.6rem; width: 100%; min-height: 58px; padding: 0.6rem 0.8rem 0.6rem 1rem;
    border: none; border-radius: 0; text-align: left; color: var(--fg); background: none;
  }
  .row:active { background: color-mix(in srgb, var(--fg) 6%, transparent); }
  .row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.12rem; }
  .row-go { display: grid; flex-shrink: 0; color: color-mix(in srgb, var(--fg) 30%, transparent); }
  .row-label { font-size: 0.78rem; font-weight: 600; color: var(--muted); }
  .row-value {
    font-size: 1rem; max-width: 100%; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 1; line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
  }
  .row-value.long { -webkit-line-clamp: 4; line-clamp: 4; font-size: 0.92rem; line-height: 1.45; color: color-mix(in srgb, var(--fg) 80%, transparent); }
  .row.main .row-value { font-size: 1.15rem; font-weight: 600; -webkit-line-clamp: 2; line-clamp: 2; }
  .row-value.empty { color: color-mix(in srgb, var(--fg) 38%, transparent); }
  :global(html.mobile) textarea.page-field { min-height: 55vh; }
</style>
