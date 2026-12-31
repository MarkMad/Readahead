<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import { bookMenu, menuAction, openMenuAtPointer, toggleMenuAtButton } from '../ui/menuState.svelte'
  import { booksWithin, childFolders, emptyFolders, folderPath, MAX_DEPTH, type Folder } from './folders'
  import { coverUrl, isPaged, titleHue, type Book } from './library'
  import { sortFolders, tileBooks, type Layout, type Sort } from './libraryView'
  import { pins } from './pins.svelte'
  import { isSelected, picking as isPicking } from './selection.svelte'

  let {
    folders,
    books,
    current,
    showFolders,
    tiles = false,
    part = 'all',
    tile,
    layout = 'grid',
    sort = 'recent',
    onGo,
    onNew,
    onRename,
    onMove,
    onFlatten,
    onDelete,
    onPick,
    onDeleteEmpty,
  }: {
    folders: Folder[]
    books: Book[]
    current: string | null
    /** Hidden while searching or filtering, when the shelf lists matches from the subfolders too. */
    showFolders: boolean
    /** Each folder as a tile among the books, showing the covers of the first books in it, not as a chip. */
    tiles?: boolean
    /** With tiles, the path above the shelf ('bar') and each tile in it ('tile') are drawn apart (see Home). */
    part?: 'all' | 'bar' | 'tiles' | 'tile'
    /** Single folder to render when `part === 'tile'`. */
    tile?: Folder
    /** The books' layout, which the tiles follow. */
    layout?: Layout
    /** The shelf's order, which picks the covers a tile shows. */
    sort?: Sort
    onGo: (id: string | null) => void
    onNew: (parentId: string | null) => void
    onRename: (f: Folder) => void
    onMove: (f: Folder) => void
    onFlatten: (f: Folder) => void
    onDelete: (f: Folder) => void
    /** Picked for acting on with others; `range` with Shift. */
    onPick: (id: string, range: boolean) => void
    /** Delete every folder that has no book in it, wherever it is. */
    onDeleteEmpty: () => void
  } = $props()

  const path = $derived(folderPath(folders, current))
  const children = $derived(sortFolders(childFolders(folders, current), sort))
  const picking = $derived(isPicking())
  const empty = $derived(emptyFolders(folders, books).length)

  /** As on a book (BookCard.svelte): with Ctrl (⌘) or Shift, or while some are picked, a click picks it. */
  function click(e: MouseEvent, folder: Folder) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || picking) onPick(folder.id, e.shiftKey)
    else onGo(folder.id)
  }
  const noTextPick = (e: MouseEvent) => e.shiftKey && e.preventDefault()
</script>

