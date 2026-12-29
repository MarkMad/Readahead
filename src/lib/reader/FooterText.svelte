<script lang="ts">
  import { FIGURE } from './footerItems'

  /** The words of a place in the line above or under the page, with its figure marked (see footerItems.ts). */
  let { text }: { text: string } = $props()
</script>

{#each text.split(FIGURE) as part, i}{#if i % 2}<b>{part}</b>{:else}{part}{/if}{/each}

<style>
  b { font-weight: 600; color: color-mix(in srgb, var(--fg) 70%, var(--muted)); }
</style>
