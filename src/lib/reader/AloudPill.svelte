<script lang="ts" module>
  import { SPEECH_RATE_PRESETS } from '../settings/settings.svelte'

  export const formatRate = (r: number) => `${Number(r.toFixed(2))}×`
  export const nextRatePreset = (current: number) =>
    SPEECH_RATE_PRESETS.find((r) => r > current + 0.001) ?? SPEECH_RATE_PRESETS[0]!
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
    display: flex; flex-direction: column; align-items: center; gap: 0.5rem;
    font-family: system-ui, sans-serif; font-size: 0.85rem; color: var(--fg);
  }
  .pill {
    background: var(--bg); border: 1px solid color-mix(in srgb, var(--fg) 12%, transparent);
    box-shadow: 0 8px 30px rgb(0 0 0 / 0.22), 0 2px 6px rgb(0 0 0 / 0.12);
    display: flex; align-items: center; gap: 0.2rem; padding: 0.35rem 0.45rem; border-radius: 999px; max-width: 100%;
    animation: rise 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes rise { from { opacity: 0; translate: 0 12px; } }
  :global(html.no-motion) .pill { animation: none; }
  .pill :global(button) {
    display: grid; place-items: center; min-width: 36px; height: 36px; padding: 0 0.4rem; border: none; border-radius: 999px;
    background: transparent; color: inherit; font: inherit; font-variant-numeric: tabular-nums;
  }
  .pill :global(button:hover) { background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .pill :global(button.on) { color: var(--accent); }
  .pill :global(button.main) { background: var(--accent); color: #fff; width: 40px; height: 40px; }
  .pill :global(button.main:hover) { background: color-mix(in srgb, var(--accent) 85%, #000); }
  .pill :global(button.rate) { min-width: 52px; font-weight: 600; }
</style>
