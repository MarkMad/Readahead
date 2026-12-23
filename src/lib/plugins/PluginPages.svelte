<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import { iconOf, openPage, pagesHere } from './plugins.svelte'

  // The plugins' pages by name, in the library on a phone: its title bar has no room for a button for each.
</script>

{#if pagesHere().length}
  <nav aria-label={t('plug.tab')}>
    {#each pagesHere() as p (`${p.plugin}/${p.id}`)}
      <button onclick={() => openPage(p)}><Icon name={iconOf(p)} size={17} /> <span>{p.name}</span></button>
    {/each}
  </nav>
{/if}

<style>
  /* One row, up to the edges of the screen, however many there are. */
  nav { display: flex; gap: 0.5rem; margin: 0 -2rem 1.1rem; padding-inline: 2rem; overflow-x: auto; scrollbar-width: none; }
  button {
    display: flex; flex-shrink: 0; align-items: center; gap: 0.5rem; max-width: 100%; padding: 0 0.95rem 0 0.8rem; border: none; border-radius: 10px;
    font-size: 0.9rem; font-weight: 600; background: color-mix(in srgb, var(--fg) 6%, transparent);
  }
  button:active { background: color-mix(in srgb, var(--fg) 12%, transparent); }
  button :global(svg) { flex-shrink: 0; color: var(--accent); }
  span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
