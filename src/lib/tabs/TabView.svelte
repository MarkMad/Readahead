<script lang="ts">
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import { onMount, tick, untrack } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { fade } from 'svelte/transition'
  import { t } from '../i18n'
  import { FILE_CHANGED } from '../library/changeFile'
  import { coverUrl, type Book } from '../library/library'
  import { isMobile } from '../platform/platform'
  import Reader from '../reader/Reader.svelte'
  import { readerBar } from '../reader/readerBar.svelte'
  import { animDuration } from '../ui/motion'
  import TitleBar from '../ui/TitleBar.svelte'
  import TabBar from './TabBar.svelte'
  import { bar } from '../ui/barHeight.svelte'
  import { tabDrag } from './tabDrag.svelte'
  import { boxes, type Box } from './tabLayout'
  import { openIn, paneOf, shownIn } from './tabList'
  import LayoutPicker from './LayoutPicker.svelte'
  import TabLines from './TabLines.svelte'
  import TabMenu from './TabMenu.svelte'
  import Icon from '../ui/Icon.svelte'
  import { bookMenu, closeBookMenu } from '../ui/menuState.svelte'
  import { escapeLeaves, exitFullscreen } from '../platform/fullscreen.svelte'
  import PageTab from './PageTab.svelte'
  import { isPage, pageOf } from './pageTabs.svelte'
  import { activate, askForBook, bookOf, closeTab, keepSizes, layoutFor, learnAgain, removePlace, placeNow, setGoTo, sizesFor, stepTab, tabbed, TABS_BELOW, takePlace, tabs, view } from './tabs.svelte'

  // The books on screen: one, or up to four side by side. The readers of tabs gone back to often are kept, out of sight,
  // so that going between two books does not open them again each time. How the books share the screen is the layout picked
  // for so many of them; it may have places left without one. A tab can have a page of a plugin in it instead (PageTab).
  let { onLibrary }: { onLibrary: () => void } = $props()

  /** How many readers there are at most, the ones on screen among them. Each holds a whole book in memory. */
  const MOST_READERS = isMobile ? 2 : 5
  const GAP = 8

  /** The readers there are, in the order they came: one that is moved in the page would start again. */
  let readers = $state<{ id: string; key: string; book: Book; at: string | null; place: Box; up: boolean; behind?: boolean }[]>([])
  /** What is on screen. It follows the tabs once the readers for them are there. */
  let panes = $state<string[]>([])
  /** The one the bar and the keys are for. */
  let lead = $state<string | null>(null)
  const refs: Record<string, ReturnType<typeof Reader> | undefined> = $state({})
  const readerOf = (id: string) => refs[readers.find((r) => r.id === id && !r.behind)?.key ?? '']

  /** The places after them that have no book yet. */
  let empty = $state(0)
  const WHOLE: Box = { x: 0, y: 0, width: 1, height: 1 }
  const layout = $derived(layoutFor(panes.length + empty))
  const sizes = $derived(sizesFor(layout))
  const cells = $derived(boxes(layout, sizes))
  const split = $derived(cells.length > 1)
  /** The book in the corner at the top right. */
  const corner = $derived(cells.reduce((best, c, i) => (i < panes.length && c.y === 0 && c.x >= cells[best]!.x ? i : best), 0))
  /** Half the gap is taken from each side that is not at the window's edge. */
  const inset = (at: number, long: number) => {
    const before = at > 0.001 ? GAP / 2 : 0
    return [`calc(${at * 100}% + ${before}px)`, `calc(${long * 100}% - ${before + (at + long < 0.999 ? GAP / 2 : 0)}px)`]
  }
  const spread = (b: Box) => {
    const [left, width] = inset(b.x, b.width)
    const [top, height] = inset(b.y, b.height)
    return `left: ${left}; top: ${top}; width: ${width}; height: ${height}`
  }

  let lately: string[] = []
  let turn = 0
  async function follow() {
    const mine = ++turn
    const all = shownIn(view())
    const wanted = all.filter((id) => !isPage(id))
    const active = view().active
    if (wanted.some((id) => !readers.some((r) => r.id === id))) {
      await learnAgain().catch(console.error)
      if (mine !== turn) return
    }
    lately = [...new Set([...(active && !isPage(active) ? [active] : []), ...wanted, ...lately])].filter((id) => openIn(view()).includes(id))
    const keep = lately.slice(0, Math.max(wanted.length, MOST_READERS))
    // The one in use stays until the next has taken over: its buttons are in the bar.
    const stay = readers.filter((r) => keep.includes(r.id) || r.id === lead)
    const come = wanted.filter((id) => !stay.some((r) => r.id === id) && bookOf(id))
    readers = [...stay, ...come.map((id) => ({ id, key: id, book: bookOf(id)!, at: takePlace(id), place: WHOLE, up: false }))]
    panes = all
    empty = tabbed() ? tabs.empty : 0
    // One is let go before the next takes over: the keys, the screen and the plugins belong to one book at a time.
    if (lead !== active) {
      lead = null
      await tick()
      if (mine !== turn) return
      lead = active
      await tick()
    }
    if (mine === turn && readers.some((r) => !keep.includes(r.id))) readers = readers.filter((r) => keep.includes(r.id))
  }
  $effect(() => {
    void view()
    void tabs.empty
    untrack(() => void follow())
  })
  // Out of sight a reader keeps the place it had, if there still is one: another size would lay the book out again.
  $effect.pre(() => {
    const now = cells
    void panes
    void readers.length
    untrack(() => {
      const there = (p: Box) => now.some((c) => c.x === p.x && c.y === p.y && c.width === p.width && c.height === p.height)
      for (const r of readers) {
        const i = panes.indexOf(r.id)
        if (i >= 0) r.place = now[i]!
        else if (!there(r.place)) r.place = now[Math.max(0, panes.indexOf(lead ?? ''))]!
      }
    })
  })

  onMount(() =>
    setGoTo((id, at) => {
      const reader = readerOf(id)
      if (reader) void reader.jump(at)
      return !!reader
    }),
  )

  // A book's file was changed, by a plugin beside it. Another reader opens it behind the one there is, at the same page, and
  // takes its place once the page is drawn: the book does not go away in between.
  let changes = 0
  function openAgain(bookId: string) {
    readers = readers.filter((r) => !(r.behind && r.book.id === bookId))
    const again = readers.filter((r) => r.book.id === bookId)
    readers.push(...again.map((r) => ({ ...r, key: `${r.id} ${++changes}`, at: placeNow(r.id) ?? r.at, up: false, behind: true })))
  }
  function isUp(key: string) {
    const r = readers.find((r) => r.key === key)
    if (!r) return
    r.up = true
    if (!r.behind) return
    r.behind = false
    readers = readers.filter((o) => o.id !== r.id || o.key === key)
  }
  onMount(() => {
    const off = getCurrentWindow().listen<{ id: string }>(FILE_CHANGED, ({ payload }) => openAgain(payload.id))
    return () => void off.then((f) => f())
  })

  /** Ctrl+Tab and Ctrl+Shift+Tab go round the tabs, Ctrl+T opens one, Ctrl+W closes one. Says whether the key was one of these. */
  function tabKey(e: KeyboardEvent) {
    if (!tabbed() || !e.ctrlKey || e.altKey || e.metaKey) return false
    if (e.key === 'Tab') stepTab(e.shiftKey ? -1 : 1)
    else if (e.code === 'KeyT' && !e.shiftKey) askForBook()
    else if (e.code === 'KeyW' && lead) closeTab(lead)
    else return false
    e.preventDefault()
    return true
  }

  const tabsBelow = new MediaQuery(TABS_BELOW)
  const parts = $derived(readerBar.parts)
  /** The pointer is at the top of a book, while a page is the one in use. */
  let atTop = $state(false)
  /** The bar, and in split view the tabs over each book, are up; for as long as a tab is dragged or a layout picked too. */
  const up = $derived((lead && isPage(lead) ? atTop : readerBar.up) || !!tabDrag.id || bookMenu.id === 'split')
  const strips = $derived(split && tabbed())
  /** With a page of a plugin on screen the bar stays, and what is on screen starts under it: the page is worked on, and a
   *  bar that came over it would cover its own buttons. */
  const pinned = $derived(panes.some(isPage))
  $effect.pre(() => {
    if (!strips) return
    const height = isMobile ? 42 : 40
    const root = document.documentElement
    bar.strip = height
    root.style.setProperty('--pane-tabs', `${height}px`)
    return () => {
      bar.strip = 0
      root.style.removeProperty('--pane-tabs')
    }
  })
  /** Where the books begin: under a phone's status bar, which the top bar's height counts too. */
  let base = $state(0)
  const lower = $derived(split && pinned ? Math.max(0, bar.height - base) : 0)
  const from = $derived(base + lower)
  function watchTop(node: HTMLElement) {
    const look = () => (base = node.getBoundingClientRect().top - parseFloat(getComputedStyle(node).marginTop))
    look()
    const seen = new ResizeObserver(look)
    seen.observe(node)
    return () => seen.disconnect()
  }
  /** The mouse resting on the bar or the tabs keeps them all up. */
  const over = (e: PointerEvent, on: boolean) => e.pointerType === 'mouse' && nearTop(on)
  function nearTop(near: boolean) {
    atTop = near
    if (lead) readerOf(lead)?.pointerAtTop(near)
  }
  /** How far down in its place a page starts. */
  const under = (cell: Box) => (cell.y === 0 ? Math.max(0, bar.height - from) : 0) + (strips ? bar.strip : 0)
  /** The keys, while a page is in use: a book's reader has its own. */
  function pageKey(e: KeyboardEvent) {
    if (!lead || !isPage(lead) || e.defaultPrevented || document.querySelector('[aria-modal="true"]') || tabKey(e)) return
    if (e.key !== 'Escape') return
    if (bookMenu.id) closeBookMenu()
    else if (escapeLeaves()) exitFullscreen()
    // The phone's back button. On a computer Escape is pressed often in a page, and one too many should not leave it.
    else if (isMobile) onLibrary()
  }
  /** Where the dragged tab's book would be. */
  const spot = $derived.by(() => {
    const { drop, next, id } = tabDrag
    if (!drop || !next || !('side' in drop)) return null
    // A new one takes an empty place, if there is one.
    const id2 = layoutFor(Math.max(next.panes.length, Math.min(next.panes.length, panes.length) + empty))
    return boxes(id2, sizesFor(id2))[paneOf(next, id)] ?? null
  })
  // The readers go with this view, and their buttons with them.
  onMount(() => () => {
    readerBar.parts = null
    readerBar.up = false
  })

  /** Between two books at the top edge: the bar is there too. (Over the tabs of a book, see `over`.) */
  function overGap(e: PointerEvent) {
    if (e.pointerType !== 'touch' && lead && !(e.target as Element).closest('.pane, .pane-tabs')) nearTop(e.clientY < 46)
  }
