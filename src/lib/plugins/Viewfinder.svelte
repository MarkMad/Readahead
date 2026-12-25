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
  header, footer { position: relative; display: flex; align-items: center; gap: 0.3rem; padding: 0.6rem; }
  header { background: linear-gradient(rgb(0 0 0 / 0.6), transparent); padding-bottom: 1.4rem; }
  footer { display: grid; grid-template-columns: 1fr auto 1fr; padding: 1.6rem 1.2rem 1.2rem; background: linear-gradient(transparent, rgb(0 0 0 / 0.6)); }
  header div { flex: 1; min-width: 0; padding: 0 0.3rem; }
  h2 { margin: 0; font-size: 1rem; }
  p { margin: 0.1rem 0 0; font-size: 0.82rem; color: rgb(255 255 255 / 0.8); }
  header button { display: grid; place-items: center; flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: none; border-radius: 50%; color: #fff; background: rgb(0 0 0 / 0.35); }
  header button:hover { background: rgb(255 255 255 / 0.18); }
  header button.lit { color: #000; background: #ffd85e; }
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
