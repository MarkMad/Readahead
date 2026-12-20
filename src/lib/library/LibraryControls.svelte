<script lang="ts">
  import { t } from '../i18n'
  import { flushSync } from 'svelte'
  import { ControlsRow, IconButton, PillSelect, SearchBox } from '../ui'
  import { settings } from '../settings/settings.svelte'
  import { isMobile } from '../platform/platform'
  import { SORTS, type Sort, type Layout } from './libraryView'

  let {
    query = $bindable(),
    sort = $bindable(),
    layout = $bindable(),
    folderTiles = $bindable(false),
    hasFolders = false,
    onNewFolder,
    onSelect,
    selecting = false,
  }: {
    query: string
    sort: Sort
    layout: Layout
    /** Folders as tiles with their books' covers, not as chips (FolderBar.svelte). */
    folderTiles?: boolean
    /** There are folders here to show either way: only then is the choice offered. */
    hasFolders?: boolean
    /** Left out where no folder can be made: in the deepest folder, and while searching or filtering. */
    onNewFolder?: () => void
    /** Start picking books to act on together. */
    onSelect?: () => void
    /** Books are being picked: the Select button shows it is on, and a press stops it. */
    selecting?: boolean
  } = $props()

  // Grid to list and back: each cover on screen grows or shrinks from its old place to its new one (a cover has the
  // same shape in both), and the rest fades across.
  function switchLayout() {
    const next: Layout = layout === 'grid' ? 'list' : 'grid'
    const doc = document as Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } }
    if (!settings.animations || !doc.startViewTransition) {
      layout = next
      return
    }
    // Only the covers in view: hundreds of them would make the change itself slow.
    const covers = [...document.querySelectorAll<HTMLElement>('article[data-book] .cover')].filter((c) => {
      const r = c.getBoundingClientRect()
      return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth
    })
    covers.forEach((c, i) => (c.style.viewTransitionName = `cover-${i}`))
    doc
      .startViewTransition(() => flushSync(() => (layout = next)))
      .finished.finally(() => covers.forEach((c) => (c.style.viewTransitionName = '')))
  }
</script>

{#snippet find()}
  <SearchBox bind:query label={t('lib.searchLabel')} />
{/snippet}

<!-- A phone has its search above these (Home). -->
<ControlsRow search={isMobile ? undefined : find}>
  <PillSelect bind:value={sort} options={SORTS} label={t('lib.sortBy')} />
  {#snippet tools()}
    {#if onSelect}<IconButton icon="select" size={19} label={selecting ? t('lib.stopSelecting') : t('lib.selectBooks')} pressed={selecting} onclick={onSelect} />{/if}
    {#if onNewFolder}<IconButton icon="folderPlus" size={19} label={t('lib.newFolder')} onclick={onNewFolder} />{/if}
    {#if hasFolders}
      <IconButton icon="folderTiles" size={19} label={t('lib.folderTiles')} pressed={folderTiles} onclick={() => (folderTiles = !folderTiles)} />
    {/if}
    <!-- One button, showing the layout a press switches to. -->
    <IconButton
      icon={layout === 'grid' ? 'list' : 'grid'}
      label={layout === 'grid' ? t('lib.asList') : t('lib.asGrid')}
      onclick={switchLayout}
    />
  {/snippet}
</ControlsRow>
