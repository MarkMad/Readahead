<script lang="ts">
  import { t } from '../i18n'
  import FolderNameDialog from '../library/FolderNameDialog.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import { deleteGroup, openGroup, renameGroup, saveGroup, tabs } from './tabs.svelte'

  // What the groups of tabs ask: a name, or whether to go ahead.
  const asking = $derived(tabs.asking)
  const done = () => (tabs.asking = null)
</script>

{#if asking?.kind === 'save'}
  <FolderNameDialog
    title={t('tab.newGroup')}
    confirmLabel={t('ui.save')}
    label={t('tab.groupName')}
    onSave={async (name) => (saveGroup(name), done())}
    onCancel={done}
  />
{:else if asking?.kind === 'rename'}
  <FolderNameDialog
    title={t('tab.renameGroup')}
    confirmLabel={t('ui.save')}
    initial={asking.group.name}
    label={t('tab.groupName')}
    onSave={async (name) => (renameGroup(asking.group.id, name), done())}
    onCancel={done}
  />
{:else if asking?.kind === 'delete'}
  <ConfirmDialog
    title={t('tab.deleteGroup')}
    message={t('tab.deleteGroupMsg', { name: asking.group.name })}
    onConfirm={() => (deleteGroup(asking.group.id), done())}
    onCancel={done}
  />
{:else if asking?.kind === 'open'}
  <ConfirmDialog
    title={t('tab.openGroup', { name: asking.group.name })}
    message={t('tab.openGroupMsg')}
    confirmLabel={t('tab.open')}
    danger={false}
    altLabel={t('tab.saveGroup')}
    altDanger={false}
    onAlt={() => (tabs.asking = { kind: 'save' })}
    onConfirm={() => (done(), openGroup(asking.group, true))}
    onCancel={done}
  />
{/if}
