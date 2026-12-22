<script lang="ts">
  /** A line of the page's footer; what is between asterisks is its figure (see footerItems.ts). */
  let { text }: { text: string } = $props()
</script>

{#each text.split('*') as part, i}{#if i % 2}<b>{part}</b>{:else}{part}{/if}{/each}

<style>
  b { font-weight: 600; color: color-mix(in srgb, var(--fg) 70%, var(--muted)); }
</style>
