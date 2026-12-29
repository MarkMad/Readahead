<script lang="ts">
  import { onMount } from 'svelte'
  import { t } from '../i18n'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { backupError, exportBackup, importBackup, lastImport, pickBackup, type BackupKind } from './backup'

  // Settings → Library: everything in one file, to keep or to take to another device.
  const KINDS: { id: BackupKind; label: string; note: string }[] = [
    { id: 'zip', label: 'ZIP', note: t('bak.zipNote') },
    { id: 'sqlite', label: 'SQLite', note: t('bak.sqliteNote') },
  ]
  let kind = $state<BackupKind>('zip')
  let busy = $state<'export' | 'import' | null>(null)
  let error = $state('')
  let said = $state(
    lastImport ? [lastImport.books ? t('bak.imported', { n: lastImport.books }) : t('bak.noneNew'), lastImport.missing ? t('bak.missing', { n: lastImport.missing }) : ''].join(' ').trim() : '',
  )
  /** The backup picked, waiting for a yes. */
  let picked = $state<string | null>(null)

  let section = $state<HTMLElement>()
  onMount(() => {
    if (lastImport) requestAnimationFrame(() => section?.scrollIntoView({ block: 'center' }))
  })

  async function run(what: 'export' | 'import', job: () => Promise<void>) {
    busy = what
    error = said = ''
    try {
      await job()
    } catch (e) {
      error = backupError(e)
    }
    busy = null
  }
  const save = () =>
    run('export', async () => {
      const where = await exportBackup(kind)
      if (where !== null) said = where ? t('bak.savedAt', { path: where }) : t('bak.saved')
    })
  async function pick() {
    error = said = ''
    try {
      picked = await pickBackup()
    } catch (e) {
      error = backupError(e)
    }
  }
  function take(withSettings: boolean) {
    const path = picked!
    picked = null
    void run('import', () => importBackup(path, withSettings))
  }
</script>

<section bind:this={section}>
  <h3>{t('bak.title')}</h3>
  <p>{t('bak.about')}</p>
  <div class="kinds" role="group" aria-label={t('bak.kind')}>
    {#each KINDS as k (k.id)}
      <button class:active={kind === k.id} aria-pressed={kind === k.id} disabled={!!busy} onclick={() => (kind = k.id)}>{k.label}</button>
    {/each}
  </div>
  <p>{KINDS.find((k) => k.id === kind)!.note}</p>
  <div class="actions">
    <button class="primary" disabled={!!busy} onclick={save}><Icon name="download" size={16} />{busy === 'export' ? t('bak.exporting') : t('bak.export')}</button>
    <button disabled={!!busy} onclick={pick}><Icon name="upload" size={16} />{busy === 'import' ? t('bak.importing') : t('bak.import')}</button>
  </div>
  {#if busy}<p class="said" role="status">{t('bak.wait')}</p>{/if}
  {#if said}<p class="said" role="status">{said}</p>{/if}
  {#if error}<p class="said error" role="alert">{error}</p>{/if}
  <p class="private">{t('bak.private')}</p>
</section>

{#if picked}
  <ConfirmDialog
    title={t('bak.ask')}
    message={t('bak.askNote')}
    confirmLabel={t('bak.all')}
    altLabel={t('bak.noSettings')}
    danger={false}
    onConfirm={() => take(true)}
    onAlt={() => take(false)}
    onCancel={() => (picked = null)}
  />
{/if}

<style>
  p { margin: 0 0 0.8rem; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
  :global(html.mobile) p { font-size: 0.9rem; }
  .kinds { display: flex; gap: 0.5rem; margin-bottom: 0.6rem; }
  .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  button {
    flex: 1; display: flex; align-items: center; justify-content: center; gap: 0.45rem; padding: 0.55rem 1rem; border: none; border-radius: 999px;
    font-size: 0.9rem; font-weight: 550; white-space: nowrap; background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  .kinds button { border: 1px solid transparent; border-radius: 12px; }
  .kinds .active { color: var(--accent); border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
  button:hover:not(:disabled, .active, .primary) { background: color-mix(in srgb, var(--fg) 13%, transparent); }
  button:disabled { opacity: 0.5; cursor: default; }
  .primary { color: #fff; background: var(--accent); }
  .said { margin: 0.7rem 0 0; color: var(--fg); overflow-wrap: anywhere; }
  .error { color: var(--danger); }
  .private { margin: 0.8rem 0 0; }
</style>
