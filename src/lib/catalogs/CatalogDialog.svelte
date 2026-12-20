<script lang="ts">
  import { t } from '../i18n'
  import { untrack } from 'svelte'
  import Modal from '../ui/Modal.svelte'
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

<Modal title={editing ? t('cat.editTitle') : t('cat.addTitle')} confirmLabel={editing ? t('ui.save') : t('cat.add')} onConfirm={add} onCancel={onDone}>
  <div class="fields">
    <!-- svelte-ignore a11y_autofocus -->
    <input type="text" inputmode="url" autocapitalize="off" spellcheck="false" bind:value={url} oninput={() => (error = '')} placeholder={t('cat.address')} aria-label={t('cat.address')} autofocus={!editing} />
    <input type="text" bind:value={name} maxlength="60" placeholder={t('cat.nameOptional')} aria-label={t('cat.name')} />
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
</Modal>

<style>
  .fields { display: flex; flex-direction: column; gap: 0.5rem; }
  p { margin: 0.5rem 0 0; font-size: 0.82rem; color: var(--danger); }
</style>
