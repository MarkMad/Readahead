<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../i18n'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { isMobile } from '../platform/platform'
  import { around, inTwo, mirrored, type Area, type HandCrop, type PdfPages, type Trim } from '../formats/pdfCrop'
  import type { PdfFile } from '../formats/pdfCover'
  import { foundAlone, foundTrim, handCrop, lookForCover, lookForTrim, setHandCrop } from '../settings/pdfSettings.svelte'

  // Drawing what is shown of a PDF's pages: one area, or two that are read one after the other, on a picture of a page.
  // It begins with what was drawn before, or with the margins and columns the app finds by itself.
  let { id, pdf, at, onClose }: { id: string; pdf: PdfPages & PdfFile; at: number; onClose: () => void } = $props()

  const before = untrack(() => handCrop(id))
  let n = $state(untrack(() => Math.min(Math.max(1, at), pdf.numPages)))
  /** As they are on odd pages. */
  let areas = $state.raw<Area[]>(before?.areas ?? [{ x: 0.08, y: 0.06, width: 0.84, height: 0.88 }])
  let mirror = $state(before?.mirror ?? false)
  let whole = $state.raw<number[]>(before?.whole ?? [])
  /** Changed by the reader, so what is found later does not take its place. */
  let touched = !!before
  /** Where one area or two would go by themselves. */
  const suggested = (trim: Trim | null | undefined, two: boolean): Area[] => {
    const all = trim?.odd ?? around(areas)
    return two ? inTwo(all, trim?.gutter ?? null) : [all]
  }

  function suggest(two?: boolean) {
    const trim = foundTrim(id)
    areas = suggested(trim, two ?? !!trim?.gutter)
    mirror = !!trim && Math.abs(trim.odd.x - trim.even.x) > 0.01
    whole = foundAlone(id) ? [1] : []
  }
  if (!touched) {
    suggest()
    void Promise.all([untrack(() => lookForTrim(id, pdf)), untrack(() => lookForCover(id, pdf))]).then(() => touched || suggest())
  }

  const flipped = $derived(mirror && n % 2 === 0)
  const shown = $derived(flipped ? mirrored(areas) : areas)
  const isWhole = $derived(whole.includes(n))
  function put(next: Area[]) {
    touched = true
    areas = flipped ? mirrored(next) : next
  }

  function setCount(two: boolean) {
    if (two === (areas.length === 2)) return
    touched = true
    const trim = foundTrim(id)
    const all = around(areas)
    // The columns, if they are inside what is drawn now; else its halves.
    const gutter = trim?.gutter && trim.gutter[0] > all.x + all.width * 0.2 && trim.gutter[1] < all.x + all.width * 0.8 ? trim.gutter : null
    areas = two ? inTwo(all, gutter) : [all]
    active = 0
  }

  // The page, as big as there is room for.
  let room = $state(0)
  let tall = $state(innerHeight)
  let size = $state.raw({ width: 612, height: 792 })
  const k = $derived(Math.min(room / size.width, (tall * (isMobile ? 0.55 : 0.52)) / size.height) || 0)
  const box = $derived({ width: Math.round(size.width * k), height: Math.round(size.height * k) })
  let canvas = $state<HTMLCanvasElement>()
  $effect(() => {
    const [number, width] = [n, box.width]
    if (!canvas || !width) return
    let task: { promise: Promise<void>; cancel(): void } | undefined
    let gone = false
    void (async () => {
      const page = await pdf.getPage(number)
      const { width: w, height: h } = page.getViewport({ scale: 1 })
      if (gone) return
      if (w !== size.width || h !== size.height) return void (size = { width: w, height: h }) // and this runs again
      const viewport = page.getViewport({ scale: (width * Math.min(devicePixelRatio, 2)) / w })
      const picture = document.createElement('canvas')
      picture.width = viewport.width
      picture.height = viewport.height
      task = page.render({ canvasContext: picture.getContext('2d')!, viewport })
      await task.promise
      if (gone || !canvas) return
      canvas.width = picture.width
      canvas.height = picture.height
      canvas.getContext('2d')!.drawImage(picture, 0, 0)
    })().catch((e) => gone || console.error('The page could not be drawn', e))
    return () => {
      gone = true
      task?.cancel()
    }
  })

  /** The area on top, which was touched last. */
  let active = $state(0)
  const LEAST = 0.06
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

  /** An area with some of its sides (n, e, s, w) moved, or, with none named, all of it. */
  function moved(a: Area, sides: string, dx: number, dy: number): Area {
    if (!sides) return { ...a, x: clamp(a.x + dx, 0, 1 - a.width), y: clamp(a.y + dy, 0, 1 - a.height) }
    let [left, top, right, bottom] = [a.x, a.y, a.x + a.width, a.y + a.height]
    if (sides.includes('w')) left = clamp(left + dx, 0, right - LEAST)
    if (sides.includes('e')) right = clamp(right + dx, left + LEAST, 1)
    if (sides.includes('n')) top = clamp(top + dy, 0, bottom - LEAST)
    if (sides.includes('s')) bottom = clamp(bottom + dy, top + LEAST, 1)
    return { x: left, y: top, width: right - left, height: bottom - top }
  }

  function drag(e: PointerEvent & { currentTarget: HTMLElement }, i: number) {
    if (e.button) return
    const el = e.currentTarget
    const sides = (e.target as HTMLElement).dataset.sides ?? ''
    const [x, y, from] = [e.clientX, e.clientY, shown]
    active = i
    el.setPointerCapture(e.pointerId)
    const move = (e: PointerEvent) =>
      put(from.map((a, k) => (k === i ? moved(a, sides, (e.clientX - x) / box.width, (e.clientY - y) / box.height) : a)))
    const end = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }

  function key(e: KeyboardEvent, i: number) {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!dir) return
    e.preventDefault()
    active = i
    const [dx, dy] = dir.map((d) => d * 0.005) as [number, number]
    put(shown.map((a, k) => (k === i ? moved(a, e.shiftKey ? 'es' : '', dx, dy) : a)))
  }

  const go = (to: number) => (n = clamp(to, 1, pdf.numPages))
  function save() {
    const hand: HandCrop = { areas, mirror, whole }
    setHandCrop(id, hand)
    onClose()
  }
  const SIDES = ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw']
