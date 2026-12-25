<script lang="ts">
  import { onMount } from 'svelte'
  import { fade } from 'svelte/transition'
  import { t } from '../i18n'
  import { openLink } from '../platform/links'
  import BarBack from '../ui/BarBack.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { animDuration } from '../ui/motion'
  import TitleBar from '../ui/TitleBar.svelte'
  import { settings } from '../settings/settings.svelte'
  import { camera, closeCamera } from './camera.svelte'
  import Viewfinder from './Viewfinder.svelte'
  import CommandPalette from './CommandPalette.svelte'
  import { askPlugin, closeDialog, closePage, closePanel, frameOf, libraryView, pluginKey, plugins, runPlugins } from './plugins.svelte'
  import { reading } from './reading'
  import { recorder } from './recorder.svelte'

  // Where a window's plugins live, for as long as the window does, and what they put over the app: a panel, a page, the
  // library shown their way, a dialog, a notice, the list of commands, a link to open. A frame that is moved in the page starts again, so the
  // plugins' frames stay where they are and are only laid over the place for them, whose edges and titles are the app's.
  let place: HTMLElement
  onMount(() => runPlugins(place))

  const panel = $derived(plugins.panel)
  const page = $derived(plugins.page)
  const dialog = $derived(plugins.dialog)
  /** The title stays while the panel slides out. */
  let last = $state({ name: '', from: '' })
  $effect(() => {
    if (panel) last = { name: panel.name, from: panel.from }
  })

  let win = $state({ width: innerWidth, height: innerHeight })
  const HEAD = 52
  /** Where the dialog is: in the middle, as tall as what is in it, up to most of the window. */
  const card = $derived.by(() => {
    if (!dialog) return null
    const width = Math.min(dialog.width, win.width - 32)
    const height = Math.min(Math.max(dialog.height, 60), win.height * 0.85 - HEAD)
    return { width, height, left: (win.width - width) / 2, top: (win.height - height - HEAD) / 2 }
  })

  $effect(() => {
    const inPanel = panel && frameOf(panel.plugin)
    const inPage = page && frameOf(page.plugin)
    const inDialog = dialog && frameOf(dialog.plugin)
    const inLibrary = libraryView.shown && frameOf(libraryView.shown.plugin)
    const withCamera = camera.on && frameOf(camera.on.plugin)
    const at = libraryView.place
    for (const frame of place.querySelectorAll('iframe')) {
      frame.classList.toggle('camera', frame === withCamera)
      if (frame === withCamera) {
        frame.style.cssText = ''
        continue
      }
      frame.classList.toggle('dialog', frame === inDialog)
      frame.classList.toggle('page', frame === inPage && frame !== inDialog)
      frame.classList.toggle('panel', frame === inPanel && frame !== inDialog)
      const library = frame === inLibrary && ![inDialog, inPage, inPanel].includes(frame)
      frame.classList.toggle('library', library)
      frame.style.cssText =
        frame === inDialog && card
          ? `left: ${card.left}px; top: ${card.top + HEAD}px; width: ${card.width}px; height: ${card.height}px`
          : library && at
            ? `left: ${at.left}px; top: ${at.top}px; width: ${at.width}px; height: ${at.height}px`
            : ''
    }
  })
  // The keyboard goes with what has just opened, once there is something in the frame to take it: one that is focused
  // while it loads loses it.
  $effect(() => {
    const top = dialog ?? page ?? panel ?? libraryView.shown
    if (!top || plugins.status[top.plugin] !== 'on') return
    const frame = frameOf(top.plugin)
    if (document.activeElement === frame) frame?.blur()
    frame?.focus()
  })

  /**
   * Back: the plugin may have something of its own open, which goes first. It cannot keep the reader there: without an
   * answer, or the second time in a row, what the app has open is closed.
   */
  let lastBack = 0
  async function back() {
    const [plugin, what] = camera.on ? [camera.on.plugin, 'cameraBack'] : [page?.plugin, 'pageBack']
    if (!plugin) return
    const isAgain = performance.now() - lastBack < 500
    lastBack = performance.now()
    const late = new Promise<false>((done) => setTimeout(() => done(false), 700))
    if (!isAgain && (await Promise.race([askPlugin(plugin, what).catch(() => false), late]))) return
    if (what === 'pageBack') plugins.page?.plugin === plugin && closePage()
    else if (camera.on?.plugin === plugin) closeCamera()
  }

  function keydown(e: KeyboardEvent) {
    if (plugins.link) return
    if (camera.on) {
      if (e.key === 'Escape') void back()
      e.stopImmediatePropagation()
      return
    }
    if (e.key !== 'Escape') {
      // Under a page there is still the library or a book: its keys are not for now.
      if (page && !dialog && !plugins.palette && !/^F\d/.test(e.key)) (pluginKey(e), e.stopImmediatePropagation())
      return
    }
    // With a book open the reader's own Escape closes the panel, as it does the notes.
    if (dialog) closeDialog()
    else if (page && !plugins.palette) void back()
    else if (panel && !reading() && !plugins.palette && !document.querySelector('[aria-modal="true"]')) closePanel()
    else return
    e.stopImmediatePropagation()
  }
