<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity'
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import { bookMenu, toggleMenuAtButton } from '../ui/menuState.svelte'
  import { places, tabbed, TABS_BELOW } from './tabs.svelte'

  // The one button for split view. What it opens is in TabView, as the button is in another row once there are more books.
  // `bar`: among the buttons of the top bar, where it is only while the tabs have no row of their own (TabBar has it there).
  let { bar = false }: { bar?: boolean } = $props()
  const tabsBelow = new MediaQuery(TABS_BELOW)
</script>

{#if !bar || (tabbed() && !tabsBelow.current)}
<button
  class="ghost split-button"
  class:on={places() > 1}
  aria-haspopup="menu"
  aria-expanded={bookMenu.id === 'split'}
  aria-label={t('tab.split')}
  title={t('tab.split')}
  onclick={(e) => toggleMenuAtButton('split', e)}
>
  <Icon name="panes" size={18} />
</button>
{/if}

<style>
  .split-button { flex-shrink: 0; min-width: 34px; padding: 0 0.35rem; justify-content: center; }
  .on { color: var(--accent); }
  :global(html.mobile) .split-button { height: 40px; min-width: 40px; }
</style>
