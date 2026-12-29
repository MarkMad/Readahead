<script lang="ts">
  import { untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { Tween } from 'svelte/motion'
  import { animDuration } from '../ui/motion'

  // A number that counts up to what it is, and on to the next one when a filter changes it.
  let { value, show }: { value: number; show: (n: number) => string } = $props()
  const n = new Tween(untrack(() => (animDuration(1) ? 0 : value)), { easing: cubicOut })
  $effect(() => void n.set(value, { duration: animDuration(900) }))
  /** Whole numbers on the way: "3.4 books" is no number of books. */
  const now = $derived(n.current === value ? value : Math.round(n.current))
</script>

<span aria-hidden="true">{show(now)}</span><span class="rh-stats-spoken">{show(value)}</span>