{#snippet menu(folder: Folder)}
  {#if bookMenu.id === `folder:${folder.id}`}
    <Menu>
      <button role="menuitem" onclick={menuAction(() => onPick(folder.id, false))}><Icon name="check" size={14} /> {t('book.select')}</button>
      <!-- These folders are one level below the path, and the deepest level holds no folders. -->
      {#if path.length + 1 < MAX_DEPTH}
        <button role="menuitem" onclick={menuAction(() => onNew(folder.id))}>
          <Icon name="folderPlus" size={14} /> {t('lib.newFolderInside')}
        </button>
      {/if}
      <button role="menuitem" onclick={menuAction(() => onRename(folder))}><Icon name="pencil" size={14} /> {t('lib.rename')}</button>
      <button role="menuitem" onclick={menuAction(() => onMove(folder))}><Icon name="folder" size={14} /> {t('lib.moveTo')}</button>
      {#if childFolders(folders, folder.id).length}
        <button role="menuitem" onclick={menuAction(() => onFlatten(folder))}><Icon name="flatten" size={14} /> {t('lib.flatten')}</button>
      {/if}
      <hr />
      <button role="menuitem" class="danger" onclick={menuAction(() => onDelete(folder))}>
        <Icon name="trash" size={14} /> {t('lib.deleteFolder')}
      </button>
      {#if empty > 1}
        <button role="menuitem" class="danger" onclick={menuAction(onDeleteEmpty)}><Icon name="trash" size={14} /> {t('lib.deleteEmpty', { n: empty })}</button>
      {/if}
    </Menu>
  {/if}
{/snippet}

{#snippet more(folder: Folder)}
  <button
    class="more"
    aria-label={t('lib.folderActions', { name: folder.name })}
    aria-haspopup="menu"
    aria-expanded={bookMenu.id === `folder:${folder.id}`}
    onclick={(e) => toggleMenuAtButton(`folder:${folder.id}`, e)}
  >
    <Icon name="more" size={22} />
  </button>
{/snippet}

{#snippet tick(folder: Folder)}
  {@const picked = isSelected(folder.id)}
  <button class="tick" onclick={() => onPick(folder.id, false)} aria-label={t(picked ? 'card.unselect' : 'card.select', { title: folder.name })} aria-pressed={picked}>
    <Icon name="check" size={tiles && layout === 'grid' ? 14 : 11} />
  </button>
{/snippet}

{#if current && part !== 'tiles' && part !== 'tile'}
  <nav aria-label={t('lib.folderPath')}>
    <button data-drop-folder="" onclick={() => onGo(null)}>{t('lib.library')}</button>
    {#each path as f, i (f.id)}
      <Icon name="chevron" size={13} />
      <button
        aria-current={i === path.length - 1 ? 'page' : undefined}
        data-drop-folder={i === path.length - 1 ? undefined : f.id}
        onclick={() => onGo(f.id)}>{f.name}</button
      >
    {/each}
  </nav>
{/if}

{#snippet tileCard(folder: Folder)}
  {@const count = booksWithin(books, folders, folder.id).length}
  {@const first = tileBooks(books, folders, folder.id, sort, pins.ids)}
  {@const label = `${folder.name}, ${t('lib.books', { n: count })}`}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="tile" class:picked={isSelected(folder.id)} class:picking data-folder={folder.id} data-drop-folder={folder.id} data-folder-tile oncontextmenu={(e) => openMenuAtPointer(`folder:${folder.id}`, e)}>
    <button class="box" class:empty={!first.length} onclick={(e) => click(e, folder)} onmousedown={noTextPick} title={label} aria-label={label}>
      {#if first.length}
        <span class="minis">
          {#each first as book (book.id)}
            {@const url = coverUrl(book)}
            <span class="mini" data-id={book.id} style="--h: {titleHue(book.title)}">
              {#if url}<img src={url} alt="" loading="lazy" class:page={isPaged(book.format)} />{/if}
            </span>
          {/each}
        </span>
      {:else}
        <Icon name="folder" size={layout === 'grid' ? 34 : 22} />
      {/if}
    </button>
    <div class="meta">
      <button class="name" onclick={(e) => click(e, folder)} onmousedown={noTextPick}>{folder.name}</button>
      <div class="row">
        <span class="count">{t('lib.books', { n: count })}</span>
        {@render more(folder)}
      </div>
    </div>
    {@render tick(folder)}
  </div>
  {@render menu(folder)}
{/snippet}

{#if part === 'tile' && tile}
  <div class="tiles {layout}">
    {@render tileCard(tile)}
  </div>
{:else if showFolders && children.length && tiles && part !== 'bar'}
  <!-- Inside the shelf's grid or list (display: contents), so the folders are its first items. -->
  <div class="tiles {layout}">
    {#each children as folder (folder.id)}
      {@render tileCard(folder)}
    {/each}
  </div>
{:else if showFolders && children.length && !tiles && part !== 'tile'}
  <div class="folders">
    {#each children as folder (folder.id)}
      {@const count = booksWithin(books, folders, folder.id).length}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="folder" class:picked={isSelected(folder.id)} class:picking data-folder={folder.id} data-drop-folder={folder.id} oncontextmenu={(e) => openMenuAtPointer(`folder:${folder.id}`, e)}>
        <button class="open" onclick={(e) => click(e, folder)} onmousedown={noTextPick} title="{folder.name}, {t('lib.books', { n: count })}">
          <Icon name="folder" size={18} />
          <span class="name">{folder.name}</span>
          <span class="count">{count}</span>
        </button>
        {@render more(folder)}
        {@render tick(folder)}
      </div>
      {@render menu(folder)}
    {/each}
  </div>
{/if}

<style>
  nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0.15rem; margin-bottom: 0.8rem; color: var(--muted); }
  nav button { padding: 0.2rem 0.45rem; border: none; border-radius: 7px; font-size: 0.9rem; overflow-wrap: anywhere; }
  nav button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent); }
  nav button[aria-current] { color: var(--fg); font-weight: 600; }

  .folders { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-bottom: 1.25rem; }
  .folder {
    position: relative; display: flex; align-items: center; max-width: 100%; padding-right: 2px; border-radius: 10px;
    background: color-mix(in srgb, var(--fg) 6%, transparent);
  }
  .folder:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .open { display: flex; align-items: center; gap: 0.5rem; min-width: 0; height: 38px; padding: 0 0.35rem 0 0.7rem; border: none; font-size: 0.85rem; }
  .open:hover { color: var(--fg); }
  .name { max-width: 14rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .count { color: var(--muted); font-size: 0.78rem; font-variant-numeric: tabular-nums; }
  .more { display: grid; place-items: center; width: 38px; height: 36px; padding: 0; border: none; border-radius: 8px; color: var(--muted); }
  .more:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent); }
  :global(html.mobile) .more { width: 46px; height: 44px; }
  :global(html.mobile) .more :global(svg) { width: 26px; height: 26px; }

  /* Picking, as for books (BookCard.svelte): a round tick, on a tile's top right corner, and on a chip in place of its icon. */
  .tick {
    position: absolute; top: 6px; right: 6px; z-index: 1; display: grid; place-items: center;
    width: 24px; height: 24px; min-height: 0; padding: 0; border-radius: 50%;
    border: 2px solid #fff; background: rgb(0 0 0 / 0.35); color: transparent; box-shadow: 0 1px 4px rgb(0 0 0 / 0.35);
    opacity: 0; scale: 0.8; transition: opacity 140ms ease, scale 160ms ease, background 140ms ease, color 140ms ease;
  }
  .folder .tick, .tiles.list .tick { width: 18px; height: 18px; border-width: 1.5px; }
  .folder .tick { top: calc(50% - 9px); right: auto; left: 0.7rem; }
  .tiles.list .tick { top: 50%; right: auto; left: calc(0.6rem + 52px - 9px); translate: 0 -50%; }
  :is(.tile, .folder).picking .tick { opacity: 1; scale: 1; }
  .folder.picking .open :global(svg) { opacity: 0; }
  @media (hover: hover) {
    :is(.tile, .folder):hover .tick { opacity: 1; scale: 1; }
    .folder:hover .open :global(svg) { opacity: 0; }
  }
  .tick:hover { background: rgb(0 0 0 / 0.55); color: rgb(255 255 255 / 0.7); }
  .picked .tick, .picked .tick:hover { background: var(--accent); border-color: var(--accent); color: #fff; }
  :global(html.mobile) .tiles.grid .tick { width: 28px; height: 28px; }
  :global(html.mobile) .tiles.list .tick { top: calc(0.6rem + 39px); width: 22px; height: 22px; }
  .folder.picked { background: color-mix(in srgb, var(--accent) 14%, transparent); box-shadow: 0 0 0 2px var(--accent); }
  .tiles.list .tile.picked { background: color-mix(in srgb, var(--accent) 10%, transparent); }
  .tile.picked .box { outline: 3px solid var(--accent); outline-offset: 2px; scale: 0.94; }
  .tiles.list .tile.picked .box { outline-width: 2px; }
  .tile.picking .box:hover { transform: none; }
  :is(.tile, .folder):global(.drop-over) .tick { opacity: 0; }

  /* Folders as tiles: items of the books' grid or list (BookShelf.svelte), placed and sized by it. */
  .tiles { display: contents; }
  .tile { position: relative; min-width: 0; }
  .tiles.grid .tile { display: flex; flex-direction: column; gap: 0.6rem; }
  .tiles.list .tile { display: flex; align-items: center; gap: 1rem; padding: 0.6rem; border-radius: 12px; }
  .tiles.list .tile:hover { background: color-mix(in srgb, var(--fg) 5%, transparent); }
  /* What is dropped on it lands in it (BookDrag.svelte): no ring, the box just grows a little to take it. */
  .tile:global(.drop-over) { outline: none; }

  /* The folder: a tinted box the shape of a cover, holding the covers of up to four of its books, two by two, as a book
     held over another turns into one (BookCard.svelte). */
  .box {
    position: relative; display: block; padding: 0;
    aspect-ratio: 2 / 3; border: none; border-radius: 10px; color: var(--muted);
    background: color-mix(in srgb, var(--fg) 13%, var(--bg));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--fg) 10%, transparent), 0 1px 2px rgb(0 0 0 / 0.12),
      0 6px 18px rgb(0 0 0 / 0.08);
    transition: transform 160ms ease, scale 220ms cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 160ms ease;
  }
  .box.empty { display: grid; place-items: center; }
  /* Set in from the box's own edges (a padding in % would be a share of the row, which in a list is the page). */
  .minis {
    position: absolute; inset: 12%; display: grid; grid-template-columns: 1fr 1fr; align-content: center;
    column-gap: 10%; row-gap: 6%;
  }
  .tiles.list .minis { inset: 10%; }
  .tiles.grid .box { width: 100%; }
  .tiles.list .box { width: 52px; flex-shrink: 0; border-radius: 6px; }
  @media (hover: hover) {
    .box:hover { transform: translateY(-3px); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--fg) 10%, transparent), 0 2px 4px rgb(0 0 0 / 0.14), 0 12px 28px rgb(0 0 0 / 0.14); }
  }
  .tile:global(.drop-over) .box { transform: none; scale: 1.06; }
  .mini {
    display: block; aspect-ratio: 2 / 3; overflow: hidden; border-radius: 4px; box-shadow: 0 1px 3px rgb(0 0 0 / 0.3);
    background: linear-gradient(160deg, hsl(var(--h) 45% 46%), hsl(calc(var(--h) + 12) 48% 30%));
  }
  .tiles.list .mini { border-radius: 2px; }
  .mini img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .mini img.page { object-fit: contain; background: #fff; }

  .tile .meta { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 0.15rem; }
  .tile .name {
    max-width: 100%; padding: 0; border: none; text-align: left; font-weight: 600; font-size: 0.9rem;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .tile .name:hover { color: var(--accent); }
  .tile .row { display: flex; align-items: center; gap: 0.5rem; }
  .tile .count { font-size: 0.75rem; }
  .tile .more { width: 26px; height: 26px; margin-left: auto; border-radius: 7px; }
  .tile .more :global(svg) { width: 20px; height: 20px; }
  /* As close together as a book's lines in the list (BookCard.svelte). */
  :global(html.mobile) .tiles.list .tile { align-items: flex-start; }
  :global(html.mobile) .tiles.list .meta { margin-top: -4px; }
  :global(html.mobile) .tiles.list .name { min-height: 0; padding: 0.5rem 0; margin: -0.5rem 0; line-height: 1.3; }
  :global(html.mobile) .tiles.list .more { position: relative; width: 26px; height: 26px; min-height: 0; }
  :global(html.mobile) .tiles.list .more::after { content: ''; position: absolute; inset: -9px; }
</style>