</script>

<svelte:window onkeydowncapture={keydown} onkeydown={pluginKey} onresize={() => (win = { width: innerWidth, height: innerHeight })} />

{#snippet listening(plugin: string | undefined)}
  {#if recorder.plugin && recorder.plugin === plugin}<em class="listening" role="status">{t('plug.recording')}</em>{/if}
{/snippet}

<div class="frames" class:still={!settings.animations} bind:this={place}></div>

<aside class:open={!!panel} class:still={!settings.animations} inert={!panel} aria-label={last.name}>
  <header>
    <h2>{last.name}</h2>
    {#if last.from !== last.name}<span>{last.from}</span>{/if}
    {@render listening(panel?.plugin)}
    <button class="ghost nav" onclick={closePanel} title={t('ui.close')} aria-label={t('ui.close')}><Icon name="close" size={18} /></button>
  </header>
</aside>

{#if page}
  {#snippet leading()}<BarBack onclick={back}>{page.name}</BarBack>{@render listening(page.plugin)}{/snippet}
  <div class="sheet" role="dialog" aria-modal="true" aria-label={page.name}><TitleBar brand={false} divider={false} {leading} /></div>
{/if}

{#if dialog && card}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="backdrop" onclick={closeDialog} transition:fade={{ duration: animDuration(150) }}></div>
  <div
    class="card"
    role="dialog"
    aria-modal="true"
    aria-label={dialog.title}
    style="left: {card.left}px; top: {card.top}px; width: {card.width}px; height: {card.height + HEAD}px"
  >
    <header>
      <h2>{dialog.title}</h2>
      <span>{dialog.from}</span>
      {@render listening(dialog.plugin)}
      <button class="ghost nav" onclick={closeDialog} title="{t('ui.close')} (Esc)" aria-label={t('ui.close')}><Icon name="close" size={18} /></button>
    </header>
  </div>
{/if}

{#if plugins.palette}<CommandPalette />{/if}

{#if camera.on}<Viewfinder />{/if}

{#if plugins.link}
  {@const link = plugins.link}
  <ConfirmDialog
    title={t('plug.linkTitle')}
    message={t('plug.linkText', { name: link.from, url: link.url })}
    confirmLabel={t('plug.open')}
    danger={false}
    onConfirm={() => ((plugins.link = null), openLink(link.url))}
    onCancel={() => (plugins.link = null)}
  />
{/if}

{#if plugins.notice}
  <div class="notice" role="status"><strong>{plugins.notice.from}</strong> {plugins.notice.message}</div>
{/if}

<style>
  /* Under the title bar, which is taller on a phone. The reader's may have a row of tabs under it as well. */
  aside, .frames { --bar: calc(46px + env(safe-area-inset-top)); --reader-bar: calc(var(--bar) + var(--tab-row, 0px) + var(--pane-tabs, 0px)); }
  :global(html.mobile) aside, :global(html.mobile) .frames { --bar: calc(52px + env(safe-area-inset-top)); }
  /* As the reader's own side panels (reader/SidePanel.svelte). */
  aside {
    position: fixed; top: var(--reader-bar); right: 0; bottom: 0; z-index: 12; width: min(340px, 90%);
    display: flex; flex-direction: column; background: var(--bg);
    border-left: 1px solid color-mix(in srgb, var(--muted) 28%, transparent); box-shadow: -12px 0 32px rgb(0 0 0 / 0.14);
    transform: translateX(100%); visibility: hidden;
    transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s 220ms;
  }
  aside.open { transform: none; visibility: visible; transition-delay: 0s; }
  aside.still { transition: none; }
  header { display: flex; align-items: center; gap: 0.5rem; height: 44px; flex-shrink: 0; padding: 0 0.4rem 0 1rem; }
  h2 { margin: 0; font-size: 1rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  header span { flex: 1; min-width: 0; color: var(--muted); font-size: 0.78rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  header button { margin-left: auto; flex-shrink: 0; }
  /* The microphone is on: said by the app, where a plugin cannot draw. */
  .listening { display: inline-flex; align-items: center; gap: 0.4rem; flex-shrink: 0; font-style: normal; font-size: 0.78rem; font-weight: 600; color: var(--danger); }
  .listening::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: currentColor; animation: listening 1.4s ease-in-out infinite; }
  :global(html.no-motion) .listening::before { animation: none; }
  @keyframes listening { 50% { opacity: 0.3; } }
  /* The frames: out of sight, or over the panel (under its header) or the dialog's card (under its title). */
  .frames { display: contents; }
  .frames > :global(iframe) {
    position: fixed; top: calc(var(--reader-bar) + 44px); right: 0; z-index: 13; width: min(339px, 90%); height: calc(100% - var(--reader-bar) - 44px - env(safe-area-inset-bottom)); border: none;
    transform: translateX(100%); visibility: hidden; transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s 220ms;
  }
  .frames > :global(iframe.panel) { transform: none; visibility: visible; transition-delay: 0s; }
  .frames > :global(iframe.dialog) { right: auto; z-index: 98; transform: none; visibility: visible; transition: none; border-radius: 0 0 18px 18px; }
  /* A page: the whole window under the title bar, which stays the app's. */
  .sheet { position: fixed; inset: 0; z-index: 90; padding-top: env(safe-area-inset-top); background: var(--bg); }
  .frames > :global(iframe.page) {
    top: var(--bar); z-index: 91; width: 100%; height: calc(100% - var(--bar) - env(safe-area-inset-bottom));
    transform: none; visibility: visible; transition: none; animation: page 240ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  /* The whole window, over what the camera sees: both sides have to be light, or the frame is not see-through. */
  .frames > :global(iframe.camera) {
    inset: 0; z-index: 91; width: 100%; height: 100%; color-scheme: light; transform: none; visibility: visible; transition: none; animation: none; border-radius: 0;
  }
  /* The library: under everything the app puts over its own. */
  .frames > :global(iframe.library) {
    right: auto; z-index: 1; transform: none; visibility: visible; transition: none; animation: library 260ms ease-out;
  }
  @keyframes library { from { opacity: 0; } }
  @keyframes page { from { opacity: 0; transform: translateX(48px); } }
  .frames.still > :global(iframe) { transition: none; animation: none; }
  .backdrop { position: fixed; inset: 0; z-index: 96; background: rgb(0 0 0 / 0.45); }
  .card {
    position: fixed; z-index: 97; overflow: hidden; border-radius: 18px; background: var(--bg); color: var(--fg);
    box-shadow: 0 18px 50px rgb(0 0 0 / 0.35), 0 0 0 1px color-mix(in srgb, var(--muted) 25%, transparent);
  }
  .card header { height: 52px; padding: 0 0.6rem 0 1.25rem; }
  .notice {
    position: fixed; left: 1rem; right: 1rem; bottom: 2.6rem; z-index: 95; margin: 0 auto; width: fit-content; max-width: 28rem;
    padding: 0.45rem 0.9rem; border-radius: 18px; font-size: 0.82rem; line-height: 1.35; overflow-wrap: anywhere;
    background: color-mix(in srgb, var(--fg) 11%, var(--bg)); color: var(--fg); pointer-events: none;
    box-shadow: 0 6px 18px rgb(0 0 0 / 0.2), 0 0 0 1px color-mix(in srgb, var(--fg) 8%, transparent);
    animation: up 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .notice strong { margin-right: 0.3rem; color: var(--muted); font-weight: 600; }
  @keyframes up { from { opacity: 0; translate: 0 12px; } }
</style>
