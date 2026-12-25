<script lang="ts">
  import { onMount } from 'svelte'
  import { fade } from 'svelte/transition'
  import { t } from '../i18n'
  import { keepScreenOn } from '../platform/keepAwake'
  import Icon from '../ui/Icon.svelte'
  import { animDuration } from '../ui/motion'
  import { camera, closeCamera, otherCamera, setLight, takePhoto } from './camera.svelte'

  // What the camera sees, over the whole window, with a button to take it: for a plugin that may take photos. It is the
  // app's own, so a plugin gets only what the reader takes. Escape closes it (PluginHost.svelte).
  let video: HTMLVideoElement
  let shutter: HTMLButtonElement
  let flashes = $state(0)
  /** Kept while it fades out. */
  let shown = $state(camera.on!)
  $effect(() => {
    if (camera.on) shown = camera.on
  })

  $effect(() => {
    video.srcObject = camera.on?.stream ?? null
  })
  onMount(() => {
    shutter.focus()
    return keepScreenOn(-1)
  })

  // ---- What becomes of the last photo. It is large at first, over what the camera sees, and then makes room for the next.
  const WAIT_MS = 9000
  const LARGE_MS = 5000
  const DONE_MS = 1300
  const preview = $derived(shown.preview)
  const isDone = $derived(!!preview?.seen.length && preview.seen.every((s) => s.part >= 1))
  const isMarked = $derived(!!preview?.seen.some((s) => s.marks.length))
  let small = $state(false)
  /** The reader has pressed it: it stays as they have it, until the next photo. */
  let chosen = $state(false)
  $effect(() => {
    void preview?.number
    small = chosen = false
  })
  $effect(() => {
    if (!preview?.seen.length || chosen || small) return
    const timer = setTimeout(() => (small = true), isDone ? DONE_MS : isMarked ? LARGE_MS : WAIT_MS)
    return () => clearTimeout(timer)
  })
  const percent = (v: number) => `${(v * 100).toFixed(2)}%`

  async function take() {
    if (camera.busy) return
    flashes++
    await takePhoto(video).catch((e) => console.warn('No photo was taken:', e))
  }
</script>

