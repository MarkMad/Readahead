<script lang="ts">
  import { t } from '../i18n'
  import { flushSync, type Snippet } from 'svelte'
  import { ControlsRow, IconButton, PillSelect } from '../ui'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import { bookMenu, menuAction, toggleMenuAtButton } from '../ui/menuState.svelte'
  import { settings } from '../settings/settings.svelte'
  import { isMobile } from '../platform/platform'
  import TagViews from './TagViews.svelte'
  import { viewTransition } from '../ui/viewTransition'
  import { chooseLibraryView, iconOf, plugins } from '../plugins/plugins.svelte'
  import { SORTS, type Sort, type Layout } from './libraryView'

  let {
    search,
    sort = $bindable(),
    layout = $bindable(),
    folderTiles = $bindable(false),
    hasFolders = false,
    hasTags = false,
    onNewFolder,
    onSelect,
    selecting = false,
    onArrange,
    arranging = false,
  }: {
    /** The search. A phone has it above these (Home). */
    search?: Snippet
    sort: Sort
    layout: Layout
    /** Folders as tiles with their books' covers, not as chips (FolderBar.svelte). */
    folderTiles?: boolean
    /** There are folders here to show either way: only then is the choice offered. */
    hasFolders?: boolean
    /** There are tags here, whose view is then in a phone's menu too. */
    hasTags?: boolean
    /** Left out where no folder can be made: in the deepest folder, and while searching or filtering. */
    onNewFolder?: () => void
    /** Start picking books and folders to act on together. */
    onSelect?: () => void
    /** Books are being picked: the Select button shows it is on, and a press stops it. */
    selecting?: boolean
    /** Arrange the widgets above, or stop. Left out while they are not on show. */
    onArrange?: () => void
    arranging?: boolean
  } = $props()

  // Grid to list and back: each cover on screen grows or shrinks from its old place to its new one (a cover has the
  // same shape in both), and the rest fades across.
  function switchLayout() {
    const next: Layout = layout === 'grid' ? 'list' : 'grid'
    if (!settings.animations) {
      layout = next
      return
    }
    // Only the covers in view: hundreds of them would make the change itself slow.
    const covers = [...document.querySelectorAll<HTMLElement>('article[data-book] .cover')].filter((c) => {
      const r = c.getBoundingClientRect()
      return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth
    })
    covers.forEach((c, i) => (c.style.viewTransitionName = `cover-${i}`))
    const clear = () => covers.forEach((c) => (c.style.viewTransitionName = ''))
    const playing = viewTransition(() => flushSync(() => (layout = next)))
    if (playing) playing.finally(clear)
    else {
      clear()
      layout = next
    }
  }
</script>

<ControlsRow {search}>
  <PillSelect bind:value={sort} options={SORTS} label={t('lib.sortBy')} />
  {#snippet tools()}
    {#if onSelect}<IconButton icon="select" size={19} label={selecting ? t('lib.stopSelecting') : t('lib.selectBooks')} pressed={selecting} onclick={onSelect} />{/if}
    {#if onNewFolder}<IconButton icon="folderPlus" size={19} label={t('lib.newFolder')} onclick={onNewFolder} />{/if}
    {#if isMobile}
      <!-- How the library looks, behind one button: a phone has no room for one each. -->
      <button class="view" aria-haspopup="menu" aria-expanded={bookMenu.id === 'view'} aria-label={t('lib.view')} title={t('lib.view')} onclick={(e) => toggleMenuAtButton('view', e)}>
        <Icon name="eye" size={20} /><Icon name="chevronDown" size={13} />
      </button>
    {:else}
      {#if onArrange}<IconButton icon="widgets" size={19} label={arranging ? t('arrange.stop') : t('arrange.title')} pressed={arranging} onclick={onArrange} />{/if}
      {#if hasFolders}
        <IconButton icon="folderTiles" size={19} label={t('lib.folderTiles')} pressed={folderTiles} onclick={() => (folderTiles = !folderTiles)} />
      {/if}
      <!-- One button, showing the layout a press switches to. -->
      <IconButton
        icon={layout === 'grid' ? 'list' : 'grid'}
        label={layout === 'grid' ? t('lib.asList') : t('lib.asGrid')}
        onclick={switchLayout}
      />
      {#each plugins.libraryViews as v (`${v.plugin}/${v.id}`)}
        <IconButton icon={iconOf(v)} size={19} label={v.name} onclick={() => chooseLibraryView(v)} />
      {/each}
    {/if}
  {/snippet}
</ControlsRow>

{#if bookMenu.id === 'view'}
  <Menu>
    {#each [['grid', t('lib.grid')], ['list', t('lib.list')]] as const as [to, name] (to)}
      <button role="menuitemradio" aria-checked={layout === to} onclick={menuAction(() => layout !== to && switchLayout())}>
        <Icon name={to} /> <span>{name}</span> {#if layout === to}<Icon name="check" />{/if}
      </button>
    {/each}
    {#each plugins.libraryViews as v (`${v.plugin}/${v.id}`)}
      <button role="menuitemradio" aria-checked="false" onclick={menuAction(() => chooseLibraryView(v))}>
        <Icon name={iconOf(v)} /> <span>{v.name}</span>
      </button>
    {/each}
    {#if hasFolders}
      <hr />
      <button role="menuitemcheckbox" aria-checked={folderTiles} onclick={menuAction(() => (folderTiles = !folderTiles))}>
        <Icon name="folderTiles" /> <span>{t('lib.folderCovers')}</span> {#if folderTiles}<Icon name="check" />{/if}
      </button>
    {/if}
    {#if hasTags}
      <hr />
      <TagViews />
    {/if}
    {#if onArrange}
      <hr />
      <button role="menuitem" onclick={menuAction(onArrange)}><Icon name="widgets" /> <span>{arranging ? t('arrange.stop') : t('arrange.title')}</span></button>
    {/if}
  </Menu>
{/if}

<style>
  /* As the round buttons beside it (IconButton), with an arrow: it opens something. */
  .view { display: flex; flex-shrink: 0; align-items: center; justify-content: center; gap: 0.2rem; padding: 0; border: none; border-radius: 999px; color: var(--muted); background: transparent; }
  .view[aria-expanded='true'] { color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent); }
  :global(html.mobile .tools) .view { width: 54px; height: 44px; }
  span { flex: 1; }
  /* The layout in use is in the accent colour, as in the list beside it; what is on or off has just its tick. */
  button[role='menuitemradio'][aria-checked='true'][aria-checked] { color: var(--accent); font-weight: 600; }
  [role='menuitemradio'][aria-checked='true'][aria-checked] > :global(svg), [aria-checked='true'][aria-checked][role] > :global(svg:last-child) { color: var(--accent); }
</style>
