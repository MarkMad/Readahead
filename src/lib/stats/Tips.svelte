<script lang="ts">
  import './stats.css'
  import type { Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'

  // The box all statistics are in (`rh-stats`), and the numbers it shows under the pointer: of anything in it with `data-tip`.
  // A finger slides over a chart and the numbers follow it, as they do a mouse. Up and down still scrolls the page, and the
  // year scrolls sideways; a finger held still for a moment first is let go anywhere in the chart.
  let { children, ...rest }: { children: Snippet } & HTMLAttributes<HTMLDivElement> = $props()

  const CHARTS = '.rh-stats-squares, .rh-stats-clock, .rh-stats-plot-area, .rh-stats-strands, .rh-stats-bars'
  const HOLD = 280
  const STAY = 1200

  let tip = $state<{ text: string; x: number; y: number; under: boolean; finger: boolean } | null>(null)
  let width = $state(0)
  /** It stays on the screen, whole. */
  const left = $derived(tip && Math.max(8 + width / 2, Math.min(innerWidth - 8 - width / 2, tip.x)))
  let marked: HTMLElement | null = null
  let leaving: ReturnType<typeof setTimeout> | undefined

  function show(at: HTMLElement, x: number | null, finger = false) {
    clearTimeout(leaving)
    if (marked !== at) {
      marked?.removeAttribute('data-at')
      at.setAttribute('data-at', '')
      marked = at
    }
    const r = at.getBoundingClientRect()
    const across = x !== null && r.width > 60 ? x : r.left + r.width / 2
    const under = r.top < 90
    tip = { text: at.dataset.tip!, x: across, y: under ? r.bottom : r.top, under, finger: finger && r.height < 60 }
  }
  function hide() {
    clearTimeout(leaving)
    marked?.removeAttribute('data-at')
    marked = tip = null
  }
  const tipped = (target: EventTarget | null) => (target as Element | null)?.closest?.<HTMLElement>('[data-tip]') ?? null

  /** The finger on a chart. Its events all go to what it touched first, so what is under it now has to be looked up. */
  let finger: { id: number; chart: Element; x: number; y: number; held: boolean; slid: boolean; timer: ReturnType<typeof setTimeout> } | null = null
  /** The finger went over a chart, so lifting it picks nothing. */
  let slid = false

  function drop() {
    if (finger) clearTimeout(finger.timer)
    finger = null
  }

  function follow(x: number, y: number) {
    const chart = finger!.chart
    // Past the edge of the chart, or of the part of the year that is in view, it is the nearest one.
    const [r, seen] = [chart.getBoundingClientRect(), (chart.closest('.rh-stats-scroll') ?? chart).getBoundingClientRect()]
    const [left, right] = [Math.max(r.left, seen.left), Math.min(r.right, seen.right)]
    const at = tipped(document.elementFromPoint(Math.min(right - 2, Math.max(left + 2, x)), Math.min(r.bottom - 2, Math.max(r.top + 2, y))))
    // Between two squares the last one stays.
    if (at && chart.contains(at)) show(at, x, true)
  }

  function down(e: PointerEvent) {
    slid = false
    if (e.pointerType !== 'touch') return
    drop()
    if (!e.isPrimary) return hide()
    const chart = (e.target as Element).closest(CHARTS)
    if (!chart) return hide()
    const timer = setTimeout(() => finger && (finger.held = slid = true), HOLD)
    finger = { id: e.pointerId, chart, x: e.clientX, y: e.clientY, held: false, slid: false, timer }
    follow(e.clientX, e.clientY)
  }

  function move(e: PointerEvent) {
    if (e.pointerType !== 'touch') {
      const at = tipped(e.target)
      return at ? show(at, e.clientX) : hide()
    }
    if (finger?.id !== e.pointerId) return
    if (!finger.slid && Math.hypot(e.clientX - finger.x, e.clientY - finger.y) > 8) {
      finger.slid = slid = true
      clearTimeout(finger.timer)
    }
    follow(e.clientX, e.clientY)
  }

  function leave(e: PointerEvent) {
    if (e.pointerType !== 'touch') return hide()
    if (finger?.id !== e.pointerId) return
    drop()
    // The finger covered them: they stay for a moment.
    leaving = setTimeout(hide, STAY)
  }

  /** The browser scrolls instead. */
  function cancel() {
    drop()
    hide()
  }

  function touches(node: HTMLElement) {
    const still = (e: TouchEvent) => finger?.held && e.cancelable && e.preventDefault()
    const click = (e: MouseEvent) => {
      if (slid && (e.target as Element).closest(CHARTS)) e.stopPropagation()
      slid = false
    }
    node.addEventListener('touchmove', still, { passive: false })
    node.addEventListener('click', click, true)
    return () => {
      node.removeEventListener('touchmove', still)
      node.removeEventListener('click', click, true)
      drop()
      clearTimeout(leaving)
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions (only the numbers under the pointer; they are in the labels too) -->
<div
  class="rh-stats"
  {...rest}
  {@attach touches}
  onpointerdown={down}
  onpointerover={(e) => e.pointerType !== 'touch' && move(e)}
  onpointermove={move}
  onpointerleave={leave}
  onpointercancel={cancel}
  oncontextmenu={(e) => finger && e.preventDefault()}
  onfocusin={(e) => {
    const at = tipped(e.target)
    if (at?.matches(':focus-visible')) show(at, null)
  }}
  onfocusout={(e) => marked === e.target && (e.target as Element).matches(':focus-visible') && hide()}
>
  {@render children()}
  {#if tip}<div class="rh-stats-tip" data-under={tip.under ? '' : undefined} data-finger={tip.finger ? '' : undefined} bind:offsetWidth={width} style:left="{left}px" style:top="{tip.y}px">{tip.text}</div>{/if}
</div>
