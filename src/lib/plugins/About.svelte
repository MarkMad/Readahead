<script lang="ts">
  import { openLink } from '../platform/links'
  import { shortDescription } from './plugins'

  // What a plugin says it does, with its links.
  let { readme }: { readme: string } = $props()
</script>

{#each shortDescription(readme) as piece, i (i)}{#if piece.url}<button class="link" title={piece.url} onclick={() => openLink(piece.url!)}>{piece.text}</button>{:else}{piece.text}{/if}{/each}

<style>
  .link { display: inline; min-height: 0; padding: 0; border: none; background: none; font: inherit; text-align: inherit; color: var(--accent); }
  .link:hover { text-decoration: underline; }
</style>
