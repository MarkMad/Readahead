<script lang="ts">
  import { t } from '../i18n'
  import { onMount } from 'svelte'
  import { fade } from 'svelte/transition'
  import Icon from './Icon.svelte'
  import { animDuration } from './motion'
  import { isMobile } from '../platform/platform'
  import { onHold } from './hold'
  import { bookMenu, closeBookMenu, openMenuAtPointer } from './menuState.svelte'
  import PictureMenu, { PICTURE_MENU } from './PictureMenu.svelte'
  import { canSharePicture, savePicture, sharePicture, type Picture } from './picture'

  // A picture (from a book, or its cover) over the whole window, to look at closely: a pinch, the mouse wheel, Ctrl and + or −, or a
  // double tap zooms it (around where it is pointed at); a drag moves it about once it is larger than the window. It
  // can be saved, and on a phone, held for a menu that shares it too. Escape, ✕, a tap beside it or (not zoomed) a swipe down closes it.
  let { picture, name, onClose }: { picture: Picture; /** For the saved file. */ name: string; onClose: () => void } = $props()

  const MAX = 8
  let stage: HTMLDivElement
  let img = $state<HTMLImageElement>()
  /** The picture's size when it fits the window (zoom 1). */
  let fit = $state({ w: 0, h: 0 })
  let scale = $state(1)
  /** Where the picture's middle is, from the window's middle. */
  let at = $state({ x: 0, y: 0 })
  /** A finger or the mouse is moving it: no easing then. */
  let live = $state(false)
  /** Pulled down (not zoomed), on the way to closing. */
  let pulled = $state(0)
  let note = $state('')
  let noteTimer = 0

  function measure() {
    if (!img?.naturalWidth || !stage) return
    const room = { w: stage.clientWidth - (isMobile ? 0 : 48), h: stage.clientHeight - (isMobile ? 0 : 48) }
    // Fitted to the window, but a small picture is not blown up past twice its size.
    const k = Math.min(room.w / img.naturalWidth, room.h / img.naturalHeight, 2)
    fit = { w: img.naturalWidth * k, h: img.naturalHeight * k }
    place(scale, at)
  }

  /** Keeps it in view: centred along a side where it is smaller than the window, edge to edge where it is larger. */
  function place(s: number, p: { x: number; y: number }) {
    scale = Math.min(MAX, Math.max(1, s))
    const spare = (size: number, room: number) => Math.max(0, (size * scale - room) / 2)
    const bx = spare(fit.w, stage.clientWidth)
    const by = spare(fit.h, stage.clientHeight)
    at = { x: Math.min(bx, Math.max(-bx, p.x)), y: Math.min(by, Math.max(-by, p.y)) }
  }

  /** Zoom to `s`, keeping the point (x, y) of the window where it is. */
  function zoomTo(s: number, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
    const next = Math.min(MAX, Math.max(1, s))
    const px = x - stage.clientWidth / 2
    const py = y - stage.clientHeight / 2
    place(next, { x: px - ((px - at.x) * next) / scale, y: py - ((py - at.y) * next) / scale })
  }

  const point = (e: { clientX: number; clientY: number }) => {
    const r = stage.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function wheel(e: WheelEvent) {
    e.preventDefault()
    e.stopPropagation()
    const p = point(e)
    // A trackpad pinch arrives as small Ctrl + wheel steps, a mouse wheel as large ones.
    zoomTo(scale * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), p.x, p.y)
  }

  // Fingers and the mouse: one drags (or, not zoomed, pulls it down to close), two pinch.
  const pointers = new Map<number, { x: number; y: number }>()
  let start: { scale: number; at: { x: number; y: number }; mid: { x: number; y: number }; dist: number } | null = null
  let moved = false
  let lastTap = 0

  function snapshot() {
    const ps = [...pointers.values()]
    const mid = ps.length === 2 ? { x: (ps[0]!.x + ps[1]!.x) / 2, y: (ps[0]!.y + ps[1]!.y) / 2 } : ps[0]!
    const dist = ps.length === 2 ? Math.hypot(ps[0]!.x - ps[1]!.x, ps[0]!.y - ps[1]!.y) : 0
    start = { scale, at: { ...at }, mid, dist }
  }

  function down(e: PointerEvent) {
    if (bookMenu.id) return // this tap only closes the menu
    if (e.button !== 0 || (e.target as Element).closest('.bar, .note')) return
    stage.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, point(e))
    if (pointers.size === 1) moved = false
    snapshot()
    live = true
  }

  function move(e: PointerEvent) {
    if (!pointers.has(e.pointerId) || !start) return
    pointers.set(e.pointerId, point(e))
    const ps = [...pointers.values()]
    if (ps.length === 2) {
      const mid = { x: (ps[0]!.x + ps[1]!.x) / 2, y: (ps[0]!.y + ps[1]!.y) / 2 }
      const dist = Math.hypot(ps[0]!.x - ps[1]!.x, ps[0]!.y - ps[1]!.y)
      const s = Math.min(MAX, Math.max(1, (start.scale * dist) / Math.max(1, start.dist)))
      // The point between the fingers stays under them, and follows them as they move.
      const cx = start.mid.x - stage.clientWidth / 2
      const cy = start.mid.y - stage.clientHeight / 2
      const ox = mid.x - start.mid.x
      const oy = mid.y - start.mid.y
      place(s, { x: cx + ox - ((cx - start.at.x) * s) / start.scale, y: cy + oy - ((cy - start.at.y) * s) / start.scale })
      moved = true
      return
    }
    const dx = ps[0]!.x - start.mid.x
    const dy = ps[0]!.y - start.mid.y
    if (Math.hypot(dx, dy) > 6) moved = true
    if (scale > 1.01) place(scale, { x: start.at.x + dx, y: start.at.y + dy })
    else if (e.pointerType !== 'mouse') pulled = Math.max(0, dy)
  }

  function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return
    if (pointers.size) return snapshot() // one finger of a pinch lifted: the other drags on from here
    live = false
    start = null
    if (pulled > 0) {
      if (pulled > 110) return onClose()
      pulled = 0
      return
    }
    if (moved) return
    // A tap: twice quickly zooms in (or back out); once beside the picture closes it.
    const p = point(e)
    const now = e.timeStamp
    if (now - lastTap < 300) {
      lastTap = 0
      return scale > 1.01 ? place(1, { x: 0, y: 0 }) : zoomTo(2.5, p.x, p.y)
    }
    lastTap = now
    if (!(e.target as Element).closest('img')) setTimeout(() => lastTap && e.timeStamp === lastTap && onClose(), 300)
  }

  /** Held: the finger no longer moves the picture. */
  function hold(e: PointerEvent) {
    pointers.clear()
    start = null
    live = false
    pulled = 0
    lastTap = 0
    openMenuAtPointer(PICTURE_MENU, e)
  }

  function key(e: KeyboardEvent) {
    // While it is open, keys are its own: the book under it does not turn a page.
    e.stopPropagation()
    const k = e.key
    if (k === 'Escape') bookMenu.id ? closeBookMenu() : onClose()
    else if (k === '+' || k === '=') zoomTo(scale * 1.5)
    else if (k === '-' || k === '_') zoomTo(scale / 1.5)
    else if (k === '0') place(1, { x: 0, y: 0 })
    else if (k.startsWith('Arrow') && scale > 1.01) {
      const step = 80
      place(scale, {
        x: at.x + (k === 'ArrowLeft' ? step : k === 'ArrowRight' ? -step : 0),
        y: at.y + (k === 'ArrowUp' ? step : k === 'ArrowDown' ? -step : 0),
      })
    } else return
    e.preventDefault()
  }

  function tell(text: string) {
    note = text
    clearTimeout(noteTimer)
    noteTimer = window.setTimeout(() => (note = ''), 3500)
  }

  async function download() {
    try {
      const where = await savePicture(picture.src, name)
      if (where) tell(isMobile ? t('ui.savedToDownloads') : t('ui.savedTo', { where }))
    } catch (e) {
      console.error(e)
      tell(`Couldn't save the picture: ${e}`)
    }
  }

  async function share() {
    try {
      await sharePicture(picture.src, name)
    } catch (e) {
      console.error(e)
      tell(t('quote.failed', { error: String(e) }))
    }
  }

  onMount(() => {
    // Capturing, so the keys reach it before the reader's own handlers; the focus leaves the book's page for them.
    addEventListener('keydown', key, true)
    stage.focus()
    addEventListener('resize', measure)
    // Pointer events move and pinch the picture; keep the underlying touch events from reaching the page behind it.
    const stop = (e: Event) => e.stopPropagation()
    const touches = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const
    for (const type of touches) stage.addEventListener(type, stop, { passive: true })
    return () => {
      removeEventListener('keydown', key, true)
      removeEventListener('resize', measure)
      for (const type of touches) stage.removeEventListener(type, stop)
      clearTimeout(noteTimer)
    }
  })

  const time = animDuration
  const percent = $derived(Math.round(scale * 100))
