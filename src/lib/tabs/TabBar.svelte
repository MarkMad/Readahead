<script lang="ts">
  import { onDestroy } from 'svelte'
  import { coverUrl, titleHue } from '../library/library'
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import Icon, { hasIcon } from '../ui/Icon.svelte'
  import { bookMenu, closeBookMenu, menuAction as act, openMenuAtPointer, toggleMenuAtButton } from '../ui/menuState.svelte'
  import { toBody } from '../ui/motion'
  import SplitButton from './SplitButton.svelte'
  import { dragTab, endDrag, tabDrag } from './tabDrag.svelte'
  import TabMenu from './TabMenu.svelte'
  import TabOrder from './TabOrder.svelte'
  import { isPage, pageOf } from './pageTabs.svelte'
  import { bookIn, copyNumber, fit, MOST_PANES, openIn, tabsOf } from './tabList'
  import {
    activate,
    askForBook,
    besideTab,
    bookOf,
    closeAll,
    closeOthers,
    closeTab,
    copyTab,
    groupBooks,
    groupChanged,
    groupNow,
    hasTabs,
    joinPane,
    moveTab,
    onlyTab,
    openGroup,
    pickTab,
    tabs,
    updateGroup,
  } from './tabs.svelte'

  // The tabs of a pane: in the top bar, or (`row`) in a row of their own under it, on a phone or in a narrow window. In
  // split view each book has its own over its top. As many as there is room for, up to a limit; all of them are in the list
  // behind the arrow, with the groups. Tabs are dragged along, to another book's, or to the side of a book (tabDrag).
  // `splitButton`: it has the one for split view at its end.
  let { pane = 0, row = false, splitButton = false }: { pane?: number; row?: boolean; splitButton?: boolean } = $props()

  /** However wide the window: more than this, and the names say too little. */
  const MOST_SHOWN = 7
  const NARROWEST = isMobile ? 96 : 118
  /** What is after the tabs: the + (on a phone it is in the arrow's list, to leave them the room), the arrow with the
   *  number of the others, and split view. */
  const TOOLS = $derived((isMobile ? 56 : 92) + (splitButton ? 42 : 0))

  /** A plugin's panel is outside the reader, and starts under this row too (PluginHost). */
  function tellRow(node: HTMLElement) {
    const root = document.documentElement
    root.style.setProperty('--tab-row', `${node.offsetHeight}px`)
    return () => root.style.removeProperty('--tab-row')
  }

  let width = $state(0)
  const now = $derived(tabs.now)
  const all = $derived(openIn(now))
  const own = $derived(now.panes[pane] ?? { open: [], shown: '' })
  const split = $derived(now.panes.length > 1)
  const parts = $derived(fit(own.open, own.shown, width ? Math.min(MOST_SHOWN, Math.floor((width - TOOLS) / NARROWEST)) : 1))
  const room = $derived(now.panes.length < MOST_PANES)
  const titleOf = (id: string) => (isPage(id) ? pageOf(id) : bookOf(id))?.title ?? '…'
  /** What tells it from the others of its name: its format, when another open book has the same title (a PDF and the EPUB
   *  made of it), and which copy of the book it is. */
  function kindOf(id: string) {
    const book = bookOf(id)
    if (!book) return ''
    const same = all.some((other) => bookIn(other) !== book.id && bookOf(other)?.title === book.title)
    const copies = tabsOf(now, book.id).length > 1 && copyNumber(id) > 1
    return [same && book.format.toUpperCase(), copies && copyNumber(id)].filter(Boolean).join(' ')
  }
  const nameOf = (id: string) => titleOf(id) + (kindOf(id) && ` (${kindOf(id)})`)
  const groups = $derived(tabs.groups.filter(hasTabs))
  const changed = $derived(groupChanged())

  /** A tab pressed, which may come to be dragged. A finger wobbles more than a mouse. */
  let press: { id: string; x: number; y: number; far: number } | null = null
  let dragging = $state(false)
  /** The click that comes with letting go is not one on the tab, also after Escape. */
  let dragged = false
  function onpointerdown(e: PointerEvent, id: string) {
    dragged = false
    if (e.button || (e.target as Element).closest('.shut')) return
    press = { id, x: e.clientX, y: e.clientY, far: e.pointerType === 'mouse' ? 5 : 10 }
    // From here on it is this tab's, however fast it goes: over a book, its page would take it. The name's, for its click.
    ;(e.target as Element).closest('.name')?.setPointerCapture(e.pointerId)
  }
  function onpointermove(e: PointerEvent) {
    if (!press) return
    if (!dragging) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < press.far) return
      closeBookMenu()
      dragging = true
      dragged = true
    }
    dragTab(press.id, e.clientX, e.clientY)
  }
  function end(keep: boolean) {
    press = null
    if (!dragging) return
    dragging = false
    endDrag(keep)
  }
  function onkeydowncapture(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !tabDrag.id || !dragging) return
    e.preventDefault()
    e.stopImmediatePropagation()
    end(false)
  }
  onDestroy(() => dragging && endDrag(false))

  /** An item of a tab's menu. Which tab it is goes with the menu, so it is looked at first. */
  const tabAct = (run: (id: string) => void) => () => {
    const id = bookMenu.id.slice(4)
    closeBookMenu()
    run(id)
  }

  /** The tab that the dragged one would be before; '' at the end of those in sight. */
  const mark = $derived.by(() => {
    const d = tabDrag.drop
    if (!d || !('at' in d) || d.pane !== pane) return null
    return parts.shown.find((id) => own.open.indexOf(id) >= d.at) ?? ''
  })
