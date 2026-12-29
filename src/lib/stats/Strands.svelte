<script lang="ts">
  import { levels, type BookStat } from './compute'
  import { duration, percent } from './format'

  // A book from its first page to its last, and how much time went into each part of it.
  let { book }: { book: BookStat } = $props()
  const level = $derived(levels(book.strands))
  const most = $derived(Math.max(1, ...book.strands))
</script>

<div class="rh-stats-strands" role="img" aria-label="{book.title}: {percent(book.to)}">
  {#each book.strands as seconds, i}
    <i
      class="rh-stats-cell"
      data-level={level(seconds)}
      data-tip="{duration(seconds)}&#10;{percent(i / book.strands.length)}–{percent((i + 1) / book.strands.length)}"
      style:--rh-stats-heat={(seconds / most).toFixed(3)}
    ></i>
  {/each}
</div>
