<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import Sheet from '../ui/Sheet.svelte'
  import { iconOf, plugins, runSource } from '../plugins/plugins.svelte'

  // Phones: the ways to add books, in a sheet that comes up from the bottom (ui/Sheet.svelte).
  let { onFiles, onLink, onCatalogs, onClose }: { onFiles: () => void; onLink: () => void; onCatalogs: () => void; onClose: () => void } = $props()
</script>

<Sheet label={t('add.title')} {onClose}>
  <div class="body">
    <h2>{t('add.title')}</h2>
    <button onclick={onFiles}>
      <span class="round"><Icon name="upload" size={22} /></span>
      <span class="words">
        <span>{t('add.import')}</span>
        <small>{t('add.importAbout')}</small>
      </span>
    </button>
    <button onclick={onLink}>
      <span class="round"><Icon name="link" size={22} /></span>
      <span class="words">
        <span>{t('add.link')}</span>
        <small>{t('add.linkAbout')}</small>
      </span>
    </button>
    <button onclick={onCatalogs}>
      <span class="round"><Icon name="globe" size={22} /></span>
      <span class="words">
        <span>{t('add.catalogs')}</span>
        <small>{t('add.catalogsAbout')}</small>
      </span>
    </button>
    {#each plugins.sources as s (`${s.plugin}/${s.id}`)}
      <button onclick={() => (onClose(), runSource(s))}>
        <span class="round"><Icon name={iconOf(s)} size={22} /></span>
        <span class="words">
          <span>{s.name}</span>
          <small>{s.about || s.from}</small>
        </span>
      </button>
    {/each}
  </div>
</Sheet>

<style>
  .body { padding-bottom: 0.6rem; -webkit-user-select: none; user-select: none; }
  h2 { margin: 0; padding: 0.2rem 1.5rem 0.6rem; font-size: 0.85rem; font-weight: 600; color: var(--muted); }
  button {
    display: flex; align-items: center; gap: 1rem; width: 100%; height: auto; padding: 0.7rem 1.5rem; border: none;
    border-radius: 0; text-align: left; font-size: 1.05rem; color: var(--fg); background: none;
    -webkit-tap-highlight-color: transparent;
  }
  button:hover { color: var(--fg); }
  button:active { background: color-mix(in srgb, var(--fg) 9%, transparent); }
  .round { display: grid; place-items: center; flex-shrink: 0; width: 44px; height: 44px; border-radius: 50%; color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .words { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; }
  small { color: var(--muted); font-size: 0.8rem; }
</style>
