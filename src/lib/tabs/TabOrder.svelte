<script lang="ts">
  import type { Snippet } from 'svelte'
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import { moveTab } from './tabs.svelte'

  // Every tab of a pane, one to a line, to be dragged into another order by the handle at its start (or moved with the arrow
  // keys there). The first ones are those with room in the bar.
  let { ids, pane, nameOf, line }: { ids: string[]; pane: number; nameOf: (id: string) => string; line: Snippet<[id: string]> } = $props()

  let list: HTMLElement
  /** The line being dragged: where it was, how far it has come, and the place it would take. */
  let drag = $state<{ id: string; from: number; to: number; by: number; height: number } | null>(null)
  let pointerY = 0
  let startY = 0
  let frame = 0

  const scroller = () => list.closest<HTMLElement>('.popover')!

  function place() {
    if (!drag) return
    const most = (ids.length - 1 - drag.from) * drag.height
    drag.by = Math.max(-drag.from * drag.height, Math.min(most, pointerY + scroller().scrollTop - startY))
    drag.to = drag.from + Math.round(drag.by / drag.height)
  }
  /** Held at the top or bottom of a list longer than the screen, it goes on. */
  function follow() {
    if (!drag) return
    const box = scroller()
    const { top, bottom } = box.getBoundingClientRect()
    const past = pointerY < top + 36 ? pointerY - top - 36 : pointerY > bottom - 36 ? pointerY - bottom + 36 : 0
    if (past) {
      box.scrollTop += Math.max(-9, Math.min(9, past / 4))
      place()
    }
    frame = requestAnimationFrame(follow)
  }

  function onpointerdown(e: PointerEvent, id: string) {
    if (e.button || drag || ids.length < 2) return
    const handle = e.currentTarget as HTMLElement
    handle.setPointerCapture(e.pointerId)
    pointerY = e.clientY
    startY = e.clientY + scroller().scrollTop
    const from = ids.indexOf(id)
    drag = { id, from, to: from, by: 0, height: handle.closest<HTMLElement>('.move')!.offsetHeight }
    frame = requestAnimationFrame(follow)
  }
  function onpointermove(e: PointerEvent) {
    if (!drag) return
    pointerY = e.clientY
    place()
  }
  function end(keep: boolean) {
    cancelAnimationFrame(frame)
    const d = drag
    drag = null
    if (keep && d && d.to !== d.from) moveTab(d.id, pane, d.to)
  }
  $effect(() => () => cancelAnimationFrame(frame))

  function onkeydown(e: KeyboardEvent, id: string) {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const handle = e.currentTarget as HTMLElement
    moveTab(id, pane, ids.indexOf(id) + by)
    // Its line has moved in the page, which can take the keyboard from it.
    requestAnimationFrame(() => handle.focus())
  }

  /** How far a line is from its own place while one is dragged past it. */
  function shift(i: number) {
    if (!drag) return 0
    if (i === drag.from) return drag.by
    if (i > drag.from && i <= drag.to) return -drag.height
    if (i < drag.from && i >= drag.to) return drag.height
    return 0
  }
</script>

<div class="order" class:dragging={drag} bind:this={list}>
  {#each ids as id, i (id)}
    <div class="move" class:held={drag?.id === id} style:transform={shift(i) ? `translateY(${shift(i)}px)` : undefined}>
      {#if ids.length > 1}
        <button
          class="grip"
          aria-label="{t('tab.move')}: {nameOf(id)}"
          title={t('tab.move')}
          onpointerdown={(e) => onpointerdown(e, id)}
          {onpointermove}
          onpointerup={() => end(true)}
          onpointercancel={() => end(false)}
          onkeydown={(e) => onkeydown(e, id)}
        ><Icon name="grip" size={16} /></button>
      {/if}
      <div class="what">{@render line(id)}</div>
    </div>
  {/each}
</div>

<style>
  .move { position: relative; display: flex; align-items: center; border-radius: 7px; }
  .what { flex: 1; min-width: 0; }
  .order .grip { justify-content: center; width: 26px; height: 34px; padding: 0; cursor: grab; touch-action: none; }
  /* Only while one is dragged: once it is let go, all are in their places already. */
  .dragging .move { transition: transform 140ms ease; }
  .dragging .held { z-index: 1; background: color-mix(in srgb, var(--fg) 10%, var(--bg)); box-shadow: 0 4px 14px rgb(0 0 0 / 0.28); transition: none; }
  .dragging .grip { cursor: grabbing; }
  :global(html.mobile) .order .grip { width: 36px; height: 44px; }
</style>
