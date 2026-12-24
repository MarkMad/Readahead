<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { fade } from 'svelte/transition'
  import { t } from '../i18n'
  import { coverUrl, type Book } from '../library/library'
  import { isMobile } from '../platform/platform'
  import Reader from '../reader/Reader.svelte'
  import { readerBar } from '../reader/readerBar.svelte'
  import { animDuration } from '../ui/motion'
  import TitleBar from '../ui/TitleBar.svelte'
  import TabBar from './TabBar.svelte'
  import { bar } from '../ui/barHeight.svelte'
  import { tabDrag } from './tabDrag.svelte'
  import { boxes, openIn, paneOf, places, shownIn, type Place } from './tabList'
  import { activate, askForBook, bookOf, closeTab, EVEN, learnAgain, resize, setGoTo, stepTab, tabbed, TABS_BELOW, takePlace, tabs, view } from './tabs.svelte'

  // The books on screen: one, or up to four side by side. The readers of tabs gone back to often are kept, out of sight,
  // so that going between two books does not open them again each time.
  let { onLibrary }: { onLibrary: () => void } = $props()

  /** How many readers there are at most, the ones on screen among them. Each holds a whole book in memory. */
  const MOST_READERS = isMobile ? 2 : 5
  /** Side by side, a book is at least this wide; with less room, they go one under another. */
  const NARROWEST = 340
  const GAP = 8

  let area = $state({ width: innerWidth, height: innerHeight })
  /** The readers there are, in the order they came: one that is moved in the page would start again. */
  let readers = $state<{ book: Book; at: string | null; place: Place; up: boolean }[]>([])
  /** What is on screen. It follows the tabs once the readers for them are there. */
  let panes = $state<string[]>([])
  /** The one the bar and the keys are for. */
  let lead = $state<string | null>(null)
  const refs: Record<string, ReturnType<typeof Reader> | undefined> = $state({})

  const inRows = (count: number) => area.width < 2 * NARROWEST || (count === 2 && area.width < area.height)
  const rows = $derived(inRows(panes.length))
  const cells = $derived(places(panes.length, rows))
  const split = $derived(panes.length > 1)
  const across = $derived(split && !rows)
  const down = $derived(rows ? panes.length === 2 : panes.length > 2)

  let lately: string[] = []
  let turn = 0
  async function follow() {
    const mine = ++turn
    const wanted = shownIn(view())
    const active = view().active
    if (wanted.some((id) => !readers.some((r) => r.book.id === id))) {
      await learnAgain().catch(console.error)
      if (mine !== turn) return
    }
    lately = [...new Set([...(active ? [active] : []), ...wanted, ...lately])].filter((id) => openIn(view()).includes(id))
    const keep = lately.slice(0, Math.max(wanted.length, MOST_READERS))
    // The one in use stays until the next has taken over: its buttons are in the bar.
    const stay = readers.filter((r) => keep.includes(r.book.id) || r.book.id === lead)
    const come = wanted.filter((id) => !stay.some((r) => r.book.id === id) && bookOf(id))
    readers = [...stay, ...come.map((id) => ({ book: bookOf(id)!, at: takePlace(id), place: places(1, true)[0]!, up: false }))]
    panes = wanted
    // One is let go before the next takes over: the keys, the screen and the plugins belong to one book at a time.
    if (lead !== active) {
      lead = null
      await tick()
      if (mine !== turn) return
      lead = active
      await tick()
    }
    if (mine === turn && readers.some((r) => !keep.includes(r.book.id))) readers = readers.filter((r) => keep.includes(r.book.id))
  }
  $effect(() => {
    void view()
    untrack(() => void follow())
  })
  // Out of sight a reader keeps the place it had, if there still is one: another size would lay the book out again.
  $effect.pre(() => {
    const now = cells
    void panes
    void readers.length
    untrack(() => {
      const there = (p: Place) => now.some((c) => c.row === p.row && c.column === p.column)
      for (const r of readers) {
        const i = panes.indexOf(r.book.id)
        if (i >= 0) r.place = now[i]!
        else if (!there(r.place)) r.place = now[Math.max(0, panes.indexOf(lead ?? ''))]!
      }
    })
  })

  onMount(() =>
    setGoTo((id, at) => {
      const reader = readers.some((r) => r.book.id === id) && refs[id]
      if (reader) void reader.jump(at)
      return !!reader
    }),
  )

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
  /** The bar, and in split view the tabs over each book, are up; for as long as a tab is dragged too. */
  const up = $derived(readerBar.up || !!tabDrag.id)
  const strips = $derived(split && tabbed())
  $effect.pre(() => {
    if (!strips) return
    const height = isMobile ? 46 : 40
    const root = document.documentElement
    bar.strip = height
    root.style.setProperty('--pane-tabs', `${height}px`)
    return () => {
      bar.strip = 0
      root.style.removeProperty('--pane-tabs')
    }
  })
  /** The mouse resting on the bar or the tabs keeps them all up. */
  const over = (e: PointerEvent, on: boolean) => e.pointerType === 'mouse' && lead && refs[lead]?.pointerAtTop(on)
  /** Where the dragged tab's book would be. */
  const spot = $derived.by(() => {
    const { drop, next, id } = tabDrag
    if (!drop || !next || !('side' in drop)) return null
    const count = next.panes.length
    return boxes(count, inRows(count), tabs.sizes)[paneOf(next, id)] ?? null
  })
  // The readers go with this view, and their buttons with them.
  onMount(() => () => {
    readerBar.parts = null
    readerBar.up = false
  })

  let grid: HTMLDivElement
  /** Where the line between two is while it is dragged, from 0 to 1. The books are laid out again only at the end. */
  let dragged = $state<{ which: 'x' | 'y'; at: number } | null>(null)
  function drag(e: PointerEvent, which: 'x' | 'y') {
    if (e.buttons !== 1) return
    const r = grid.getBoundingClientRect()
    const at = which === 'x' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height
    dragged = { which, at: Math.min(0.8, Math.max(0.2, at)) }
  }
  function drop() {
    if (dragged) resize(dragged.which, dragged.at)
    dragged = null
  }
  function nudge(e: KeyboardEvent, which: 'x' | 'y') {
    const by = { ArrowLeft: -0.05, ArrowUp: -0.05, ArrowRight: 0.05, ArrowDown: 0.05 }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation() // not a page turn
    resize(which, tabs.sizes[which] + by)
  }
  /** Between two books at the top edge: the bar is there too. (Over the tabs of a book, see `over`.) */
  function overGap(e: PointerEvent) {
    if (e.pointerType !== 'touch' && !dragged && lead && !(e.target as Element).closest('.pane, .pane-tabs')) refs[lead]?.pointerAtTop(e.clientY < 46)
  }
  const sizes = (first: number) => `minmax(0, ${first}fr) minmax(0, ${1 - first}fr)`
