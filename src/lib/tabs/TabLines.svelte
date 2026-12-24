<script lang="ts">
  import { t } from '../i18n'
  import { even, lines, moveLine, reach, type Line, type Sizes } from './tabLayout'

  // The lines between the books on screen, to be dragged (or moved with the arrow keys): over the books themselves, and
  // over the picture of them where the layout is picked. They fill the box they are put in.
  let { id, sizes, onsizes, onmoving }: {
    id: string
    sizes: Sizes
    onsizes: (sizes: Sizes) => void
    /** As a line is dragged; null when it is let go. */
    onmoving?: (sizes: Sizes | null) => void
  } = $props()

  /** The line being dragged, and where it is. What is on the screen is laid out again only at the end. */
  let held = $state<{ list: number; i: number; at: number } | null>(null)
  const is = (line: Line) => held?.list === line.list && held.i === line.i

  function drag(e: PointerEvent, line: Line) {
    if (e.buttons !== 1) return
    const r = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect()
    const to = line.moves === 'x' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height
    held = { list: line.list, i: line.i, at: reach(sizes, line, to) }
    onmoving?.(moveLine(sizes, line, to))
  }
  function drop(keep: boolean) {
    const line = held
    held = null
    onmoving?.(null)
    if (keep && line) onsizes(moveLine(sizes, line, line.at))
  }
  function onkeydown(e: KeyboardEvent, line: Line) {
    const by = { ArrowLeft: -0.05, ArrowUp: -0.05, ArrowRight: 0.05, ArrowDown: 0.05 }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation() // not a page turn
    onsizes(moveLine(sizes, line, line.at + by))
  }
</script>

{#each lines(id, sizes) as line (`${line.list} ${line.i}`)}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a separator that moves is a control) -->
  <div
    class="divider {line.moves}"
    class:dragged={is(line)}
    style:--at="{(is(line) ? held!.at : line.at) * 100}%"
    style:--from="{line.from * 100}%"
    style:--long="{(line.to - line.from) * 100}%"
    role="separator"
    tabindex="0"
    aria-label={t('tab.resize')}
    aria-orientation={line.moves === 'x' ? 'vertical' : 'horizontal'}
    aria-valuenow={Math.round(line.at * 100)}
    onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
    onpointermove={(e) => drag(e, line)}
    onpointerup={() => drop(true)}
    onpointercancel={() => drop(false)}
    ondblclick={() => onsizes(sizes.map((list, i) => (i === line.list ? even(id)[i]! : list)))}
    onkeydown={(e) => onkeydown(e, line)}
  ></div>
{/each}

<style>
  /* As wide as the gap, and a finger's width to take hold of. It ends short of the line it meets, whose own handle may be there. */
  .divider { --grip: 16px; position: absolute; z-index: 11; touch-action: none; outline: none; }
  .divider.x { left: calc(var(--at) - var(--grip) / 2); width: var(--grip); top: calc(var(--from) + var(--grip) / 2); height: calc(var(--long) - var(--grip)); cursor: col-resize; }
  .divider.y { top: calc(var(--at) - var(--grip) / 2); height: var(--grip); left: calc(var(--from) + var(--grip) / 2); width: calc(var(--long) - var(--grip)); cursor: row-resize; }
  :global(html.mobile) .divider { --grip: 24px; }
  .divider::before { content: ''; position: absolute; inset: 0; margin: auto; border-radius: 3px; background: color-mix(in srgb, var(--fg) 35%, transparent); transition: background 140ms ease; }
  .divider.x::before { width: 4px; height: min(36px, 60%); }
  .divider.y::before { width: min(36px, 60%); height: 4px; }
  .divider:hover::before, .divider:focus-visible::before { background: var(--accent); }
  .divider.dragged::before { background: var(--accent); }
  .divider.x.dragged::before { height: 100%; }
  .divider.y.dragged::before { width: 100%; }
</style>
