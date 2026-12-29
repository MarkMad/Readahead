<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { fade } from 'svelte/transition'
  import { t } from '../i18n'
  import { plugins, redrawWidgets, runWidget } from '../plugins/plugins.svelte'
  import WidgetCard from '../plugins/WidgetCard.svelte'
  import { isShown, LEAST_COLUMNS, MOST_ROWS, orderWidgets, placeWidgets, rememberWidgets, resizeWidget, showWidget, SIZES, sizeOf, spotsFor, type Size } from '../plugins/widgets'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import { bookMenu, menuAction, openMenuAtPointer } from '../ui/menuState.svelte'
  import { animDuration, fold } from '../ui/motion'
  import { isMobile } from '../platform/platform'
  import { allWidgets, homeWidgets, viewOf, type Ways } from './appWidgets.svelte'
  import { settings, updateSettings } from '../settings/settings.svelte'
  import { bookDrag } from './bookDrag'
  import type { Book } from './library'
  import { closeRows, layOut, moveTo, pushIn, readingOrder, settle, settleBeside, settleNear, type Sizes, type Spot, type Spots } from './widgetPlaces'

  // The top of the library: the book that was last open, the app's other widgets, and what plugins put beside them.
  // They are dragged to any place in the grid (widgetPlaces.ts), and made larger or smaller by their corner; with a finger,
  // which scrolls the page, after `arranging` is turned on. Then the ones that are not here can be added too. On a phone
  // they are in one row, also while they are arranged, and only have an order.
  let { books, go, onHide, arranging = $bindable() }: { books: Book[]; go: Ways; onHide: (key: string, name: string) => void; arranging: boolean } = $props()
  /** On a phone, the order while one is dragged; it is saved when it is let go. */
  let order = $state<string[] | null>(null)
  const every = $derived(allWidgets())
  /** While arranging, also the ones with nothing to show. */
  const cards = $derived.by(() => {
    const here = arranging ? every.filter((w) => isShown(w.key)).map((w) => ({ ...w, view: viewOf(w, books) })) : homeWidgets(books)
    return order ? here.sort((a, b) => order!.indexOf(a.key) - order!.indexOf(b.key)) : here
  })
  const others = $derived(every.filter((w) => !isShown(w.key)))
  /** The menu of the room around the widgets. */
  const ROOM_MENU = 'widgets'
  const keys = $derived(cards.map((c) => c.key))
  onMount(redrawWidgets)

  function add(key: string) {
    const last = [...keys, key]
    void rearrange(() => {
      showWidget(key, true)
      orderWidgets(last)
    }).then(() => grid?.scrollTo({ left: grid.scrollWidth, behavior: 'smooth' })) // on a phone, at the end of the row
  }
  /** From the menu: arranging begins too, where the new one is put in its place, and shows even with nothing on it yet. */
  async function addFromMenu(key: string) {
    arranging = true
    await tick() // `undo` is what was there before it
    add(key)
  }
  /** Puts them back as they were when arranging began. */
  let undo = () => {}
  $effect.pre(() => {
    if (arranging) undo = untrack(rememberWidgets)
  })
  function cancel() {
    void rearrange(undo)
    arranging = false
  }
  const hide = (key: string) => rearrange(() => showWidget(key, false))

  // ---- Moving and growing. Each widget glides from where it was, and from the size it had, also in the middle of an
  // earlier glide; what is on it is laid out anew all the way.

  const SMOOTH = 'cubic-bezier(0.3, 0.9, 0.2, 1)'
  /** A little past the end, and back. */
  const BOUNCE = 'cubic-bezier(0.3, 1.5, 0.45, 1)'
  const inside = (el: Element) => {
    const [r, g] = [el.getBoundingClientRect(), grid!.getBoundingClientRect()]
    return { x: r.left - g.left, y: r.top - g.top, w: r.width, h: r.height }
  }
  const sizes = (a: { w: number; h: number }, b: { w: number; h: number }) => [{ width: `${a.w}px`, height: `${a.h}px` }, { width: `${b.w}px`, height: `${b.h}px` }]
  const differ = (a: { w: number; h: number }, b: { w: number; h: number }) => Math.abs(a.w - b.w) > 1 || Math.abs(a.h - b.h) > 1
  async function rearrange(change: () => void) {
    const parts = (slot: HTMLElement) => ({ slot, card: slot.querySelector<HTMLElement>('.card')!, ghost: slot.querySelector<HTMLElement>('.ghost') })
    const was = new Map(grid ? slots().map((s) => [s.dataset.widget!, { at: inside(s), card: inside(parts(s).card) }]) : [])
    change()
    await tick()
    const duration = animDuration(300)
    if (!grid || !duration) return
    const now = slots().map(parts)
    for (const p of now) for (const el of [p.slot, p.card, p.ghost]) for (const a of el?.getAnimations() ?? []) if (!(a instanceof CSSTransition)) a.cancel()
    for (const [{ slot, card, ghost }, to] of now.map((p) => [p, inside(p.slot)] as const)) {
      const key = slot.dataset.widget!
      const from = was.get(key)
      if (!from) {
        slot.animate([{ opacity: 0, scale: 0.85 }, { opacity: 1, scale: 1 }], { duration, easing: SMOOTH })
        continue
      }
      if (held(key)) continue
      const [dx, dy] = [from.at.x - to.x, from.at.y - to.y]
      if (dx || dy) slot.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration, easing: SMOOTH })
      if (ghost) {
        if (differ(from.at, to)) ghost.animate(sizes(from.at, to), { duration: animDuration(200), easing: SMOOTH })
      } else if (differ(from.card, to)) card.animate(sizes(from.card, to), { duration: animDuration(380), easing: BOUNCE })
    }
  }

  let grid = $state<HTMLElement>()
  let width = $state(0)
  // As in the styles below.
  const [GAP, ROW, COLUMN] = [13, isMobile ? 92 : 80, 82]
  /** Four columns, or a multiple of it, so that widgets of the usual size fill the row. */
  const columns = $derived(Math.max(1, Math.floor((width + GAP) / (COLUMN + GAP) / 4)) * 4)

  // On a phone: how much of the row a widget is wide, and a slim one. Less while arranging, to have the next ones in view.
  const [WIDE, SLIM] = [0.7, 0.56]
  const wide = (share: number) => (width - 2 * SIDE) * share
  const SIDE = 32
  /** Which of the dots below the row is lit. */
  let at = $state(0)
  /** The row stays at the widget it was at, as they get narrower to be arranged, or wide again. */
  let first = ''
  /** Arranging has just begun or ended: the cards glide to the look they have then. */
  let turning = $state(false)
  const TURN = 260
  $effect.pre(() => {
    void arranging
    if (!grid) return
    turning = true
    if (!isMobile) return
    const near = untrack(() => slots().find((s) => s.offsetLeft + s.offsetWidth / 2 > grid!.scrollLeft))
    first = near?.dataset.widget ?? ''
  })
  $effect(() => {
    void arranging
    if (!untrack(() => turning)) return
    const end = performance.now() + animDuration(TURN) + 40
    let frame = 0
    const stay = () => {
      const slot = first && slotOf(first)
      if (slot) grid!.scrollLeft = slot.offsetLeft - SIDE
      if (performance.now() < end) frame = requestAnimationFrame(stay)
      else turning = false
    }
    untrack(stay)
    return () => cancelAnimationFrame(frame)
  })

  /** The places while one is moved or resized; they are saved when it is let go. */
  let trying = $state<Spots | null>(null)
  const sizesNow = (): Sizes => Object.fromEntries(keys.map((k) => [k, shownSize(k)]))
  /** Whether they close up by themselves. A phone's row has no gaps. */
  const packed = $derived(!isMobile && settings.widgetsPacked)
  const laidOut = $derived(isMobile ? {} : layOut(keys, sizesNow(), columns, spotsFor(columns)))
  const spots = $derived(trying ?? (packed ? settle(laidOut, sizesNow()) : laidOut))
  /** Where they were when one was taken hold of: each time it moves on, the others get their places back first. */
  let before: Spots = {}
  /** `key` has another size: what it then covers moves aside, or along if they close up. */
  const grown = (key: string, at: Spots, sizes: Sizes) => (packed && pushIn(key, at[key]!, at, sizes, columns)) || moveTo(key, at[key]!, at, sizes, columns)
  const tidy = (at: Spots, sizes: Sizes) => (packed ? settle : closeRows)(at, sizes)
  function keepPlaces(at: Spots) {
    placeWidgets(columns, at)
    orderWidgets(readingOrder(at))
  }

  /** Off again, they stay where they are then. */
  function setPacked(on: boolean) {
    const now = { ...spots }
    void rearrange(() => {
      if (!on) keepPlaces(now)
      updateSettings({ widgetsPacked: on })
    })
  }

  /** What is held, by its middle to move it or by its corner to resize it: `size` is the one it will have, `w` and `h` what it
   *  is now, as the pointer has it. `on` once it is no longer a click. */
  let drag = $state<{ key: string; on: boolean; x: number; y: number; by: { x: number; y: number }; size?: Size; w: number; h: number } | null>(null)
  /** On a phone, the widget it was last put in the place of, until the pointer leaves that one: of two sizes, they would go on swapping. */
  let over = ''
  let from = { x: 0, y: 0 }
  /** What was under the pointer when it was let go is not pressed. */
  let dropped = false
  const slots = () => [...grid!.querySelectorAll<HTMLElement>('.slot')]
  const slotOf = (key: string) => slots()[keys.indexOf(key)]
  type Point = Pick<PointerEvent, 'clientX' | 'clientY'>
  const inGrid = (e: Point) => {
    const { left, top } = grid!.getBoundingClientRect()
    return { x: e.clientX - left + grid!.scrollLeft, y: e.clientY - top }
  }
  /** `key` in place of the one at `to`. */
  function moved(key: string, to: number) {
    const next = keys.filter((k) => k !== key)
    next.splice(to, 0, key)
    return next
  }
  function hold(e: PointerEvent, key: string, corner = false) {
    if (e.button || drag) return
    if (corner) e.preventDefault()
    // The whole of a card is to scroll with, or to press, until it is arranged.
    else if (!arranging && e.pointerType !== 'mouse') return
    bookDrag.held = true // the finger is not pulling the library down to sync
    const slot = slotOf(key)!
    from = inGrid(e)
    took = e.clientX
    over = ''
    before = { ...spots }
    drag = {
      key, on: corner, by: { x: 0, y: 0 }, size: corner ? shownSize(key) : undefined, w: slot.offsetWidth, h: slot.offsetHeight,
      x: from.x - slot.offsetLeft - (corner ? slot.offsetWidth : 0), y: from.y - slot.offsetTop - (corner ? slot.offsetHeight : 0),
    }
  }
  /** On a phone, held at the end of the screen it was moved towards: the row goes along. */
  let last: Point = { clientX: 0, clientY: 0 }
  let took = 0
  function scrollRow() {
    if (!drag?.on || drag.size) return
    const x = last.clientX
    const step = x < 44 && x < took - 10 ? x - 44 : x > innerWidth - 64 && x > took + 10 ? x - innerWidth + 64 : 0
    const was = grid!.scrollLeft
    grid!.scrollLeft += Math.sign(step) * Math.min(9, Math.ceil(Math.abs(step) / 4))
    if (grid!.scrollLeft !== was) void follow(last)
    requestAnimationFrame(scrollRow)
  }
  // Followed by the window: a card that takes another place in the page would lose hold of the pointer.
  async function follow(e: Point) {
    if (!drag) return
    last = e
    const at = inGrid(e)
    if (!drag.on) {
      if (Math.hypot(at.x - from.x, at.y - from.y) < 6) return
      drag.on = true
      if (isMobile) requestAnimationFrame(scrollRow)
    }
    if (drag.size) {
      const slot = slotOf(drag.key)!
      const unit = (width + GAP) / columns
      const fit = (length: number, one: number, least: number, most: number) => Math.min(most, Math.max(least, Math.round((length + GAP) / one)))
      const [w, h] = [at.x - drag.x - slot.offsetLeft, at.y - drag.y - slot.offsetTop]
      const most = columns - (isMobile ? 0 : (spots[drag.key]?.[0] ?? 0))
      drag.w = isMobile ? stretch(w, wide(SLIM), wide(WIDE)) : stretch(w, LEAST_COLUMNS * unit - GAP, most * unit - GAP)
      drag.h = stretch(h, ROW, MOST_ROWS * (ROW + GAP) - GAP)
      // A phone has two widths; of the wide ones it keeps the one it had, for a computer.
      const own = sizeOf(drag.key)[0]
      const across = !isMobile ? fit(w, unit, LEAST_COLUMNS, most) : w < wide((SLIM + WIDE) / 2) ? LEAST_COLUMNS : own > LEAST_COLUMNS ? Math.min(own, most) : most
      const size: Size = [across, fit(h, ROW + GAP, 1, MOST_ROWS)]
      if (size[0] === drag.size[0] && size[1] === drag.size[1]) return
      const { key } = drag
      return rearrange(() => {
        drag!.size = size
        if (!isMobile) trying = grown(key, before, { ...sizesNow(), [key]: size })
      })
    }
    if (!isMobile) {
      const to: Spot = [Math.round((at.x - drag.x) / ((width + GAP) / columns)), Math.round((at.y - drag.y) / (ROW + GAP))]
      const next = (packed ? settleNear : moveTo)(drag.key, to, before, sizesNow(), columns)
      const [now, then] = [spots[drag.key]!, next[drag.key]!]
      if (now[0] !== then[0] || now[1] !== then[1]) await rearrange(() => (trying = next))
      return carry(at)
    }
    // Their places in the page, not where they are on their way there.
    const to = slots().findIndex((s) => at.x >= s.offsetLeft && at.x < s.offsetLeft + s.offsetWidth)
    const under = keys[to] ?? ''
    if (under && under !== drag.key && under !== over) {
      const next = moved(drag.key, to)
      await rearrange(() => (order = next))
    }
    over = under
    carry(at)
  }
  /** Keep the card under the pointer, wherever its place is now. */
  function carry(at: { x: number; y: number }) {
    const slot = drag && slotOf(drag.key)
    // Along the row, on a phone: above and below it there is nothing to see it in.
    if (drag && slot) drag.by = { x: at.x - drag.x - slot.offsetLeft, y: isMobile ? 0 : at.y - drag.y - slot.offsetTop }
  }
  /** Past the least and the most it gives way a little, as a spring would. */
  const stretch = (n: number, least: number, most: number) => (n < least ? least - (least - n) ** 0.7 : n > most ? most + (n - most) ** 0.7 : n)
  function letGo(keep: boolean) {
    if (!drag) return
    bookDrag.held = false
    const { key, on, size, by } = drag
    if (on) {
      dropped = true
      setTimeout(() => (dropped = false))
    }
    const finish = () => {
      if (keep && order) orderWidgets(order)
      const sizes = sizesNow()
      if (keep && size) resizeWidget(key, size)
      if (keep && trying) keepPlaces(tidy(trying, sizes))
      drag = null
      order = null
      trying = null
    }
    void rearrange(finish).then(() => {
      const card = on && !size && slotOf(key)?.querySelector('.card')
      const duration = animDuration(320)
      if (card && duration) card.animate([{ translate: `${by.x}px ${by.y}px` }, { translate: '0 0' }], { duration, easing: BOUNCE })
    })
  }
  function onclickcapture(e: MouseEvent) {
    if (!dropped) return
    e.preventDefault()
    e.stopPropagation()
  }
  /** Its size as there is room for it now. */
  function shownSize(key: string): Size {
    const [w, h] = drag?.key === key && drag.size ? drag.size : sizeOf(key)
    return [Math.min(w, columns), h]
  }
  /** Give one another size, where it is: what it then covers moves aside. */
  const resize = (key: string, size: Size) =>
    rearrange(() => {
      const sizes = { ...sizesNow(), [key]: size }
      if (!isMobile) keepPlaces(tidy(grown(key, spots, sizes), sizes))
      resizeWidget(key, size)
    })
  const held = (key: string) => !!drag?.on && !drag.size && drag.key === key
  async function onkey(e: KeyboardEvent, key: string) {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
    if (!by) return
    e.preventDefault()
    const to = keys.indexOf(key) + by
    const handle = e.currentTarget as HTMLElement
    if (!isMobile) {
      const [column, row] = spots[key]!
      const across = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
      const next = packed
        ? settleBeside(key, across ? [by, 0] : [0, by], spots, sizesNow(), columns)
        : moveTo(key, across ? [column + by * 2, row] : [column, row + by], spots, sizesNow(), columns)
      if (!next) return
      await rearrange(() => keepPlaces(tidy(next, sizesNow())))
    } else if (to < 0 || to >= keys.length) return
    else await rearrange(() => orderWidgets(moved(key, to)))
    handle.focus() // its card has moved in the page, which takes the keyboard from it
  }
  function onEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || bookMenu.id) return
    if (drag) letGo(false)
    else arranging = false
  }

  /** Until its plugin runs, only the book on a widget can be opened. */
  const ready = (plugin: string) => plugins.status[plugin] === 'on' || plugins.status[plugin] === 'resting'
