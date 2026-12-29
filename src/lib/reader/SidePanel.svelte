<script lang="ts">
  import type { Snippet } from 'svelte'
  import { sidePanel } from './sidePanel'

  let {
    side,
    label,
    width = 340,
    children,
  }: {
    side: 'left' | 'right'
    label: string
    width?: number
    children: Snippet
  } = $props()
</script>

<aside class="panel {side}" style:--panel-width="{width}px" aria-label={label} transition:sidePanel={{ from: side }}>
  {@render children()}
</aside>

<style>
  .panel {
    position: absolute; top: var(--bar-room, 46px); /* under the reader's title bar */ bottom: 0; z-index: 12;
    width: min(var(--panel-width), 90%);
    display: flex; flex-direction: column; background: var(--bg);
  }
  .panel.left {
    left: 0;
    border-right: 1px solid color-mix(in srgb, var(--muted) 28%, transparent);
    box-shadow: 12px 0 32px rgb(0 0 0 / 0.14);
  }
  .panel.right {
    right: 0;
    border-left: 1px solid color-mix(in srgb, var(--muted) 28%, transparent);
    box-shadow: -12px 0 32px rgb(0 0 0 / 0.14);
  }
  /* Two thirds of a phone: the page left beside it is where a tap closes it. */
  :global(html.mobile) .panel { width: min(max(67%, 260px), 440px); }
  :global(html.full) .panel { box-sizing: border-box; padding-bottom: var(--bar-bottom); }
</style>
