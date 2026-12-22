<script lang="ts">
  import { onMount } from 'svelte'
  import { t } from '../i18n'
  import { openLink } from '../platform/links'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { settings } from '../settings/settings.svelte'
  import CommandPalette from './CommandPalette.svelte'
  import { closePanel, frameOf, pluginKey, plugins, runPlugins } from './plugins.svelte'
  import { reading } from './reading'

  // Where a window's plugins live, for as long as the window does: their frames, all in the one panel at the right that
  // shows one of them at a time (a frame that is moved in the page starts again, so they never are), and what they put
  // over the app: a notice, the list of commands, a link to open.
  let place: HTMLElement
  onMount(() => runPlugins(place))

  const open = $derived(plugins.panel)
  /** The title stays while the panel slides out. */
  let last = $state({ name: '', from: '' })
  $effect(() => {
    if (open) last = { name: open.name, from: open.from }
  })
  $effect(() => {
    const shown = open ? frameOf(open.plugin) : null
    for (const frame of place.querySelectorAll('iframe')) frame.classList.toggle('shown', frame === shown)
    shown?.focus()
  })

  function keydown(e: KeyboardEvent) {
    // With a book open the reader's own Escape closes it, as it does the notes.
    if (e.key === 'Escape' && open && !reading() && !plugins.palette && !document.querySelector('[aria-modal="true"]')) {
      e.stopImmediatePropagation()
      closePanel()
    }
  }
</script>

<svelte:window onkeydowncapture={keydown} onkeydown={pluginKey} />

<aside class:open={!!open} class:still={!settings.animations} inert={!open} aria-label={last.name}>
  <header>
    <h2>{last.name}</h2>
    {#if last.from !== last.name}<span>{last.from}</span>{/if}
    <button class="ghost nav" onclick={closePanel} title={t('ui.close')} aria-label={t('ui.close')}><Icon name="close" size={18} /></button>
  </header>
  <div class="frames" bind:this={place}></div>
</aside>

{#if plugins.palette}<CommandPalette />{/if}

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
  /* As the reader's own side panels (reader/SidePanel.svelte), under the title bar. */
  aside {
    position: fixed; top: 46px; right: 0; bottom: 0; z-index: 12; width: min(340px, 90%);
    display: flex; flex-direction: column; background: var(--bg);
    border-left: 1px solid color-mix(in srgb, var(--muted) 28%, transparent); box-shadow: -12px 0 32px rgb(0 0 0 / 0.14);
    transform: translateX(100%); visibility: hidden;
    transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s 220ms;
  }
  aside.open { transform: none; visibility: visible; transition-delay: 0s; }
  aside.still { transition: none; }
  header { display: flex; align-items: baseline; gap: 0.5rem; padding: 0.6rem 0.4rem 0.4rem 1rem; }
  h2 { margin: 0; font-size: 1rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  header span { flex: 1; min-width: 0; color: var(--muted); font-size: 0.78rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  header button { margin-left: auto; align-self: center; flex-shrink: 0; }
  .frames { flex: 1; min-height: 0; position: relative; }
  .frames > :global(iframe) { position: absolute; inset: 0; width: 100%; height: 100%; border: none; visibility: hidden; }
  aside.open .frames > :global(iframe.shown) { visibility: visible; }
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
