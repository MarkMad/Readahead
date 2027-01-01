<script lang="ts">
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { fade } from 'svelte/transition'
  import { animDuration } from './motion'

  // A panel that comes up from the bottom of the screen, as Android's own do, with a grab bar on top. A tap outside
  // it, a swipe down (or a quick flick) or Escape puts it away. The swipe works anywhere on it, except where something
  // inside scrolls and is not at its top, in a text field, or sideways (a row that scrolls across).
  // A `tall` one has two heights: it comes up half way, and its grab bar, or what is marked `data-grip` in it, pulls it up
  // to nearly the whole screen. What is behind it stays in sight and in reach.
  let {
    label,
    onClose,
    escape = true,
    layer = 100,
    width = 560,
    tall = false,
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
    /** Half the screen high at first, and nearly all of it when pulled up; without a scrim. */
    tall?: boolean
    children: Snippet
  } = $props()

  const time = animDuration

  // Pulled down by this many pixels (up, if less than 0). `from` is where the finger went down; null when it is not
  // pulling the sheet.
  let pulled = $state(0)
  let from: { x: number; y: number; t: number } | null = null
  let decided = false
  let last = { y: 0, t: 0, speed: 0 }

  let screen = $state(innerHeight)
  /** Pulled up to its greater height. */
  let up = $state(false)
  const half = $derived(Math.max(Math.min(screen * 0.54, 470), Math.min(screen - 60, 260)))
  const full = $derived(Math.max(half, screen * 0.92))
  /** How much of a tall one is on the screen now. */
  const shown = $derived((up ? full : half) - pulled)
  const height = $derived(Math.min(full, Math.max(half, shown)))
  /** How far it is below its place. */
  const lowered = $derived(tall ? Math.max(0, half - shown) : pulled)
  /** The finger has what a tall one is pulled up by. */
  let raises = false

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
  function begin(x: number, y: number, t: number, target: EventTarget | null) {
    from = { x, y, t }
    raises = tall && !up && !!(target as HTMLElement | null)?.closest('.grip, [data-grip]')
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
      if ((dy <= 0 && !raises) || Math.abs(dx) > Math.abs(dy)) {
        from = null
        return false
      }
      decided = true
    }
    const dt = t - last.t
    if (dt > 0) last = { y, t, speed: (y - last.y) / dt }
    pulled = Math.max(raises ? half - full : 0, dy)
    return true
  }

  function end() {
    const flick = Math.abs(last.speed) > 0.5 ? Math.sign(last.speed) : 0
    if (!from || !decided) pulled = 0
    else if (shown > half && tall) {
      // Between its two heights: to the one it was sent to, or else the nearer.
      up = flick ? flick < 0 : shown > (half + full) / 2
      pulled = 0
    } else if (lowered > 90 || (lowered > 24 && flick > 0)) onClose()
    else {
      up = false
      pulled = 0
    }
    moved = decided
    from = null
    decided = false
  }

  /** The press that ends was a drag. */
  let moved = false
  /** A tap on the grab bar of a tall one changes its height. */
  function tap() {
    if (tall && !moved) up = !up
    moved = false
  }

  function down(e: TouchEvent) {
    if (e.touches.length !== 1 || !canPull(e.target, e.currentTarget as HTMLElement)) return
    begin(e.touches[0]!.clientX, e.touches[0]!.clientY, e.timeStamp, e.target)
    moved = false
  }

  function move(e: TouchEvent) {
    // While it pulls the sheet, nothing under the finger scrolls along.
    if (drag(e.touches[0]!.clientX, e.touches[0]!.clientY, e.timeStamp)) e.preventDefault()
  }

  // The mouse: the grab bar can be dragged down too (a touch goes through the sheet's own handlers above).
  function grab(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    begin(e.clientX, e.clientY, e.timeStamp, e.target)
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
    node.addEventListener('touchend', end)
    node.addEventListener('touchcancel', end)
    return () => {
      node.removeEventListener('touchstart', down)
      node.removeEventListener('touchmove', move)
      node.removeEventListener('touchend', end)
      node.removeEventListener('touchcancel', end)
    }
  }

  // In from below; out downwards from wherever a swipe has left it.
  const rise = (_node: Element) => {
    const start = lowered
    return {
      duration: time(260),
      easing: cubicOut,
      css: (_t: number, u: number) => `translate: 0 calc(${start}px + ${u * 100}%)`,
    }
  }
</script>

<svelte:window onkeydown={keydown} bind:innerHeight={screen} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
{#if !tall}<div class="scrim" style="z-index: {layer - 1}" onclick={onClose} transition:fade={{ duration: time(200) }}></div>{/if}
<div
  class="sheet"
  class:held={pulled !== 0}
  class:tall
  role="dialog"
  tabindex="-1"
  aria-modal={!tall}
  aria-label={label}
  style="z-index: {layer}; max-width: {width}px; translate: 0 {lowered}px"
  style:height={tall ? `${height}px` : undefined}
  transition:rise
  {@attach swipe}
>
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (a mouse's way to do what Escape and the scrim do) -->
  <div class="grip" onclick={tap} onpointerdown={grab} onpointermove={pull} onpointerup={letGo} onpointercancel={letGo}><div class="handle"></div></div>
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
  .sheet.tall { max-height: none; transition: translate 180ms ease-out, height 240ms cubic-bezier(0.2, 0.8, 0.2, 1); }
  /* Full screen: the phone's own bar comes up over it. */
  :global(html.full) .sheet.tall { padding-bottom: max(env(safe-area-inset-bottom), var(--bar-bottom, 0px)); }
  .sheet.held { transition: none; }
  /* The grab bar, in a strip tall enough to catch with a mouse. */
  .grip { flex-shrink: 0; padding: 0.8rem 0 0.6rem; touch-action: none; }
  @media (hover: hover) { .grip { cursor: grab; } .held .grip { cursor: grabbing; } }
  .handle {
    width: 32px; height: 4px; margin: 0 auto; border-radius: 2px;
    background: color-mix(in srgb, var(--fg) 30%, transparent);
  }
</style>
