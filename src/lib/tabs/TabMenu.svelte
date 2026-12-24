<script lang="ts">
  import type { Snippet } from 'svelte'
  import Menu from '../ui/Menu.svelte'
  import { toBody } from '../ui/motion'

  // A menu of the tab bar. It hangs on the page, not in the bar: the reader's bar moves out of sight on its own.
  let { children }: { children: Snippet } = $props()
</script>

<div class="tab-menu" {@attach toBody}><Menu>{@render children()}</Menu></div>

<style>
  .tab-menu { display: contents; }
  .tab-menu :global(.popover) { width: 300px; }
  /* A phone held sideways: the layouts and the picture side by side, both in sight. */
  @media (max-height: 520px) and (min-width: 600px) { .tab-menu :global(.popover:has(.picker)) { width: 560px; max-width: calc(100vw - 16px); } }
  .tab-menu :global(.title) { padding: 0.35rem 0.65rem 0.2rem; color: var(--muted); font-size: 0.75rem; font-weight: 600; }
  .tab-menu :global(.empty) { margin: 0; padding: 0.35rem 0.65rem 0.5rem; color: var(--muted); font-size: 0.85rem; line-height: 1.4; }
  .tab-menu :global(.to > span) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* A book or a group, with what can be done to it at its end. */
  .tab-menu :global(.line) { display: flex; flex-shrink: 0; align-items: center; }
  .tab-menu :global(.line .go) { flex: 1; min-width: 0; }
  .tab-menu :global(.line .go > span) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tab-menu :global(.line .go.now) { color: var(--accent); font-weight: 600; }
  .tab-menu :global(.line small) { flex-shrink: 0; color: var(--muted); font-size: 0.78rem; font-weight: 400; }
  .tab-menu :global(.line .act) { justify-content: center; width: 34px; height: 34px; padding: 0; }
  .tab-menu :global(.line .act svg) { width: 15px; height: 15px; }
  .tab-menu :global(.line img), .tab-menu :global(.line .blank) { width: 18px; height: 26px; flex-shrink: 0; border-radius: 2px; object-fit: cover; }
  :global(html.mobile) .tab-menu :global(.line .act) { width: 44px; height: 44px; }
  :global(html.mobile) .tab-menu :global(.line .act svg) { width: 18px; height: 18px; }
</style>
