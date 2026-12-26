<script lang="ts">
  import { t } from '../i18n'

  // The line between two panes of the editor, to be dragged, or moved with the arrow keys; a double click puts it back.
  // It looks and works as the lines between tabs do (TabLines).
  let { at, value, onmove, onstep, onreset, ondone }: {
    /** Where it is, as a CSS length from the left of the panes. */
    at: string
    /** The same in percent, for screen readers. */
    value: number
    /** Dragged to `x` pixels from the left of the panes, which are `width` wide. */
    onmove: (x: number, width: number) => void
    onstep: (by: 1 | -1, width: number) => void
    onreset: () => void
    /** It is where it is to stay. */
    ondone: () => void
  } = $props()

  let dragged = $state(false)
  const panes = (e: Event) => (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect()

  function move(e: PointerEvent) {
    if (!dragged || e.buttons !== 1) return
    const r = panes(e)
    onmove(e.clientX - r.left, r.width)
  }
  function drop() {
    if (!dragged) return
    dragged = false
    ondone()
  }
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    onstep(e.key === 'ArrowLeft' ? -1 : 1, panes(e).width)
    ondone()
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a separator that moves is a control) -->
<div
  class="line"
  class:dragged
  style:left={at}
  role="separator"
  tabindex="0"
  aria-label={t('tab.resize')}
  aria-orientation="vertical"
  aria-valuenow={Math.round(value)}
  onmousedown={(e) => e.preventDefault() /* the words being edited keep the cursor */}
  onpointerdown={(e) => {
    if (e.button) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragged = true
  }}
  onpointermove={move}
  onpointerup={drop}
  onpointercancel={drop}
  ondblclick={() => {
    onreset()
    ondone()
  }}
  {onkeydown}
></div>

<style>
  /* To the right of the line: a pane's scrollbar is on the left of it. */
  .line { position: absolute; top: 0; bottom: 0; z-index: 2; width: 11px; margin-left: -2px; cursor: col-resize; touch-action: none; user-select: none; outline: none; }
  .line::before {
    content: ''; position: absolute; left: 1px; top: 0; bottom: 0; width: 4px; height: 36px; margin: auto 0; border-radius: 3px;
    background: color-mix(in srgb, var(--muted) 70%, transparent); transition: background 140ms ease;
  }
  .line:hover::before, .line:focus-visible::before, .line.dragged::before { background: var(--accent); }
  .line.dragged::before { height: 100%; }
</style>
