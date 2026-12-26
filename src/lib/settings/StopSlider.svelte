<script lang="ts">
  import { settings } from './settings.svelte'

  /** A slider with a dot for each choice. The thumb follows the finger anywhere; the choice is the nearest dot, and
   *  on release the thumb glides there. */
  let {
    label,
    text,
    count,
    at,
    onPick,
  }: {
    label: string
    /** The words for the choice, shown beside the label. */
    text: string
    /** How many choices there are. */
    count: number
    /** The index of the choice now. */
    at: number
    onPick: (index: number) => void
  } = $props()

  let dragging = $state(false)
  let thumb = $state(0)
  let settling = 0

  /** Let go: glide the thumb to the nearest dot (at once when animations are off). */
  function settle() {
    cancelAnimationFrame(settling)
    const from = thumb
    const to = Math.round(thumb)
    if (!settings.animations || from === to) return void (dragging = false)
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 220)
      thumb = from + (to - from) * (1 - (1 - t) ** 3)
      if (t < 1) settling = requestAnimationFrame(step)
      else dragging = false
    }
    settling = requestAnimationFrame(step)
  }
</script>

<div class="row">
  <div class="row-head">
    <span>{label}</span>
    {#key text}<span class="val change">{text}</span>{/key}
  </div>
  <div class="stops">
    <div class="rail">
      {#each { length: count } as _, i}
        <i class:on={i <= at} class:now={i === at} style="left: calc(9.5px + (100% - 19px) * {i / (count - 1)})"></i>
      {/each}
    </div>
    <input
      type="range"
      min="0"
      max={count - 1}
      step="any"
      value={dragging ? thumb : at}
      aria-label={label}
      aria-valuetext={text}
      oninput={(e) => {
        cancelAnimationFrame(settling)
        dragging = true
        thumb = +e.currentTarget.value
        const index = Math.round(thumb)
        if (index !== at) onPick(index)
      }}
      onchange={settle}
    />
  </div>
</div>

<style>
  .row { display: flex; flex-direction: column; gap: 0.25rem; margin-bottom: 0.7rem; }
  .row:last-child { margin-bottom: 0; }
  .row-head { display: flex; align-items: center; gap: 0.5rem; }
  .row-head > span:first-child { flex: 1; }
  .val { color: var(--muted); font-variant-numeric: tabular-nums; }
  /* The words slide in when the choice changes. */
  .change { animation: change 220ms ease-out; }
  @keyframes change { from { opacity: 0; translate: 0 4px; } }

  /* The track is drawn here, so the dots sit on it and under the thumb. */
  .stops { position: relative; }
  .rail { position: absolute; inset: 0; pointer-events: none; }
  .rail::before {
    content: ''; position: absolute; left: 0; right: 0; top: 50%; height: 5px; margin-top: -2.5px; border-radius: 3px;
    background: color-mix(in srgb, var(--fg) 14%, transparent);
  }
  .rail i {
    position: absolute; top: 50%; width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; border-radius: 50%;
    background: color-mix(in srgb, var(--fg) 35%, var(--bg)); transition: background 200ms ease, scale 250ms cubic-bezier(0.3, 1.6, 0.4, 1);
  }
  .rail i.on { background: var(--accent); }
  .rail i.now { scale: 1.45; }
  input { position: relative; display: block; width: 100%; height: 28px; margin: 0; appearance: none; -webkit-appearance: none; background: transparent; cursor: pointer; }
  input::-webkit-slider-runnable-track { height: 5px; background: transparent; }
  input::-webkit-slider-thumb {
    appearance: none; -webkit-appearance: none; width: 19px; height: 19px; margin-top: -7px; border-radius: 50%;
    background: var(--accent); box-shadow: 0 1px 4px rgb(0 0 0 / 0.35);
  }
  input::-moz-range-track { height: 5px; border: none; background: transparent; }
  input::-moz-range-thumb {
    width: 19px; height: 19px; border: none; border-radius: 50%;
    background: var(--accent); box-shadow: 0 1px 4px rgb(0 0 0 / 0.35);
  }

  :global(html.mobile) .row { margin-bottom: 1rem; gap: 0.4rem; }
</style>
