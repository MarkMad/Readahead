<script lang="ts">
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import Icon from '../ui/Icon.svelte'
  import { closePanel, iconOf, openPage, pagesHere, plugins, usable } from './plugins.svelte'

  // The plugins in a title bar. Where there is room (`pages`), each page has a button of its own, up to three. The rest
  // of what they offer is behind one button, there only when there is something: it opens the list of it
  // (CommandPalette), or closes the panel on show. `named`: the pages are on the screen already, by name (PluginPages).
  let { pages = false, named = false }: { pages?: boolean; named?: boolean } = $props()
  const own = $derived(pages && !isMobile ? pagesHere().slice(0, 3) : [])
  const seen = $derived(named ? pagesHere() : own)
  const rest = $derived(usable().some((x) => !seen.includes(x)))
  const click = () => (plugins.panel ? closePanel() : (plugins.palette = true))
</script>

{#each own as p (`${p.plugin}/${p.id}`)}
  <button class="ghost nav" onclick={() => openPage(p)} title={p.name} aria-label={p.name}><Icon name={iconOf(p)} /></button>
{/each}
{#if rest}
  <button class="ghost nav" class:open={!!plugins.panel} aria-pressed={!!plugins.panel} onclick={click} title={isMobile ? t('plug.tab') : `${t('plug.tab')} (Ctrl+P)`} aria-label={t('plug.tab')}>
    <Icon name="puzzle" />
  </button>
{/if}