</script>

{#snippet closing()}
  {#if !isMobile}
    <button role="menuitemcheckbox" aria-checked={packed} onclick={menuAction(() => setPacked(!packed))}><Icon name="flatten" /> <span>{t('arrange.pack')}</span>{#if packed}<Icon name="check" />{/if}</button>
  {/if}
{/snippet}

<svelte:window onpointermove={follow} onpointerup={() => letGo(true)} onpointercancel={() => letGo(false)} onkeydown={onEscape} />

<!-- svelte-ignore a11y_no_static_element_interactions (a widget's own menu, and the library's buttons, can arrange them too) -->
<div class="holder" oncontextmenu={(e) => e.defaultPrevented || openMenuAtPointer(ROOM_MENU, e)}>
<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (it only stops the click at the end of a drag) -->
<div
  class="widgets"
  class:several={cards.length > 1}
  class:arranging
  class:turning
  style:--turn="{animDuration(TURN)}ms"
  class:dragging={drag?.on && !drag.size}
  class:sizing={drag?.size}
  style:--columns={columns}
  style:--wide="{WIDE * 100}%"
  style:--slim="{SLIM * 100}%"
  bind:this={grid}
  bind:clientWidth={width}
  {onclickcapture}
  onscroll={() => (at = Math.round((grid!.scrollLeft / Math.max(1, grid!.scrollWidth - grid!.clientWidth)) * (cards.length - 1)))}
>
  {#each cards as { key, name, icon, view, app, added } (key)}
    {@const [w, h] = shownSize(key)}
    {@const at = spots[key]}
    <div class="slot" class:slim={w <= LEAST_COLUMNS} style:--w={w} style:--h={h} style:--x={at && at[0] + 1} style:--y={at && at[1] + 1} class:stretched={drag?.size && drag.key === key} data-widget={key} oncontextmenu={(e) => openMenuAtPointer(`widget:${key}`, e)}>
      {#if drag?.on && drag.key === key}<span class="ghost"></span>{/if}
      <!-- svelte-ignore a11y_no_static_element_interactions (arranging has buttons for it) -->
      <div
        class="card"
        class:held={held(key)}
        style:width={drag?.size && drag.key === key ? `${drag.w}px` : undefined}
        style:height={drag?.size && drag.key === key ? `${drag.h}px` : undefined}
        style:translate={held(key) ? `${drag!.by.x}px ${drag!.by.y}px` : undefined}
        inert={arranging}
        onpointerdown={(e) => hold(e, key)}
        ondragstart={(e) => e.preventDefault()}
      >
        {#if view}
          <WidgetCard
            {name}
            {icon}
            {view}
            {books}
            hue={app?.hue}
            rows={h}
            ready={!added || ready(added.plugin)}
            onRun={(at) => (app ? app.run(at, books, go) : runWidget(added!, at))}
            onOpen={go.open}
          />
        {:else}
          <div class="none"><Icon name={icon} size={20} /><span>{name}<small>{t('arrange.nothing')}</small></span></div>
        {/if}
      </div>
      {#if arranging}
        <button class="handle" transition:fade={{ duration: animDuration(200) }} aria-label="{t('arrange.move')}: {name}" title={t('arrange.move')} onpointerdown={(e) => hold(e, key)} onkeydown={(e) => onkey(e, key)}><Icon name="grip" size={18} /></button>
        <button class="remove" transition:fade={{ duration: animDuration(200) }} aria-label="{t('lib.hide')}: {name}" title={t('lib.hide')} onclick={() => hide(key)}><Icon name="minus" size={16} /></button>
      {/if}
      <!-- For the pointer; the sizes are in the menu too. -->
      <span class="corner" title={t('arrange.resize')} aria-hidden="true" onpointerdown={(e) => hold(e, key, true)}></span>
      {#if bookMenu.id === `widget:${key}`}
        <Menu>
          {#each SIZES.filter((s) => s.size[0] <= columns) as { name, size } (name)}
            {@const on = size[0] === w && size[1] === h}
            <button role="menuitemradio" aria-checked={on} onclick={menuAction(() => resize(key, [...size]))}><i class="shape" style:--w={size[0]} style:--h={size[1]}></i> <span>{t(name)}</span>{#if on}<Icon name="check" />{/if}</button>
          {/each}
          <hr />
          <button role="menuitem" onclick={menuAction(() => (arranging = true))}><Icon name="widgets" /> <span>{t('arrange.title')}</span></button>
          {@render closing()}
          <button role="menuitem" onclick={menuAction(() => rearrange(() => onHide(key, name)))}><Icon name="eyeOff" /> <span>{t('lib.hide')}</span></button>
        </Menu>
      {/if}
    </div>
  {/each}
</div>

<!-- Below the cards, whose grips and corners take the finger, there is room to swipe the row along: the row's own, under this. -->
{#if isMobile && arranging && cards.length > 1}
  <div class="rail" aria-hidden="true" transition:fold>{#each cards as { key }, i (key)}<i class:on={i === at}></i>{/each}</div>
{/if}
{#if bookMenu.id === ROOM_MENU}
  <Menu>
    {#each others as w (w.key)}
      <button role="menuitem" title={w.note} aria-label="{t('arrange.add')}: {w.name}" onclick={menuAction(() => addFromMenu(w.key))}><Icon name={w.icon} /> <span>{w.name}</span><Icon name="plus" /></button>
    {/each}
    {#if others.length}<hr />{/if}
    <button role="menuitem" onclick={menuAction(() => (arranging = !arranging))}><Icon name="widgets" /> <span>{t(arranging ? 'arrange.stop' : 'arrange.title')}</span></button>
    {@render closing()}
  </Menu>
{/if}
</div>

{#if arranging}
  <div class="tray" transition:fold>
    {#if others.length}<span class="hint">{t('arrange.add')}</span>{/if}
    {#each others as w (w.key)}
      <button class="add" title={w.note} aria-label="{t('arrange.add')}: {w.name}" onclick={() => add(w.key)}><Icon name={w.icon} size={16} /> {w.name} <Icon name="plus" size={14} /></button>
    {/each}
    <span class="end">
      <button class="cancel" aria-label={t('ui.cancel')} title={t('ui.cancel')} onclick={cancel}><Icon name="close" size={18} /></button>
      <button class="done" onclick={() => (arranging = false)}>{t('edit.done')}</button>
    </span>
  </div>
{/if}

<style>
  .holder { position: relative; display: flow-root; }
  .widgets {
    position: relative; display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); grid-auto-rows: 80px;
    gap: 13px; margin-bottom: 1.1rem;
  }
  .slot { position: relative; display: grid; min-width: 0; grid-column: var(--x, auto) / span var(--w); grid-row: var(--y, auto) / span var(--h); }
  .card { display: grid; min-width: 0; min-height: 0; border-radius: 14px; }
  .held { z-index: 2; background: color-mix(in srgb, var(--fg) 6%, var(--bg)); box-shadow: 0 8px 24px rgb(0 0 0 / 0.35); }
  .slot:has(.held) { z-index: 2; }
  .dragging, .dragging :global(button) { cursor: grabbing; }
  .sizing, .sizing :global(button) { cursor: nwse-resize; }

  /* Being resized: it is as large as the pointer has it. The outline, also of one that is moved, is the place it will take. */
  .stretched { z-index: 3; }
  .stretched .card { background: color-mix(in srgb, var(--fg) 7%, var(--bg)); box-shadow: 0 10px 30px rgb(0 0 0 / 0.35); }
  .stretched .corner { display: none; }
  .ghost { position: absolute; z-index: 1; inset: 0; border: 2px dashed color-mix(in srgb, var(--accent) 65%, transparent); border-radius: 14px; pointer-events: none; }
  .card { transition: box-shadow 200ms ease; }

  /* The corner to resize it by. */
  .corner { position: absolute; z-index: 1; right: 0; bottom: 0; width: 22px; height: 22px; cursor: nwse-resize; touch-action: none; }
  .corner::after {
    content: ''; position: absolute; right: 5px; bottom: 5px; width: 8px; height: 8px; border: solid var(--fg); border-width: 0 2px 2px 0; border-radius: 0 0 5px;
    opacity: 0; transition: opacity 120ms ease;
  }
  .slot:hover .corner::after, .sizing .corner::after, .arranging .corner::after { opacity: 0.7; }
  .shape { box-sizing: border-box; flex-shrink: 0; margin-right: calc(16px - var(--w) * 2px); width: calc(var(--w) * 2px + 1px); height: calc(var(--h) * 5px + 1px); border: 1.5px solid var(--muted); border-radius: 2px; }
  [role^='menuitem'] > span { flex: 1; }

  /* On a phone they share one row, the next one showing at the edge: below each other they would push the books away. */
  :global(html.mobile) .widgets { display: flex; align-items: flex-start; margin-inline: -2rem; padding-inline: 2rem; }
  :global(html.mobile) .slot { flex: 1 1 100%; height: calc(var(--h) * 105px - 13px); }
  :global(html.mobile) .several { overflow-x: auto; scrollbar-width: none; scroll-snap-type: x mandatory; scroll-padding-inline: 2rem; }
  :global(html.mobile) .several > .slot { flex: 0 0 88%; scroll-snap-align: start; }
  :global(html.mobile) .several > .slim { flex-basis: 60%; }
  :global(html.mobile) .widgets:not(.arranging) .corner { display: none; }

  /* As arranging begins and ends. Not at other times: moving and growing measure where things are (see `rearrange`). */
  .turning, .turning > .slot { transition: padding var(--turn) ease, margin var(--turn) ease, flex-basis var(--turn) ease; }
  .turning .card { transition: padding var(--turn) ease, background-color var(--turn) ease, outline-color var(--turn) ease; }

  /* Arranging: the whole card is held, on a phone just its left end, so that the page can still be scrolled. */
  .arranging { min-height: 80px; }
  .arranging .card { padding: 0 26px; background: color-mix(in srgb, var(--fg) 6%, transparent); outline: 1.5px dashed color-mix(in srgb, var(--fg) 18%, transparent); outline-offset: -1px; }
  .arranging .card :global(.chip) { background: none; }
  .arranging .held { background: color-mix(in srgb, var(--fg) 10%, var(--bg)); }
  .handle, .remove { position: absolute; display: grid; place-items: center; min-height: 0; padding: 0; border: none; background: none; color: var(--muted); }
  .handle { inset: 0; justify-items: start; padding-left: 6px; border-radius: 14px; cursor: grab; touch-action: none; }
  .handle:hover { color: var(--fg); }
  .remove { top: 50%; right: 6px; width: 26px; height: 26px; border-radius: 50%; translate: 0 -50%; color: var(--fg); background: color-mix(in srgb, var(--fg) 14%, var(--bg)); }
  .remove:hover { background: color-mix(in srgb, var(--fg) 24%, var(--bg)); }
  :is(.dragging, .sizing) .remove { visibility: hidden; }
  :global(html.mobile) .arranging { overflow-x: auto; scrollbar-width: none; scroll-snap-type: none; }
  :global(html.mobile) .arranging > .slot { flex: 0 0 var(--wide); }
  :global(html.mobile) .arranging > .slim { flex-basis: var(--slim); }
  :global(html.mobile) .arranging { padding-bottom: 48px; margin-bottom: 0.7rem; }
  /* Room below the row for a card that is being made higher, and for the shadow. */
  :global(html.mobile) :is(.sizing, .dragging) { padding-bottom: 108px; margin-bottom: calc(0.7rem - 60px); }
  .rail {
    position: absolute; inset: auto 0 0.7rem; display: flex; align-items: center; justify-content: center; gap: 7px; height: 38px; border-radius: 12px;
    background: color-mix(in srgb, var(--fg) 5%, transparent); pointer-events: none;
  }
  .rail i { width: 6px; height: 6px; border-radius: 50%; background: color-mix(in srgb, var(--fg) 28%, transparent); transition: background 140ms ease; }
  .rail .on { background: var(--fg); }
  :global(html.mobile) .corner { width: 34px; height: 34px; }
  :global(html.mobile) .handle { right: auto; width: 44px; }
  /* In the corner, off the words. */
  :global(html.mobile) .remove { width: 30px; height: 30px; top: 5px; right: 5px; translate: none; }
  :global(html.mobile) .arranging .card { padding-right: 6px; }
  :global(html.mobile) .none { gap: 0.6rem; padding: 0 1.6rem 0 0.7rem; }
  .none { display: flex; align-items: center; gap: 0.85rem; min-width: 0; padding: 0 2.6rem 0 1.2rem; color: var(--muted); font-size: 0.95rem; }
  .none span, .none small { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .none small { display: block; margin-top: 0.15rem; font-size: 0.8rem; }

  .tray { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-bottom: 1.3rem; }
  .hint { margin-right: 0.2rem; color: var(--muted); font-size: 0.85rem; }
  .add { display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.35rem 0.8rem; border: none; border-radius: 999px; color: var(--fg); font-size: 0.85rem; background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .add:hover { background: color-mix(in srgb, var(--fg) 13%, transparent); }
  .add > :global(svg) { color: var(--muted); }
  .end { display: flex; align-items: center; gap: 0.5rem; margin-left: auto; }
  .cancel { display: grid; place-items: center; width: 34px; height: 34px; min-height: 0; padding: 0; border: none; border-radius: 50%; color: var(--muted); background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .cancel:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 13%, transparent); }
  :global(html.mobile) .cancel { width: 40px; height: 40px; }
  .done { padding: 0.35rem 1.1rem; border: none; border-radius: 999px; font-size: 0.85rem; font-weight: 600; color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
</style>
