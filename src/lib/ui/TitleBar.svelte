<script lang="ts">
  import { t } from '../i18n'
  import type { Snippet } from 'svelte'
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import Icon from './Icon.svelte'
  import logo from '../../assets/logo.svg'
  import { FULLSCREEN_KEYS, fullscreen, toggleFullscreen } from '../platform/fullscreen.svelte'
  import { isMobile, isWeb } from '../platform/platform'
  import { bar } from './barHeight.svelte'

  let {
    title = '',
    brand = true,
    divider = true,
    fullscreenButton = true,
    leading,
    actions,
    middle,
    below,
    reveal = false,
    overlay = false,
    onenter,
    onleave,
  }: {
    title?: string
    /** Show the app's logo and name at the left (a page that shows them itself turns this off). */
    brand?: boolean
    /** Draw a line under the bar (a page whose content starts with its own header can do without). */
    divider?: boolean
    /** Show the full screen button (the reader has it in its settings instead). */
    fullscreenButton?: boolean
    leading?: Snippet
    actions?: Snippet
    /** Fills the space between `leading` and `actions` instead of the title. */
    middle?: Snippet
    /** A row of its own under the bar (the tabs, where the bar has no room for them). */
    below?: Snippet
    /** With `overlay`: show the bar now (the reader's controls are up). */
    reveal?: boolean
    /** Keep the bar off the page until `reveal` (the reader: it comes up with the other controls). The library's bar
     *  always shows, in full screen too. */
    overlay?: boolean
    /** The pointer came over the bar, and left it. */
    onenter?: (e: PointerEvent) => void
    onleave?: () => void
  } = $props()

  // Only Windows runs undecorated (src-tauri/tauri.windows.conf.json);
  // macOS and Linux keep their native title bars.
  const custom = !isWeb && navigator.userAgent.includes('Windows')
  const win = getCurrentWindow()
  let maximized = $state(false)

  let height = $state(0)
  $effect(() => {
    if (overlay && height) bar.height = height
  })

  $effect(() => {
    if (!custom) return
    const sync = async () => (maximized = await win.isMaximized())
    sync()
    const unlisten = win.onResized(sync)
    return () => {
      unlisten.then((f) => f())
    }
  })
</script>

<!-- svelte-ignore a11y_no_static_element_interactions (the handler only reports the pointer leaving) -->
<div class="shell" class:overlay class:reveal onpointerenter={onenter} onpointerleave={onleave} bind:offsetHeight={height}>
  <div class={custom ? 'titlebar' : 'toolbar'} class:maximized={custom && maximized} class:divider data-tauri-drag-region={custom ? '' : undefined}>
    {#if leading}<div class="leading">{@render leading()}</div>{/if}
    {#if custom && brand}
      <img class="logo" src={logo} alt="" data-tauri-drag-region />
      <!-- The app name shows only where there is no book title to show instead. -->
      {#if !title}<span class="app" data-tauri-drag-region>Readahead</span>{/if}
    {/if}
    {#if middle}
      <div class="middle">{@render middle()}</div>
    {:else}
      <span class="title" data-tauri-drag-region={custom ? '' : undefined}>{title}</span>
    {/if}
    <div class="actions">{@render actions?.()}</div>
    {#if fullscreenButton && (custom || !isMobile)}
      <button class="ghost nav" onclick={toggleFullscreen} title="{fullscreen.on ? t('ui.exitFullScreen') : t('ui.fullScreen')} ({FULLSCREEN_KEYS})" aria-label={t('ui.fullScreen')}>
        <Icon name={fullscreen.on ? 'exitFullscreen' : 'fullscreen'} />
      </button>
    {/if}
    {#if custom}
      <div class="controls">
        <button aria-label={t('ui.minimize')} onclick={() => win.minimize()}>
          <Icon name="minimize" />
        </button>
        <button aria-label={maximized ? t('ui.restore') : t('ui.maximize')} onclick={() => win.toggleMaximize()}>
          <Icon name={maximized ? 'restore' : 'maximize'} />
        </button>
        <button class="close" aria-label={t('ui.close')} onclick={() => win.close()}>
          <Icon name="close" />
        </button>
      </div>
    {/if}
  </div>
  {#if below}{@render below()}{/if}
</div>

<style>
  .shell { flex-shrink: 0; }
  /* On a phone the bar is only up while `reveal` is set: no hover or focus rules, since a touch leaves both stuck. */
  .shell.overlay {
    position: fixed; top: 0; left: 0; right: 0; z-index: 60; background: var(--bg);
    padding-top: env(safe-area-inset-top);
    transform: translateY(-100%); transition: transform 160ms ease;
  }
  :global(html.full) .shell.overlay { padding: var(--bar-top) var(--bar-right) 0 var(--bar-left); }
  .shell.overlay.reveal { transform: none; box-shadow: 0 6px 20px rgb(0 0 0 / 0.12); }
  /* With a mouse, resting on the bar keeps it up. */
  @media (hover: hover) { .shell.overlay:hover { transform: none; box-shadow: 0 6px 20px rgb(0 0 0 / 0.12); } }
  :global(.ghost.nav) { width: 36px; padding: 0; justify-content: center; }
  .titlebar,
  .toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    height: 46px;
    flex-shrink: 0;
    padding-left: 0.75rem;
    user-select: none;
  }
  .divider { border-bottom: 1px solid color-mix(in srgb, var(--muted) 25%, transparent); }
  .toolbar { padding-right: 0.75rem; }
  .middle { display: flex; flex: 1; min-width: 0; align-items: center; padding: 0 0.35rem; }
  .logo { width: 22px; height: 22px; }
  .app { font-weight: 600; font-size: 0.92rem; }
  .title { flex: 1; min-width: 0; color: var(--muted); font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* align-items: a button shorter than the row (the outlined +) sits in the middle of it, not at the top. */
  .actions, .leading { display: flex; align-items: center; gap: 0.25rem; }
  .titlebar :global(.ghost), .toolbar :global(.ghost) { height: 36px; font-size: 0.92rem; }
  .titlebar :global(.ghost svg), .toolbar :global(.ghost svg) { width: 20px; height: 20px; }
  .leading { margin-left: -0.25rem; min-width: 0; }

  .controls { display: flex; align-self: stretch; gap: 2px; padding: 4px; }
  .controls button {
    display: grid;
    place-items: center;
    width: 46px;
    padding: 0;
    border: none;
    border-radius: 8px;
    color: var(--fg);
    background: transparent;
    transition: background-color 120ms ease, color 120ms ease;
  }
  .controls button:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--fg); }
  .controls button:active { background: color-mix(in srgb, var(--fg) 16%, transparent); }
  .controls .close:hover { background: var(--danger); color: #fff; }
  .controls .close:active { background: #c93c41; color: #fff; }

  :global(html.mobile) .toolbar :global(.ghost) { height: 44px; font-size: 1rem; }
  :global(html.mobile) .toolbar { height: 52px; padding-left: 0.4rem; padding-right: 0.4rem; gap: 0.25rem; }
  :global(html.mobile) .title { font-size: 0.95rem; }
  :global(html.mobile) .actions { gap: 0; }
</style>
