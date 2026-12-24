<script lang="ts">
  import { coverUrl, titleHue } from '../library/library'
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import Icon from '../ui/Icon.svelte'
  import { bookMenu, closeBookMenu, menuAction as act, openMenuAtPointer, toggleMenuAtButton } from '../ui/menuState.svelte'
  import TabMenu from './TabMenu.svelte'
  import TabOrder from './TabOrder.svelte'
  import { fit, MOST_PANES } from './tabList'
  import {
    askForBook,
    besideTab,
    bookOf,
    closeAll,
    closeOthers,
    closeTab,
    groupBooks,
    groupChanged,
    groupNow,
    hideTab,
    onlyTab,
    openGroup,
    pickTab,
    tabs,
    updateGroup,
  } from './tabs.svelte'

  // The open books: in the top bar, or (`row`) in a row of their own under it, on a phone or in a narrow window. As many
  // as there is room for, up to a limit; all of them are in the list behind the arrow, with the groups.
  let { row = false }: { row?: boolean } = $props()

  /** However wide the window: more than this, and the names say too little. */
  const MOST_SHOWN = 7
  const NARROWEST = isMobile ? 96 : 118
  /** What is after the tabs: the + (on a phone it is in the arrow's list, to leave them the room), the arrow with the
   *  number of the others, and split view. */
  const TOOLS = $derived(tabs.library ? 56 : isMobile ? 98 : 134)

  /** A plugin's panel is outside the reader, and starts under this row too (PluginHost). */
  function tellRow(node: HTMLElement) {
    const root = document.documentElement
    root.style.setProperty('--tab-row', `${node.offsetHeight}px`)
    return () => root.style.removeProperty('--tab-row')
  }

  let width = $state(0)
  const now = $derived(tabs.now)
  const split = $derived(!tabs.library && now.panes.length > 1)
  const parts = $derived(fit(now, width ? Math.min(MOST_SHOWN, Math.floor((width - TOOLS) / NARROWEST)) : 1))
  const others = $derived(now.open.filter((id) => !now.panes.includes(id)))
  const titleOf = (id: string) => bookOf(id)?.title ?? '…'
  /** Its format, when another open book has the same title (a PDF and the EPUB made of it). */
  function kindOf(id: string) {
    const book = bookOf(id)
    return book && now.open.some((other) => other !== id && bookOf(other)?.title === book.title) ? book.format.toUpperCase() : ''
  }
  const nameOf = (id: string) => titleOf(id) + (kindOf(id) && ` (${kindOf(id)})`)
  const groups = $derived(tabs.groups.filter((g) => groupBooks(g).length))
  const changed = $derived(groupChanged())
</script>

