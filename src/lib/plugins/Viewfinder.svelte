<script lang="ts">
  import { onMount } from 'svelte'
  import { fade } from 'svelte/transition'
  import { t } from '../i18n'
  import { keepScreenOn } from '../platform/keepAwake'
  import { animDuration } from '../ui/motion'
  import { camera, useFilm } from './camera.svelte'

  // What the camera sees, behind the page of the plugin that has it open: that is see-through, and has the buttons. The dot
  // is the app's, over everything: a plugin cannot use the camera in secret.
  let video: HTMLVideoElement
  const place = $derived(camera.on?.place)

  $effect(() => {
    video.srcObject = camera.on?.stream ?? null
  })
  onMount(() => {
    useFilm(video)
    const rest = keepScreenOn(-1)
    return () => {
      useFilm(null)
      rest()
    }
  })
</script>

<div class="view" out:fade={{ duration: animDuration(120) }}>
  <!-- svelte-ignore a11y_media_has_caption -->
  <video
    bind:this={video}
    autoplay
    playsinline
    muted
    class:placed={!!place}
    style:left="{place?.left ?? 0}px"
    style:top="{place?.top ?? 0}px"
    style:width="{place?.width ?? 0}px"
    style:height="{place?.height ?? 0}px"
  ></video>
</div>
<div class="dot" role="status" aria-label={t('plug.camera.on')}></div>

<style>
  /* The padding is what the plugin is told of the window's edges (camera.svelte.ts). */
  .view {
    position: fixed; inset: 0; z-index: 90; background: #000;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  }
  video { position: absolute; object-fit: cover; opacity: 0; }
  video.placed { opacity: 1; transition: opacity 180ms ease; }
  .dot { position: fixed; top: calc(env(safe-area-inset-top) + 5px); left: 50%; z-index: 99; width: 6px; height: 6px; margin-left: -3px; border-radius: 50%; background: #ff3b30; pointer-events: none; }
</style>
