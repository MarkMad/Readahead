<script lang="ts">
  import { t } from '../i18n'
  import { settings, TAG_VIEWS, updateSettings } from '../settings/settings.svelte'
  import Icon from '../ui/Icon.svelte'
  import { menuAction } from '../ui/menuState.svelte'

  // How the tags over the books are laid out: a part of a menu, that of the tags (TagFilter) or a phone's View menu.
  const ICONS = { wrap: 'alignLeft', line: 'minus', collapsed: 'fold' } as const
</script>

<span class="title">{t('tags.view')}</span>
{#each TAG_VIEWS as view (view)}
  {@const on = settings.tagsView === view}
  <button role="menuitemradio" aria-checked={on} onclick={menuAction(() => updateSettings({ tagsView: view }))}>
    <Icon name={ICONS[view]} /> <span>{t(`tags.${view}`)}</span>{#if on}<Icon name="check" />{/if}
  </button>
{/each}

<style>
  .title { padding: 0.35rem 0.65rem 0.2rem; color: var(--muted); font-size: 0.75rem; font-weight: 600; }
  button span { flex: 1; }
  button[aria-checked='true'][role] { color: var(--accent); font-weight: 600; }
  button[aria-checked='true'][role] > :global(svg) { color: var(--accent); }
</style>
