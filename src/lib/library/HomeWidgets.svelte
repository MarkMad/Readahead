<script lang="ts">
  import { onMount } from 'svelte'
  import { plugins, redrawWidgets, runWidget } from '../plugins/plugins.svelte'
  import WidgetCard from '../plugins/WidgetCard.svelte'
  import { homeWidgets, type Ways } from './appWidgets.svelte'
  import ContinueChip from './ContinueChip.svelte'
  import type { Book } from './library'
  import { currentBook } from './libraryView'

  // The top of the library: the book that was last open, the app's other widgets, and what plugins put beside them.
  let { books, go, onHide }: { books: Book[]; go: Ways; onHide: (key: string, name: string) => void } = $props()
  const cards = $derived(homeWidgets(books))
  const current = $derived(currentBook(books))
  onMount(redrawWidgets)
  /** Until its plugin runs, only the book on a widget can be opened. */
  const ready = (plugin: string) => plugins.status[plugin] === 'on' || plugins.status[plugin] === 'resting'
</script>

<div class="widgets" class:several={cards.length > 1}>
  {#each cards as { key, name, icon, view, app, added } (key)}
    {#if app || added}
      <WidgetCard
        {name}
        {icon}
        {view}
        {books}
        hue={app?.hue}
        ready={!added || ready(added.plugin)}
        onRun={(at) => (app ? app.run(at, books, go) : runWidget(added!, at))}
        onOpen={go.open}
        onHide={() => onHide(key, name)}
      />
    {:else if current}
      <ContinueChip book={current} onOpen={go.open} onHide={() => onHide(key, name)} />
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
