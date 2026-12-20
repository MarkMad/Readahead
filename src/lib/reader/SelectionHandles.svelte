<script lang="ts">
  import type { SelectionHandlesState } from './selectionController.svelte'

  const ENDS = ['start', 'end'] as const

  let {
    handles,
    onGrab,
    onDrag,
    onRelease,
  }: {
    handles: SelectionHandlesState
    onGrab: (which: 'start' | 'end', e: PointerEvent) => void
    onDrag: (e: PointerEvent) => void
    onRelease: (e: PointerEvent) => void
  } = $props()
</script>

<!-- Touch selection handles (phones). Both stay mounted while selection is active so a dragged one keeps pointer capture. -->
{#each ENDS as which (which)}
  {@const spot = handles[which]}
  <div
    class="handle {which}"
    style:visibility={spot ? 'visible' : 'hidden'}
    style:left="{spot?.x ?? 0}px"
    style:top="{spot?.bottom ?? 0}px"
    role="presentation"
    onpointerdown={(e) => onGrab(which, e)}
    onpointermove={onDrag}
    onpointerup={onRelease}
    onpointercancel={onRelease}
  ></div>
{/each}

<style>
  /* A selection handle: a drop hanging from the end of the selection, its point on the end. The element around it is a bigger,
     invisible target for the finger. Below the controls bar, which covers it while it is up. */
  .handle { position: fixed; z-index: 9; width: 44px; height: 44px; touch-action: none; -webkit-user-select: none; user-select: none; }
  .handle.end { margin-left: -10px; }
  .handle.start { margin-left: -34px; }
  .handle::before { content: ''; position: absolute; top: 0; width: 22px; height: 22px; background: var(--accent); }
  .handle.end::before { left: 10px; border-radius: 0 50% 50% 50%; }
  .handle.start::before { right: 10px; border-radius: 50% 0 50% 50%; }
</style>
