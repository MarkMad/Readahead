<script lang="ts">
  // A small picture of the chosen PDF view: the window, and the pages in it as they would sit.
  let {
    scroll,
    across,
    cover,
    gap,
    rowGap,
    sides,
    tall = false,
  }: { scroll: boolean; across: number; cover: boolean; gap: number; rowGap: number; sides: number; tall?: boolean } = $props()

  /** Turning pages, more than two go in two rows. */
  const columns = $derived(scroll ? across : across > 2 ? across / 2 : across)
  const rows = $derived(scroll ? Math.ceil((tall ? 16 : 14) / across) + 1 : across > 2 ? 2 : 1)
  /** The first page alone, so that pages 2 and 3 face each other: of two on the right of its row, of more in the middle. */
  const apart = $derived(cover && across > 1)
  const lead = $derived(apart && scroll ? across - 1 : 0)
  /** Turning, the screen after the cover is drawn: it shows which pages face each other. */
  const first = $derived(apart && !scroll ? 2 : 1)
  const pages = $derived(Array.from({ length: columns * rows - lead }, (_, i) => first + i))
  /** The spacing drawn at about the scale of the picture. */
  const small = (px: number) => `${px * 0.35}px`
</script>

<div class="screen" class:tall class:scroll aria-hidden="true">
  <div class="sheet" style:padding-inline="{sides}%">
    <div
      class="pages"
      style:--columns={columns}
      style:--rows={rows}
      style:--gap={small(gap)}
      style:--row-gap={small(rowGap)}
    >
      {#if lead === 1}<i class="blank"></i>{/if}
      {#each pages as n (n)}
        <i class:alone={lead > 1 && n === 1}><b></b><b></b><b></b><b></b><span>{n}</span></i>
      {/each}
    </div>
  </div>
  {#if scroll}<div class="bar"><i></i></div>{/if}
</div>

<style>
  .screen {
    position: relative; overflow: hidden; aspect-ratio: 16 / 10; width: 100%; max-width: 340px; margin: 0 auto 0.9rem;
    border-radius: 10px; background: color-mix(in srgb, var(--fg) 9%, var(--bg));
    border: 1px solid color-mix(in srgb, var(--muted) 35%, transparent);
  }
  .screen.tall { aspect-ratio: 9 / 14; max-width: 170px; }
  /* The window's content: page sizes are worked out from its own width and height. */
  .sheet { box-sizing: border-box; height: calc(100% - 12px); margin: 6px 6px 0; container-type: size; }
  .screen.scroll .sheet { height: calc(100% - 6px); }
  .pages {
    display: grid; grid-template-columns: repeat(var(--columns), var(--page)); column-gap: var(--gap); row-gap: var(--row-gap);
    justify-content: center; align-content: center; height: 100%;
    /* Turning, a page fits the window both ways; scrolling, its width only. */
    --wide: calc((100cqw - (var(--columns) - 1) * var(--gap)) / var(--columns));
    --page: min(var(--wide), calc((100cqh - (var(--rows) - 1) * var(--row-gap)) / var(--rows) * 5 / 7));
  }
  /* Scrolled far enough down that the next row shows, however tall the pages are. */
  .screen.scroll .pages {
    --page: var(--wide); height: auto; align-content: start; margin-top: min(0px, calc(55cqh - var(--page) * 7 / 5));
  }
  .pages i {
    position: relative; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; gap: 9%;
    aspect-ratio: 5 / 7; width: var(--page); overflow: hidden; padding: 0 calc(var(--page) * 0.13); border-radius: 3px;
    background: var(--bg); box-shadow: 0 1px 4px rgb(0 0 0 / 0.22); font-style: normal;
  }
  .pages i.alone { grid-column: 1 / -1; justify-self: center; }
  .pages i.blank { background: transparent; box-shadow: none; }
  .pages b { height: 2px; border-radius: 1px; background: color-mix(in srgb, var(--fg) 18%, transparent); }
  .pages b:nth-of-type(4) { width: 60%; }
  .pages span { position: absolute; bottom: 2px; left: 0; right: 0; text-align: center; font-size: 8px; color: var(--muted); }
  .bar { position: absolute; top: 6px; bottom: 6px; right: 3px; width: 3px; }
  .bar i { display: block; height: 30%; border-radius: 2px; background: color-mix(in srgb, var(--fg) 35%, transparent); }
</style>
