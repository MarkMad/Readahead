<script lang="ts">
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import { opensInWindows } from '../platform/bookWindows'
  import { listBookmarks, type Bookmark } from '../reader/bookmarks'
  import { colorValue, listAllHighlights, type NoteEntry } from '../reader/highlights'
  import { SearchBox } from '../ui'
  import Icon, { type IconName } from '../ui/Icon.svelte'
  import { dropDown } from '../ui/motion'
  import { coverUrl, titleHue, type Book } from './library'
  import { visibleBooks } from './libraryView'
  import { clearSearch, keepSearch, lookInside, names, search } from './searchState.svelte'
  import { around, has, placesLike, read, type Place } from './searchWords'

  // The library's search, with a panel under it as soon as something is typed: where to look (in:) and in which books
  // (for:), to press or to write, and what is found. The shelf below shows the books that match, as it always has.
  let {
    books,
    onOpen,
    onView,
  }: {
    books: Book[]
    /** Open a book for reading, at a place in it. */
    onOpen: (b: Book, at?: string) => void
    /** Open the book's page. */
    onView: (b: Book) => void
  } = $props()

  const places: { id: Place; name: string; icon: IconName }[] = [
    { id: 'notes', name: t('search.notes'), icon: 'notes' },
    { id: 'bookmarks', name: t('search.bookmarks'), icon: 'bookmark' },
    { id: 'text', name: t('search.text'), icon: 'alignLeft' },
  ]
  /** A book opens with its search running; the words do not reach a window of its own. */
  const canLookInside = !opensInWindows()
  const offered = places.filter((p) => p.id !== 'text' || canLookInside)

  const written = $derived(read(search.text, names))
  const words = $derived(written.words)
  const asking = $derived(written.asking)
  const narrowed = $derived(search.places.length > 0 || search.books.length > 0)

  const byId = $derived(new Map(books.map((b) => [b.id, b])))
  const recent = $derived([...books].sort((a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt)))
  const RECENT = isMobile ? 12 : 6
  /** The books to press: the last read ones, and before them those picked by their name. */
  const near = $derived.by(() => {
    const last = recent.slice(0, RECENT)
    return [...search.books.map((id) => byId.get(id)).filter((b): b is Book => !!b && !last.includes(b)), ...last]
  })

  // ---- What there is to find

  let notes = $state.raw<NoteEntry[]>([])
  let marks = $state.raw<{ book: string; mark: Bookmark }[]>([])
  /** Read again each time the panel opens: a book may have been read since. */
  async function learn() {
    listAllHighlights().then((all) => (notes = all), console.error)
    // Bookmarks are kept by book, and only a book that has been opened has any.
    const read = recent.filter((b) => b.lastReadAt || b.progress > 0)
    const all: typeof marks = []
    const AT_ONCE = 12
    for (let i = 0; i < read.length; i += AT_ONCE) {
      const lists = await Promise.all(read.slice(i, i + AT_ONCE).map((b) => listBookmarks(b.id).catch(() => [])))
      lists.forEach((list, k) => all.push(...list.map((mark) => ({ book: read[i + k]!.id, mark }))))
    }
    marks = all
  }
  $effect(() => {
    if (search.open) void learn()
  })

  // ---- What is found

  const looksIn = (place: Place) => !search.places.length || search.places.includes(place)
  const inBooks = (id: string) => byId.has(id) && (!search.books.length || search.books.includes(id))
  /** With nothing written, a place or a book that is picked shows all there is. */
  const any = $derived(!!words || narrowed)

  const foundBooks = $derived(words && !search.places.length && !search.books.length ? visibleBooks(books, words, 'recent', []) : [])
  const foundNotes = $derived(
    any && looksIn('notes') ? notes.filter((n) => inBooks(n.bookId) && (!words || has(n.text, words) || has(n.note, words))) : [],
  )
  const foundMarks = $derived(
    any && looksIn('bookmarks')
      ? marks.filter(({ book, mark }) => inBooks(book) && (!words || has(mark.name, words) || has(mark.label, words) || has(mark.excerpt, words)))
      : [],
  )
  /** The books to look inside: the picked ones, or the last read if the text is what was asked for. A comic has none. */
  const inside = $derived(
    canLookInside && looksIn('text') && (search.books.length || search.places.includes('text'))
      ? (search.books.length ? near.filter((b) => search.books.includes(b.id)) : recent).filter((b) => b.format !== 'cbz').slice(0, 8)
      : [],
  )
  /** What the search in a book needs at least. */
  const LETTERS = 2
  const nothing = $derived(any && !foundBooks.length && !foundNotes.length && !foundMarks.length && !inside.length)

  const FEW = 4
  const MOST = 100
  let whole = $state<Partial<Record<'books' | Place, boolean>>>({})
  const some = <T,>(list: T[], of: 'books' | Place) => list.slice(0, whole[of] || search.places.length === 1 ? MOST : FEW)

  const askedPlaces = $derived(asking?.key === 'in' ? offered.filter((p) => placesLike(asking.rest, names).includes(p.id)) : [])
  const askedBooks = $derived(asking?.key === 'for' ? visibleBooks(books, asking.rest, 'recent', []).slice(0, 8) : [])

  const percent = (at: number | null) => (at == null ? '' : ` · ${Math.round(at * 100)}%`)

  // ---- Picking

  let root: HTMLDivElement
  const input = () => root.querySelector('input')!
  const toggled = <T,>(list: T[], one: T) => (list.includes(one) ? list.filter((x) => x !== one) : [...list, one])

  /** Pressed: on or off. Written: on, and gone from the text. */
  function pickPlace(place: Place) {
    search.places = asking ? [...new Set([...search.places, place])] : toggled(search.places, place)
    if (asking) finishWriting()
  }
  function pickBook(id: string) {
    search.books = asking ? [...new Set([...search.books, id])] : toggled(search.books, id)
    if (asking) finishWriting()
  }
  function finishWriting() {
    search.text = words && `${words} `
    input().focus()
  }
  /** Begin a filter in the field, as if written there. */
  function write(key: string) {
    search.text = `${words && `${words} `}${key}:`
    input().focus()
  }

  function open(book: Book, at?: string) {
    keepSearch()
    onOpen(book, at)
  }
  function openInside(book: Book) {
    lookInside(book.id, words)
    open(book)
  }

  function onInput() {
    if (written.place && offered.some((p) => p.id === written.place)) {
      search.places = [...new Set([...search.places, written.place])]
      search.text = words && `${words} `
    }
    search.open = !!search.text || narrowed
  }

  function close() {
    search.open = false
    if (!search.text.trim()) clearSearch() // filters for nothing would be forgotten about
  }

  function onKey(e: KeyboardEvent) {
    if (!search.open) return
    const typing = e.target === input()
    if (e.key === 'Enter' && typing) {
      e.preventDefault()
      if (askedPlaces[0]) pickPlace(askedPlaces[0].id)
      else if (askedBooks[0]) pickBook(askedBooks[0].id)
      else if (isMobile) input().blur() // the keyboard makes way for what is found
      else root.querySelector<HTMLElement>('.hit')?.focus()
    } else if (e.key === 'Backspace' && typing && !search.text) {
      // The last filter goes, as the letter before it would.
      if (search.books.length) search.books = search.books.slice(0, -1)
      else search.places = search.places.slice(0, -1)
      if (!narrowed) search.open = false
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const hits = [...root.querySelectorAll<HTMLElement>('.hit')]
      const to = hits.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)
      if (!typing && !hits.includes(document.activeElement as HTMLElement)) return
      e.preventDefault()
      if (to < 0) input().focus()
      else hits[to]?.focus()
    }
  }

  /** Escape, and Android's Back, close the panel and leave what is behind it alone. */
  function onEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !search.open) return
    e.preventDefault()
    e.stopImmediatePropagation()
    close()
    if (isMobile) input().blur()
  }

  // It ends above the keyboard, and scrolls inside.
  let most = $state(400)
  function fit() {
    if (!search.open) return
    const seen = visualViewport
    const end = Math.min(seen ? seen.offsetTop + seen.height : innerHeight, root.closest('.home')?.getBoundingClientRect().bottom ?? innerHeight)
    most = Math.max(170, end - root.getBoundingClientRect().bottom - 8 - (isMobile ? 10 : 20))
  }
  $effect(() => {
    if (!search.open) return
    fit()
    visualViewport?.addEventListener('resize', fit)
    return () => visualViewport?.removeEventListener('resize', fit)
  })

  /** Pulling down inside it is not pulling the library down to sync. */
  function ownTouch(node: HTMLElement) {
    const stop = (e: Event) => e.stopPropagation()
    node.addEventListener('touchstart', stop, { passive: true })
    return () => node.removeEventListener('touchstart', stop)
  }