{#snippet cover(id: string)}
  {@const book = bookOf(id)}
  {@const url = book && coverUrl(book)}
  {#if url}<img src={url} alt="" />{:else}<i class="blank" style:background="hsl({titleHue(titleOf(id))} 35% 45%)"></i>{/if}
{/snippet}

<!-- The format is apart: a long title is cut short before it. -->
{#snippet name(id: string)}<span>{titleOf(id)}</span>{#if kindOf(id)}<small>{kindOf(id)}</small>{/if}{/snippet}

<!-- A book in a menu: what picking it does, and (`off`) what the cross at its end does. -->
{#snippet book(id: string, go: () => void, off?: { label: string; run: () => void })}
  <div class="line">
    <button role="menuitem" class="go" class:now={!tabs.library && id === now.active} title={nameOf(id)} onclick={act(go)}>
      {@render cover(id)}{@render name(id)}
    </button>
    {#if off}
      <button role="menuitem" class="act" aria-label="{off.label}: {nameOf(id)}" title={off.label} onclick={off.run}><Icon name="close" size={15} /></button>
    {/if}
  </div>
{/snippet}

<!-- In the top bar, what is left of its width moves the window. -->
<div class="tabs" class:row {@attach row && tellRow} bind:clientWidth={width} data-tauri-drag-region={row ? undefined : ''}>
  <div class="strip" role="tablist" aria-label={t('tab.tabs')}>
    {#each parts.shown as id (id)}
      {@const active = !tabs.library && id === now.active}
      <div
        class="tab"
        class:active
        class:shown={split && now.panes.includes(id)}
        role="presentation"
        oncontextmenu={(e) => openMenuAtPointer(`tab:${id}`, e)}
        onauxclick={(e) => e.button === 1 && (e.preventDefault(), closeTab(id))}
        onmousedown={(e) => e.button === 1 && e.preventDefault() /* no scrolling with the wheel button */}
      >
        <button class="name" role="tab" aria-selected={active} title={nameOf(id)} onclick={() => pickTab(id)}>{@render name(id)}</button>
        <button class="shut" tabindex="-1" aria-label="{t('tab.close')}: {nameOf(id)}" title={t('tab.close')} onclick={() => closeTab(id)}>
          <Icon name="close" size={14} />
        </button>
      </div>
    {/each}
    <!-- In the library, the books are there to pick from. -->
    {#if !tabs.library && !isMobile}
      <button class="ghost tool" aria-label={t('tab.new')} title="{t('tab.new')} (Ctrl+T)" onclick={() => askForBook()}><Icon name="plus" size={18} /></button>
    {/if}
  </div>
  <button
    class="ghost tool"
    aria-haspopup="menu"
    aria-expanded={bookMenu.id === 'tabs'}
    aria-label={t('tab.all')}
    title={t('tab.all')}
    onclick={(e) => toggleMenuAtButton('tabs', e)}
  >
    {#if parts.rest.length}<b>{parts.rest.length}</b>{/if}<Icon name="chevronDown" size={16} />
  </button>
  {#if !tabs.library}
    <button
      class="ghost tool"
      class:on={split}
      aria-haspopup="menu"
      aria-expanded={bookMenu.id === 'split'}
      aria-label={t('tab.split')}
      title={t('tab.split')}
      onclick={(e) => toggleMenuAtButton('split', e)}
    >
      <Icon name="panes" size={18} />
    </button>
  {/if}
</div>

{#if bookMenu.id === 'tabs'}
  <TabMenu>
    {#if isMobile && !tabs.library}
      <button role="menuitem" onclick={act(() => askForBook())}><Icon name="plus" /> {t('tab.new')}</button>
      <hr />
    {/if}
    {#if now.open.length}
      <TabOrder {nameOf}>
        {#snippet line(id)}{@render book(id, () => pickTab(id), { label: t('tab.close'), run: () => closeTab(id) })}{/snippet}
      </TabOrder>
      <hr />
    {/if}
    {#if groups.length}
      <span class="title">{t('tab.groups')}</span>
      {#each groups as g (g.id)}
        <div class="line">
          <button role="menuitem" class="go" class:now={groupNow()?.id === g.id} title={g.name} onclick={act(() => openGroup(g))}>
            <Icon name="folder" /><span>{g.name}</span><small>{t('lib.books', { n: groupBooks(g).length })}</small>
          </button>
          <button role="menuitem" class="act" aria-label="{t('tab.renameGroup')}: {g.name}" title={t('tab.renameGroup')} onclick={act(() => (tabs.asking = { kind: 'rename', group: g }))}><Icon name="pencil" size={15} /></button>
          <button role="menuitem" class="act" aria-label="{t('tab.deleteGroup')}: {g.name}" title={t('tab.deleteGroup')} onclick={act(() => (tabs.asking = { kind: 'delete', group: g }))}><Icon name="trash" size={15} /></button>
        </div>
      {/each}
      <hr />
    {/if}
    {#if changed}
      <button role="menuitem" onclick={act(() => updateGroup(changed.id))}><Icon name="save" /> {t('tab.updateGroup', { name: changed.name })}</button>
    {/if}
    {#if now.open.length && !groupNow()}
      <button role="menuitem" onclick={act(() => (tabs.asking = { kind: 'save' }))}><Icon name="folderPlus" /> {t('tab.saveGroup')}</button>
    {/if}
    {#if now.open.length}<button role="menuitem" onclick={act(closeAll)}><Icon name="close" /> {t('tab.closeAll')}</button>{/if}
  </TabMenu>
{:else if bookMenu.id === 'split'}
  <TabMenu>
    {#if split}
      <span class="title">{t('tab.onScreen')}</span>
      {#each now.panes as id (id)}{@render book(id, () => pickTab(id), { label: t('tab.takeOff'), run: () => hideTab(id) })}{/each}
      <button role="menuitem" onclick={act(() => onlyTab(now.active!))}><Icon name="layoutSingle" /> {t('tab.alone')}</button>
      <hr />
    {/if}
    {#if now.panes.length < MOST_PANES}
      <span class="title">{t('tab.beside')}</span>
      {#each others as id (id)}{@render book(id, () => besideTab(id))}{/each}
      <button role="menuitem" onclick={act(() => askForBook(true))}><Icon name="plus" /> {t('tab.another')}</button>
    {:else}
      <p class="empty">{t('tab.most')}</p>
    {/if}
  </TabMenu>
{:else if bookMenu.id.startsWith('tab:') && now.open.includes(bookMenu.id.slice(4))}
  {@const id = bookMenu.id.slice(4)}
  {@const onScreen = !tabs.library && now.panes.includes(id)}
  <TabMenu>
    {#if !onScreen && !tabs.library && now.panes.length < MOST_PANES}
      <button role="menuitem" onclick={act(() => besideTab(id))}><Icon name="panes" /> {t('tab.beside')}</button>
    {/if}
    {#if split && onScreen}
      <button role="menuitem" onclick={act(() => onlyTab(id))}><Icon name="layoutSingle" /> {t('tab.alone')}</button>
      <button role="menuitem" onclick={act(() => hideTab(id))}><Icon name="minus" /> {t('tab.takeOff')}</button>
    {/if}
    <button role="menuitem" onclick={act(() => closeTab(id))}><Icon name="close" /> {t('tab.close')}</button>
    {#if now.open.length > 1}<button role="menuitem" onclick={act(() => closeOthers(id))}><Icon name="minus" /> {t('tab.closeOthers')}</button>{/if}
  </TabMenu>
{/if}

<style>
  .tabs { display: flex; flex: 1; align-items: center; gap: 0.15rem; min-width: 0; }
  .strip { display: flex; flex: 0 1 auto; align-items: center; gap: 4px; min-width: 0; height: 36px; overflow: hidden; }
  .tab {
    /* A width of its own, not its name's: the name in use is bolder, and would push the others along. */
    position: relative; display: flex; flex: 0 1 auto; width: 190px; align-items: center; min-width: 0; height: 32px; border-radius: 9px; overflow: hidden;
    color: var(--muted); background: color-mix(in srgb, var(--fg) 5%, transparent); transition: background 140ms ease, color 140ms ease;
  }
  .tab:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 9%, transparent); }
  /* On screen beside the one in use. */
  .tab.shown { color: var(--fg); background: color-mix(in srgb, var(--accent) 9%, transparent); }
  .tab.active { color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, transparent); }
  .name {
    display: flex; flex: 1; align-items: center; min-width: 0; height: 100%; padding: 0 0.2rem 0 0.7rem; border: none; border-radius: 0;
    font-size: 0.83rem; text-align: left; color: inherit; background: none;
  }
  .name:hover { color: inherit; }
  .name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .active .name { font-weight: 600; }
  .name small { flex-shrink: 0; margin-left: 0.4rem; font-size: 0.68rem; font-weight: 600; opacity: 0.75; }
  .shut { display: grid; flex-shrink: 0; place-items: center; width: 24px; height: 24px; margin-right: 4px; padding: 0; border: none; border-radius: 7px; color: inherit; background: none; opacity: 0.75; }
  .shut:hover { opacity: 1; color: inherit; background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .tool { flex-shrink: 0; gap: 1px; min-width: 34px; padding: 0 0.35rem; justify-content: center; }
  .tool b { font-size: 0.78rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  .tool.on { color: var(--accent); }
  .row .strip { flex: 1; }
  .row { box-sizing: border-box; height: 40px; padding: 0 0.6rem 4px; }
  :global(html.mobile) .row { height: 46px; padding: 0 0.4rem 6px; }
  :global(html.mobile) .strip { height: 40px; }
  :global(html.mobile) .tab { height: 38px; }
  :global(html.mobile) .name { padding-left: 0.6rem; font-size: 0.8rem; }
  :global(html.mobile) .tool { height: 40px; min-width: 40px; }
  /* A finger needs the room: only the tab in use has its cross, and the others are closed from their menu or the list. */
  :global(html.mobile) .tab:not(.active) .shut { display: none; }
  :global(html.mobile) .tab:not(.active) .name { padding-right: 0.6rem; }
  :global(html.mobile) .shut { width: 34px; height: 34px; margin-right: 1px; }
</style>
