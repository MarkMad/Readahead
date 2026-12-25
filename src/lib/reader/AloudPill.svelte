<script lang="ts" module>
  export const formatRate = (r: number) => `${Number(r.toFixed(2))}×`
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'

  let {
    label,
    above,
    children,
  }: {
    label: string
    /** Popover panel or status messages shown above the pill. */
    above?: Snippet
    /** Buttons rendered inside the pill. */
    children: Snippet
  } = $props()
</script>

<div class="aloud" role="toolbar" aria-label={label}>
  {#if above}{@render above()}{/if}
  <div class="pill">
    {@render children()}
  </div>
</div>

<style>
  .aloud {
    margin: 0 auto; width: max-content; max-width: calc(100% - 1.5rem); box-sizing: border-box;
    display: flex; flex-direction: column; align-items: center; gap: 12px; isolation: isolate;
    font-family: system-ui, sans-serif; font-size: 0.85rem; color: var(--fg);
    --surface: var(--bg); --edge: color-mix(in srgb, var(--fg) 12%, var(--bg)); --menu: var(--bg);
  }
  /* A phone's own panels have no line around them: they are a little lighter than what is under them. */
  :global(html.mobile) .aloud {
    --surface: color-mix(in srgb, var(--fg) 5%, var(--bg)); --edge: var(--surface); --menu: color-mix(in srgb, var(--fg) 11%, var(--bg));
  }
  /* The shadows are under all of it, so that none falls on the player from the panel joined to it, or the other way. */
  .aloud > :global(*) { position: relative; }
  .aloud > :global(*)::before {
    content: ''; position: absolute; inset: -1px; z-index: -1; border-radius: inherit; pointer-events: none;
    box-shadow: 0 8px 30px rgb(0 0 0 / 0.22), 0 2px 6px rgb(0 0 0 / 0.12);
  }
  .pill {
    background: var(--surface); border: 1px solid var(--edge);
    display: flex; align-items: center; gap: 0.2rem; padding: 6px 0.45rem; border-radius: 999px; max-width: 100%;
    animation: rise 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes rise { from { opacity: 0; translate: 0 12px; } }
  :global(html.no-motion) .pill { animation: none; }
  .pill :global(button) {
    display: grid; place-items: center; min-width: 36px; height: 36px; padding: 0 0.4rem; border: none; border-radius: 999px;
    background: transparent; color: inherit; font: inherit; font-variant-numeric: tabular-nums;
  }
  .pill :global(button:hover) { background: color-mix(in srgb, var(--fg) 8%, transparent); }
  /* A slider as Android draws it: thick, filled up to a slim handle with a gap on both sides. `--fill` is how far it is. */
  :global(html.mobile) .aloud :global(input[type='range']) { height: 30px; }
  :global(html.mobile) .aloud :global(input[type='range']::-webkit-slider-runnable-track) {
    height: 12px; border-radius: 6px;
    background: linear-gradient(to right, var(--accent) var(--fill), color-mix(in srgb, var(--accent) 24%, var(--surface)) var(--fill));
  }
  :global(html.mobile) .aloud :global(input[type='range']::-webkit-slider-thumb) {
    width: 4px; height: 24px; margin-top: -6px; border-radius: 2px; box-shadow: 0 0 0 4px var(--surface);
  }
  :global(html.mobile) .aloud :global(input[type='range']::-moz-range-track) {
    height: 12px; border: none; border-radius: 6px;
    background: linear-gradient(to right, var(--accent) var(--fill), color-mix(in srgb, var(--accent) 24%, var(--surface)) var(--fill));
  }
  :global(html.mobile) .aloud :global(input[type='range']::-moz-range-thumb) {
    width: 4px; height: 24px; border: none; border-radius: 2px; background: var(--accent); box-shadow: 0 0 0 4px var(--surface);
  }
  .pill :global(button.on) { position: relative; color: var(--accent); }
  /* The panel over the player grows out of the button that opened it: a neck fills the gap between them, over the line
     around each, with a quarter of a circle in every corner. */
  .pill :global(button.on::before) {
    --side: transparent 5.6px, var(--edge) 6.1px, var(--edge) 6.7px, var(--surface) 7.2px;
    content: ''; position: absolute; bottom: calc(100% + 8px); left: calc(50% - 25px); width: 50px; height: 14px; pointer-events: none;
    background:
      radial-gradient(circle at 0 50%, var(--side)) left / 9px 100% no-repeat,
      radial-gradient(circle at 100% 50%, var(--side)) right / 9px 100% no-repeat,
      linear-gradient(var(--surface) 0 0) center / 36px 100% no-repeat;
    animation: join 180ms ease-out;
  }
  /* There the buttons are as high as the player is inside. */
  :global(html.mobile) .pill :global(button.on::before) { bottom: calc(100% + 6px); }
  @keyframes join { from { opacity: 0; } }
  :global(html.no-motion) .pill :global(button.on::before) { animation: none; }
  .pill :global(button.main) { background: var(--accent); color: #fff; width: 40px; height: 40px; }
  /* As high as a phone makes every button, or it would be oval. */
  :global(html.mobile) .pill :global(button.main) { width: 44px; height: 44px; }
  .pill :global(button.main:hover) { background: color-mix(in srgb, var(--accent) 85%, #000); }
  .pill :global(button.rate) { min-width: 52px; font-weight: 600; }
</style>
