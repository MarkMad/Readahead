<script lang="ts">
  import { t } from '../i18n'
  let {
    value,
    ticks = [],
    onScrub,
    onSeek,
  }: {
    /** Current position, 0..1. */
    value: number
    /** Chapter starts, 0..1. */
    ticks?: number[]
    /** Fires while dragging with the position under the pointer, then null when done. */
    onScrub?: (v: number | null) => void
    /** Fires once, on release, with the chosen position. */
    onSeek: (v: number) => void
  } = $props()

  let el: HTMLDivElement
  let dragging = $state(false)
  let dragValue = $state(0)
  const shown = $derived(Math.min(1, Math.max(0, dragging ? dragValue : value)))

  function at(e: PointerEvent) {
    const r = el.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
  }
  function down(e: PointerEvent) {
    if (e.button !== 0) return
    el.setPointerCapture(e.pointerId)
    dragging = true
    dragValue = at(e)
    onScrub?.(dragValue)
  }
  function move(e: PointerEvent) {
    if (!dragging) return
    dragValue = at(e)
    onScrub?.(dragValue)
  }
  function up(e: PointerEvent) {
    if (!dragging) return
    dragging = false
    onScrub?.(null)
    onSeek(at(e))
  }
  function cancel() {
    dragging = false
    onScrub?.(null)
  }
</script>

<div
  class="bar"
  class:dragging
  bind:this={el}
  role="slider"
  tabindex="-1"
  aria-label={t('read.progress')}
  aria-valuemin="0"
  aria-valuemax="100"
  aria-valuenow={Math.round(shown * 100)}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={cancel}
>
  <div class="track">
    <div class="fill" style="width: {shown * 100}%"></div>
    {#each ticks as t}
      <span class="tick" style="left: {t * 100}%"></span>
    {/each}
  </div>
  <div class="thumb" style="left: {shown * 100}%"></div>
</div>

<style>
  /* Tall invisible hit area around a thin visible track. */
  .bar {
    position: relative; height: 22px; display: flex; align-items: center;
    cursor: pointer; touch-action: none; user-select: none;
  }
  .track {
    position: relative; width: 100%; height: 4px; border-radius: 999px; overflow: hidden;
    background: color-mix(in srgb, var(--fg) 16%, transparent);
    transition: height 120ms ease;
  }
  .bar:hover .track, .bar.dragging .track { height: 6px; }
  .fill { height: 100%; background: var(--accent); border-radius: 999px; }
  .tick {
    position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px;
    background: var(--bg); opacity: 0.85;
  }
  .thumb {
    position: absolute; top: 50%; width: 14px; height: 14px; border-radius: 50%;
    transform: translate(-50%, -50%) scale(0.85); background: var(--accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--bg) 70%, transparent), 0 1px 4px rgb(0 0 0 / 0.3);
    transition: transform 120ms ease;
  }
  .bar:hover .thumb, .bar.dragging .thumb { transform: translate(-50%, -50%) scale(1.15); }

  :global(html.mobile) .bar { height: 38px; }
  :global(html.mobile) .track, :global(html.mobile) .bar.dragging .track { height: 6px; }
  :global(html.mobile) .thumb { width: 22px; height: 22px; transform: translate(-50%, -50%); }
  :global(html.mobile) .bar.dragging .thumb { transform: translate(-50%, -50%) scale(1.2); }
</style>
