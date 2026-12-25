<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import { opensInWindows } from '../platform/bookWindows'
  import { listBookmarks, type Bookmark } from '../reader/bookmarks'
  import { colorValue, listAllHighlights, type NoteEntry } from '../reader/highlights'
  import { SearchBox } from '../ui'
  import Dots from '../ui/Dots.svelte'
  import Icon, { type IconName } from '../ui/Icon.svelte'
  import { dropDown } from '../ui/motion'
  import { nearEnd } from '../ui/nearEnd'
  import { cfiOf, textAtHand } from './bookText'
  import type { Folder } from './folders'
  import { COMIC_FORMATS, coverUrl, titleHue, type Book } from './library'
  import { visibleBooks } from './libraryView'
  import SearchBooks from './SearchBooks.svelte'
  import { outline, shelves, ticked, toggle, without, type Picked } from './searchScope'
  import { clearSearch, freshLists, keepSearch, lookInside, names, search } from './searchState.svelte'
  import { createTextSearch, type Occurrence } from './searchText.svelte'
  import { around, has, placesLike, read, type Place } from './searchWords'

  // The library's search, with a panel under it as soon as something is typed: where to look (in:) and in which books
  // (for:), to press or to write, and what is found. With books picked, what is found is listed by book, as on the Notes
  // page, and the books' text is searched too. The shelf below shows the books that match, as it always has.
  let {
    books,
    folders,
    onOpen,
    onView,
  }: {
    books: Book[]
    folders: Folder[]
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

  const written = $derived(read(search.text, names))
  const words = $derived(written.words)
  const asking = $derived(written.asking)

  const byId = $derived(new Map(books.map((b) => [b.id, b])))
  const recent = $derived([...books].sort((a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt)))

  // ---- The books to look in

  const picked: Picked = $derived(new Set([...search.books].filter((id) => byId.has(id))))
  const allPicked = $derived(picked.size > 1 && picked.size === books.length)
  const narrowed = $derived(search.places.length > 0 || picked.size > 0)
  const shelfList = $derived(shelves(books, folders))
  const scope = $derived(outline(picked, shelfList))

  interface Chip {
    id: string
    name: string
    ids: string[]
    book?: Book
  }
  const RECENT = isMobile ? 10 : 5
  /** At hand to press: the first folders and the books read last. Before them, what else is picked. */
  const usual = $derived<Chip[]>([
    ...shelfList.filter((s) => s.depth === 1).slice(0, 3).map((s) => ({ id: s.folder.id, name: s.folder.name, ids: s.ids })),
    ...recent.slice(0, RECENT).map((b) => ({ id: b.id, name: b.title, ids: [b.id], book: b })),
  ])
  const besides = $derived.by<Chip[]>(() => {
    if (allPicked) return []
    const there = new Set(usual.map((c) => c.id))
    const more: Chip[] = [
      ...scope.shelves.map((s) => ({ id: s.folder.id, name: s.folder.name, ids: s.ids })),
      ...scope.books.map((id) => ({ id, name: byId.get(id)!.title, ids: [id], book: byId.get(id)! })),
    ]
    return more.filter((c) => !there.has(c.id))
  })
  const MOST_CHIPS = 6

  // ---- What there is to find

  let notes = $state.raw<NoteEntry[]>([])
  let marks = $state.raw<{ book: string; mark: Bookmark }[]>([])
  let learned = $state(false)
  /** Read again each time the panel opens: a book may have been read since. */
  async function learn() {
    const noted = listAllHighlights().then((all) => (notes = all), console.error)
    // Bookmarks are kept by book, and only a book that has been opened has any.
    const read = recent.filter((b) => b.lastReadAt || b.progress > 0)
    const all: typeof marks = []
    const AT_ONCE = 12
    for (let i = 0; i < read.length; i += AT_ONCE) {
      const lists = await Promise.all(read.slice(i, i + AT_ONCE).map((b) => listBookmarks(b.id).catch(() => [])))
      lists.forEach((list, k) => all.push(...list.map((mark) => ({ book: read[i + k]!.id, mark }))))
    }
    marks = all
    await noted
    learned = true
  }
  $effect(() => {
    if (search.open && books.length) void learn()
  })

  // ---- What is found

  const looksIn = (place: Place) => !search.places.length || search.places.includes(place)
  const inBooks = (id: string) => (picked.size ? picked.has(id) : byId.has(id))
  /** With nothing written, a place or a book that is picked shows all there is. */
  const any = $derived(!!words || narrowed)

  const foundBooks = $derived(words && !narrowed ? visibleBooks(books, words, 'recent', []) : [])
  const foundNotes = $derived(
    any && looksIn('notes') ? notes.filter((n) => inBooks(n.bookId) && (!words || has(n.text, words) || has(n.note, words))) : [],
  )
  const foundMarks = $derived(
    any && looksIn('bookmarks')
      ? marks.filter(({ book, mark }) => inBooks(book) && (!words || has(mark.name, words) || has(mark.label, words) || has(mark.excerpt, words)))
      : [],
  )

  // By book: as soon as books are picked, or their text is asked for.
  const byBook = $derived(picked.size > 0 || search.places.includes('text'))
  const lookedIn = $derived(!byBook ? [] : picked.size ? recent.filter((b) => picked.has(b.id)) : recent)

  const LETTERS = 2 // fewer are on every page
  const inText = $derived(byBook && looksIn('text') && words.length >= LETTERS)
  const text = createTextSearch()
  /** Reading many books takes a while, and battery: not before being asked to. */
  const AT_ONCE = isMobile ? 8 : 20
  let agreed = $state.raw<Picked | null>(null)
  const mustAsk = $derived(inText && agreed !== search.books && lookedIn.filter((b) => !COMIC_FORMATS.includes(b.format) && !textAtHand(b.id)).length > AT_ONCE)
  $effect(() => {
    if (!search.open || !inText || mustAsk || asking) return
    const list = lookedIn
    const now = words
    untrack(() => text.wait(list.length))
    const soon = setTimeout(() => void text.run(list, now), 300)
    return () => {
      clearTimeout(soon)
      text.stop()
    }
  })

  const groups = $derived.by(() => {
    if (!byBook) return []
    const of = <T,>(list: T[], id: (x: T) => string) => {
      const map = new Map<string, T[]>()
      for (const x of list) (map.get(id(x)) ?? map.set(id(x), []).get(id(x))!).push(x)
      return map
    }
    const n = of(foundNotes, (x) => x.bookId)
    const m = of(foundMarks, (x) => x.book)
    return lookedIn
      .map((book) => ({
        book,
        notes: (n.get(book.id) ?? []).sort((a, b) => (a.progress ?? 0) - (b.progress ?? 0)),
        marks: m.get(book.id) ?? [],
        text: inText && !mustAsk ? text.found.get(book.id) : undefined,
      }))
      .filter((g) => g.notes.length || g.marks.length || g.text)
  })
  const GROUPS = 20
  let mostGroups = $state(GROUPS)

  const nothing = $derived(any && !(byBook ? groups.length : foundBooks.length + foundNotes.length + foundMarks.length) && !(inText && (mustAsk || text.running)))

  /** A list begins with a few of its kind; `whole` names those shown to the end. */
  const few = $derived(search.places.length === 1 ? (groups.length > 1 ? 8 : 100) : !byBook ? 4 : groups.length > 1 ? 3 : 5)
  const some = <T,>(list: T[], id: string) => (search.whole.includes(id) ? list : list.slice(0, few))

  const askedPlaces = $derived(asking?.key === 'in' ? places.filter((p) => placesLike(asking.rest, names).includes(p.id)) : [])
  const percent = (at: number | null) => (at == null ? '' : `${Math.round(at * 100)}%`)
  const from = (b: Book, at: number | null) => [b.title, percent(at)].filter(Boolean).join(' · ')

  // ---- Picking

  let root: HTMLDivElement
  const input = () => root.querySelector('input')!
  const toggled = <T,>(list: T[], one: T) => (list.includes(one) ? list.filter((x) => x !== one) : [...list, one])

  /** Pressed: on or off. Written: on, and gone from the text. */
  function pickPlace(place: Place) {
    search.places = asking ? [...new Set([...search.places, place])] : toggled(search.places, place)
    if (asking) finishWriting()
  }
  function pickBooks(to: Picked) {
    search.books = to
    mostGroups = GROUPS
  }
  /** With all of them picked, a chip is that one alone. */
  const pickChip = (c: Chip) => pickBooks(allPicked ? new Set(c.ids) : toggle(picked, c.ids))

  function finishWriting() {
    search.text = words && `${words} `
    if (!isMobile) input().focus()
    search.open = !!search.text || narrowed
  }
  /** Begin a filter in the field, as if written there. On a phone the list is what is wanted, not the keyboard. */
  function write(key: string) {
    search.text = `${words && `${words} `}${key}:`
    panel?.scrollTo(0, 0)
    if (isMobile) input().blur()
    else if (key === t('search.for')) void tick().then(() => picker?.focusSearch())
    else input().focus()
  }

  let panel = $state<HTMLDivElement>()
  function open(book: Book, at?: string) {
    search.top = panel?.scrollTop ?? 0
    keepSearch()
    onOpen(book, at)
  }
  let opening = $state('')
  /** Its address in the book is worked out only now: with many books, that would be most of the work. */
  async function openAt(book: Book, o: Occurrence, id: string) {
    if (opening) return
    opening = id
    try {
      const cfi = await cfiOf(book, o.index, o)
      // The words do not reach a window of its own; the place does.
      if (!opensInWindows()) lookInside(book.id, words, cfi)
      open(book, cfi)
    } catch (err) {
      console.warn('Could not find the place again', err)
      open(book)
    } finally {
      opening = ''
    }
  }

  function onInput() {
    if (written.place) {
      search.places = [...new Set([...search.places, written.place])]
      search.text = words && `${words} `
    }
    search.open = !!search.text || narrowed
    freshLists()
    mostGroups = GROUPS
  }
  // Come back to: scrolled to where it was, once what was found is there again.
  let backTo = untrack(() => search.top)
  $effect(() => {
    if (!backTo || !panel || !learned || (inText && !mustAsk && (!text.all || text.running))) return
    const to = backTo
    backTo = 0
    void tick().then(() => panel?.scrollTo(0, to))
  })

  let picker = $state<SearchBooks>()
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
      else if (asking?.key === 'for') {
        if (!asking.rest.trim() || picker?.pickFirst()) finishWriting()
      }
      else if (isMobile) input().blur() // the keyboard makes way for what is found
      else root.querySelector<HTMLElement>('.hit')?.focus()
    } else if (e.key === 'Backspace' && typing && !search.text) {
      // The last filter goes, as the letter before it would.
      const last = scope.books.at(-1)
      if (picked.size) pickBooks(allPicked ? new Set() : without(picked, last ? [last] : scope.shelves.at(-1)!.ids))
      else search.places = search.places.slice(0, -1)
      if (!narrowed) search.open = false
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const hits = [...root.querySelectorAll<HTMLElement>('.hit')]
      const to = hits.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)
      if (!(e.target instanceof HTMLInputElement) && !hits.includes(document.activeElement as HTMLElement)) return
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
    if (asking && (words || narrowed)) finishWriting() // one step back
    else close()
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