</script>

<svelte:window bind:innerHeight={tall} />

<Dialog title={t('crop.title')} width={620} {onClose} action={{ label: t('edit.done'), run: save }}>
  <div class="count" role="group" aria-label={t('crop.title')}>
    <button class:on={areas.length === 1} aria-pressed={areas.length === 1} onclick={() => setCount(false)}>{t('crop.one')}</button>
    <button class:on={areas.length === 2} aria-pressed={areas.length === 2} onclick={() => setCount(true)}>{t('crop.two')}</button>
  </div>
  <p class="hint">{t(areas.length === 2 ? 'crop.twoHint' : 'crop.oneHint')}</p>

  <div class="room" bind:clientWidth={room}>
    <div class="page" style:width="{box.width}px" style:height="{box.height}px">
      <canvas bind:this={canvas}></canvas>
      {#if !isWhole}
        <!-- All of the page but the areas is darkened. -->
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
          <mask id="crop-areas">
            <rect width="1" height="1" fill="#fff" />
            {#each shown as a, i (i)}<rect x={a.x} y={a.y} width={a.width} height={a.height} fill="#000" />{/each}
          </mask>
          <rect width="1" height="1" mask="url(#crop-areas)" />
        </svg>
        {#each shown as a, i (i)}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
          <div
            class="area"
            class:active={active === i}
            role="group"
            tabindex="0"
            aria-label={t('crop.areaLabel', { n: i + 1 })}
            style:left="{a.x * 100}%"
            style:top="{a.y * 100}%"
            style:width="{a.width * 100}%"
            style:height="{a.height * 100}%"
            onpointerdown={(e) => drag(e, i)}
            onkeydown={(e) => key(e, i)}
          >
            {#if shown.length > 1}<b>{i + 1}</b>{/if}
            {#each SIDES as sides (sides)}<i class={sides.length > 1 ? 'corner' : 'side'} data-sides={sides}></i>{/each}
          </div>
        {/each}
      {/if}
    </div>
  </div>

  <div class="pager">
    <button aria-label={t('crop.previous')} title={t('crop.previous')} disabled={n <= 1} onclick={() => go(n - 1)}><Icon name="back" size={18} /></button>
    <span>{t('crop.page', { n, total: pdf.numPages })}</span>
    <button class="next" aria-label={t('crop.next')} title={t('crop.next')} disabled={n >= pdf.numPages} onclick={() => go(n + 1)}><Icon name="back" size={18} /></button>
  </div>

  <div class="more">
    <label>
      <span>{t('crop.whole')}</span>
      <input
        type="checkbox"
        role="switch"
        checked={isWhole}
        onchange={(e) => {
          touched = true
          whole = e.currentTarget.checked ? [...whole, n].sort((a, b) => a - b) : whole.filter((p) => p !== n)
        }}
      />
    </label>
    <label>
      <span>{t('crop.mirror')}</span>
      <input
        type="checkbox"
        role="switch"
        checked={mirror}
        onchange={(e) => {
          // The areas stay where they are on the page in view.
          const here = shown
          touched = true
          mirror = e.currentTarget.checked
          areas = mirror && n % 2 === 0 ? mirrored(here) : here
        }}
      />
    </label>
    <button class="again" onclick={() => suggest(areas.length === 2)}>{t('crop.again')}</button>
  </div>
</Dialog>

<style>
  .count { display: flex; gap: 0.25rem; padding: 0.25rem; border-radius: 14px; background: var(--fill); }
  .count button { flex: 1; min-height: 38px; padding: 0 0.6rem; border: none; border-radius: 11px; color: var(--muted); background: none; }
  .count button.on { color: color-mix(in srgb, var(--accent) 85%, var(--fg)); background: color-mix(in srgb, var(--accent) 16%, transparent); font-weight: 600; }
  .hint { margin: -0.6rem 0 0; text-align: center; color: var(--muted); font-size: 0.82rem; }

  /* Room around the page too, for the sides that are at its very edge to be taken hold of. */
  .room { display: grid; place-items: center; margin: 0 14px; }
  .page { position: relative; background: #fff; box-shadow: 0 2px 14px rgb(0 0 0 / 0.25); user-select: none; -webkit-user-select: none; }
  canvas, svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  svg { pointer-events: none; }
  svg > rect { fill: rgb(0 0 0 / 0.5); }

  .area { position: absolute; box-sizing: border-box; outline: 2px solid var(--accent); outline-offset: -1px; cursor: move; touch-action: none; }
  .area.active { z-index: 1; }
  .area:focus-visible { outline-width: 3px; }
  .area b {
    position: absolute; left: 50%; top: 50%; translate: -50% -50%; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%;
    color: var(--accent-ink, #fff); background: var(--accent); font-size: 1.05rem; opacity: 0.92; pointer-events: none;
  }
  /* What can be taken hold of is wider than what is seen. */
  .area i { --grip: 26px; position: absolute; }
  :global(html.mobile) .area i { --grip: 40px; }
  .side[data-sides='n'], .side[data-sides='s'] { left: 0; right: 0; height: var(--grip); cursor: ns-resize; }
  .side[data-sides='e'], .side[data-sides='w'] { top: 0; bottom: 0; width: var(--grip); cursor: ew-resize; }
  .corner { width: var(--grip); height: var(--grip); }
  .corner::after {
    content: ''; position: absolute; inset: 0; width: 12px; height: 12px; margin: auto; border-radius: 50%; background: var(--accent);
    box-shadow: 0 0 0 2px #fff;
  }
  [data-sides='nw'], [data-sides='se'] { cursor: nwse-resize; }
  [data-sides='ne'], [data-sides='sw'] { cursor: nesw-resize; }
  [data-sides*='n'] { top: calc(var(--grip) / -2); }
  [data-sides='s'], [data-sides='se'], [data-sides='sw'] { bottom: calc(var(--grip) / -2); }
  [data-sides='w'], [data-sides='nw'], [data-sides='sw'] { left: calc(var(--grip) / -2); }
  [data-sides='e'], [data-sides='ne'], [data-sides='se'] { right: calc(var(--grip) / -2); }

  .pager { display: flex; align-items: center; justify-content: center; gap: 0.6rem; }
  .pager span { min-width: 9.5rem; text-align: center; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
  .pager button { display: grid; place-items: center; width: 38px; height: 38px; min-height: 0; padding: 0; border: none; border-radius: 50%; background: var(--fill); }
  .pager button:disabled { opacity: 0.4; }
  .pager .next :global(svg) { rotate: 180deg; }

  .more { display: flex; flex-direction: column; gap: 0.7rem; }
  .more label { display: flex; align-items: center; justify-content: space-between; gap: 1rem; font-size: 0.92rem; }
  .again { align-self: center; min-height: 36px; padding: 0 0.9rem; border: none; border-radius: 999px; color: var(--accent); background: none; font-size: 0.88rem; }
</style>