</script>

<svelte:window
  onkeydowncapture={onEscape}
  onpointerdowncapture={(e) => search.open && !root.contains(e.target as Node) && close()}
  onresize={fit}
/>

{#snippet cover(book: Book)}
  {@const url = coverUrl(book)}
  {#if url}<img src={url} alt="" loading="lazy" />{:else}<i class="blank" style:background="hsl({titleHue(book.title)} 35% 45%)"></i>{/if}
{/snippet}

<!-- A text with what was looked for marked in it. -->
{#snippet marked(text: string)}{@const a = around(text, words)}{a.pre}{#if a.match}<mark>{a.match}</mark>{/if}{a.post}{/snippet}

{#snippet head(name: string, of: 'books' | Place, found: number, shown: number)}
  <h4>{name}{#if shown < found && shown < MOST}<button class="all" onclick={() => (whole[of] = true)}>{t('search.all', { n: found })}</button>{/if}</h4>
{/snippet}

{#snippet bookHit(book: Book, run: () => void, about: string)}
  <button class="hit" onclick={run}>
    {@render cover(book)}
    <span class="lines"><span class="one">{@render marked(book.title)}</span><small class="one">{about}</small></span>
  </button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions (the keys go through the panel) -->
<div
  class="library-search"
  bind:this={root}
  oninput={onInput}
  onfocusin={(e) => e.target === input() && (search.text || narrowed) && (search.open = true)}
  onkeydown={onKey}
>
  <!-- Its cross ends it all, filters too. -->
  <SearchBox bind:query={search.text} label={t('lib.searchLabel')} filled={!!search.text || narrowed} onClear={clearSearch} />
  {#if search.open}
    <div class="panel" role="group" aria-label={t('search.options')} style:max-height="{most}px" transition:dropDown {@attach ownTouch}>
      {#if asking}
        <h4>{asking.key === 'in' ? t('search.where') : t('search.which')}</h4>
        {#each askedPlaces as p (p.id)}
          <button class="hit" onclick={() => pickPlace(p.id)}><span class="sign"><Icon name={p.icon} size={18} /></span><span class="lines">{p.name}</span></button>
        {/each}
        {#each askedBooks as b (b.id)}{@render bookHit(b, () => pickBook(b.id), b.author)}{/each}
        {#if !askedPlaces.length && !askedBooks.length}<p>{asking.key === 'in' ? t('search.noPlace') : t('lib.noMatch')}</p>{/if}
      {:else}
        <div class="filter">
          <button class="key" tabindex="-1" onclick={() => write(t('search.in'))}>{t('search.in')}:</button>
          <div class="chips">
            {#each offered as p (p.id)}
              {@const on = search.places.includes(p.id)}
              <button class="chip" class:on aria-pressed={on} onclick={() => pickPlace(p.id)}><Icon name={p.icon} size={15} />{p.name}</button>
            {/each}
          </div>
        </div>
        <div class="filter">
          <button class="key" tabindex="-1" onclick={() => write(t('search.for'))}>{t('search.for')}:</button>
          <div class="chips">
            {#each near as b (b.id)}
              {@const on = search.books.includes(b.id)}
              <button class="chip book" class:on aria-pressed={on} title={b.title} onclick={() => pickBook(b.id)}>{@render cover(b)}<span>{b.title}</span></button>
            {/each}
            {#if books.length > RECENT}
              <button class="chip" onclick={() => write(t('search.for'))}><Icon name="search" size={14} />{t('search.otherBook')}</button>
            {/if}
          </div>
        </div>

        {#if foundBooks.length}
          {@const list = some(foundBooks, 'books')}
          {@render head(t('search.books'), 'books', foundBooks.length, list.length)}
          {#each list as b (b.id)}{@render bookHit(b, () => onView(b), b.author)}{/each}
        {/if}
        {#if foundNotes.length}
          {@const list = some(foundNotes, 'notes')}
          {@render head(t('search.notes'), 'notes', foundNotes.length, list.length)}
          {#each list as n (`${n.bookId} ${n.cfi}`)}
            {@const b = byId.get(n.bookId)!}
            <button class="hit" onclick={() => open(b, n.cfi)}>
              <span class="sign bar" style:--c={colorValue(n.color)}></span>
              <span class="lines">
                <span class="two">{@render marked(n.text)}</span>
                {#if n.note}<span class="two own">{@render marked(n.note)}</span>{/if}
                <small class="one">{b.title}{percent(n.progress)}</small>
              </span>
            </button>
          {/each}
        {/if}
        {#if foundMarks.length}
          {@const list = some(foundMarks, 'bookmarks')}
          {@render head(t('search.bookmarks'), 'bookmarks', foundMarks.length, list.length)}
          {#each list as { book, mark } (`${book} ${mark.cfi}`)}
            {@const b = byId.get(book)!}
            <button class="hit" onclick={() => open(b, mark.cfi)}>
              <span class="sign"><Icon name="bookmark" filled size={17} /></span>
              <span class="lines">
                <span class="one">{@render marked(mark.name || mark.label)}</span>
                {#if mark.excerpt}<span class="two own">{@render marked(mark.excerpt)}</span>{/if}
                <small class="one">{b.title}{percent(mark.progress)}</small>
              </span>
            </button>
          {/each}
        {/if}
        {#if inside.length}
          {@render head(t('search.inText'), 'text', 0, 0)}
          {#if words.length < LETTERS}
            <p>{t('search.whatFor')}</p>
          {:else}
            {#each inside as b (b.id)}{@render bookHit(b, () => openInside(b), t('search.inside', { words }))}{/each}
          {/if}
        {/if}
        {#if nothing}<p>{t('search.nothing')}</p>{/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  .library-search { position: relative; display: flex; flex: 1 1 0; min-width: 0; max-width: 320px; }
  .panel {
    --surface: var(--bg);
    position: absolute; top: calc(100% + 8px); left: 0; z-index: 60; box-sizing: border-box; width: min(520px, calc(100vw - 4rem)); padding: 0.6rem 0;
    overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--fg) 28%, transparent) transparent; border-radius: 14px;
    background: var(--surface);
    border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent); box-shadow: 0 14px 40px rgb(0 0 0 / 0.28);
  }
  button { border: none; background: none; color: var(--fg); font: inherit; }
  .filter { display: flex; align-items: center; gap: 0.5rem; padding: 0.2rem 0 0.2rem 0.9rem; }
  .key { flex-shrink: 0; min-width: 2.1rem; padding: 0; text-align: left; font-size: 0.85rem; font-weight: 600; color: var(--muted); }
  .chips { display: flex; flex: 1; flex-wrap: wrap; gap: 0.35rem; min-width: 0; padding-right: 0.9rem; }
  .chip {
    display: flex; flex-shrink: 0; align-items: center; gap: 0.4rem; height: 30px; padding: 0 0.7rem; border-radius: 999px; font-size: 0.83rem;
    background: color-mix(in srgb, var(--fg) 8%, transparent); transition: background 120ms ease;
  }
  .chip > :global(svg) { color: var(--muted); }
  .chip.on { color: var(--accent); font-weight: 600; background: color-mix(in srgb, var(--accent) 18%, transparent); }
  .chip.on > :global(svg) { color: var(--accent); }
  .book { padding-left: 0.4rem; }
  .book span { max-width: 9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .book img, .book i { width: 14px; height: 20px; border-radius: 2px; }
  img, .blank { flex-shrink: 0; width: 30px; height: 43px; border-radius: 4px; object-fit: cover; }
  h4 { display: flex; align-items: baseline; justify-content: space-between; margin: 0; padding: 0.7rem 0.9rem 0.25rem; font-size: 0.78rem; font-weight: 600; color: var(--muted); }
  .all { padding: 0; font-size: inherit; font-weight: 600; color: var(--accent); }
  .hit { display: flex; align-items: center; gap: 0.75rem; width: 100%; padding: 0.45rem 0.9rem; border-radius: 0; text-align: left; }
  .hit:focus-visible { outline: none; background: color-mix(in srgb, var(--accent) 14%, transparent); }
  @media (hover: hover) {
    .hit:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 7%, transparent); }
    .chip:not(.on):hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 14%, transparent); }
  }
  @media (hover: none) { .hit:active { background: color-mix(in srgb, var(--fg) 9%, transparent); } }
  .sign { display: grid; flex-shrink: 0; place-items: center; width: 30px; color: var(--muted); }
  .bar::before { content: ''; width: 4px; height: 30px; border-radius: 2px; background: var(--c); }
  .lines { display: flex; flex: 1; flex-direction: column; gap: 0.1rem; min-width: 0; font-size: 0.9rem; line-height: 1.35; }
  .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .two { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  .own { color: color-mix(in srgb, var(--fg) 72%, transparent); }
  small { font-size: 0.78rem; color: var(--muted); }
  mark { border-radius: 3px; color: inherit; background: color-mix(in srgb, var(--accent) 38%, transparent); }
  p { margin: 0; padding: 0.7rem 0.9rem; font-size: 0.88rem; color: var(--muted); }

  /* A phone: as wide as the row the search is in (Home), and the look of its menus (Menu.svelte). */
  :global(html.mobile) .library-search { position: static; max-width: none; }
  :global(html.mobile) .panel {
    --surface: color-mix(in srgb, var(--fg) 7%, var(--bg));
    right: 0; width: auto; padding: 0.7rem 0; border: none; border-radius: 24px; box-shadow: 0 2px 6px rgb(0 0 0 / 0.2), 0 12px 36px rgb(0 0 0 / 0.36);
  }
  :global(html.mobile) .filter { padding-left: 1.15rem; }
  /* One line that scrolls across, to leave the room to what is found. */
  :global(html.mobile) .chips {
    flex-wrap: nowrap; padding: 0 1.15rem 0 6px; overflow-x: auto; scrollbar-width: none;
    mask-image: linear-gradient(to right, transparent, #000 8px calc(100% - 1.4rem), transparent);
  }
  :global(html.mobile) .chip { height: 36px; min-height: 0; font-size: 0.92rem; }
  :global(html.mobile) .key { min-height: 36px; font-size: 0.92rem; }
  :global(html.mobile) .all { min-height: 0; }
  :global(html.mobile) h4 { padding: 0.8rem 1.15rem 0.3rem; font-size: 0.84rem; }
  :global(html.mobile) .hit { min-height: 52px; padding: 0.5rem 1.15rem; }
  :global(html.mobile) .lines { font-size: 1rem; }
  :global(html.mobile) small { font-size: 0.85rem; }
  :global(html.mobile) p { padding: 0.8rem 1.15rem; font-size: 0.95rem; }
</style>