<div class="camera" role="dialog" aria-modal="true" aria-label={shown.title} out:fade={{ duration: animDuration(150) }}>
  <!-- svelte-ignore a11y_media_has_caption -->
  <video bind:this={video} autoplay playsinline muted></video>
  {#key flashes}{#if flashes}<div class="flash"></div>{/if}{/key}

  <header>
    <button onclick={closeCamera} title="{t('ui.close')} (Esc)" aria-label={t('ui.close')}><Icon name="close" size={22} /></button>
    <div><h2>{shown.title}</h2>{#if shown.hint}<p>{shown.hint}</p>{/if}</div>
    {#if shown.hasLight}
      <button class:lit={shown.light} aria-pressed={shown.light} onclick={() => setLight(!shown.light)} title={t('cam.light')} aria-label={t('cam.light')}><Icon name="bolt" size={22} /></button>
    {/if}
    {#if shown.others}
      <button onclick={otherCamera} title={t('cam.other')} aria-label={t('cam.other')}><Icon name="cameraSwap" size={22} /></button>
    {/if}
  </header>

  {#if preview}
    <div class="dim" class:small></div>
    <button class="preview" class:small onclick={() => ((small = !small), (chosen = true))} aria-label={t('cam.preview')} title={t('cam.preview')}>
      {#if preview.seen.length}
        <span class="sheets">
          {#each preview.seen as seen (seen.url)}
            <span class="sheet">
              <img src={seen.url} alt="" />
              {#each seen.marks as m}<i class:weak={m.weak} style:left={percent(m.x0)} style:top={percent(m.y0)} style:width={percent(m.x1 - m.x0)} style:height={percent(m.y1 - m.y0)}></i>{/each}
              {#if seen.part < 1}<span class="part" style:width={percent(seen.part)}></span>{/if}
            </span>
          {/each}
        </span>
      {:else}
        <span class="sheet waits"><img src={preview.photo} alt="" /></span>
      {/if}
      {#if preview.note}<span class="note" role="status">{preview.note}</span>{/if}
    </button>
  {/if}

  <footer>
    <div class="taken" role="status">
      {#if shown.last}<img src={shown.last} alt="" /><span aria-label={t('cam.taken', { n: shown.taken })}>{shown.taken}</span>{/if}
    </div>
    <button class="shutter" class:busy={camera.busy} bind:this={shutter} onclick={take} title={t('cam.take')} aria-label={t('cam.take')}></button>
    <div class="end">{#if shown.taken}<button class="done" onclick={closeCamera}>{t('edit.done')}</button>{/if}</div>
  </footer>
</div>

<style>
  .camera {
    position: fixed; inset: 0; z-index: 99; display: flex; flex-direction: column; justify-content: space-between; color: #fff; background: #000;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  }
  /* All of what will be in the photo, and nothing that will not. */
  video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .flash { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; animation: flash 260ms ease-out; }
  @keyframes flash { from { opacity: 0.75; } }
  :global(html.no-motion) .flash { animation: none; }
  header, footer { position: relative; z-index: 1; display: flex; align-items: center; gap: 0.3rem; padding: 0.6rem; }
  header { background: linear-gradient(rgb(0 0 0 / 0.6), transparent); padding-bottom: 1.4rem; }
  footer { display: grid; grid-template-columns: 1fr auto 1fr; padding: 1.6rem 1.2rem 1.2rem; background: linear-gradient(transparent, rgb(0 0 0 / 0.6)); }
  header div { flex: 1; min-width: 0; padding: 0 0.3rem; }
  h2 { margin: 0; font-size: 1rem; }
  p { margin: 0.1rem 0 0; font-size: 0.82rem; color: rgb(255 255 255 / 0.8); }
  header button { display: grid; place-items: center; flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: none; border-radius: 50%; color: #fff; background: rgb(0 0 0 / 0.35); }
  header button:hover { background: rgb(255 255 255 / 0.18); }
  header button.lit { color: #000; background: #ffd85e; }
  /* Under the bar at the top. Small, it is in the corner: beside what the camera sees where there is room. */
  .preview {
    position: absolute; top: calc(env(safe-area-inset-top) + 4.4rem); left: 50%; z-index: 1; padding: 0; border: none; border-radius: 10px; color: #fff; background: none;
    transform: translateX(-50%); transform-origin: top left; transition: left 320ms cubic-bezier(0.3, 0.8, 0.3, 1), transform 320ms cubic-bezier(0.3, 0.8, 0.3, 1);
    animation: comes 220ms ease-out;
  }
  .dim { position: absolute; inset: 0; background: rgb(0 0 0 / 0.55); pointer-events: none; transition: opacity 320ms ease; animation: comes 220ms ease-out; }
  .dim.small { opacity: 0; }
  .preview.small { left: calc(env(safe-area-inset-left) + 0.8rem); transform: scale(0.34); }
  @keyframes comes { from { opacity: 0; } }
  .sheets { display: flex; gap: 6px; }
  .sheet { position: relative; display: block; overflow: hidden; border-radius: 8px; background: #fff; box-shadow: 0 10px 36px rgb(0 0 0 / 0.6); }
  .sheet img { display: block; max-width: 88vw; max-height: 56vh; }
  .sheets:has(.sheet + .sheet) img { max-width: 44vw; }
  /* Like a text marker over the words that were read; those that were read badly are underlined, too. */
  .sheet i { position: absolute; border-radius: 2px; background: rgb(255 214 10 / 0.5); mix-blend-mode: multiply; transform-origin: left; animation: marks 240ms ease-out; }
  .sheet i.weak { background: rgb(255 92 60 / 0.45); box-shadow: 0 2px 0 rgb(220 40 20); }
  @keyframes marks { from { transform: scaleX(0); } }
  .part { position: absolute; left: 0; bottom: 0; height: 4px; background: var(--accent); transition: width 200ms linear; }
  .waits::after { content: ''; position: absolute; inset: 0 0 auto; height: 28%; background: linear-gradient(transparent, rgb(255 255 255 / 0.55)); border-bottom: 2px solid #fff; animation: scans 1.3s ease-in-out infinite alternate; }
  @keyframes scans { from { transform: translateY(-100%); } to { transform: translateY(357%); } }
  .note { position: absolute; left: 50%; bottom: 0.8rem; width: max-content; max-width: 92%; padding: 0.35rem 0.8rem; border-radius: 999px; font-size: 0.85rem; font-weight: 600; background: rgb(190 40 20 / 0.95); transform: translateX(-50%); }
  .small .note { font-size: 1.7rem; border-radius: 14px; }
  :global(html.no-motion) .preview, :global(html.no-motion) .sheet i, :global(html.no-motion) .waits::after { animation: none; transition: none; }
  .taken { display: flex; align-items: center; gap: 0.6rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  .taken img { width: 44px; height: 44px; object-fit: cover; border-radius: 8px; box-shadow: 0 0 0 1.5px rgb(255 255 255 / 0.8); }
  .shutter { width: 72px; height: 72px; border: 4px solid #fff; border-radius: 50%; padding: 4px; background: #fff; background-clip: content-box; transition: transform 120ms ease, opacity 120ms ease; }
  .shutter:hover { border-color: #fff; }
  .shutter:active { transform: scale(0.92); }
  .shutter.busy { opacity: 0.5; }
  .shutter:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
  .end { text-align: right; }
  .done { padding: 0.55rem 1.1rem; border: none; border-radius: 999px; font-weight: 600; color: #000; background: #fff; }
  .done:hover { color: #000; background: rgb(255 255 255 / 0.85); }
</style>