</script>

<svelte:window onkeydown={pageKey} />

{#snippet tabLine()}{#if split}<span class="space" data-tauri-drag-region></span>{:else}<TabBar />{/if}{/snippet}
{#snippet tabRow()}<TabBar row splitButton />{/snippet}
{#if parts}
  <TitleBar
    brand={false}
    reveal={up || pinned}
    overlay
    fullscreenButton={false}
    leading={parts.leading}
    actions={parts.actions}
    onenter={(e) => over(e, true)}
    onleave={parts.onleave}
    middle={parts.middle ?? (tabbed() && !tabsBelow.current ? tabLine : undefined)}
    below={tabbed() && !split && tabsBelow.current && !parts.middle ? tabRow : undefined}
  />
{/if}

<div
  class="panes"
  class:split
  role="presentation"
  style:margin-top={lower ? `${lower}px` : undefined}
  {@attach watchTop}
  onpointermove={overGap}
>
  {#each readers as r (r.key)}
    {@const id = r.id}
    {@const at = panes.indexOf(id)}
    {@const shown = at >= 0}
    {@const isLead = id === lead && !r.behind}
    <section
      class="pane"
      class:lead={split && id === lead}
      class:away={!shown}
      class:behind={r.behind}
      inert={!shown || r.behind}
      aria-label={r.book.title}
      style={spread(r.place)}
      onpointerdowncapture={() => activate(id)}
    >
      <Reader
        bind:this={refs[r.key]}
        tab={id}
        book={r.book}
        startAt={r.at}
        active={isLead}
        {shown}
        {split}
        clock={at === corner}
        {tabKey}
        onActivate={() => activate(id)}
        onTop={nearTop}
        onShown={() => isUp(r.key)}
        onBack={onLibrary}
      />
      {#if !r.up && !r.behind}
        {@const cover = coverUrl(r.book)}
        <!-- A large book takes a moment to open. -->
        <div class="opening" out:fade={{ duration: animDuration(200) }}>{#if cover}<img src={cover} alt="" />{/if}</div>
      {/if}
    </section>
  {/each}
  {#each panes.filter(isPage) as id (id)}
    {@const cell = cells[panes.indexOf(id)]}
    {#if cell}
      <section class="pane" class:lead={split && id === lead} aria-label={pageOf(id)?.title} style={spread(cell)} onpointerdowncapture={() => activate(id)}>
        <div style:height="{under(cell)}px"></div>
        <PageTab {id} active={id === lead} at="{spread(cell)} {under(cell)} {from}" onBack={onLibrary} onActivate={() => activate(id)} />
      </section>
    {/if}
  {/each}
  {#each cells as cell, i (i)}
    <!-- Over a book: its own tabs, and where a dragged tab is let go. -->
    <div class="cell" data-cell={i} style={spread(cell)}>
      {#if strips && tabs.now.panes[i]}
        <div
          class="pane-tabs"
          class:up={up || isPage(panes[i] ?? '')}
          role="presentation"
          style:--from-top="{cell.y === 0 ? Math.max(0, bar.height - from) : 0}px"
          onpointerenter={(e) => over(e, true)}
          onpointerleave={(e) => over(e, false)}
        >
          <TabBar pane={i} splitButton={tabsBelow.current && i === corner} />
        </div>
      {:else if i >= panes.length && strips}
        <div class="free">
          <button onclick={() => askForBook(true)}><Icon name="plus" size={18} /> {t('tab.choose')}</button>
          <button class="ghost remove" aria-label={t('tab.removePlace')} title={t('tab.removePlace')} onclick={removePlace}><Icon name="close" size={16} /></button>
        </div>
      {/if}
    </div>
  {/each}
  {#if spot}
    <div class="spot" style:left="{spot.x * 100}%" style:top="{spot.y * 100}%" style:width="{spot.width * 100}%" style:height="{spot.height * 100}%"></div>
  {/if}
  {#if split}<TabLines id={layout} {sizes} onsizes={(to) => keepSizes(layout, to)} />{/if}
</div>

{#if bookMenu.id === 'split'}
  <TabMenu>
    <span class="title">{t('tab.split')}</span>
    <LayoutPicker live />
  </TabMenu>
{/if}

<style>
  .panes { position: relative; flex: 1; min-height: 0; overflow: hidden; }
  .space { flex: 1; align-self: stretch; }
  .split { background: color-mix(in srgb, var(--fg) 9%, var(--bg)); }
  .pane { position: absolute; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; background: var(--bg); }
  .away, .behind { visibility: hidden; pointer-events: none; }
  /* The one the bar is for. */
  .lead::after { content: ''; position: absolute; top: 0; left: 0; right: 0; z-index: 8; height: 2px; background: var(--accent); pointer-events: none; }
  .cell { position: absolute; overflow: hidden; pointer-events: none; }
  /* A place without a book. */
  .free { position: absolute; inset: 0; display: grid; place-items: center; background: var(--bg); pointer-events: auto; }
  .free .remove { position: absolute; right: 0.5rem; bottom: 0.5rem; }
  /* With the bar: under it at the top of the window, at the top of the book elsewhere. */
  .pane-tabs {
    position: absolute; top: var(--from-top); left: 0; right: 0; z-index: 14; display: flex; box-sizing: border-box; height: 40px; padding: 0 0.5rem;
    background: var(--bg); border-bottom: 1px solid color-mix(in srgb, var(--muted) 25%, transparent);
    transform: translateY(calc(-100% - var(--from-top))); visibility: hidden; transition: transform 160ms ease, visibility 0s 160ms;
  }
  .pane-tabs.up { transform: none; visibility: visible; pointer-events: auto; transition: transform 160ms ease; }
  :global(html.mobile) .pane-tabs { height: 42px; padding: 0 0.4rem; }
  .spot { position: absolute; z-index: 13; box-sizing: border-box; border: 2px solid var(--accent); border-radius: 8px; background: color-mix(in srgb, var(--accent) 20%, transparent); pointer-events: none; transition: left 120ms ease, top 120ms ease, width 120ms ease, height 120ms ease; }
  .opening { position: absolute; inset: 0; z-index: 9; display: grid; place-items: center; background: var(--bg); animation: come 300ms ease both 120ms; }
  .opening img { max-width: min(46%, 220px); max-height: 60%; border-radius: 4px; box-shadow: 0 12px 34px rgb(0 0 0 / 0.28); }
  @keyframes come { from { opacity: 0; } }
  :global(html.no-motion) .opening { animation: none; }
</style>
