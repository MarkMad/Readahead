<script lang="ts">
  import { t } from '../i18n'
  import { untrack } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'
  import { saveCatalog, type Catalog } from './catalogs.svelte'

  let { editing, onDone }: { editing?: Catalog; onDone: () => void } = $props()

  let url = $state(untrack(() => editing?.url ?? ''))
  let name = $state(untrack(() => editing?.name ?? ''))
  let error = $state('')

  async function add() {
    try {
      await saveCatalog(name, url, editing)
      onDone()
    } catch (e) {
      // `new URL` throws a TypeError whose message means nothing to a reader.
      error = e instanceof TypeError ? t('cat.notWeb') : e instanceof Error ? e.message : String(e)
    }
  }
</script>

<Dialog
  title={editing ? t('cat.editTitle') : t('cat.addTitle')}
  compact
  width={400}
  onClose={onDone}
  action={{ label: editing ? t('ui.save') : t('cat.add'), run: add }}
>
  <form class="fields" onsubmit={(e) => (e.preventDefault(), add())}>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="filled" type="text" inputmode="url" autocapitalize="off" spellcheck="false" bind:value={url} oninput={() => (error = '')} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} placeholder={t('cat.address')} aria-label={t('cat.address')} autofocus={!editing} />
    <input class="filled" type="text" bind:value={name} maxlength="60" onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} placeholder={t('cat.nameOptional')} aria-label={t('cat.name')} />
  </form>
  {#if error}<p role="alert">{error}</p>{/if}
</Dialog>

<style>
  .fields { display: flex; flex-direction: column; gap: 0.65rem; }
  p { margin: 0; padding-left: 0.2rem; font-size: 0.82rem; color: var(--danger); }
</style>
