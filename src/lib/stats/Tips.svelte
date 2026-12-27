<script lang="ts">
  import './stats.css'
  import type { Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'

  // The box all statistics are in (`rh-stats`), and the numbers it shows under the pointer: of anything in it with `data-tip`.
  let { children, ...rest }: { children: Snippet } & HTMLAttributes<HTMLDivElement> = $props()

  let tip = $state<{ text: string; x: number; y: number; under: boolean } | null>(null)
  function point(e: Event) {
    const at = (e.target as Element).closest?.<HTMLElement>('[data-tip]')
    if (!at) return void (tip = null)
    const r = at.getBoundingClientRect()
    const across = e instanceof PointerEvent && r.width > 60 ? e.clientX : r.left + r.width / 2
    tip = { text: at.dataset.tip!, x: Math.min(innerWidth - 90, Math.max(90, across)), y: r.top < 90 ? r.bottom : r.top, under: r.top < 90 }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions (only the numbers under the pointer; they are in the labels too) -->
<div class="rh-stats" {...rest} onpointerover={point} onpointermove={point} onpointerleave={() => (tip = null)} onfocusin={point} onfocusout={() => (tip = null)}>
  {@render children()}
  {#if tip}<div class="rh-stats-tip" data-under={tip.under ? '' : undefined} style:left="{tip.x}px" style:top="{tip.y}px">{tip.text}</div>{/if}
</div>
