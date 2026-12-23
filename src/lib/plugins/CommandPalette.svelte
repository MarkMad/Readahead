<script lang="ts">
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import Icon from '../ui/Icon.svelte'
  import { toBody } from '../ui/motion'
  import { iconOf, kindOf, plugins, runCommand, usable } from './plugins.svelte'

  // What the plugins can do here, as a list to type in (Ctrl+P): their panels, then their commands.
  let query = $state('')
  let at = $state(0)
  const found = $derived.by(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return usable().filter((c) => words.every((w) => `${c.name} ${c.from}`.toLowerCase().includes(w)))
  })
  $effect(() => {
    void query
    at = 0
  })

  const close = () => (plugins.palette = false)
  let list: HTMLElement

  function keydown(e: KeyboardEvent) {
    e.stopPropagation() // not the page under it
    if (e.key === 'Escape' || (e.ctrlKey && e.key.toLowerCase() === 'p')) close()
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (found.length) at = (at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length
      list.children[at]?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter') {
      if (found[at]) runCommand(found[at])
    } else return
    e.preventDefault()
  }

  /** 'ctrl+shift+b' as it is written on the keys. */
  const keys = (h: string) => h.split('+').map((k) => k.replace('arrow', '')).map((k) => k[0]!.toUpperCase() + k.slice(1)).join(' ')
</script>

<div class="layer" {@attach toBody}>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="backdrop" onclick={close}></div>
  <div class="palette" role="dialog" aria-modal="true" aria-label={t('plug.tab')} tabindex="-1" onkeydown={keydown}>
    <!-- svelte-ignore a11y_autofocus (it is opened to type in) -->
    <input
      type="text"
      autofocus
      placeholder={t('plug.find')}
      aria-label={t('plug.find')}
      role="combobox"
      aria-expanded="true"
      aria-controls="plugin-commands"
      aria-activedescendant={found[at] ? `plugin-command-${at}` : undefined}
      bind:value={query}
    />
    <div class="list" id="plugin-commands" role="listbox" bind:this={list}>
      {#each found as c, i (`${c.plugin}/${kindOf(c)}/${c.id}`)}
        <button id="plugin-command-{i}" role="option" aria-selected={i === at} class:at={i === at} tabindex="-1" onpointermove={() => (at = i)} onclick={() => runCommand(c)}>
          <Icon name={iconOf(c)} size={17} />
          <span class="name">{c.name}</span>
          <span class="from">{c.from}</span>
          {#if c.hotkey && !isMobile}<kbd>{keys(c.hotkey)}</kbd>{/if}
        </button>
      {/each}
    </div>
    {#if !found.length}<p>{t('plug.noMatch')}</p>{/if}
  </div>
</div>

<style>
  .layer { display: contents; }
  .backdrop { position: fixed; inset: 0; z-index: 100; background: rgb(0 0 0 / 0.35); }
  .palette {
    position: fixed; top: 14vh; left: 50%; translate: -50% 0; z-index: 101; width: min(520px, calc(100% - 2rem)); max-height: 60vh;
    display: flex; flex-direction: column; overflow: hidden; border-radius: 14px; background: var(--bg); color: var(--fg);
    border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent); box-shadow: 0 18px 50px rgb(0 0 0 / 0.35);
    animation: in 140ms ease-out;
  }
  @keyframes in { from { opacity: 0; scale: 0.97; } }
  input {
    flex-shrink: 0; width: 100%; padding: 0.85rem 1.1rem; font: inherit; font-size: 1rem; color: inherit; background: none;
    border: none; border-bottom: 1px solid color-mix(in srgb, var(--muted) 22%, transparent); outline: none;
  }
  .list { overflow-y: auto; padding: 0.35rem; }
  .list:empty { display: none; }
  button { display: flex; align-items: center; gap: 0.65rem; width: 100%; padding: 0.55rem 0.75rem; border: none; border-radius: 9px; text-align: left; font-size: 0.9rem; }
  button:hover { color: var(--fg); }
  button.at { background: color-mix(in srgb, var(--accent) 15%, transparent); }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .from { margin-left: auto; padding-left: 0.5rem; color: var(--muted); font-size: 0.78rem; white-space: nowrap; }
  kbd {
    padding: 0.1rem 0.45rem; border-radius: 6px; font: inherit; font-size: 0.72rem; color: var(--muted); white-space: nowrap;
    background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  p { margin: 0; padding: 1.1rem; color: var(--muted); text-align: center; font-size: 0.88rem; }
</style>
