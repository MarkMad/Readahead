<script lang="ts">
  import { t } from '../i18n'
  import { ask } from '@tauri-apps/plugin-dialog'
  import Icon from '../ui/Icon.svelte'
  import CatalogDialog from './CatalogDialog.svelte'
  import CatalogPicture from './CatalogPicture.svelte'
  import Menu from '../ui/Menu.svelte'
  import { bookMenu, menuAction, openMenuAtPointer } from '../ui/menuState.svelte'
  import { BUILTIN, browsing, catalogs, loadCatalogs, reason, removeCatalog, wantsSignIn, type Catalog } from './catalogs.svelte'
  import { downloadBook, loadFeed, prepareSearch, saveCatalogCover, type CatalogBook, type Feed, type Field, type Searcher } from './opds'
  import { readMetadata, type Book } from '../library/library'
  import { setBookFolder } from '../library/folders'
  import { libraryNav } from '../library/libraryNav.svelte'
  import { HomeBlocked, openHomeSettings } from '../platform/homeNetwork'

  // Online catalogs: the list of them, then the pages of the one being browsed.
  let {
    onRead,
    onAdded,
    say,
  }: { onRead: (b: Book) => void; onAdded: () => Promise<unknown>; say: (message: string) => void } = $props()

  const at = $derived(catalogs.trail.at(-1))

  // Read each time: a sync may have brought some.
  loadCatalogs().catch(console.error)

  let feed = $state<Feed | null>(null)
  let failed = $state<unknown>(null)
  let attempt = $state(0)
  let query = $state('')
  /** Searching by author, title and so on: open or not, and what the catalog allows (null: not asked yet). */
  let advanced = $state(false)
  let searcher = $state<Searcher | null>(null)
  let by = $state<Partial<Record<Field, string>>>({})
  const LABELS: Record<Field, string> = {
    title: t('cat.title'),
    author: t('cat.author'),
    translator: t('cat.translator'),
    subject: t('cat.subject'),
    language: t('cat.language'),
  }
  let more = $state(false)
  /** The dialog for a new catalog (true) or for changing one of the reader's. */
  let editing = $state<Catalog | true | null>(null)
  /** The reader's own catalog being browsed, and whether its dialog was opened to sign in to it. */
  const own = $derived(catalogs.custom.find((c) => c.url === catalogs.trail[0]?.url))
  let signingIn = $state(false)
  /** By file address: being downloaded, or the book it became. */
  let got = $state<Record<string, 'busy' | Book>>({})
  let unfolded = $state<CatalogBook | null>(null)

  $effect(() => {
    const url = at?.url
    attempt // "Try again" loads the same page once more
    feed = null
    failed = null
    more = false
    unfolded = null
    advanced = false
    searcher = null
    by = {}
    if (!url) return
    let stale = false
    loadFeed(url).then(
      (loaded) => stale || (feed = loaded),
      (e) => stale || (failed = e),
    )
    return () => (stale = true)
  })

  const go = (url: string, title: string) => catalogs.trail.push({ url, title })

  async function toggleAdvanced() {
    advanced = !advanced
    const from = feed
    if (!advanced || searcher || !from?.search) return
    try {
      const prepared = await prepareSearch(from.search)
      if (feed === from) searcher = prepared
    } catch (e) {
      advanced = false
      say(reason(e))
    }
  }

  async function search() {
    const words = query.trim()
    const filled = Object.fromEntries(
      Object.entries(advanced ? by : {})
        .map(([field, value]) => [field, value.trim()])
        .filter(([, value]) => value),
    )
    if (!feed?.search || (!words && !Object.keys(filled).length)) return
    try {
      const prepared = searcher ?? (await prepareSearch(feed.search))
      go(prepared.url(words, filled), `“${[words, ...Object.values(filled)].filter(Boolean).join(', ')}”`)
      query = ''
    } catch (e) {
      say(reason(e))
    }
  }

  async function showMore() {
    const from = feed
    if (!from?.next || more) return
    more = true
    try {
      const page = await loadFeed(from.next)
      if (feed !== from) return // gone elsewhere meanwhile
      // The next page carries on the same list.
      const [first, ...rest] = page.sections
      const last = from.sections.at(-1)
      if (first && last && first.title === last.title) {
        last.books.push(...first.books)
        last.links.push(...first.links)
        from.sections.push(...rest)
      } else from.sections.push(...page.sections)
      from.next = page.next
    } catch (e) {
      say(reason(e))
    }
    more = false
  }

  async function download(b: CatalogBook) {
    const file = b.file!
    got[file.url] = 'busy'
    // Into the folder the library was showing, like an imported file.
    const into = libraryNav.folder
    // Kept for the cover, which comes after the book: the reader may have left the catalog by then.
    const catalog = browsing()
    try {
      const { book, isNew } = await downloadBook(file, b.title, catalog)
      got[file.url] = book
      if (isNew && into) await setBookFolder(book.id, into)
      // Before the library hears of the book: reading its file next puts the file's own cover over this one.
      if (isNew) await saveCatalogCover(book.id, b.cover, catalog).catch((e) => console.warn('No catalog cover', e))
      await onAdded()
      if (isNew) readMetadata(book).then(onAdded, console.error)
      say(isNew ? t('cat.added', { title: b.title }) : t('cat.already', { title: b.title }))
    } catch (e) {
      delete got[file.url]
      say(reason(e))
    }
  }

  function done(saved?: string) {
    editing = null
    if (signingIn && saved) {
      // At the page that was refused, unless the catalog is at another address now.
      if (saved === catalogs.trail[0]?.url) attempt++
      else catalogs.trail = [{ url: saved, title: catalogs.trail[0]?.title ?? '' }]
    }
    signingIn = false
  }

  async function forget(c: Catalog) {
    const ok = await ask(t('cat.removeMsg', { name: c.name }), {
      title: t('cat.remove'),
      kind: 'warning',
      okLabel: t('home.remove'),
      cancelLabel: t('ui.cancel'),
    })
    if (ok) await removeCatalog(c.url)
  }