</script>

<svelte:window {onkeydowncapture} />

{#snippet picture(id: string, size: number)}{@const icon = pageOf(id)?.icon ?? ''}<Icon name={hasIcon(icon) ? icon : 'puzzle'} {size} />{/snippet}

{#snippet cover(id: string)}
  {#if isPage(id)}{@render picture(id, 18)}{:else}{@render bookCover(id)}{/if}
{/snippet}
{#snippet bookCover(id: string)}
  {@const book = bookOf(id)}
  {@const url = book && coverUrl(book)}
  {#if url}<img src={url} alt="" />{:else}<i class="blank" style:background="hsl({titleHue(titleOf(id))} 35% 45%)"></i>{/if}
{/snippet}

<!-- The format is apart: a long title is cut short before it. -->
{#snippet name(id: string)}<span>{titleOf(id)}</span>{#if kindOf(id)}<small>{kindOf(id)}</small>{/if}{/snippet}

<!-- A book in a menu: what picking it does, and (`off`) what the cross at its end does. -->
{#snippet book(id: string, go: (e: MouseEvent) => void, off?: { label: string; run: () => void })}
  <div class="line">
    <button role="menuitem" class="go" class:now={id === now.active} title={nameOf(id)} onclick={(e) => act(() => go(e))()}>
      {@render cover(id)}{@render name(id)}
    </button>
    {#if off}
      <button role="menuitem" class="act" aria-label="{off.label}: {nameOf(id)}" title={off.label} onclick={off.run}><Icon name="close" size={15} /></button>
    {/if}
  </div>
{/snippet}

<!-- In the top bar, what is left of its width moves the window. -->
<div
  class="tabs"
  class:row
  class:split
  data-tabs-of={pane}
  role="presentation"
  {@attach row && tellRow}
  bind:clientWidth={width}
  data-tauri-drag-region={row || split ? undefined : ''}
  onpointerdowncapture={() => activate(own.shown, true)}
>
  <div class="strip" role="tablist" aria-label={t('tab.tabs')}>
    {#each parts.shown as id, i (id)}
      {@const active = id === now.active}
      <div
        class="tab"
        class:active
        class:shown={id === own.shown && !active}
        class:dragged={tabDrag.id === id}
        class:before={mark === id}
        class:after={mark === '' && i === parts.shown.length - 1}
        data-tab={id}
        role="presentation"
        onpointerdown={(e) => onpointerdown(e, id)}
        {onpointermove}
        onpointerup={() => end(true)}
        onpointercancel={() => end(false)}
        onclickcapture={(e) => dragged && e.stopPropagation()}
        oncontextmenu={(e) => (dragging ? e.preventDefault() : openMenuAtPointer(`tab:${id}`, e))}
        onauxclick={(e) => e.button === 1 && (e.preventDefault(), closeTab(id))}
        onmousedown={(e) => e.button === 1 && e.preventDefault() /* no scrolling with the wheel button */}
      >
        <button class="name" role="tab" aria-selected={active} title={nameOf(id)} onclick={(e) => pickTab(id, e.altKey)}>{#if isPage(id)}{@render picture(id, 15)}{/if}{@render name(id)}</button>
        <button class="shut" tabindex="-1" aria-label="{t('tab.close')}: {nameOf(id)}" title={t('tab.close')} onclick={() => closeTab(id)}>
          <Icon name="close" size={14} />
        </button>
      </div>
    {/each}
    {#if !isMobile}
      <button class="ghost tool" aria-label={t('tab.new')} title="{t('tab.new')} (Ctrl+T)" onclick={() => askForBook()}><Icon name="plus" size={18} /></button>
    {/if}
  </div>
  <button
    class="ghost tool"
    aria-haspopup="menu"
    aria-expanded={bookMenu.id === `tabs:${pane}`}
    aria-label={t('tab.all')}
    title={t('tab.all')}
    onclick={(e) => toggleMenuAtButton(`tabs:${pane}`, e)}
  >
    {#if parts.rest.length}<b>{parts.rest.length}</b>{/if}<Icon name="chevronDown" size={16} />
  </button>
  {#if splitButton}<SplitButton />{/if}
</div>

{#if dragging && tabDrag.id}
  <div class="ghost-tab" {@attach toBody} style:left="{tabDrag.x}px" style:top="{tabDrag.y}px">{@render cover(tabDrag.id)}<span>{titleOf(tabDrag.id)}</span></div>
{/if}

{#if bookMenu.id === `tabs:${pane}`}
  <TabMenu>
    {#if isMobile}
      <button role="menuitem" onclick={act(() => askForBook())}><Icon name="plus" /> {t('tab.new')}</button>
      <hr />
    {/if}
    <TabOrder ids={own.open} {pane} {nameOf}>
      {#snippet line(id)}{@render book(id, (e) => pickTab(id, e.altKey), { label: t('tab.close'), run: () => closeTab(id) })}{/snippet}
    </TabOrder>
    <hr />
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
    {#if !groupNow()}
      <button role="menuitem" onclick={act(() => (tabs.asking = { kind: 'save' }))}><Icon name="folderPlus" /> {t('tab.saveGroup')}</button>
    {/if}
    {#if all.length > 1}<button role="menuitem" onclick={act(() => closeOthers(own.shown))}><Icon name="minus" /> {t('tab.closeOthers')}</button>{/if}
    <button role="menuitem" onclick={act(closeAll)}><Icon name="close" /> {t('tab.closeAll')}</button>
  </TabMenu>
{:else if bookMenu.id.startsWith('tab:') && own.open.includes(bookMenu.id.slice(4))}
  <TabMenu>
    {#if !isPage(bookMenu.id.slice(4))}
      <button role="menuitem" onclick={tabAct(copyTab)}><Icon name="copy" /> {t('tab.copy')}</button>
      {#if room}<button role="menuitem" onclick={tabAct((id) => copyTab(id, true))}><Icon name="panes" /> {t('tab.copyBeside')}</button>{/if}
      <hr />
    {/if}
    {#if room && own.open.length > 1}
      <button role="menuitem" onclick={tabAct(besideTab)}><Icon name="panes" /> {t('tab.beside')}</button>
    {/if}
    {#each now.panes as other, i (other.shown)}
      {#if i !== pane}
        <button role="menuitem" class="to" onclick={tabAct((id) => moveTab(id, i, Infinity))}><Icon name="moveTo" /> <span>{t('tab.moveTo', { title: titleOf(other.shown) })}</span></button>
      {/if}
    {/each}
    {#if split}
      <button role="menuitem" onclick={tabAct(onlyTab)}><Icon name="layoutSingle" /> {t('tab.alone')}</button>
      {#if own.shown === bookMenu.id.slice(4)}<button role="menuitem" onclick={act(() => joinPane(pane))}><Icon name="minus" /> {t('tab.takeOff')}</button>{/if}
    {/if}
    <button role="menuitem" onclick={tabAct(closeTab)}><Icon name="close" /> {t('tab.close')}</button>
    {#if all.length > 1}<button role="menuitem" onclick={tabAct(closeOthers)}><Icon name="minus" /> {t('tab.closeOthers')}</button>{/if}
  </TabMenu>
{/if}

<style>
  .tabs { display: flex; flex: 1; align-items: center; gap: 0.15rem; min-width: 0; }
  .tabs > :global(.split-button) { margin-left: auto; }
  .strip { display: flex; flex: 0 1 auto; align-items: center; gap: 4px; min-width: 0; height: 36px; overflow: hidden; }
  .tab {
    /* A width of its own, not its name's: the name in use is bolder, and would push the others along. */
    position: relative; display: flex; flex: 0 1 auto; width: 190px; align-items: center; min-width: 0; height: 32px; border-radius: 9px; overflow: hidden;
    color: var(--muted); background: color-mix(in srgb, var(--fg) 5%, transparent); transition: background 140ms ease, color 140ms ease;
  }
  /* Where the dragged one would go. */
  .tab.before, .tab.after { overflow: visible; }
  .tab.before::before, .tab.after::after { content: ''; position: absolute; top: 3px; bottom: 3px; z-index: 1; width: 3px; border-radius: 2px; background: var(--accent); }
  .tab.before::before { left: -3px; }
  .tab.after::after { right: -1px; }
  .tab.dragged { opacity: 0.45; }
  .ghost-tab {
    position: fixed; z-index: 120; display: flex; align-items: center; gap: 0.5rem; max-width: 220px; padding: 0.4rem 0.7rem 0.4rem 0.45rem; border-radius: 9px;
    font-size: 0.83rem; font-weight: 600; color: var(--fg); background: color-mix(in srgb, var(--fg) 12%, var(--bg)); box-shadow: 0 8px 24px rgb(0 0 0 / 0.35);
    pointer-events: none; transform: translate(-24px, -50%);
  }
  /* Above the finger, which would hide it. */
  :global(html.mobile) .ghost-tab { transform: translate(-50%, calc(-100% - 22px)); }
  .ghost-tab span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ghost-tab img, .ghost-tab .blank { flex-shrink: 0; width: 16px; height: 23px; border-radius: 2px; object-fit: cover; }
  .tab:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 9%, transparent); }
  /* The one that shows, beside the book in use. */
  .tab.shown { color: var(--fg); background: color-mix(in srgb, var(--fg) 14%, transparent); }
  .tab.active { color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, transparent); }
  .name {
    display: flex; flex: 1; align-items: center; min-width: 0; height: 100%; padding: 0 0.2rem 0 0.7rem; border: none; border-radius: 0;
    font-size: 0.83rem; text-align: left; color: inherit; background: none;
  }
  .name:hover { color: inherit; }
  .name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .active .name { font-weight: 600; }
  .name :global(svg) { flex-shrink: 0; margin-right: 0.4rem; }
  .name small { flex-shrink: 0; margin-left: 0.4rem; font-size: 0.68rem; font-weight: 600; opacity: 0.75; }
  .shut { display: grid; flex-shrink: 0; place-items: center; width: 24px; height: 24px; margin-right: 4px; padding: 0; border: none; border-radius: 7px; color: inherit; background: none; opacity: 0.75; }
  .shut:hover { opacity: 1; color: inherit; background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .tool { flex-shrink: 0; gap: 1px; min-width: 34px; padding: 0 0.35rem; justify-content: center; }
  .tool b { font-size: 0.78rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  .row .strip { flex: 1; }
  .row { box-sizing: border-box; height: 40px; padding: 0 0.6rem 4px; }
  :global(html.mobile) .row { height: 46px; padding: 0 0.4rem 6px; }
  :global(html.mobile) .strip { height: 40px; }
  /* A finger drags them; there is nothing to scroll. */
  :global(html.mobile) .tab { height: 38px; touch-action: none; }
  /* Over a book of several, a little lower. */
  :global(html.mobile) .split .strip { height: 34px; }
  :global(html.mobile) .split .tab { height: 32px; }
  :global(html.mobile) .name { padding-left: 0.6rem; font-size: 0.8rem; }
  :global(html.mobile) .tool { height: 40px; min-width: 40px; }
  /* A finger needs the room: only the tab in use has its cross, and the others are closed from their menu or the list. */
  :global(html.mobile) .tab:not(.active) .shut { display: none; }
  :global(html.mobile) .tab:not(.active) .name { padding-right: 0.6rem; }
  :global(html.mobile) .shut { width: 34px; height: 34px; margin-right: 1px; }
</style>
