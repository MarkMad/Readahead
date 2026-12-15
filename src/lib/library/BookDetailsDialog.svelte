<script lang="ts">
  import { t } from '../i18n'
  import { onDestroy, onMount, tick, untrack } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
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

  type Field = 'title' | 'author' | keyof BookDetails
  type Cover = { kind: 'keep' } | { kind: 'picture'; blob: Blob; url: string } | { kind: 'remove' }

  const start = untrack(() => book)
  let title = $state(start.title)
  let author = $state(start.author)
  let details = $state<BookDetails>({ ...NO_DETAILS, ...start.details })
  let cover = $state<Cover>({ kind: 'keep' })
  let busy = $state(false)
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
    if (Object.values(start.details).some(Boolean)) return
    try {
      const fromFile = await detailsFromFile(start)
      details = { ...fromFile.details, ...pickFilled(details) }
      if (!author) author = fromFile.author
    } catch (e) {
      console.warn('Could not read the book file', e)
    }
  })

  onDestroy(() => {
    if (cover.kind === 'picture') URL.revokeObjectURL(cover.url)
  })

  const pickFilled = (d: BookDetails) => Object.fromEntries(Object.entries(d).filter(([, v]) => v)) as Partial<BookDetails>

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

  async function save() {
    if (!title.trim()) {
      page = isMobile ? 'title' : null
      problem = t('edit.needsTitle')
      return
    }
    busy = true
    problem = ''
    try {
      const trimmed = Object.fromEntries(Object.entries(details).map(([k, v]) => [k, v.trim()])) as unknown as BookDetails
      await setBookDetails(book.id, title, author, trimmed)
      if (cover.kind === 'picture') await changeCover(book, cover.blob)
      else if (cover.kind === 'remove') await removeCover(book.id)
      onSaved()
    } catch (e) {
      problem = String(e)
      busy = false
    }
  }

  async function openPage(f: Field) {
    page = f
    await tick()
    const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('.page-field')
    el?.focus({ preventScroll: true })
  }
</script>

<input bind:this={picker} type="file" accept="image/*" hidden onchange={choosePicture} />

