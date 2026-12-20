<script lang="ts">
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { fade } from 'svelte/transition'
  import { animDuration } from './motion'

  // A panel that comes up from the bottom of the screen, as Android's own do, with a grab bar on top. A tap outside
  // it, a swipe down (or a quick flick) or Escape puts it away. The swipe works anywhere on it, except where something
  // inside scrolls and is not at its top, in a text field, or sideways (a row that scrolls across).
  let {
    label,
    onClose,
    escape = true,
    layer = 100,
    width = 560,
    children,
  }: {
    /** What it is, for screen readers. */
    label: string
    onClose: () => void
    /** Close on Escape. Off where the page decides what Escape closes first (the reader). */
    escape?: boolean
    /** Its z-index (the scrim is one below): over the reader's own bars, or over the whole app. */
    layer?: number
    /** Its widest, in pixels: on a wide screen it stands in the middle of the bottom edge. */
    width?: number
    children: Snippet
  } = $props()

  const time = animDuration

  // Pulled down by this many pixels. `from` is where the finger went down; null when it is not pulling the sheet.
  let pulled = $state(0)
  let from: { x: number; y: number; t: number } | null = null
  let decided = false
  let last = { y: 0, t: 0, speed: 0 }

  /** Whether a touch at `target` may pull the sheet: not in a field, nor in something scrolled down. */
  function canPull(target: EventTarget | null, sheet: HTMLElement) {
    for (let el = target as HTMLElement | null; el && el !== sheet; el = el.parentElement) {
      if (el.matches('input, textarea, select, [contenteditable="true"]')) return false
      if (el.scrollTop > 0 && el.scrollHeight > el.clientHeight) return false
    }
    return true
  }

  // A drag, by finger anywhere on the sheet or by mouse on its grab bar: `begin`, `drag` (true while it pulls the
  // sheet), `end`.
  function begin(x: number, y: number, t: number) {
    from = { x, y, t }
    last = { y, t, speed: 0 }
    decided = false
  }

  function drag(x: number, y: number, t: number) {
    if (!from) return false
    const dx = x - from.x
    const dy = y - from.y
    // The first few pixels decide: down pulls the sheet; up or across is the page's own (scrolling, a row of chips).
    if (!decided) {
      if (Math.hypot(dx, dy) < 8) return false
      if (dy <= 0 || Math.abs(dx) > dy) {
        from = null
        return false
      }
      decided = true
    }
    const dt = t - last.t
    if (dt > 0) last = { y, t, speed: (y - last.y) / dt }
    pulled = Math.max(0, dy)
    return true
  }

  function end() {
    if (from && decided && (pulled > 90 || (pulled > 24 && last.speed > 0.5))) onClose()
    else pulled = 0
    from = null
    decided = false
  }

  function down(e: TouchEvent) {
    if (e.touches.length !== 1 || !canPull(e.target, e.currentTarget as HTMLElement)) return
    begin(e.touches[0]!.clientX, e.touches[0]!.clientY, e.timeStamp)
  }

  function move(e: TouchEvent) {
    // While it pulls the sheet, nothing under the finger scrolls along.
    if (drag(e.touches[0]!.clientX, e.touches[0]!.clientY, e.timeStamp)) e.preventDefault()
  }

  const up = end

  // The mouse: the grab bar can be dragged down too (a touch goes through the sheet's own handlers above).
  function grab(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    begin(e.clientX, e.clientY, e.timeStamp)
  }
  const pull = (e: PointerEvent) => e.pointerType === 'mouse' && drag(e.clientX, e.clientY, e.timeStamp)
  const letGo = (e: PointerEvent) => e.pointerType === 'mouse' && end()

  function keydown(e: KeyboardEvent) {
    if (!escape || e.key !== 'Escape') return
    e.stopPropagation()
    onClose()
  }

  // Svelte's touch handlers are passive, and one that is cannot keep the gesture from scrolling what is under it.
  function swipe(node: HTMLElement) {
    const opts = { passive: false }
    node.addEventListener('touchstart', down, opts)
    node.addEventListener('touchmove', move, opts)
    node.addEventListener('touchend', up)
    node.addEventListener('touchcancel', up)
    return () => {
      node.removeEventListener('touchstart', down)
      node.removeEventListener('touchmove', move)
      node.removeEventListener('touchend', up)
      node.removeEventListener('touchcancel', up)
    }
  }

  // In from below; out downwards from wherever a swipe has left it.
  const rise = (_node: Element) => {
    const start = pulled
    return {
      duration: time(260),
      easing: cubicOut,
      css: (_t: number, u: number) => `translate: 0 calc(${start}px + ${u * 100}%)`,
    }
  }
</script>

<svelte:window onkeydown={keydown} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" style="z-index: {layer - 1}" onclick={onClose} transition:fade={{ duration: time(200) }}></div>
<div
  class="sheet"
  class:held={pulled > 0}
  role="dialog"
  tabindex="-1"
  aria-modal="true"
  aria-label={label}
  style="z-index: {layer}; max-width: {width}px; translate: 0 {pulled}px"
  transition:rise
  {@attach swipe}
>
  <!-- svelte-ignore a11y_no_static_element_interactions (a mouse's way to do what Escape and the scrim do) -->
  <div class="grip" onpointerdown={grab} onpointermove={pull} onpointerup={letGo} onpointercancel={letGo}><div class="handle"></div></div>
  {@render children()}
</div>

<style>
  .scrim { position: fixed; inset: 0; background: rgb(0 0 0 / 0.4); }
  .sheet {
    position: fixed; left: 0; right: 0; bottom: 0; margin: 0 auto; max-height: 80vh; box-sizing: border-box;
    display: flex; flex-direction: column; outline: none;
    padding-bottom: env(safe-area-inset-bottom); border-radius: 28px 28px 0 0; color: var(--fg);
    background: color-mix(in srgb, var(--fg) 7%, var(--bg)); box-shadow: 0 -8px 30px rgb(0 0 0 / 0.22);
    transition: translate 180ms ease-out;
  }
  .sheet.held { transition: none; }
  /* The grab bar, in a strip tall enough to catch with a mouse. */
  .grip { flex-shrink: 0; padding: 0.8rem 0 0.6rem; touch-action: none; }
  @media (hover: hover) { .grip { cursor: grab; } .held .grip { cursor: grabbing; } }
  .handle {
    width: 32px; height: 4px; margin: 0 auto; border-radius: 2px;
    background: color-mix(in srgb, var(--fg) 30%, transparent);
  }
</style>
