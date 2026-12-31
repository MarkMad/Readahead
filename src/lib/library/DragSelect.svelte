<script lang="ts">
  import { onMount } from 'svelte'
  import { bookMenu } from '../ui/menuState.svelte'
  import { boxBetween, pickedBy, scrollStep, touches, type Box, type BoxMode } from './dragBox'
  import { selection } from './selection.svelte'

  // A computer: pressing on an empty place in the library and dragging draws a box, and the books and folders in it are
  // picked, as in a file manager. With Ctrl (⌘) what was picked stays, and one in the box that was picked is let go; with Shift
  // they are only added. Esc puts back what was picked before. A click on an empty place lets them all go.
  let { area }: { /** What scrolls, with the books in it. */ area: () => HTMLElement | undefined } = $props()

  /** Movement that is still a click. */
  const SLOP = 5
  /** Places with a press of their own. */
  const TAKEN = 'article, [data-folder], .widgets, button, a, input, select, textarea, label, summary, [role], [contenteditable]'

  let box = $state<Box | null>(null)

  onMount(() => {
    let home: HTMLElement | null = null
    let pointer = 0
    let mode: BoxMode = 'only'
    /** Where the box was begun, from the top left of what scrolls: it stays with the books there. */
    let from = { x: 0, y: 0 }
    let last = { x: 0, y: 0 }
    let before: { ids: string[]; anchor: string | null } = { ids: [], anchor: null }
    let frame = 0
    /** Where the books and folders are, from the top left of what scrolls: there may be thousands, so not looked up in every frame. */
    let books: { id: string; at: Box }[] = []
    let measured = 0
    let drawnAt = ''

    function measure(el: HTMLElement) {
      const [x, y] = [el.scrollLeft, el.scrollTop]
      books = [...el.querySelectorAll<HTMLElement>('article[data-book], [data-folder]')].map((card) => {
        const r = card.getBoundingClientRect()
        return { id: (card.dataset.book ?? card.dataset.folder)!, at: { left: r.left + x, top: r.top + y, right: r.right + x, bottom: r.bottom + y } }
      })
      measured = performance.now()
    }

    const down = (e: PointerEvent) => {
      if (home || e.pointerType === 'touch' || e.button !== 0 || bookMenu.id) return
      const el = area()
      const target = e.target as Element
      if (!el?.contains(target) || target.closest(TAKEN) || document.querySelector('[aria-modal="true"]')) return
      const r = el.getBoundingClientRect()
      // Not the scrollbar.
      if (e.clientX - r.left - el.clientLeft >= el.clientWidth) return
      home = el
      pointer = e.pointerId
      mode = e.ctrlKey || e.metaKey ? 'switch' : e.shiftKey ? 'add' : 'only'
      last = { x: e.clientX, y: e.clientY }
      from = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop }
      before = { ids: [...selection.ids], anchor: selection.anchor }
    }

    const move = (e: PointerEvent) => {
      if (!home || e.pointerId !== pointer) return
      // The button was let go where the window did not hear of it.
      if (!(e.buttons & 1)) return stop()
      last = { x: e.clientX, y: e.clientY }
      if (frame || Math.hypot(last.x + home.scrollLeft - from.x, last.y + home.scrollTop - from.y) < SLOP) return
      // The box goes on outside the window, and over a plugin's frame.
      home.setPointerCapture(pointer)
      getSelection()?.removeAllRanges()
      frame = requestAnimationFrame(draw)
    }

    /** Every frame, as the library also scrolls while the pointer rests at its edge. */
    function draw() {
      if (!home) return
      frame = requestAnimationFrame(draw)
      const r = home.getBoundingClientRect()
      const step = scrollStep(last.y, r.top, r.bottom)
      if (step) home.scrollTop += step
      const [x, y] = [home.scrollLeft, home.scrollTop]
      const now = `${last.x} ${last.y} ${x} ${y}`
      if (now === drawnAt) return
      drawnAt = now
      // Again now and then: the shelf may change meanwhile, as when a sync brings a book.
      if (performance.now() - measured > 500) measure(home)
      const whole = boxBetween(from, { x: last.x + x, y: last.y + y })
      const inside = books.filter((book) => touches(whole, book.at)).map((book) => book.id)
      const ids = pickedBy(mode, before.ids, inside)
      if (ids.length !== selection.ids.length || ids.some((id, i) => id !== selection.ids[i])) {
        selection.ids = ids
        // Shift + click goes on from the end where the box was begun.
        const end = last.y + y < from.y ? inside.at(-1) : inside[0]
        selection.anchor = end && ids.includes(end) ? end : before.anchor
      }
      // What is seen of it: not over the title bar.
      box = {
        left: Math.max(whole.left - x, r.left),
        top: Math.max(whole.top - y, r.top),
        right: Math.min(whole.right - x, r.left + home.clientWidth),
        bottom: Math.min(whole.bottom - y, r.bottom),
      }
    }

    function stop() {
      cancelAnimationFrame(frame)
      if (home?.hasPointerCapture(pointer)) home.releasePointerCapture(pointer)
      home = box = null
      frame = measured = 0
      books = []
      drawnAt = ''
    }

    const up = (e: PointerEvent) => {
      if (!home || e.pointerId !== pointer) return
      const click = !frame
      stop()
      if (click && mode === 'only' && selection.ids.length) {
        selection.ids = []
        selection.anchor = null
      }
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !frame) return
      e.preventDefault()
      e.stopPropagation()
      stop()
      selection.ids = before.ids
      selection.anchor = before.anchor
    }
    const noTextPick = (e: Event) => home && e.preventDefault()

    const listeners: [string, (e: any) => void, boolean?][] = [
      ['pointerdown', down],
      ['pointermove', move],
      ['pointerup', up],
      ['pointercancel', stop],
      ['blur', stop],
      ['keydown', key, true],
      ['selectstart', noTextPick],
    ]
    for (const [type, listener, capture] of listeners) window.addEventListener(type, listener, capture)
    return () => {
      stop()
      for (const [type, listener, capture] of listeners) window.removeEventListener(type, listener, capture)
    }
  })
</script>

{#if box}
  <div
    class="box"
    style:left="{box.left}px"
    style:top="{box.top}px"
    style:width="{Math.max(0, box.right - box.left)}px"
    style:height="{Math.max(0, box.bottom - box.top)}px"
  ></div>
{/if}

<style>
  .box {
    position: fixed; z-index: 40; box-sizing: border-box; pointer-events: none; border-radius: 3px;
    border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
</style>