{#snippet coverBlock()}
  <div class="cover-col">
    <button type="button" class="cover" title={t('edit.choosePicture')} onclick={() => picker.click()}>
      {#if shownCover}
        <img src={shownCover} alt="" />
      {:else}
        <span class="blank"><Icon name="book" size={34} /><span>{title}</span></span>
      {/if}
      <span class="change"><Icon name="pencil" size={16} /></span>
    </button>
    <div class="cover-actions">
      <button type="button" class="soft" onclick={() => picker.click()}><Icon name="image" size={15} /> {t('edit.choosePicture')}</button>
      <button type="button" class="soft" disabled={busy} onclick={coverFromBook}><Icon name="book" size={15} /> {t('edit.coverFromBook')}</button>
      {#if shownCover}
        <button type="button" class="soft danger" onclick={() => setCover({ kind: 'remove' })}><Icon name="trash" size={15} /> {t('edit.removeCover')}</button>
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
      onkeydown={(e) => e.key === 'Enter' && page && (e.preventDefault(), (page = null))}
    />
  {/if}
{/snippet}

<datalist id="edit-languages">
  {#each LANGUAGES as code (code)}<option value={code}>{languageLabel(code)}</option>{/each}
</datalist>

{#if isMobile && page}
  <!-- A phone: one field on a page of its own. -->
  <Dialog title={labels[page]} onClose={() => (page = null)} onBack={() => (page = null)} action={{ label: t('edit.done'), run: () => (page = null) }}>
    {@render input(page, 'filled page-field')}
    {#if page === 'language' && details.language}<p class="note">{languageLabel(details.language)}</p>{/if}
    {#if page === 'title' || page === 'author'}
      <button type="button" class="soft" onclick={swap}><Icon name="swap" size={15} /> {t('edit.swap')}</button>
    {/if}
  </Dialog>
{:else}
  <Dialog title={t('edit.heading')} {onClose} width={780} action={{ label: t('ui.save'), run: save, disabled: busy }}>
    {#if isMobile}
      {@render coverBlock()}
      <ul class="rows">
        {#each ['title', 'author', 'series', 'seriesIndex', 'publisher', 'language', 'published', 'isbn', 'description'] as const as f (f)}
          <li>
            <button type="button" class="row" class:main={f === 'title'} onclick={() => openPage(f)}>
              <span class="row-label">{labels[f]}</span>
              <span class="row-value" class:empty={!valueOf(f)}>
                {#if !valueOf(f)}{t('edit.add')}{:else if f === 'language'}{languageLabel(details.language)}{:else}{valueOf(f)}{/if}
              </span>
            </button>
          </li>
        {/each}
      </ul>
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
    <button type="button" class="soft from-file" disabled={busy} onclick={fromFile}><Icon name="undo" size={15} /> {t('edit.fromFile')}</button>
  </Dialog>
{/if}

<style>
  .grid { display: grid; grid-template-columns: 190px 1fr; gap: 1.4rem; align-items: start; }
  .fields { display: flex; flex-direction: column; gap: 0.9rem; min-width: 0; }
  .field { display: flex; flex-direction: column; gap: 0.35rem; flex: 1; min-width: 0; }
  .pair { display: flex; align-items: flex-end; gap: 0.6rem; }
  .pair.series .index { flex: 0 0 5.5rem; }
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
    color: #fff; background: rgb(0 0 0 / 0.5); opacity: 0; transition: opacity 150ms ease;
  }
  .cover:hover .change, .cover:focus-visible .change { opacity: 1; }
  .cover-actions { display: flex; flex-direction: column; gap: 0.35rem; }

  .soft {
    display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; padding: 0.5rem 0.8rem; border: none; border-radius: 12px;
    font-size: 0.86rem; color: var(--fg); background: var(--fill);
  }
  .soft:hover:not(:disabled) { background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .soft:disabled { opacity: 0.5; }
  .soft.danger { color: #e5484d; background: color-mix(in srgb, #e5484d 8%, transparent); }
  .from-file { align-self: flex-start; }
  .problem { margin: 0; padding: 0.6rem 0.8rem; border-radius: 12px; font-size: 0.88rem; color: #e5484d; background: color-mix(in srgb, #e5484d 9%, transparent); }
  .note { margin: -0.4rem 0 0 0.2rem; color: var(--muted); font-size: 0.9rem; }

  /* A phone: the cover in the middle, the fields a list of rows below it. */
  :global(html.mobile) .cover-col { align-items: center; }
  :global(html.mobile) .cover { width: 46%; max-width: 200px; }
  :global(html.mobile) .change { opacity: 1; }
  :global(html.mobile) .cover-actions { flex-direction: row; flex-wrap: wrap; justify-content: center; }
  :global(html.mobile) .soft { min-height: 42px; font-size: 0.95rem; }
  :global(html.mobile) .from-file { align-self: center; }

  .rows { list-style: none; margin: 0; padding: 0; border-radius: 18px; overflow: hidden; background: var(--fill); }
  .rows li + li { border-top: 1px solid color-mix(in srgb, var(--fg) 7%, transparent); }
  .row {
    display: flex; flex-direction: column; align-items: flex-start; gap: 0.15rem; width: 100%; min-height: 60px; padding: 0.65rem 1rem;
    border: none; border-radius: 0; text-align: left; color: var(--fg); background: none;
  }
  .row:active { background: color-mix(in srgb, var(--fg) 6%, transparent); }
  .row-label { font-size: 0.8rem; font-weight: 600; color: var(--muted); }
  .row-value {
    font-size: 1.02rem; max-width: 100%; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  }
  .row.main .row-value { font-size: 1.2rem; font-weight: 600; }
  .row-value.empty { color: color-mix(in srgb, var(--accent) 80%, var(--fg)); }
  :global(html.mobile) textarea.page-field { min-height: 55vh; }
</style>
