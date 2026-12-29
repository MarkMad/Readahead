<script lang="ts">
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import { bookMenu, menuAction, toggleMenuAtButton } from '../ui/menuState.svelte'
  import { iconOf, keysOf, kindOf, notHere, pagesHere, runCommand, usable, type Added } from './plugins.svelte'

  // Everything the plugins offer behind one button with an arrow: their pages, then their panels and commands. The ones
  // for a book are there in the library too, saying so: left out, a plugin seems to have none.
  // `bar`: in a title bar, where it is only an icon.
  // `onStore`: the way to the plugins that can be added, so that it is there before there are any.
  let { bar = false, onStore }: { bar?: boolean; onStore?: () => void } = $props()
  const pages = $derived(pagesHere())
  const commands = $derived(usable().filter((x) => !pages.includes(x)))
</script>

{#snippet item(x: Added, off = false)}
  <button role="menuitem" disabled={off} onclick={menuAction(() => runCommand(x))}>
    <Icon name={iconOf(x)} />
    <span class="name">{x.name}{#if off}<small>{t('plug.inBook')}</small>{:else if x.from !== x.name}<small>{x.from}</small>{/if}</span>
    {#if x.hotkey && !isMobile}<kbd>{keysOf(x.hotkey)}</kbd>{/if}
  </button>
{/snippet}

{#if usable().length || onStore}
  <button class={bar ? 'ghost bar' : 'named'} aria-haspopup="menu" aria-expanded={bookMenu.id === 'plugins'} aria-label={t('plug.tab')} title={t('plug.tab')} onclick={(e) => toggleMenuAtButton('plugins', e)}>
    <Icon name="puzzle" size={bar ? 20 : 18} />{#if !bar}<span class="word"><span>{t('plug.tab')}</span></span>{/if}<Icon name="chevronDown" size={13} />
  </button>
{/if}

{#if bookMenu.id === 'plugins'}
  <Menu>
    {#each pages as x (`${x.plugin}/${x.id}`)}{@render item(x)}{/each}
    {#if commands.length || notHere().length}
      {#if pages.length}<hr />{/if}
      <span class="title">{t('plug.commands')}</span>
      {#each commands as x (`${x.plugin}/${kindOf(x)}/${x.id}`)}{@render item(x)}{/each}
      {#each notHere() as x (`${x.plugin}/${kindOf(x)}/${x.id}`)}{@render item(x, true)}{/each}
    {/if}
    {#if onStore}
      {#if usable().length || notHere().length}<hr />{/if}
      <button role="menuitem" onclick={menuAction(onStore)}><Icon name="plus" /><span class="name">{t('plug.store')}</span></button>
    {/if}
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
  .title { padding: 0.35rem 0.65rem 0.2rem; color: var(--muted); font-size: 0.75rem; font-weight: 600; }
  button:disabled { opacity: 0.55; }
  .name { display: flex; flex: 1; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
  small { color: var(--muted); font-size: 0.78rem; }
  kbd { flex-shrink: 0; color: var(--muted); font: inherit; font-size: 0.75rem; }
  /* Beside the library's search (SearchBox), and as tall. */
  :global(html.mobile) .named { height: 46px; font-size: 0.95rem; }
  /* While something is searched for, its word folds away and the search has the room; on a narrow phone it always is, with
     the button of the statistics beside it. */
  .word { display: grid; grid-template-columns: 1fr; transition: grid-template-columns 240ms cubic-bezier(0.2, 0.8, 0.2, 1), margin 240ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 160ms ease; }
  .word > span { min-width: 0; overflow: hidden; white-space: nowrap; }
  :global(html.mobile .find:has(input:focus, input:not(:placeholder-shown))) .word { grid-template-columns: 0fr; margin-left: -0.45rem; opacity: 0; }
  @media (max-width: 480px) { :global(html.mobile .find:has(.to-stats)) .word { grid-template-columns: 0fr; margin-left: -0.45rem; opacity: 0; } }
  :global(html.no-motion) .word { transition: none; }
</style>
