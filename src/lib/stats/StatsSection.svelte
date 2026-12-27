<script lang="ts">
  import { onMount } from 'svelte'
  import { t } from '../i18n'
  import { settings, updateSettings } from '../settings/settings.svelte'
  import { syncNow, syncSetUp } from '../sync/sync.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import { clearSessions, setStatsSync, statsSync } from './stats.svelte'

  // Settings → Library: whether statistics are kept, shown and synced. The page itself has the rest.
  let synced = $state(true)
  let asking = $state(false)
  let said = $state('')
  onMount(() => void statsSync().then((on) => (synced = on), console.error))

  async function changeSync(on: boolean) {
    synced = on
    try {
      await setStatsSync(on)
      if (on && syncSetUp()) void syncNow()
    } catch (e) {
      said = String(e)
    }
  }
  async function clear() {
    asking = false
    try {
      await clearSessions()
      said = t('stats.deleted')
      if (syncSetUp()) void syncNow()
    } catch (e) {
      said = String(e)
    }
  }
</script>

<section>
  <h3>{t('stats.title')}</h3>
  <label class="line">
    <span>{t('stats.record')}</span>
    <input type="checkbox" role="switch" checked={settings.stats} onchange={(e) => updateSettings({ stats: e.currentTarget.checked })} />
  </label>
  <p>{t('stats.recordNote')}</p>
  <label class="line">
    <span>{t('stats.button')}</span>
    <input type="checkbox" role="switch" checked={settings.statsShown} onchange={(e) => updateSettings({ statsShown: e.currentTarget.checked })} />
  </label>
  {#if syncSetUp()}
    <label class="line">
      <span>{t('stats.sync')}</span>
      <input type="checkbox" role="switch" checked={synced} onchange={(e) => changeSync(e.currentTarget.checked)} />
    </label>
    <p>{t('stats.syncNote')}</p>
  {/if}
  <button onclick={() => (asking = true)}>{t('stats.clear')}</button>
  {#if said}<p role="status">{said}</p>{/if}
</section>

{#if asking}
  <ConfirmDialog
    title={t('stats.clear')}
    message={t('stats.clearMsg') + (syncSetUp() ? ` ${t('stats.onEveryDevice')}` : '')}
    onConfirm={clear}
    onCancel={() => (asking = false)}
  />
{/if}

<style>
  .line { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.7rem; cursor: pointer; }
  p { margin: -0.4rem 0 0.8rem; color: var(--muted); font-size: 0.78rem; }
  :global(html.mobile) p { font-size: 0.9rem; }
  p[role='status'] { margin: 0.6rem 0 0; }
  button { padding: 0.4rem 0.9rem; border: none; border-radius: 999px; font-size: 0.85rem; color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
</style>
