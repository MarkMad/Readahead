<script lang="ts">
  import { untrack } from 'svelte'
  import { fade } from 'svelte/transition'
  import { animDuration } from '../ui/motion'
  import { isMobile } from '../platform/platform'
  import type { PdfPages } from '../formats/pdfCrop'
  import { stripPages, thumbsOf } from './pageStrip'

  // A PDF's pages standing on the progress line: the one at the finger is the biggest, and they get smaller to both sides.
  let { pdf, at, moving, invert = false, onPick }: {
    pdf: PdfPages
    /** Along the line, 0..1. */
    at: number
    /** The line is being dragged. */
    moving: boolean
    /** The book's pages are shown in dark colours. */
    invert?: boolean
    /** Pressed: the page, from 0. */
    onPick: (page: number) => void
  } = $props()

  const thumbs = $derived(thumbsOf(pdf))
  const count = $derived(pdf.numPages)
  let width = $state(0)
  /** Height to width, of the first page: nearly always that of all. */
  let shape = $state(1.35)
  $effect(() => {
    let gone = false
    void pdf.getPage(1).then((page) => {
      const { width: w, height: h } = page.getViewport({ scale: 1 })
      if (!gone && w && h) shape = Math.min(2.2, Math.max(0.4, h / w))
    }, () => {})
    return () => void (gone = true)
  })
  const TALL = isMobile ? 42 : 58
  const big = $derived(Math.min(TALL / shape, TALL * 1.25))
  const place = $derived(Math.round(at * (count - 1)))
  const pages = $derived(stripPages(place, count, width, at * width, big))

  /** Goes up as pictures get ready. */
  let ready = $state(0)
  $effect(() => {
    const t = thumbs
    t.onready = () => ready++
    return () => {
      t.onready = null
      t.want([], 0)
    }
  })
  $effect(() => {
    if (!pages.length) return
    const wanted = pages.map((p) => p.page).sort((a, b) => Math.abs(a - place) - Math.abs(b - place))
    const px = Math.round(big * Math.min(devicePixelRatio, 2))
    untrack(() => thumbs.want(wanted, px))
  })
  function picture(page: number) {
    void ready
    return thumbs.get(page)
  }
  const hold = (canvas: HTMLCanvasElement) => (node: HTMLElement) => node.replaceChildren(canvas)
</script>

<div class="strip" class:moving class:invert style:height="{big * shape}px" bind:clientWidth={width} transition:fade={{ duration: animDuration(120) }}>
  {#each pages as p (p.page)}
    {@const canvas = picture(p.page)}
    <button
      class:here={p.page === place}
      tabindex="-1"
      aria-label={String(p.page + 1)}
      style:width="{big}px"
      style:height="{big * shape}px"
      style:transform="translateX({p.x}px) scale({p.scale})"
      onclick={() => onPick(p.page)}
    >
      {#if canvas}<span class="picture" {@attach hold(canvas)}></span>{:else}{p.page + 1}{/if}
    </button>
  {/each}
</div>

<style>
  .strip { position: absolute; left: 0; right: 0; bottom: 100%; margin-bottom: 4px; pointer-events: none; }
  /* The page behind steps back, or white pages would stand on white. */
  .strip::before {
    content: ''; position: absolute; inset: -14px -0.9rem -4px;
    background: linear-gradient(transparent, color-mix(in srgb, var(--bg) 88%, transparent) 45%);
  }
  /* The way from the line to a page is part of it, or the mouse would leave on its way there. */
  @media (hover: hover) { .strip { pointer-events: auto; } }
  button, button:hover {
    position: absolute; left: 0; bottom: 0; min-height: 0; padding: 0; overflow: hidden; pointer-events: auto;
    display: grid; place-items: center; border: none; border-radius: 3px; transform-origin: 0 100%;
    background: #fff; color: #777; font-size: 0.7rem; font-variant-numeric: tabular-nums;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.22), 0 2px 6px rgb(0 0 0 / 0.22); transition: transform 140ms ease-out;
  }
  .moving button { transition-duration: 80ms; }
  button.here { box-shadow: 0 0 0 2px var(--accent), 0 2px 8px rgb(0 0 0 / 0.3); }
  :global(html.no-motion) button { transition: none; }
  .picture { display: block; width: 100%; height: 100%; }
  .picture :global(canvas) { display: block; width: 100%; height: 100%; object-fit: contain; object-position: 50% 100%; }
  .invert button { background: #1b1b1b; color: #aaa; }
  .invert .picture { filter: invert(0.93) hue-rotate(180deg); }
</style>
