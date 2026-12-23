<script lang="ts">
  import { onMount } from 'svelte'
  import { homeWidgets, plugins, redrawWidgets } from '../plugins/plugins.svelte'
  import WidgetCard from '../plugins/WidgetCard.svelte'
  import { CONTINUE } from '../plugins/widgets'
  import ContinueChip from './ContinueChip.svelte'
  import type { Book } from './library'

  // The top of the library: the book that was last open, and what plugins put beside it.
  let { books, current, onOpen, onHide }: { books: Book[]; current: Book | undefined; onOpen: (b: Book) => void; onHide: (key: string, name: string) => void } = $props()
  const cards = $derived(homeWidgets(!!current))
  onMount(redrawWidgets)
</script>

<div class="widgets" class:several={cards.length > 1}>
  {#each cards as { key, widget } (key)}
    {#if widget}
      <WidgetCard {widget} view={plugins.views[key]!} {books} {onOpen} onHide={() => onHide(key, widget.name)} />
    {:else if current}
      <ContinueChip book={current} {onOpen} onHide={() => onHide(CONTINUE, '')} />
    {/if}
  {/each}
</div>

<style>
  .widgets { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 460px)); gap: 0.8rem; margin-bottom: 1.1rem; }
  /* On a phone they share one row, the next one showing at the edge: below each other they would push the books away. */
  :global(html.mobile) .widgets { display: flex; margin-inline: -2rem; padding-inline: 2rem; }
  :global(html.mobile) .several { overflow-x: auto; scrollbar-width: none; scroll-snap-type: x mandatory; scroll-padding-inline: 2rem; }
  :global(html.mobile) .several > :global(*) { flex: 0 0 88%; scroll-snap-align: start; }
</style>
