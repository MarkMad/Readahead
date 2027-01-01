<script lang="ts">
  import { t, locale } from '../i18n'
  import { onMount, tick } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import NoteView from '../notes/NoteView.svelte'
  import ImageViewer from '../ui/ImageViewer.svelte'
  import QuoteCardDialog from '../ui/QuoteCardDialog.svelte'
  import TagMenu from './TagMenu.svelte'
  import BookActions from './BookActions.svelte'
  import { bookMenu, openMenuAtPointer, toggleMenuAtButton } from '../ui/menuState.svelte'
  import type { TagAction } from './folders'
  import { bookPath, coverTitle, coverUrl, isPaged, languageLabel, readDetails, titleHue, type Book, type FileDetails } from './library'
  import { bookSyncInfo, isFinished } from './libraryView'
  import { listBookmarks, type Bookmark } from '../reader/bookmarks'
  import { colorValue, listHighlights, type Highlight } from '../reader/highlights'
  import { ago, sync } from '../sync/sync.svelte'
  import { openLink } from '../platform/links'
  import CharacterList from '../characters/CharacterList.svelte'
  import Signs from '../plugins/Signs.svelte'
  import CharacterDialog from '../characters/CharacterDialog.svelte'
  import { byAppearance, deleteCharacter, listCharacters, newCharacter, saveCharacter, type Character } from '../characters/characters'
  import { settings } from '../settings/settings.svelte'
  import { exportNotes } from './exportNotes.svelte'
  import BookStats from '../stats/BookStats.svelte'

  // A book's own page: Read at the top, then what the file says about it, and the places marked in it.
  let {
    book,
    folder = '',
    syncOn = false,
    onRead,
    onTags,
    onMove,
    onRemove,
    onSync,
    onShare,
    onMarkRead,
    canMerge,
    onTag,
    onStats,
  }: {
    book: Book
    /** The folder it is in; '' at the top of the library. */
    folder?: string
    syncOn?: boolean
    /** `at`: a bookmark's or highlight's place; without it, where reading stopped. */
    onRead: (b: Book, at?: string) => void
    onTags: (b: Book) => void
    onMove: (b: Book) => void
    onRemove: (b: Book, everywhere?: boolean) => void
    onSync: (b: Book, enabled: boolean) => void
    onShare: (b: Book) => void
    /** Mark it read or unread. */
    onMarkRead: (b: Book, read: boolean) => void
    /** There is another tag in the library to merge with. */
    canMerge: boolean
    onTag: (action: TagAction, tag: string) => void
    /** Open the statistics page with only this book. */
    onStats: (b: Book) => void
  } = $props()

  let details = $state<FileDetails | null>(null)
  let path = $state('')
  let unreadable = $state(false)
  let bookmarks = $state<Bookmark[]>([])
  let highlights = $state<Highlight[]>([])
  let characters = $state<Character[]>([])
  let editing = $state<{ character: Character; isNew: boolean } | null>(null)
  let quoting = $state<string | null>(null)

  async function store(c: Character) {
    editing = null
    const next = { ...c, updatedAt: Date.now() }
    characters = [...characters.filter((x) => x.id !== c.id), next].sort(byAppearance)
    await saveCharacter(book.id, next).catch((e) => console.error('Could not save the character', e))
  }
  async function remove(id: string) {
    editing = null
    characters = characters.filter((x) => x.id !== id)
    await deleteCharacter(book.id, id).catch((e) => console.error('Could not delete the character', e))
  }
  /** The reader's choice (what the button says), and whether the text is really free of its 6-line cut: it stays cut
   *  until the shrinking has finished. */
  let wholeSummary = $state(false)
  let uncut = $state(false)
  let summaryEl = $state<HTMLElement>()
  /** The description runs past its 6 lines, so there is more to show (measured: it depends on the width). */
  let overflows = $state(false)
  /** How many lines the description shows before it is cut: 6, or on a wide page as many as end level with the Read button. */
  let lines = $state(6)
  $effect(() => {
    const el = summaryEl
    if (!el) return
    const header = el.closest('header')!
    const watch = new ResizeObserver(() => {
      const read = header.querySelector('.actions.wide')
      const room = read && getComputedStyle(read).display !== 'none' ? read.getBoundingClientRect().bottom - el.getBoundingClientRect().top : 0
      lines = Math.max(6, Math.floor(room / parseFloat(getComputedStyle(el).lineHeight)) || 6)
      if (!uncut) overflows = el.scrollHeight > el.clientHeight + 1
    })
    watch.observe(el)
    watch.observe(header)
    return () => watch.disconnect()
  })

  /** Show more or less of a long description, the box growing or shrinking to fit. */
  async function toggleSummary() {
    const el = summaryEl
    wholeSummary = !wholeSummary
    if (!el || !settings.animations) return void (uncut = wholeSummary)
    const from = el.offsetHeight // as it is now, even in the middle of an earlier glide
    for (const a of el.getAnimations()) a.cancel()
    let to: number
    if (wholeSummary) {
      uncut = true
      await tick()
      to = el.offsetHeight
    } else to = parseFloat(getComputedStyle(el).lineHeight) * lines
    const glide = el.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: 280,
      easing: 'cubic-bezier(0.3, 0.9, 0.2, 1)',
      fill: 'forwards',
    })
    try {
      await glide.finished
    } catch {
      return // another click took over
    }
    uncut = wholeSummary
    await tick()
    glide.cancel()
  }

  // Characters, again after each sync: one may have brought some from another device.
  $effect(() => {
    void sync.changes
    listCharacters(book.id).then((x) => (characters = [...x].sort(byAppearance)), console.error)
  })

  onMount(() => {
    bookPath(book.id).then((p) => (path = p), console.error)
    listBookmarks(book.id).then((x) => (bookmarks = [...x].sort((a, b) => a.progress - b.progress)))
    listHighlights(book.id).then((x) => (highlights = [...x].sort((a, b) => (a.progress ?? 0) - (b.progress ?? 0))))
    readDetails(book).then(
      (d) => (details = d),
      (e) => {
        console.warn('Could not read the book', e)
        unreadable = true
      },
    )
  })

  const cover = $derived(coverUrl(book))

  // The cover: a tap reads the book; held down (or its ⤢ button, under a computer's pointer) it opens over the whole
  // screen, to look at closely and save.
  let viewingCover = $state(false)
  let holdTimer = 0
  let held = false
  let pressedAt: { x: number; y: number } | null = null
  function press(e: PointerEvent) {
    if (e.button !== 0 || !cover) return
    held = false
    pressedAt = { x: e.clientX, y: e.clientY }
    clearTimeout(holdTimer)
    holdTimer = window.setTimeout(() => {
      held = true
      pressedAt = null
      navigator.vibrate?.(12)
      viewingCover = true
    }, 450)
  }
  function letGo() {
    clearTimeout(holdTimer)
    pressedAt = null
  }
  /** A finger that moves is scrolling the page, not holding the cover. */
  const drift = (e: PointerEvent) => pressedAt && Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) > 10 && letGo()
  function tapCover() {
    if (held) return void (held = false) // the end of a hold, which opened it
    onRead(book)
  }
  const pct = $derived(Math.round(book.progress * 100))
  const hue = $derived(titleHue(book.title))

  const day = (ms: number) => new Date(ms).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
  const size = (bytes: number) => (bytes < 1048576 ? t('size.kb', { n: Math.max(1, Math.round(bytes / 1024)) }) : t('size.mb', { n: (bytes / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 }) }))
  const percent = (p: number | null | undefined) => (p == null ? '' : `${Math.round(p * 100)}%`)

  // What the reader wrote about the book comes first; what its file says fills in the rest.
  const mine = $derived(book.details)
  const series = $derived(
    mine.series ? (mine.seriesIndex ? t('details.seriesBook', { series: mine.series, n: mine.seriesIndex }) : mine.series) : details?.series,
  )
  const description = $derived(mine.description || details?.description || '')

  type Fact = 'author' | 'series' | 'publisher' | 'published' | 'language' | 'translator' | 'contributors' | 'identifier'
    | 'rights' | 'format' | 'size' | 'pages' | 'folder' | 'file' | 'added' | 'lastRead' | 'sync'
  /** Only what is known is listed. */
  const facts = $derived(
    (
      [
        ['author', book.author],
        ['series', series],
        ['publisher', mine.publisher || details?.publisher],
        ['published', mine.published || details?.published],
        ['language', mine.language ? languageLabel(mine.language) : details?.language],
        ['translator', details?.translator],
        ['contributors', details?.contributor],
        ['identifier', mine.isbn ? `ISBN ${mine.isbn}` : details?.identifier],
        ['rights', details?.rights],
        ['format', book.format.toUpperCase()],
        ['size', details && size(details.size)],
        ['pages', book.totalPages ? String(book.totalPages) : details?.pages ? String(details.pages) : ''],
        ['folder', folder || t('details.rootFolder')],
        ['file', path],
        ['added', day(book.addedAt)],
        ['lastRead', book.lastReadAt ? ago(book.lastReadAt) : t('details.notYet')],
        ['sync', syncOn ? (book.syncedAt ? bookSyncInfo(book).long : bookSyncInfo(book).short) : ''],
      ] as [Fact, string | null | undefined][]
    ).filter((f): f is [Fact, string] => !!f[1]),
  )
