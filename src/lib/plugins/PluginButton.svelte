<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import { closePanel, plugins, usable } from './plugins.svelte'

  // The plugins' one button in a title bar, there only when they have something to offer: it opens the list of it
  // (CommandPalette), or closes the panel on show.
  const click = () => (plugins.panel ? closePanel() : (plugins.palette = true))
</script>

{#if usable().length}
  <button class="ghost nav" class:open={!!plugins.panel} aria-pressed={!!plugins.panel} onclick={click} title="{t('plug.tab')} (Ctrl+P)" aria-label={t('plug.tab')}>
    <Icon name="puzzle" />
  </button>
{/if}