</script>

<div
  class="viewer"
  class:live
  role="dialog"
  aria-modal="true"
  aria-label={picture.alt || t('ui.picture')}
  tabindex="-1"
  bind:this={stage}
  style:--dim={1 - Math.min(0.6, pulled / 400)}
  onwheel={wheel}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
  transition:fade={{ duration: time(180) }}
>
  <img
    bind:this={img}
    {@attach isMobile && onHold(hold)}
    src={picture.src}
    alt={picture.alt}
    draggable="false"
    onload={measure}
    style:width="{fit.w}px"
    style:height="{fit.h}px"
    style:transform="translate({at.x}px, {at.y + pulled}px) scale({scale * (1 - Math.min(0.25, pulled / 800))})"
  />

  <div class="bar" style:opacity={pulled ? 0 : 1}>
    <button class="round" onclick={onClose} aria-label={t('ui.close')} title="{t('ui.close')} (Esc)"><Icon name="close" size={20} /></button>
    {#if picture.alt}<span class="alt">{picture.alt}</span>{:else}<span class="alt"></span>{/if}
    <div class="zoom">
      <button class="round" onclick={() => zoomTo(scale / 1.5)} disabled={scale <= 1.01} aria-label={t('ui.zoomOut')} title="{t('ui.zoomOut')} (−)"><Icon name="minus" size={18} /></button>
      <button class="pct" onclick={() => place(1, { x: 0, y: 0 })} title="{t('ui.fit')} (0)">{percent}%</button>
      <button class="round" onclick={() => zoomTo(scale * 1.5)} disabled={scale >= MAX} aria-label={t('ui.zoomIn')} title="{t('ui.zoomIn')} (+)"><Icon name="plus" size={18} /></button>
    </div>
    <button class="round" onclick={download} aria-label={t('ui.savePicture')} title={t('ui.savePicture')}><Icon name="download" size={19} /></button>
  </div>

  <PictureMenu onSave={download} onShare={canSharePicture ? share : undefined} />
  {#if note}<p class="note" role="status" transition:fade={{ duration: time(160) }}>{note}</p>{/if}
</div>

<style>
  .viewer {
    position: fixed; inset: 0; z-index: 120; overflow: hidden; display: grid; place-items: center; outline: none;
    background: rgb(0 0 0 / calc(0.92 * var(--dim))); touch-action: none; -webkit-user-select: none; user-select: none;
    cursor: zoom-in;
  }
  img {
    grid-area: 1 / 1; max-width: none; transform-origin: center; will-change: transform;
    transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1); box-shadow: 0 10px 40px rgb(0 0 0 / 0.5);
    /* On paper, as in the book: a drawing with a see-through background (black lines, often) is lost on the dark. */
    background: #fff;
  }
  .live img { transition: none; }

  /* The bar along the top: close, the picture's caption, zoom, save. */
  .bar {
    position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; gap: 0.4rem;
    padding: calc(0.5rem + env(safe-area-inset-top)) 0.6rem 1.4rem; color: #fff; cursor: default;
    background: linear-gradient(rgb(0 0 0 / 0.55), transparent); transition: opacity 150ms ease;
  }
  .alt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.9rem; opacity: 0.85; }
  .zoom { display: flex; align-items: center; gap: 2px; padding: 2px; border-radius: 999px; background: rgb(255 255 255 / 0.12); }
  button { border: none; color: #fff; background: none; }
  .round { display: grid; place-items: center; width: 40px; height: 40px; min-height: 0; padding: 0; border-radius: 50%; }
  .bar > .round { background: rgb(255 255 255 / 0.12); }
  .round:hover:not(:disabled), .pct:hover { color: #fff; background: rgb(255 255 255 / 0.22); }
  .round:disabled { opacity: 0.35; cursor: default; }
  .pct { min-width: 3.6rem; height: 36px; min-height: 0; padding: 0 0.4rem; border-radius: 18px; font-size: 0.85rem; font-variant-numeric: tabular-nums; }
  .note {
    position: absolute; left: 50%; bottom: calc(1.5rem + env(safe-area-inset-bottom)); translate: -50% 0; max-width: calc(100% - 2rem);
    margin: 0; padding: 0.6rem 1rem; border-radius: 12px; font-size: 0.88rem; color: #fff; background: rgb(40 40 40 / 0.92);
    overflow-wrap: anywhere; cursor: default;
  }
  :global(html.mobile) .round { width: 44px; height: 44px; }
</style>
