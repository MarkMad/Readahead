<script lang="ts">
  import type { Snippet } from 'svelte'

  // The controls above a list: search at the left, then a choice and the icon buttons. On a phone the search takes a
  // line of its own, and the choice and the buttons share the next one, at its two edges: a long choice ends in "…".
  let { search, children, tools }: { search?: Snippet; children: Snippet; tools?: Snippet } = $props()
</script>

<div class="controls">
  {#if search}<div class="find">{@render search()}</div>{/if}
  <div class="row">
    {@render children()}
    {#if tools}<div class="tools">{@render tools()}</div>{/if}
  </div>
</div>

<style>
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; margin-bottom: 1.1rem; }
  /* With no room for this much of it beside the buttons, it takes a line of its own. */
  .find { display: flex; flex: 1 1 0; min-width: min(100%, 170px); margin-right: auto; }
  .row { display: contents; }
  .tools { display: flex; gap: 0.15rem; }
  :global(html.mobile) .controls { margin-bottom: 0.85rem; }
  :global(html.mobile) .find { flex-basis: 100%; }
  :global(html.mobile) .row { display: flex; flex: 1 1 100%; align-items: center; gap: 0.25rem; min-width: 0; }
  :global(html.mobile) .tools { flex-shrink: 0; gap: 0; margin: 0 -0.5rem 0 auto; }
  /* A little closer than elsewhere, for a longer choice beside them. */
  :global(html.mobile) .tools > :global(button) { width: 40px; }
</style>
