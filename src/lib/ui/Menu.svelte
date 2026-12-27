<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import { sineInOut } from 'svelte/easing'
  import { bookMenu, closeBookMenu } from './menuState.svelte'
  import { animDuration, pop } from './motion'

  let { children }: { children: Snippet } = $props()

  let menuEl = $state<HTMLElement>()
  // It may grow while it is open.
  let width = $state(0)
  let height = $state(0)
  // Where it was opened. It stays there while it fades away, though the next menu may be opening elsewhere.
  const id = untrack(() => bookMenu.id)
  const now = () => ({ x: bookMenu.x, y: bookMenu.y, fromButton: bookMenu.fromButton, above: bookMenu.above, up: bookMenu.up })
  let spot = $state(untrack(now))
  $effect.pre(() => {
    if (bookMenu.id === id) spot = now()
  })
  // Keep the menu on screen: it opens down and right of the point, flipping when there is no room. From a button it
  // opens below it in the upper half of the screen and above it in the lower half, clear of the button either way.
  // Its right end is the button's.
  const left = $derived(Math.max(8, Math.min(spot.fromButton ? spot.x - (width || 250) : spot.x, innerWidth - (width || 250) - 8)))
  const top = $derived.by(() => {
    const h = height || 260
    if (!spot.fromButton) return spot.y + h + 8 > innerHeight ? Math.max(8, spot.y - h) : spot.y
    const fitsAbove = spot.above - h >= 8
    const fitsBelow = spot.y + h + 8 <= innerHeight
    const up = spot.up ? fitsAbove || !fitsBelow : !fitsBelow && fitsAbove
    return Math.max(8, Math.min(up ? spot.above - h : spot.y, innerHeight - h - 8))
  })
  // It grows from the corner nearest to what opened it (a "more" button is at its right end).
  const origin = $derived(`${spot.fromButton || left < spot.x ? 'right' : 'left'} ${top < spot.y ? 'bottom' : 'top'}`)

  const quick = pop(0.85, 150)
  const gentle = { duration: animDuration(280), easing: sineInOut, css: (t: number) => `opacity: ${t}; transform: scale(${0.92 + 0.08 * t})` }
  /** It comes and goes quickly, but slowly fades away from a book that is picked up. */
  const popIn = (node: Element) => ({ direction }: { direction: 'in' | 'out' } = { direction: 'in' }) => (direction === 'out' && bookMenu.gently ? gentle : quick(node))

  const outside = (e: Event) => !menuEl?.contains(e.target as Node)

  /** A new touch elsewhere (the start of a swipe) closes the menu. Not on a "more" button, whose tap toggles it. */
  function onTouch(e: TouchEvent) {
    if (outside(e) && !(e.target as Element).closest('[aria-haspopup="menu"]')) closeBookMenu()
  }
</script>

<!-- The menu stays put on the screen, so it goes when what it belongs to scrolls away. -->
<svelte:window
  onclick={closeBookMenu}
  onkeydown={(e) => e.key === 'Escape' && closeBookMenu()}
  onblur={closeBookMenu}
  onscrollcapture={(e) => outside(e) && closeBookMenu()}
  ontouchstartcapture={onTouch}
/>

<!-- The popup behind a book's or folder's "more" button and right click. Opened with `openMenu`. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  class="popover"
  role="menu"
  tabindex="-1"
  bind:this={menuEl}
  bind:offsetWidth={width}
  bind:offsetHeight={height}
  style="left: {left}px; top: {top}px; transform-origin: {origin}; outline: none"
  transition:popIn|global
  onclick={(e) => e.stopPropagation()}
  oncontextmenu={(e) => e.preventDefault()}
>
  {@render children()}
</div>

<style>
  .popover {
    position: fixed; z-index: 100; min-width: 250px; max-width: min(340px, calc(100vw - 16px));
    max-height: calc(100dvh - 16px); overflow-y: auto;
    display: flex; flex-direction: column; padding: 4px; border-radius: 10px;
    background: var(--bg); border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent);
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.22);
  }
  .popover :global(button) {
    display: flex; align-items: center; flex-shrink: 0; gap: 0.65rem; padding: 0.5rem 0.65rem;
    border: none; border-radius: 7px; text-align: left; font-size: 0.88rem; color: var(--fg);
  }
  /* Quiet: the words in the text colour, their icons grey; red only on the item that removes, and only when pointed at. */
  .popover :global(svg) { width: 17px; height: 17px; flex-shrink: 0; color: var(--muted); }
  /* Pointed at with a mouse. A touch screen keeps "hovering" the last item tapped, which then looked pressed after its
     side menu had closed: there an item only lights up while the finger is on it. */
  @media (hover: hover) {
    .popover :global(button:hover) { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); }
    .popover :global(button:hover svg) { color: var(--fg); }
    .popover :global(.danger:hover), .popover :global(.danger:hover svg) { color: var(--danger); }
    .popover :global(.danger:hover) { background: color-mix(in srgb, var(--danger) 10%, transparent); }
  }
  @media (hover: none) {
    .popover :global(button:active) { background: color-mix(in srgb, var(--fg) 8%, transparent); }
    .popover :global(.danger:active) { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
  }
  .popover :global(hr) { flex-shrink: 0; width: 100%; margin: 4px 0; border: none; border-top: 1px solid color-mix(in srgb, var(--muted) 25%, transparent); }

  /* A phone's own menus: no line around them but a surface a little lighter than the page, and rows from side to side. */
  :global(html.mobile) .popover {
    min-width: 200px; padding: 6px 0; border: none; border-radius: 18px; background: color-mix(in srgb, var(--fg) 10%, var(--bg));
    box-shadow: 0 2px 6px rgb(0 0 0 / 0.2), 0 10px 32px rgb(0 0 0 / 0.3);
  }
  :global(html.mobile) .popover :global(button) { gap: 0.8rem; font-size: 0.95rem; }
  :global(html.mobile) .popover :global(svg) { width: 19px; height: 19px; }
  :global(html.mobile) .popover > :global(button) { min-height: 41px; padding: 0.3rem 1rem; border-radius: 0; }
  :global(html.mobile) .popover > :global(hr) { margin: 5px 0; border-top-color: color-mix(in srgb, var(--fg) 10%, transparent); }
  :global(html.mobile) .popover > :global(.title) { padding: 0.35rem 1rem 0.3rem; font-size: 0.82rem; }
  /* What is not a plain row (books to put in order, the layouts) keeps clear of the round corners. */
  :global(html.mobile) .popover > :global(:not(button, hr, .title)) { margin: 0 8px; }
</style>
