<script lang="ts">
  import { t } from '../i18n'
  import FolderNameDialog from '../library/FolderNameDialog.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import PickBook from './PickBook.svelte'
  import { deleteGroup, openGroup, openTab, renameGroup, saveGroup, tabs } from './tabs.svelte'

  // What the tabs ask: which book to open, a group's name, or whether to go ahead.
  const asking = $derived(tabs.asking)
  const done = () => (tabs.asking = null)
</script>

{#if asking?.kind === 'pick'}
  <PickBook
    title={asking.place ? t('tab.choose') : t('tab.new')}
    onPick={(book, copy) => (openTab(book, null, asking.place && 'place', copy), done())}
    onClose={done}
  />
{:else if asking?.kind === 'save'}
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
    onConfirm={() => (openGroup(asking.group, true), done())}
    onCancel={done}
  />
{/if}
