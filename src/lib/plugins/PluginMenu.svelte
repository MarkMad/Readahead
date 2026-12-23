<script lang="ts">
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import { bookMenu, menuAction, toggleMenuAtButton } from '../ui/menuState.svelte'
  import { iconOf, kindOf, keysOf, plugins, runCommand, usable } from './plugins.svelte'

  // Everything the plugins offer here behind one button with an arrow: their pages, then their panels and commands.
  // `bar`: in a title bar, where it is only an icon.
  let { bar = false }: { bar?: boolean } = $props()
  const all = $derived(usable())
  const isPage = (x: (typeof all)[number]) => plugins.pages.includes(x)
</script>

{#if all.length}
  <button class={bar ? 'ghost bar' : 'named'} aria-haspopup="menu" aria-expanded={bookMenu.id === 'plugins'} aria-label={t('plug.tab')} title={t('plug.tab')} onclick={(e) => toggleMenuAtButton('plugins', e)}>
    <Icon name="puzzle" size={bar ? 20 : 18} />{#if !bar}<span>{t('plug.tab')}</span>{/if}<Icon name="chevronDown" size={13} />
  </button>
{/if}

{#if bookMenu.id === 'plugins'}
  <Menu>
    {#each all as x, i (`${x.plugin}/${kindOf(x)}/${x.id}`)}
      {#if i && !isPage(x) && isPage(all[i - 1]!)}<hr />{/if}
      <button role="menuitem" onclick={menuAction(() => runCommand(x))}>
        <Icon name={iconOf(x)} />
        <span class="name">{x.name}{#if x.from !== x.name}<small>{x.from}</small>{/if}</span>
        {#if x.hotkey && !isMobile}<kbd>{keysOf(x.hotkey)}</kbd>{/if}
      </button>
    {/each}
  </Menu>
{/if}

<style>
  .named {
    display: flex; flex-shrink: 0; align-items: center; gap: 0.45rem; height: 36px; padding: 0 0.85rem; border: none; border-radius: 999px;
    font-size: 0.85rem; font-weight: 550; color: var(--fg); background: color-mix(in srgb, var(--fg) 7%, transparent);
  }
  .bar { gap: 0.15rem; width: auto; padding: 0 0.45rem; }
  .named > :global(svg:last-child), .bar > :global(svg:last-child) { width: 13px; height: 13px; color: var(--muted); transition: rotate 150ms ease; }
  [aria-expanded='true'] > :global(svg:last-child) { rotate: 180deg; }
  .named[aria-expanded='true'] { background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .name { display: flex; flex: 1; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
  small { color: var(--muted); font-size: 0.78rem; }
  kbd { flex-shrink: 0; color: var(--muted); font: inherit; font-size: 0.75rem; }
  /* Beside the library's search (SearchBox), and as tall. */
  :global(html.mobile) .named { height: 46px; font-size: 0.95rem; }
</style>