</script>

{#snippet divider(which: 'x' | 'y')}
  {@const at = dragged?.which === which ? dragged.at : tabs.sizes[which]}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a separator that moves is a control) -->
  <div
    class="divider {which}"
    class:part={which === 'y' && !rows && panes.length === 3}
    class:dragged={dragged?.which === which}
    style:--at="{at * 100}%"
    style:--other="{tabs.sizes.x * 100}%"
    role="separator"
    tabindex="0"
    aria-label={t('tab.resize')}
    aria-orientation={which === 'x' ? 'vertical' : 'horizontal'}
    aria-valuenow={Math.round(at * 100)}
    onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
    onpointermove={(e) => drag(e, which)}
    onpointerup={drop}
    onpointercancel={() => (dragged = null)}
    ondblclick={() => resize(which, EVEN[which])}
    onkeydown={(e) => nudge(e, which)}
  ></div>
{/snippet}

{#snippet tabLine()}<TabBar />{/snippet}
{#snippet tabRow()}<TabBar row />{/snippet}
{#if parts}
  <TitleBar
    brand={false}
    reveal={up}
    overlay
    fullscreenButton={false}
    leading={parts.leading}
    actions={parts.actions}
    onenter={(e) => over(e, true)}
    onleave={parts.onleave}
    middle={parts.middle ?? (tabbed() && !split && !tabsBelow.current ? tabLine : undefined)}
    below={tabbed() && !split && tabsBelow.current && !parts.middle ? tabRow : undefined}
  />
{/if}

<div
  class="panes"
  class:split
  role="presentation"
  bind:this={grid}
  onpointermove={overGap}
  bind:clientWidth={area.width}
  bind:clientHeight={area.height}
  style:--gap="{GAP}px"
  style:grid-template-columns={across ? sizes(tabs.sizes.x) : 'minmax(0, 1fr)'}
  style:grid-template-rows={down ? sizes(tabs.sizes.y) : `repeat(${rows ? panes.length || 1 : 1}, minmax(0, 1fr))`}
>
  {#each readers as r (r.book.id)}
    {@const id = r.book.id}
    {@const at = panes.indexOf(id)}
    {@const shown = at >= 0}
    <section
      class="pane"
      class:lead={split && id === lead}
      class:away={!shown}
      inert={!shown}
      aria-label={r.book.title}
      style:grid-row={r.place.row}
      style:grid-column={r.place.column}
      onpointerdowncapture={() => activate(id)}
    >
      <Reader
        bind:this={refs[id]}
        book={r.book}
        startAt={r.at}
        active={id === lead}
        {shown}
        {split}
        clock={at === (across ? 1 : 0)}
        {tabKey}
        onActivate={() => activate(id)}
        onTop={(near) => lead && refs[lead]?.pointerAtTop(near)}
        onShown={() => (r.up = true)}
        onBack={onLibrary}
      />
      {#if !r.up}
        {@const cover = coverUrl(r.book)}
        <!-- A large book takes a moment to open. -->
        <div class="opening" out:fade={{ duration: animDuration(200) }}>{#if cover}<img src={cover} alt="" />{/if}</div>
      {/if}
    </section>
  {/each}
  {#each cells as cell, i (i)}
    <!-- Over a book: its own tabs, and where a dragged tab is let go. -->
    <div class="cell" data-cell={i} data-rows={rows || undefined} style:grid-row={cell.row} style:grid-column={cell.column}>
      {#if strips && tabs.now.panes[i]}
        <div
          class="pane-tabs"
          class:up
          role="presentation"
          style:--from-top="{cell.row.startsWith('1') ? bar.height : 0}px"
          onpointerenter={(e) => over(e, true)}
          onpointerleave={(e) => over(e, false)}
        >
          <TabBar pane={i} />
        </div>
      {/if}
    </div>
  {/each}
  {#if spot}
    <div class="spot" style:left="{spot.x * 100}%" style:top="{spot.y * 100}%" style:width="{spot.width * 100}%" style:height="{spot.height * 100}%"></div>
  {/if}
  {#if across}{@render divider('x')}{/if}
  {#if split && down}{@render divider('y')}{/if}
</div>

<style>
  .panes { position: relative; display: grid; flex: 1; min-height: 0; gap: var(--gap); }
  .split { background: color-mix(in srgb, var(--fg) 9%, var(--bg)); }
  .pane { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; background: var(--bg); }
  .away { visibility: hidden; pointer-events: none; }
  /* The one the bar is for. */
  .lead::after { content: ''; position: absolute; top: 0; left: 0; right: 0; z-index: 8; height: 2px; background: var(--accent); pointer-events: none; }
  .cell { position: relative; min-width: 0; min-height: 0; overflow: hidden; pointer-events: none; }
  /* With the bar: under it at the top of the window, at the top of the book elsewhere. */
  .pane-tabs {
    position: absolute; top: var(--from-top); left: 0; right: 0; z-index: 14; display: flex; box-sizing: border-box; height: 40px; padding: 0 0.5rem;
    background: var(--bg); border-bottom: 1px solid color-mix(in srgb, var(--muted) 25%, transparent);
    transform: translateY(calc(-100% - var(--from-top))); visibility: hidden; transition: transform 160ms ease, visibility 0s 160ms;
  }
  .pane-tabs.up { transform: none; visibility: visible; pointer-events: auto; transition: transform 160ms ease; }
  :global(html.mobile) .pane-tabs { height: 46px; padding: 0 0.4rem; }
  .spot { position: absolute; z-index: 13; box-sizing: border-box; border: 2px solid var(--accent); border-radius: 8px; background: color-mix(in srgb, var(--accent) 20%, transparent); pointer-events: none; transition: left 120ms ease, top 120ms ease, width 120ms ease, height 120ms ease; }
  .opening { position: absolute; inset: 0; z-index: 9; display: grid; place-items: center; background: var(--bg); animation: come 300ms ease both 120ms; }
  .opening img { max-width: min(46%, 220px); max-height: 60%; border-radius: 4px; box-shadow: 0 12px 34px rgb(0 0 0 / 0.28); }
  @keyframes come { from { opacity: 0; } }
  :global(html.no-motion) .opening { animation: none; }

  /* As wide as the gap, and a finger's width to take hold of. */
  .divider { position: absolute; z-index: 11; touch-action: none; outline: none; }
  .divider.x { top: 0; bottom: 0; left: calc(var(--at) - 8px); width: 16px; cursor: col-resize; }
  .divider.y { left: 0; right: 0; top: calc(var(--at) - 8px); height: 16px; cursor: row-resize; }
  .divider.y.part { left: calc(var(--other) + var(--gap) / 2); }
  :global(html.mobile) .divider.x { left: calc(var(--at) - 12px); width: 24px; }
  :global(html.mobile) .divider.y { top: calc(var(--at) - 12px); height: 24px; }
  .divider::before { content: ''; position: absolute; inset: 0; margin: auto; border-radius: 3px; background: color-mix(in srgb, var(--fg) 35%, transparent); transition: background 140ms ease; }
  .divider.x::before { width: 4px; height: 36px; }
  .divider.y::before { width: 36px; height: 4px; }
  .divider:hover::before, .divider:focus-visible::before { background: var(--accent); }
  .divider.dragged::before { width: 100%; height: 100%; border-radius: 0; background: var(--accent); }
  .divider.x.dragged::before { width: 4px; }
  .divider.y.dragged::before { height: 4px; }
</style>
