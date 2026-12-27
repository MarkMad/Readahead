<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { flip } from 'svelte/animate'
  import { t } from '../i18n'
  import { plugins, redrawWidgets, runWidget } from '../plugins/plugins.svelte'
  import WidgetCard from '../plugins/WidgetCard.svelte'
  import { isShown, orderWidgets, showWidget } from '../plugins/widgets'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import { bookMenu, menuAction, openMenuAtPointer } from '../ui/menuState.svelte'
  import { animDuration } from '../ui/motion'
  import { allWidgets, homeWidgets, viewOf, type Ways } from './appWidgets.svelte'
  import ContinueChip from './ContinueChip.svelte'
  import type { Book } from './library'
  import { currentBook } from './libraryView'

  // The top of the library: the book that was last open, the app's other widgets, and what plugins put beside them.
  // `arranging`: they are dragged into another order, taken away, and picked from the ones that are not here.
  let { books, go, onHide, arranging = $bindable() }: { books: Book[]; go: Ways; onHide: (key: string, name: string) => void; arranging: boolean } = $props()
  /** The order while one is dragged; it is saved when it is let go. */
  let order = $state<string[] | null>(null)
  const every = $derived(allWidgets())
  /** While arranging, also the ones with nothing to show. */
  const cards = $derived.by(() => {
    if (!arranging) return homeWidgets(books)
    const here = every.filter((w) => isShown(w.key)).map((w) => ({ ...w, view: viewOf(w, books) }))
    return order ? here.sort((a, b) => order!.indexOf(a.key) - order!.indexOf(b.key)) : here
  })
  const others = $derived(arranging ? every.filter((w) => !isShown(w.key)) : [])
  const keys = $derived(cards.map((c) => c.key))
  const current = $derived(currentBook(books))
  onMount(redrawWidgets)

  function add(key: string) {
    const last = [...keys, key]
    showWidget(key, true)
    orderWidgets(last)
  }

  let grid = $state<HTMLElement>()
  /** The one being dragged: where in it it is held, and how far it is from its place. */
  let drag = $state<{ key: string; x: number; y: number; by: { x: number; y: number } } | null>(null)
  const slots = () => [...grid!.querySelectorAll<HTMLElement>('.slot')]
  const inGrid = (e: PointerEvent) => {
    const { left, top } = grid!.getBoundingClientRect()
    return { x: e.clientX - left, y: e.clientY - top }
  }
  /** `key` in place of the one at `to`. */
  function moved(key: string, to: number) {
    const next = keys.filter((k) => k !== key)
    next.splice(to, 0, key)
    return next
  }
  function hold(e: PointerEvent, key: string) {
    if (e.button || drag) return
    const slot = (e.currentTarget as HTMLElement).closest<HTMLElement>('.slot')!
    const at = inGrid(e)
    drag = { key, x: at.x - slot.offsetLeft, y: at.y - slot.offsetTop, by: { x: 0, y: 0 } }
  }
  // Followed by the window: a card that takes another place in the page would lose hold of the pointer.
  async function follow(e: PointerEvent) {
    if (!drag) return
    const at = inGrid(e)
    // Their places in the page, not where they are on their way there.
    const to = slots().findIndex((s) => at.x >= s.offsetLeft && at.x < s.offsetLeft + s.offsetWidth && at.y >= s.offsetTop && at.y < s.offsetTop + s.offsetHeight)
    if (to >= 0 && keys[to] !== drag.key) {
      order = moved(drag.key, to)
      await tick()
    }
    const slot = drag && slots()[keys.indexOf(drag.key)]
    if (drag && slot) drag.by = { x: at.x - drag.x - slot.offsetLeft, y: at.y - drag.y - slot.offsetTop }
  }
  function letGo(keep: boolean) {
    if (!drag) return
    if (keep && order) orderWidgets(order)
    drag = null
    order = null
  }
  async function onkey(e: KeyboardEvent, key: string) {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
    if (!by) return
    e.preventDefault()
    const to = keys.indexOf(key) + by
    if (to < 0 || to >= keys.length) return
    const handle = e.currentTarget as HTMLElement
    orderWidgets(moved(key, to))
    await tick()
    handle.focus() // its card has moved in the page, which takes the keyboard from it
  }
  function onEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !arranging || bookMenu.id) return
    if (drag) letGo(false)
    else arranging = false
  }

  /** Until its plugin runs, only the book on a widget can be opened. */
  const ready = (plugin: string) => plugins.status[plugin] === 'on' || plugins.status[plugin] === 'resting'
</script>

<svelte:window onpointermove={follow} onpointerup={() => letGo(true)} onpointercancel={() => letGo(false)} onkeydown={onEscape} />