{#snippet head(name: string, id: string, found: number, shown: number)}
  <h4>{name}{#if shown < found && !search.whole.includes(id)}<button class="all" onclick={() => search.whole.push(id)}>{t('search.all', { n: found })}</button>{/if}</h4>
{/snippet}

{#snippet noteHit(n: NoteEntry, b: Book, where: string)}
  <button class="hit" onclick={() => open(b, n.cfi)}>
    <span class="sign bar" style:--c={colorValue(n.color)}></span>
    <span class="lines">
      <span class="two">{@render marked(n.text)}</span>
      {#if n.note}<span class="two own">{@render marked(n.note)}</span>{/if}
      {#if where}<small class="one">{where}</small>{/if}
    </span>
  </button>
{/snippet}
{#snippet markHit(mark: Bookmark, b: Book, where: string)}
  <button class="hit" onclick={() => open(b, mark.cfi)}>
    <span class="sign"><Icon name="bookmark" filled size={17} /></span>
    <span class="lines">
      <span class="one">{@render marked(mark.name || mark.label)}</span>
      {#if mark.excerpt}<span class="two own">{@render marked(mark.excerpt)}</span>{/if}
      {#if where}<small class="one">{where}</small>{/if}
    </span>
  </button>
{/snippet}

{#snippet bookHit(book: Book, run: () => void, about: string)}
  <button class="hit" onclick={run}>
    {@render cover(book)}
    <span class="lines"><span class="one">{@render marked(book.title)}</span><small class="one">{about}</small></span>
  </button>
{/snippet}

{#snippet chip(c: Chip)}
  {@const on = !allPicked && ticked(picked, c.ids) === 'all'}
  <button class="chip book" class:on aria-pressed={on} title={c.name} onclick={() => pickChip(c)}>{#if c.book}{@render cover(c.book)}{:else}<Icon name="folder" size={15} />{/if}<span>{c.name}</span></button>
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
    <div class="panel" bind:this={panel} role="group" aria-label={t('search.options')} style:max-height="{most}px" transition:dropDown {@attach ownTouch}>
      {#if asking?.key === 'for'}
        <SearchBooks bind:this={picker} {books} shelves={shelfList} rest={asking.rest} {picked} onPick={pickBooks} onDone={finishWriting} />
      {:else if asking}
        <h4>{t('search.where')}</h4>
        {#each askedPlaces as p (p.id)}
          <button class="hit" onclick={() => pickPlace(p.id)}><span class="sign"><Icon name={p.icon} size={18} /></span><span class="lines">{p.name}</span></button>
        {/each}
        {#if !askedPlaces.length}<p>{t('search.noPlace')}</p>{/if}
      {:else}
        <div class="filter">
          <button class="key" tabindex="-1" onclick={() => write(t('search.in'))}>{t('search.in')}:</button>
          <div class="chips">
            {#each places as p (p.id)}
              {@const on = search.places.includes(p.id)}
              <button class="chip" class:on aria-pressed={on} onclick={() => pickPlace(p.id)}><Icon name={p.icon} size={15} />{p.name}</button>
            {/each}
          </div>
        </div>
        <div class="filter">
          <button class="key" tabindex="-1" onclick={() => write(t('search.for'))}>{t('search.for')}:</button>
          <div class="chips">
            {#if books.length > 1}
              <button class="chip" class:on={allPicked} aria-pressed={allPicked} onclick={() => pickBooks(new Set(allPicked ? [] : byId.keys()))}><Icon name="book" size={15} />{t('search.allBooks')}</button>
              <button class="chip" onclick={() => write(t('search.for'))}><Icon name="checkAll" size={15} />{t('search.choose')}</button>
            {/if}
            {#each besides.slice(0, MOST_CHIPS) as c (c.id)}{@render chip(c)}{/each}
            {#if besides.length > MOST_CHIPS}<button class="chip on" onclick={() => write(t('search.for'))}>+{besides.length - MOST_CHIPS}</button>{/if}
            {#each usual as c (c.id)}{@render chip(c)}{/each}
          </div>
        </div>

        {#if mustAsk}
          <button class="hit ask" onclick={() => (agreed = search.books)}><span class="sign"><Icon name="search" size={18} /></span><span class="lines">{t('search.lookIn', { n: lookedIn.length })}</span></button>
        {:else if inText && text.running}
          <p class="busy"><Dots small />{text.all > 1 ? t('search.looking', { n: text.done, all: text.all }) : t('search.inText')}</p>
        {/if}

        {#each groups.slice(0, mostGroups) as g (g.book.id)}
          {@const id = g.book.id}
          {@const folded = search.folded.includes(id)}
          <button class="about" aria-expanded={!folded} onclick={() => (search.folded = toggled(search.folded, id))}>
            <span class="chev" class:folded><Icon name="chevron" size={15} /></span>
            {@render cover(g.book)}
            <span class="lines"><b class="one">{g.book.title}</b><small class="one">{g.book.author}</small></span>
            <small class="n">{g.notes.length + g.marks.length + (g.text?.count ?? 0)}</small>
          </button>
          {#if !folded}
            <div class="found">
              {#if g.notes.length}
                {@const list = some(g.notes, `${id} notes`)}
                {@render head(t('search.notes'), `${id} notes`, g.notes.length, list.length)}
                {#each list as n (n.cfi)}{@render noteHit(n, g.book, percent(n.progress))}{/each}
              {/if}
              {#if g.marks.length}
                {@const list = some(g.marks, `${id} marks`)}
                {@render head(t('search.bookmarks'), `${id} marks`, g.marks.length, list.length)}
                {#each list as { mark } (mark.cfi)}{@render markHit(mark, g.book, percent(mark.progress))}{/each}
              {/if}
              {#if g.text}
                {@const list = some(g.text.places, `${id} text`)}
                {@render head(t('search.inText'), `${id} text`, g.text.count, list.length)}
                {#each list as o (`${o.index} ${o.at}`)}
                  {@const key = `${id} ${o.index} ${o.at}`}
                  <button class="hit" aria-busy={opening === key} onclick={() => openAt(g.book, o, key)}>
                    <span class="sign">{#if opening === key}<Dots small />{:else}<Icon name="alignLeft" size={16} />{/if}</span>
                    <span class="lines">
                      <span class="two">{o.pre}<mark>{o.match}</mark>{o.post}</span>
                      <small class="one">{o.page ? t('reader.page', { n: o.page }) : percent(o.progress)}</small>
                    </span>
                  </button>
                {/each}
                {#if list.length === g.text.places.length && g.text.count > list.length}<p>{t('search.firstOnes', { n: list.length })}</p>{/if}
              {/if}
            </div>
          {/if}
        {/each}
        {#if groups.length > mostGroups}{#key mostGroups}<span {@attach nearEnd(() => (mostGroups += GROUPS))}></span>{/key}{/if}
        {#if byBook && looksIn('text') && words.length < LETTERS}<p>{t('search.whatFor')}</p>{/if}

        {#if foundBooks.length}
          {@const list = some(foundBooks, 'books')}
          {@render head(t('search.books'), 'books', foundBooks.length, list.length)}
          {#each list as b (b.id)}{@render bookHit(b, () => onView(b), b.author)}{/each}
        {/if}
        {#if !byBook && foundNotes.length}
          {@const list = some(foundNotes, 'notes')}
          {@render head(t('search.notes'), 'notes', foundNotes.length, list.length)}
          {#each list as n (`${n.bookId} ${n.cfi}`)}{@render noteHit(n, byId.get(n.bookId)!, from(byId.get(n.bookId)!, n.progress))}{/each}
        {/if}
        {#if !byBook && foundMarks.length}
          {@const list = some(foundMarks, 'marks')}
          {@render head(t('search.bookmarks'), 'marks', foundMarks.length, list.length)}
          {#each list as { book, mark } (`${book} ${mark.cfi}`)}{@render markHit(mark, byId.get(book)!, from(byId.get(book)!, mark.progress))}{/each}
        {/if}
        {#if nothing}<p>{t('search.nothing')}</p>{/if}
        {#if inText && !mustAsk && !text.running}
          {#if text.wordless}<p>{t('search.wordless', { n: text.wordless })}</p>{/if}
          {#if text.failed}<p>{t('search.failed', { n: text.failed })}</p>{/if}
        {/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  .library-search { position: relative; display: flex; flex: 1 1 0; min-width: 0; max-width: 320px; }
  .panel {
    --surface: var(--bg);
    --pad: 0.6rem;
    --side: 0.9rem;
    position: absolute; top: calc(100% + 8px); left: 0; z-index: 60; box-sizing: border-box; width: min(560px, calc(100vw - 4rem)); padding: var(--pad) 0;
    overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--fg) 28%, transparent) transparent; border-radius: 14px;
    background: var(--surface);
    border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent); box-shadow: 0 14px 40px rgb(0 0 0 / 0.28);
  }
  button { border: none; background: none; color: var(--fg); font: inherit; }
  /* Its name is beside the first line of its chips. */
  .filter { display: flex; align-items: flex-start; gap: 0.5rem; padding: 0.2rem 0 0.2rem var(--side); }
  .filter + .filter { margin-top: 0.35rem; }
  .key { flex-shrink: 0; min-width: 2.1rem; height: 30px; padding: 0; text-align: left; font-size: 0.85rem; font-weight: 600; color: var(--muted); }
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
    .hit:hover, .about:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 7%, transparent); }
    .chip:not(.on):hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 14%, transparent); }
  }
  @media (hover: none) { .hit:active, .about:active { background: color-mix(in srgb, var(--fg) 9%, transparent); } }
  .sign { display: grid; flex-shrink: 0; place-items: center; width: 30px; color: var(--muted); }
  .bar::before { content: ''; width: 4px; height: 30px; border-radius: 2px; background: var(--c); }
  .lines { display: flex; flex: 1; flex-direction: column; gap: 0.1rem; min-width: 0; font-size: 0.9rem; line-height: 1.35; }
  .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .two { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  /* A book, and under it what was found in it. */
  .about { display: flex; align-items: center; gap: 0.6rem; width: 100%; margin-top: 0.5rem; padding: 0.45rem var(--side) 0.45rem calc(var(--side) - 0.2rem); border-radius: 0; text-align: left; border-top: 1px solid color-mix(in srgb, var(--fg) 9%, transparent); }
  .about img, .about .blank { width: 24px; height: 34px; }
  .about .lines { gap: 0; }
  b { font-weight: 600; }
  .n { font-variant-numeric: tabular-nums; }
  .chev { display: grid; color: var(--muted); transform: rotate(90deg); transition: transform 180ms ease; }
  .chev.folded { transform: none; }
  .found h4 { padding-top: 0.45rem; }
  .ask .sign, .ask .lines { color: var(--accent); font-weight: 600; }
  .busy { display: flex; align-items: center; gap: 0.6rem; animation: late 200ms 250ms ease-out backwards; }
  @keyframes late { from { opacity: 0; } }
  .own { color: color-mix(in srgb, var(--fg) 72%, transparent); }
  small { font-size: 0.78rem; color: var(--muted); }
  mark { border-radius: 3px; color: inherit; background: color-mix(in srgb, var(--accent) 38%, transparent); }
  p { margin: 0; padding: 0.7rem 0.9rem; font-size: 0.88rem; color: var(--muted); }

  /* A phone: as wide as the row the search is in (Home), and the look of its menus (Menu.svelte). */
  :global(html.mobile) .library-search { position: static; max-width: none; }
  :global(html.mobile) .panel {
    --surface: color-mix(in srgb, var(--fg) 7%, var(--bg));
    --pad: 0.7rem;
    --side: 1.15rem;
    right: 0; width: auto; border: none; border-radius: 24px; box-shadow: 0 2px 6px rgb(0 0 0 / 0.2), 0 12px 36px rgb(0 0 0 / 0.36);
  }
  :global(html.mobile) .filter + .filter { margin-top: 0; }
  /* One line that scrolls across, to leave the room to what is found. */
  :global(html.mobile) .chips {
    flex-wrap: nowrap; padding: 0 1.15rem 0 6px; overflow-x: auto; scrollbar-width: none;
    mask-image: linear-gradient(to right, transparent, #000 8px calc(100% - 1.4rem), transparent);
  }
  :global(html.mobile) .chip { height: 36px; min-height: 0; font-size: 0.92rem; }
  :global(html.mobile) .key { height: 36px; min-height: 0; font-size: 0.92rem; }
  :global(html.mobile) .all { min-height: 0; }
  :global(html.mobile) h4 { padding: 0.8rem 1.15rem 0.3rem; font-size: 0.84rem; }
  :global(html.mobile) .about { min-height: 54px; }
  :global(html.mobile) .hit { min-height: 52px; padding: 0.5rem 1.15rem; }
  :global(html.mobile) .lines { font-size: 1rem; }
  :global(html.mobile) small { font-size: 0.85rem; }
  :global(html.mobile) p { padding: 0.8rem 1.15rem; font-size: 0.95rem; }
</style>
