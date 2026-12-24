<script lang="ts">
  import type { Snippet } from 'svelte'
  import { readerBar } from './readerBar.svelte'

  // A book's buttons for the top bar, there while the book is the one in use.
  let { active, leading, actions, middle, onleave }: { active: boolean; leading: Snippet; actions: Snippet; middle?: Snippet; onleave: () => void } = $props()

  $effect.pre(() => {
    if (active) readerBar.parts = { leading, actions, middle, onleave }
  })
</script>