<div class="widgets" class:several={cards.length > 1} class:arranging class:dragging={drag} bind:this={grid}>
  {#each cards as { key, name, icon, view, app, added } (key)}
    <div class="slot" animate:flip={{ duration: drag?.key === key ? 0 : animDuration(180) }}>
      <!-- svelte-ignore a11y_no_static_element_interactions (the same is behind the button beside the search) -->
      <div
        class="card"
        class:held={drag?.key === key}
        style:translate={drag?.key === key ? `${drag.by.x}px ${drag.by.y}px` : undefined}
        inert={arranging}
        oncontextmenu={(e) => openMenuAtPointer(`widget:${key}`, e)}
      >
        {#if !view}
          <div class="none"><Icon name={icon} size={20} /><span>{name}<small>{t('arrange.nothing')}</small></span></div>
        {:else if app || added}
          <WidgetCard
            {name}
            {icon}
            {view}
            {books}
            hue={app?.hue}
            ready={!added || ready(added.plugin)}
            onRun={(at) => (app ? app.run(at, books, go) : runWidget(added!, at))}
            onOpen={go.open}
            onHide={() => onHide(key, name)}
          />
        {:else if current}
          <ContinueChip book={current} onOpen={go.open} onHide={() => onHide(key, name)} />
        {/if}
      </div>
      {#if arranging}
        <button class="handle" aria-label="{t('arrange.move')}: {name}" title={t('arrange.move')} onpointerdown={(e) => hold(e, key)} onkeydown={(e) => onkey(e, key)}><Icon name="grip" size={18} /></button>
        <button class="remove" aria-label="{t('lib.hide')}: {name}" title={t('lib.hide')} onclick={() => showWidget(key, false)}><Icon name="minus" size={16} /></button>
      {/if}
      {#if bookMenu.id === `widget:${key}`}
        <Menu>
          <button role="menuitem" onclick={menuAction(() => (arranging = true))}><Icon name="widgets" /> <span>{t('arrange.title')}</span></button>
          <button role="menuitem" onclick={menuAction(() => onHide(key, name))}><Icon name="eyeOff" /> <span>{t('lib.hide')}</span></button>
        </Menu>
      {/if}
    </div>
  {/each}
</div>

{#if arranging}
  <div class="tray">
    {#if others.length}<span class="hint">{t('arrange.add')}</span>{/if}
    {#each others as w (w.key)}
      <button class="add" title={w.note} aria-label="{t('arrange.add')}: {w.name}" onclick={() => add(w.key)}><Icon name={w.icon} size={16} /> {w.name} <Icon name="plus" size={14} /></button>
    {/each}
    <button class="done" onclick={() => (arranging = false)}>{t('edit.done')}</button>
  </div>
{/if}

<style>
  .widgets { position: relative; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 460px)); gap: 0.8rem; margin-bottom: 1.1rem; }
  .slot { position: relative; display: grid; min-width: 0; }
  .card { display: grid; min-width: 0; border-radius: 14px; }

  /* On a phone they share one row, the next one showing at the edge: below each other they would push the books away. */
  :global(html.mobile) .widgets { display: flex; margin-inline: -2rem; padding-inline: 2rem; }
  :global(html.mobile) .slot { flex: 1 1 100%; }
  :global(html.mobile) .several { overflow-x: auto; scrollbar-width: none; scroll-snap-type: x mandatory; scroll-padding-inline: 2rem; }
  :global(html.mobile) .several > .slot { flex: 0 0 88%; scroll-snap-align: start; }

  /* Arranging: the whole card is held, on a phone just its left end, so that the page can still be scrolled. */
  .arranging { min-height: 80px; }
  .arranging .card { padding-left: 26px; background: color-mix(in srgb, var(--fg) 6%, transparent); outline: 1.5px dashed color-mix(in srgb, var(--fg) 18%, transparent); outline-offset: -1px; }
  .arranging .card :global(.chip) { background: none; }
  .arranging .card :global(.close) { visibility: hidden; }
  .arranging .held { z-index: 2; background: color-mix(in srgb, var(--fg) 10%, var(--bg)); box-shadow: 0 8px 24px rgb(0 0 0 / 0.35); }
  .arranging .slot:has(.held) { z-index: 2; }
  .handle, .remove { position: absolute; display: grid; place-items: center; min-height: 0; padding: 0; border: none; background: none; color: var(--muted); }
  .handle { inset: 0; justify-items: start; padding-left: 6px; border-radius: 14px; cursor: grab; touch-action: none; }
  .handle:hover { color: var(--fg); }
  .dragging .handle { cursor: grabbing; }
  .remove { top: 50%; right: 6px; width: 26px; height: 26px; border-radius: 50%; translate: 0 -50%; color: var(--fg); background: color-mix(in srgb, var(--fg) 14%, var(--bg)); }
  .remove:hover { background: color-mix(in srgb, var(--fg) 24%, var(--bg)); }
  .dragging .remove { visibility: hidden; }
  :global(html.mobile) .arranging { flex-direction: column; overflow: visible; }
  :global(html.mobile) .arranging > .slot { flex: none; }
  :global(html.mobile) .handle { right: auto; width: 44px; }
  :global(html.mobile) .remove { width: 34px; height: 34px; right: 4px; }
  .none { display: flex; align-items: center; gap: 0.85rem; min-height: 80px; padding: 0 2.6rem 0 1.2rem; color: var(--muted); font-size: 0.95rem; }
  .none small { display: block; margin-top: 0.15rem; font-size: 0.8rem; }

  .tray { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-bottom: 1.3rem; }
  .hint { margin-right: 0.2rem; color: var(--muted); font-size: 0.85rem; }
  .add { display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.35rem 0.8rem; border: none; border-radius: 999px; color: var(--fg); font-size: 0.85rem; background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .add:hover { background: color-mix(in srgb, var(--fg) 13%, transparent); }
  .add > :global(svg) { color: var(--muted); }
  .done { margin-left: auto; padding: 0.35rem 1.1rem; border: none; border-radius: 999px; font-size: 0.85rem; font-weight: 600; color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
</style>