</script>

<!-- Wide: Read under the cover. Narrow: across the page under cover and title (the other one is hidden). -->
<!-- Read, and beside it the same menu as the book's card in the library. -->
{#snippet readButton(where: 'wide' | 'row')}
  <div class="actions {where}">
    <button class="read" onclick={() => onRead(book)}>
      <Icon name="play" size={18} /> {book.lastReadAt ? t('page.continue') : t('page.read')}
    </button>
    <button
      class="more"
      aria-label={t('page.more')}
      title={t('page.more')}
      aria-haspopup="menu"
      aria-expanded={bookMenu.id === book.id}
      onclick={(e) => toggleMenuAtButton(book.id, e)}
    >
      <Icon name="more" size={24} />
    </button>
  </div>
{/snippet}

<section class="book">
  <header>
    <!-- Reading grows this cover, as it does one in the library. -->
    <div class="art" data-book={book.id}>
      <div class="cover">
        <button
          class="open"
          onclick={tapCover}
          onpointerdown={press}
          onpointermove={drift}
          onpointerup={letGo}
          onpointercancel={letGo}
          onpointerleave={letGo}
          oncontextmenu={(e) => cover && e.preventDefault()}
          aria-label="{book.lastReadAt ? t('page.continue') : t('page.read')} {book.title}"
          title={cover ? t('page.holdCover', { action: book.lastReadAt ? t('page.continue') : t('page.read') }) : undefined}
        >
          {#if cover}
            <img src={cover} alt="" draggable="false" class:page={isPaged(book.format)} />
          {:else}
            <div class="placeholder" style="--h: {hue}">
              <span>{coverTitle(book.title)}</span>
              {#if book.author}<small>{book.author}</small>{/if}
            </div>
          {/if}
        </button>
        {#if cover}
          <button class="expand" onclick={() => (viewingCover = true)} aria-label={t('page.showCover')} title={t('page.showCover')}>
            <Icon name="expand" size={16} />
          </button>
        {/if}
      </div>
      <!-- Under the cover, so it stays put however long the title and author are. -->
      {#if book.progress > 0}
        <div class="progress" aria-label={t('page.pctRead', { pct })}><div style="width: {Math.max(2, pct)}%"></div></div>
        <p class="at">{isFinished(book) ? t('card.finished') : t('page.pctRead', { pct })}</p>
      {/if}
      {@render readButton('wide')}
    </div>
    <div class="head">
      <h2>{book.title}</h2>
      <p class="author">{book.author || t('card.unknownAuthor')}</p>
    </div>
    {#if bookMenu.id === book.id}
      <BookActions {book} {syncOn} onOpen={(b) => onRead(b)} {onRemove} {onSync} {onMove} {onTags} {onShare} {onMarkRead} />
    {/if}
    {@render readButton('row')}
    <!-- Wide: beside the cover, right under the title and author. -->
    <div class="desc">
      <h3>{t('page.description')}</h3>
      {#if description}
        <p class="summary" class:long={overflows} class:cut={!uncut} style:--lines={lines} bind:this={summaryEl}>{#each description.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)])/) as part, i (i)}{#if i % 2}<a href={part} onclick={(e) => (e.preventDefault(), openLink(part))}>{part}</a>{:else}{part}{/if}{/each}</p>
        {#if overflows}<button class="link" onclick={toggleSummary}>{wholeSummary ? t('page.showLess') : t('page.showMore')}</button>{/if}
      {:else}
        <p class="none">{details ? t('page.noDescription') : unreadable ? t('page.unreadable') : t('page.readingFile')}</p>
      {/if}
    </div>
  </header>

  {#if settings.statsShown}<BookStats {book} onMore={() => onStats(book)} />{/if}

  {#if details?.subjects.length}
    <h3>{t('page.genres')}</h3>
    <ul class="chips">{#each details.subjects as s (s)}<li>{s}</li>{/each}</ul>
  {/if}

  <h3>{t('page.tags')} <button class="link" onclick={() => onTags(book)}>{t('page.edit')}</button></h3>
  {#if book.tags.length}
    <ul class="chips">
      {#each book.tags as tag (tag)}
        <li class="tag" oncontextmenu={(e) => openMenuAtPointer(`tag:${tag}`, e)}>
          {tag}
          {#if bookMenu.id === `tag:${tag}`}<TagMenu {canMerge} onPick={(action) => onTag(action, tag)} />{/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="none">{t('page.noTags')}</p>
  {/if}

  <h3>{t('page.details')}</h3>
  <dl>
    {#each facts as [name, value] (name)}
      <dt>{t(`details.${name}`)}</dt>
      <dd class:path={name === 'file'}>
        {value}
        {#if name === 'folder'}<button class="link move" onclick={() => onMove(book)}>{t('page.moveToFolder')}</button>{/if}
      </dd>
    {/each}
  </dl>

  <h3>{t('page.bookmarks')} <span class="count">{bookmarks.length}</span></h3>
  {#if bookmarks.length}
    <ul class="places">
      {#each bookmarks as b (b.cfi)}
        <li>
          <button onclick={() => onRead(book, b.cfi)}>
            <span class="what">{b.name || b.label || t('notes.bookmark')}</span>
            {#if b.excerpt}<span class="excerpt">{b.excerpt}</span>{/if}
            <span class="when">{[percent(b.progress), day(b.createdAt)].filter(Boolean).join(' · ')}</span>
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="none">{t('page.noBookmarks')}</p>
  {/if}

  <h3>
    {t('page.notes')} <span class="count">{highlights.length}</span>
    {#if highlights.length || bookmarks.length || characters.length}
      <button class="link" onclick={() => exportNotes([book])}>{t('page.export')}</button>
    {/if}
  </h3>
  {#if highlights.length}
    <ul class="places">
      {#each highlights as h (h.cfi)}
        <li class="place-row">
          <div class="entry">
          <button onclick={() => onRead(book, h.cfi)}>
            <span class="quote" class:underline={h.style === 'underline' || h.style === 'squiggly'} class:wavy={h.style === 'squiggly'} style="--c: {colorValue(h.color)}">{h.text}</span>
            {#if h.note}<span class="written"><NoteView text={h.note} /></span>{/if}
            <span class="when">{[percent(h.progress), day(h.createdAt)].filter(Boolean).join(' · ')}</span>
          </button>
          <Signs bookId={book.id} cfi={h.cfi} --room="0.35rem 0 0.2rem" />
          </div>
          <button class="share-quote" aria-label={t('quote.shareAction')} title={t('quote.shareAction')} onclick={() => (quoting = h.text)}>
            <Icon name="share" size={15} />
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="none">{t('page.noNotes')}</p>
  {/if}

  {#if settings.characters}
    <h3>{t('page.characters')} <span class="count">{characters.length}</span></h3>
    <CharacterList
      {characters}
      open={null}
      onAdd={(name) => (editing = { character: newCharacter(name), isNew: true })}
      onEdit={(c) => (editing = { character: c, isNew: false })}
      onJump={(cfi) => onRead(book, cfi)}
    />
  {/if}
</section>

{#if viewingCover && cover}
  <ImageViewer picture={{ src: cover, alt: book.title }} name={t('page.coverFile', { title: book.title })} onClose={() => (viewingCover = false)} />
{/if}

{#if quoting}
  <QuoteCardDialog
    quote={{ text: quoting, title: book.title, author: book.author, coverUrl: cover }}
    onClose={() => (quoting = null)}
  />
{/if}

{#if editing}
  {@const c = editing.character}
  <CharacterDialog
    character={c}
    isNew={editing.isNew}
    onSave={store}
    onDelete={editing.isNew ? undefined : () => remove(c.id)}
    onCancel={() => (editing = null)}
  />
{/if}

<style>
  .book { max-width: 760px; margin: 0 auto; }
  header { display: grid; grid-template-columns: 170px minmax(0, 1fr); grid-template-rows: auto 1fr; gap: 0 1.6rem; }
  .art { grid-row: span 2; }
  .head { grid-column: 2; }
  .desc { grid-column: 2; min-width: 0; }
  .desc h3 { margin-top: 1.1rem; }
  .cover { position: relative; aspect-ratio: 2 / 3; overflow: hidden; border-radius: 10px; box-shadow: 0 6px 20px rgb(0 0 0 / 0.2); }
  .open {
    display: block; width: 100%; height: 100%; min-height: 0; padding: 0; border: none; border-radius: 0; background: none; cursor: pointer;
    -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; transition: scale 160ms ease, filter 160ms ease;
  }
  .open:hover { filter: brightness(1.05); }
  .open:active { scale: 0.98; }
  .cover img { display: block; width: 100%; height: 100%; object-fit: cover; -webkit-touch-callout: none; }
  .cover img.page { object-fit: contain; background: #fff; }
  /* ⤢ at the top right, under a computer's pointer: the cover, over the whole screen. */
  .expand {
    position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 32px; height: 32px; min-height: 0; padding: 0;
    border: none; border-radius: 50%; color: #fff; background: rgb(0 0 0 / 0.55); backdrop-filter: blur(4px);
    opacity: 0; scale: 0.85; transition: opacity 140ms ease, scale 160ms ease, background 140ms ease;
  }
  .cover:hover .expand, .expand:focus-visible { opacity: 1; scale: 1; }
  .expand:hover { color: #fff; background: rgb(0 0 0 / 0.75); }
  :global(html.mobile) .expand { display: none; }
  .placeholder {
    display: grid; place-items: center; align-content: center; gap: 0.5em; width: 100%; height: 100%; padding: 12%; box-sizing: border-box; text-align: center;
    grid-template-columns: minmax(0, 1fr); overflow-wrap: anywhere; overflow: hidden; color: #fff; font-family: Georgia, serif;
    background: linear-gradient(160deg, hsl(var(--h) 45% 46%), hsl(calc(var(--h) + 12) 48% 30%));
  }
  .placeholder small { font-size: 0.75em; opacity: 0.8; }
  .head { min-width: 0; }
  h2 { margin: 0; font-size: 1.5rem; line-height: 1.25; overflow-wrap: anywhere; }
  .author { margin: 0.35rem 0 0; color: var(--muted); }
  .progress { height: 5px; margin-top: 0.9rem; border-radius: 3px; background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .progress div { height: 100%; border-radius: 3px; background: var(--accent); }
  .at { margin: 0.3rem 0 0; font-size: 0.8rem; color: var(--muted); }
  .actions { display: flex; gap: 0.4rem; }
  .actions.wide { margin-top: 0.9rem; }
  .actions.row { display: none; }
  .read, .more {
    display: flex; align-items: center; justify-content: center; gap: 0.5rem; height: 44px; padding: 0 1.8rem;
    border: none; border-radius: 12px; color: var(--fg); font-size: 1rem; font-weight: 600;
    background: color-mix(in srgb, var(--fg) 9%, transparent);
  }
  .read { flex: 1; min-width: 0; padding: 0 1rem; }
  .more { flex-shrink: 0; width: 44px; padding: 0; }
  .read:hover, .more:hover, .more[aria-expanded='true'] { color: var(--fg); background: color-mix(in srgb, var(--fg) 14%, transparent); }
  .read :global(svg) { color: var(--accent); fill: var(--accent); }

  h3 { display: flex; align-items: baseline; gap: 0.6rem; margin: 1.8rem 0 0.6rem; font-size: 1rem; }
  .count { color: var(--muted); font-weight: 400; font-size: 0.85rem; }
  .link { padding: 0; border: none; font-size: 0.85rem; font-weight: 400; color: var(--accent); }
  :global(html.mobile) .link { min-height: 0; }
  .summary { margin: 0 0 0.4rem; line-height: 1.6; white-space: pre-line; overflow-wrap: anywhere; }
  .summary.long { overflow: hidden; }
  .summary.cut { display: -webkit-box; -webkit-line-clamp: var(--lines, 6); line-clamp: var(--lines, 6); -webkit-box-orient: vertical; overflow: hidden; }
  .none { margin: 0; color: var(--muted); font-size: 0.9rem; }
  .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; margin: 0; padding: 0; list-style: none; }
  .chips li { padding: 0.25rem 0.7rem; border-radius: 999px; font-size: 0.85rem; background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .tag { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.4rem 1.4rem; margin: 0; font-size: 0.9rem; }
  dt { color: var(--muted); }
  dd { margin: 0; overflow-wrap: anywhere; }
  .path { -webkit-user-select: text; user-select: text; }
  .move { height: auto; margin-left: 0.8rem; vertical-align: baseline; }
  .places { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.4rem; }
  .places li.place-row { display: flex; align-items: flex-start; gap: 0.25rem; }
  .entry { flex: 1; min-width: 0; }
  .places button {
    display: flex; flex-direction: column; align-items: flex-start; gap: 0.25rem; width: 100%; padding: 0.7rem 0.8rem;
    border: none; border-radius: 10px; text-align: left; background: color-mix(in srgb, var(--fg) 5%, transparent);
  }
  .places button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .places button.share-quote {
    flex-shrink: 0; width: 34px; height: 34px; min-height: 0; padding: 0; margin-top: 0.35rem;
    display: grid; place-items: center; border-radius: 9px; background: transparent; color: var(--muted);
    opacity: 0; transition: opacity 100ms ease, background 100ms ease, color 100ms ease;
  }
  .places li.place-row:hover .share-quote, .places li.place-row .share-quote:focus-visible { opacity: 1; }
  .places button.share-quote:hover { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); }
  :global(html.mobile) .places button.share-quote { opacity: 1; width: 40px; height: 40px; }
  .what { font-weight: 600; }
  .excerpt { color: var(--muted); font-size: 0.85rem; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .when { color: var(--muted); font-size: 0.75rem; }
  .quote { background: color-mix(in srgb, var(--c) 35%, transparent); border-radius: 3px; line-height: 1.55; }
  .written { display: block; overflow-wrap: anywhere; margin-top: 0.35rem; padding-left: 0.6rem; border-left: 2px solid var(--accent); }
  .quote.underline { background: none; text-decoration: underline 2px var(--c); text-underline-offset: 3px; }
  .quote.wavy { text-decoration-style: wavy; text-decoration-thickness: 1.5px; }

  /* Narrow: a smaller cover beside the title, and Read across the whole width under them. */
  @media (max-width: 560px) {
    header { grid-template-columns: 108px minmax(0, 1fr); grid-template-rows: auto; gap: 0.9rem 1.4rem; }
    .head { align-self: center; }
    .art { grid-row: auto; }
    h2 { font-size: 1.2rem; }
    .actions.wide { display: none; }
    .actions.row { display: flex; grid-column: 1 / -1; }
    .actions.row .read, .actions.row .more { height: 50px; }
    .actions.row .more { width: 50px; }
    .desc { grid-column: 1 / -1; }
    .desc h3 { margin-top: 0.8rem; }
  }
</style>