</script>

{#snippet catalog(c: Catalog, custom: boolean)}
  <!-- Holding (or right clicking) one of the reader's own offers to change it. -->
  <li class:custom oncontextmenu={custom ? (e) => openMenuAtPointer(`catalog:${c.url}`, e) : undefined}>
    <button class="row" onclick={() => go(c.url, c.name)}>
      <Icon name="globe" size={18} />
      <span class="words"><span class="name">{c.name}</span><span class="about">{c.about}</span></span>
    </button>
    {#if custom}
      <button class="remove" aria-label={t('cat.removeName', { name: c.name })} title={t('home.remove')} onclick={() => forget(c)}><Icon name="trash" size={16} /></button>
    {/if}
    {#if custom && bookMenu.id === `catalog:${c.url}`}
      <Menu>
        <button role="menuitem" onclick={menuAction(() => (editing = c))}><Icon name="pencil" size={14} /> {t('cat.edit')}</button>
        <hr />
        <button role="menuitem" class="danger" onclick={menuAction(() => forget(c))}><Icon name="trash" size={14} /> {t('home.remove')}</button>
      </Menu>
    {/if}
  </li>
{/snippet}

<section class="catalogs">
  {#if !at}
    <button class="own" onclick={() => (editing = true)}><Icon name="plus" size={18} /> {t('cat.addOwn')}</button>
    {#if catalogs.custom.length}
      <h3>{t('cat.yours')}</h3>
      <ul>{#each catalogs.custom as c (c.url)}{@render catalog(c, true)}{/each}</ul>
    {/if}
    <h3>{t('cat.free')}</h3>
    <ul>{#each BUILTIN as c (c.url)}{@render catalog(c, false)}{/each}</ul>
  {:else if failed !== null}
    <p class="note" role="alert">{reason(failed)}</p>
    {#if own && wantsSignIn(failed)}
      <button class="own" onclick={() => ((signingIn = true), (editing = own))}>{t('cat.signIn')}</button>
    {/if}
    {#if failed instanceof HomeBlocked}<button class="own" onclick={openHomeSettings}>{t('home.networkSettings')}</button>{/if}
    <button class="own" onclick={() => attempt++}>{t('cat.tryAgain')}</button>
  {:else if !feed}
    <p class="note">{t('cat.loading')}</p>
  {:else}
    {#if feed.search}
      <form onsubmit={(e) => (e.preventDefault(), search())}>
        <div class="field">
          <Icon name="search" size={15} />
          <input type="search" enterkeyhint="search" placeholder={t('cat.searchThis')} aria-label={t('cat.searchThis')} bind:value={query} />
          <button type="button" class="more-by" aria-expanded={advanced} onclick={toggleAdvanced}>{t('cat.advanced')}</button>
        </div>
        {#if advanced && searcher}
          {#each searcher.fields as field (field)}
            <label class="field">
              <span>{LABELS[field]}</span>
              <input type="text" enterkeyhint="search" bind:value={by[field]} />
            </label>
          {:else}
            <p class="note">{t('cat.wordsOnly')}</p>
          {/each}
          {#if searcher.fields.length}<button type="submit" class="own">{t('cat.search')}</button>{/if}
        {:else if advanced}
          <p class="note">{t('cat.asking')}</p>
        {/if}
      </form>
    {/if}
    {#each feed.sections as s, i (i)}
      {#if s.title}
        <h3>{s.title}{#if s.more}<button class="all" onclick={() => go(s.more, s.title)}>{t('cat.seeAll')}</button>{/if}</h3>
      {/if}
      {#if s.books.length}
        <ul>
          {#each s.books as b, j (j)}
            {@const state = b.file ? got[b.file.url] : undefined}
            <li class="book">
              <button class="row" aria-expanded={unfolded === b} onclick={() => (unfolded = unfolded === b ? null : b)}>
                <span class="thumb">
                  {#if b.image}<CatalogPicture url={b.image} catalog={own?.user ? own.url : null} />{:else}<Icon name="book" size={18} />{/if}
                </span>
                <span class="words">
                  <span class="name">{b.title}</span>
                  {#if b.author}<span class="about">{b.author}</span>{/if}
                  <span class="about">{b.file ? b.file.format.toUpperCase() : t('cat.noFile')}</span>
                </span>
              </button>
              {#if b.file}
                {#if state && state !== 'busy'}
                  <button class="get" onclick={() => onRead(state)}>{t('cat.read')}</button>
                {:else}
                  <button class="get" disabled={state === 'busy'} onclick={() => download(b)}>{state === 'busy' ? t('cat.getting') : t('cat.get')}</button>
                {/if}
              {/if}
              {#if unfolded === b}<p class="summary">{b.summary || t('cat.noDescription')}</p>{/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if s.links.length}
        <ul>
          {#each s.links as l, j (j)}
            <li>
              <button class="row" onclick={() => go(l.url, l.title)}>
                <span class="words"><span class="name">{l.title}</span>{#if l.summary}<span class="about">{l.summary}</span>{/if}</span>
                <Icon name="chevron" size={16} />
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {:else}
      <p class="note">{t('cat.nothing')}</p>
    {/each}
    {#if feed.next}<button class="own" disabled={more} onclick={showMore}>{more ? t('cat.loading') : t('cat.showMore')}</button>{/if}
  {/if}
</section>

{#if editing}
  <!-- A new one each time: opened again while it closes, it would still have what was typed before. -->
  {#key editing}<CatalogDialog editing={editing === true ? undefined : editing} {signingIn} onDone={done} />{/key}
{/if}

<style>
  .catalogs { max-width: 760px; margin: 0 auto; }
  button { height: auto; }
  h3 { display: flex; align-items: baseline; justify-content: space-between; gap: 0.6rem; margin: 1.4rem 0 0.6rem; font-size: 1rem; }
  ul { display: flex; flex-direction: column; gap: 0.4rem; margin: 0 0 0.4rem; padding: 0; list-style: none; }
  li { display: flex; align-items: center; border-radius: 12px; background: color-mix(in srgb, var(--fg) 5%, transparent); }
  li.book { flex-wrap: wrap; }
  li.custom { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .row {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.8rem; padding: 0.7rem 0.8rem;
    border: none; border-radius: 12px; text-align: left; color: var(--fg); background: none;
  }
  .row:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 6%, transparent); }
  .row > :global(svg) { flex-shrink: 0; color: var(--muted); }
  .words { flex: 1; display: flex; flex-direction: column; gap: 0.15rem; min-width: 0; overflow-wrap: anywhere; }
  .name { font-weight: 600; font-size: 0.95rem; }
  .about { color: var(--muted); font-size: 0.8rem; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .thumb { flex-shrink: 0; display: grid; place-items: center; width: 44px; height: 64px; border-radius: 5px; overflow: hidden; color: var(--muted); background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .thumb :global(img) { width: 100%; height: 100%; object-fit: cover; }
  .summary { width: 100%; margin: 0; padding: 0 0.9rem 0.8rem; font-size: 0.88rem; line-height: 1.55; white-space: pre-line; overflow-wrap: anywhere; }
  .get, .remove, .all { border: none; color: var(--accent); background: none; }
  .get { flex-shrink: 0; margin-right: 0.6rem; padding: 0.45rem 0.8rem; border-radius: 9px; font-weight: 600; background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .get:hover { color: var(--accent); }
  .remove { flex-shrink: 0; margin-right: 0.3rem; padding: 0.7rem; color: var(--muted); }
  .all { padding: 0; font-size: 0.85rem; font-weight: 400; }
  .own {
    display: flex; align-items: center; justify-content: center; gap: 0.5rem; width: 100%; padding: 0.75rem; border: none;
    border-radius: 12px; font-weight: 600; color: var(--fg); background: color-mix(in srgb, var(--fg) 9%, transparent);
  }
  .own + .own { margin-top: 0.5rem; }
  .own:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 14%, transparent); }
  .own :global(svg) { color: var(--accent); }
  .note { color: var(--muted); text-align: center; overflow-wrap: anywhere; }
  form { display: flex; flex-direction: column; gap: 0.4rem; margin-bottom: 0.9rem; }
  form .note { margin: 0.2rem 0; font-size: 0.85rem; }
  .field { display: flex; align-items: center; gap: 0.5rem; padding: 0 0.75rem; border-radius: 10px; color: var(--muted); background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .field span { flex-shrink: 0; min-width: 5.5rem; font-size: 0.85rem; }
  .more-by { flex-shrink: 0; padding: 0; border: none; font-size: 0.85rem; color: var(--accent); background: none; }
  input { flex: 1; min-width: 0; height: 40px; border: none; outline: none; font: inherit; color: var(--fg); background: none; }
</style>
