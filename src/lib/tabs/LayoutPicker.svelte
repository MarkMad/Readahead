<script lang="ts">
  import { innerHeight, innerWidth } from 'svelte/reactivity/window'
  import { t } from '../i18n'
  import { boxes, countOf, even, LAYOUTS, type Sizes } from './tabLayout'
  import TabLines from './TabLines.svelte'
  import { chooseLayout, keepLayout, keepSizes, layoutFor, places, shape, sizesFor } from './tabs.svelte'

  // How the books on screen share it: a layout for each number of them, and a picture of the one picked, with lines to
  // drag. In a book (`live`) picking one lays the screen out; in the settings it is kept for later.
  let { live = false }: { live?: boolean } = $props()

  let looked = $state('')
  /** The one whose sizes are set here. */
  const id = $derived(live ? layoutFor(places()) : looked && layoutFor(countOf(looked)) === looked ? looked : layoutFor(2))
  const counts = $derived(live ? [1, 2, 3, 4] : [2, 3, 4])
  const on = (one: string) => (live ? one === id : layoutFor(countOf(one)) === one)
  function pick(one: string) {
    looked = one
    if (live) chooseLayout(one)
    else keepLayout(one)
  }

  const wide = $derived(shape() === 'wide')
  /** The drawing of one, as the window is. */
  const draw = $derived(wide ? { w: 30, h: 20 } : { w: 19, h: 27 })
  const name = (one: string, i: number) => (countOf(one) === 1 ? t('tab.alone') : t('tab.layout', { n: countOf(one), i: i + 1 }))

  let moving = $state<Sizes | null>(null)
  const sizes = $derived(sizesFor(id))
  const cells = $derived(boxes(id, moving ?? sizes))
  const uneven = $derived(sizes.some((list, i) => list.some((n, j) => Math.abs(n - even(id)[i]![j]!) > 0.004)))
  const percent = (n: number) => Math.round(n * 100)
  const aspect = $derived(Math.max(0.55, Math.min(2.2, (innerWidth.current ?? 16) / (innerHeight.current || 9))))
</script>

<div class="picker" class:tall={!wide}>
  <div class="tiles">
    {#each counts as n (n)}
      <div class="count" role="group" aria-label={String(n)}>
        <b>{n}</b>
        {#each LAYOUTS[n]! as one, i (one)}
          <button class="tile" class:on={on(one)} aria-pressed={on(one)} aria-label={name(one, i)} title={name(one, i)} onclick={() => pick(one)}>
            <svg viewBox="0 0 {draw.w} {draw.h}" style:width="{draw.w}px" style:height="{draw.h}px" aria-hidden="true">
              {#each boxes(one, even(one)) as b, j (j)}
                <rect x={b.x * draw.w + 1} y={b.y * draw.h + 1} width={b.width * draw.w - 2} height={b.height * draw.h - 2} rx="1.5" />
              {/each}
            </svg>
          </button>
        {/each}
      </div>
    {/each}
  </div>

  {#if countOf(id) > 1}
    <div class="sizes">
      <div class="screen" style:aspect-ratio={aspect} style:width="min(100%, {Math.round((wide ? 160 : 220) * aspect)}px)">
        {#each cells as b, i (i)}
          <div class="book" style:left="{b.x * 100}%" style:top="{b.y * 100}%" style:width="{b.width * 100}%" style:height="{b.height * 100}%">
            <span>{b.height > 0.999 ? `${percent(b.width)}%` : b.width > 0.999 ? `${percent(b.height)}%` : `${percent(b.width)} × ${percent(b.height)}`}</span>
          </div>
        {/each}
        <TabLines {id} {sizes} onsizes={(to) => keepSizes(id, to)} onmoving={(to) => (moving = to)} />
      </div>
      <div class="foot">
        <small>{t('tab.drag')}</small>
        <button class="ghost reset" disabled={!uneven} onclick={() => keepSizes(id, even(id))}>{t('tab.even')}</button>
      </div>
    </div>
  {/if}
</div>

<style>
  /* The picture is beside the layouts where there is the width for both. */
  .picker { display: flex; flex-wrap: wrap; gap: 0.3rem 1rem; padding: 0.4rem 0.5rem; }
  .tiles { display: flex; flex: 0 1 auto; min-width: 0; flex-direction: column; gap: 0.3rem; }
  .sizes { display: flex; flex: 1 1 200px; flex-direction: column; min-width: 0; }
  .count { display: flex; align-items: center; gap: 4px; }
  .count b { flex: 0 0 18px; color: var(--muted); font-size: 0.78rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  /* Over what a menu says of its buttons. */
  .picker .count .tile { display: grid; place-items: center; gap: 0; flex: 0 1 40px; min-width: 32px; height: 30px; padding: 0; border: none; border-radius: 7px; color: var(--muted); background: none; }
  .picker.tall .count .tile { height: 38px; }
  .picker .tile svg { color: inherit; }
  .tile rect { fill: color-mix(in srgb, currentColor 22%, transparent); stroke: currentColor; stroke-width: 1.2; }
  @media (hover: hover) { .picker .count .tile:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent); } }
  .picker .count .tile.on { color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
  .screen { position: relative; align-self: center; margin: 0.5rem 0 0.2rem; }
  .book { position: absolute; box-sizing: border-box; padding: 2px; }
  .book span {
    display: grid; place-items: center; width: 100%; height: 100%; border-radius: 5px; color: var(--muted); font-size: 0.72rem; font-variant-numeric: tabular-nums;
    background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  .foot { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
  .foot small { color: var(--muted); font-size: 0.76rem; line-height: 1.3; }
  .picker .foot .reset { flex-shrink: 0; height: 30px; padding: 0 0.55rem; font-size: 0.8rem; color: var(--accent); }
  .picker .foot .reset:disabled { visibility: hidden; }
  :global(html.mobile) .picker .foot .reset { height: 38px; font-size: 0.9rem; }
  :global(html.mobile) .foot small { font-size: 0.84rem; }
</style>
