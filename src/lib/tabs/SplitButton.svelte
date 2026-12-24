<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import { bookMenu, toggleMenuAtButton } from '../ui/menuState.svelte'
  import { places } from './tabs.svelte'

  // The one button for split view. What it opens is in TabView, as the button is in another row once there are more books.
</script>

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

<style>
  .split-button { flex-shrink: 0; min-width: 34px; padding: 0 0.35rem; justify-content: center; }
  .on { color: var(--accent); }
  :global(html.mobile) .split-button { height: 40px; min-width: 40px; }
</style>
