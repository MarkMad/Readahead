<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import { bookMenu, menuAction, openMenuAtPointer, toggleMenuAtButton } from './bookMenu.svelte'
  import { booksWithin, childFolders, folderPath, MAX_DEPTH, type Folder } from './folders'
  import { coverUrl, titleHue, type Book } from './library'
  import { visibleBooks, type Layout, type Sort } from './libraryView'
  import { pins } from './pins.svelte'
  import { flushSync } from 'svelte'
  import { settings } from '../settings/settings.svelte'

  let {
    folders,
    books,
    current,
    showFolders,
    tiles = false,
    part = 'all',
    layout = 'grid',
    sort = 'recent',
    onGo,
    onNew,
    onRename,
    onMove,
    onFlatten,
    onDelete,
  }: {
    folders: Folder[]
    books: Book[]
    current: string | null
    /** Hidden while searching or filtering, when the shelf lists matches from the subfolders too. */
    showFolders: boolean
    /** Each folder as a tile among the books, showing the covers of the first books in it, not as a chip. */
    tiles?: boolean
    /** With tiles, the path above the shelf ('bar') and the tiles in it ('tiles') are drawn apart (see Home). */
    part?: 'all' | 'bar' | 'tiles'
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
  } = $props()

  const path = $derived(folderPath(folders, current))
  const children = $derived(childFolders(folders, current))
  /** The covers a folder's tile shows: its first books in the shelf's order, those in its subfolders too. */
  const TILE_COVERS = 4
  const firstBooks = (folder: Folder) =>
    visibleBooks(booksWithin(books, folders, folder.id), '', sort, pins.ids).slice(0, TILE_COVERS)

  /**
   * Open a folder from its tile: the tile's box opens out into the folder's shelf, and each small cover in it grows into
   * that book's cover there (a view transition, as the grid and list switch in LibraryControls).
   */
  function openTile(folder: Folder, box: HTMLElement) {
    const doc = document as Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } }
    if (!settings.animations || !doc.startViewTransition) return onGo(folder.id)
    const minis = [...box.querySelectorAll<HTMLElement>('.mini[data-id]')]
    const named: HTMLElement[] = []
    const name = (el: HTMLElement | null, as: string) => {
      if (!el) return
      el.style.viewTransitionName = as
      named.push(el)
    }
    name(box, 'folder-open')
    minis.forEach((m, i) => name(m, `folder-book-${i}`))
    doc
      .startViewTransition(() => {
        flushSync(() => onGo(folder.id))
        for (const el of named.splice(0)) el.style.viewTransitionName = ''
        name(document.querySelector<HTMLElement>('.books'), 'folder-open')
        minis.forEach((m, i) => name(document.querySelector(`article[data-book="${CSS.escape(m.dataset.id!)}"] .cover`), `folder-book-${i}`))
      })
      .finished.finally(() => named.forEach((el) => (el.style.viewTransitionName = '')))
  }
</script>

{#snippet menu(folder: Folder)}
  {#if bookMenu.id === `folder:${folder.id}`}
    <Menu>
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

{#if current && part !== 'tiles'}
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

{#if showFolders && children.length && tiles && part !== 'bar'}
  <!-- Inside the shelf's grid or list (display: contents), so the folders are its first items. -->
  <div class="tiles {layout}">
    {#each children as folder (folder.id)}
      {@const count = booksWithin(books, folders, folder.id).length}
      {@const first = firstBooks(folder)}
      {@const label = `${folder.name}, ${t('lib.books', { n: count })}`}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="tile" data-drop-folder={folder.id} data-folder-tile oncontextmenu={(e) => openMenuAtPointer(`folder:${folder.id}`, e)}>
        <button class="box" class:empty={!first.length} onclick={(e) => openTile(folder, e.currentTarget)} title={label} aria-label={label}>
          {#if first.length}
            <span class="minis">
              {#each first as book (book.id)}
                {@const url = coverUrl(book)}
                <span class="mini" data-id={book.id} style="--h: {titleHue(book.title)}">
                  {#if url}<img src={url} alt="" loading="lazy" class:page={book.format === 'pdf'} />{/if}
                </span>
              {/each}
            </span>
          {:else}
            <Icon name="folder" size={layout === 'grid' ? 34 : 22} />
          {/if}
        </button>
        <div class="meta">
          <button class="name" onclick={(e) => openTile(folder, e.currentTarget.closest('.tile')!.querySelector('.box')!)}>{folder.name}</button>
          <div class="row">
            <span class="count">{t('lib.books', { n: count })}</span>
            {@render more(folder)}
          </div>
        </div>
      </div>
      {@render menu(folder)}
    {/each}
  </div>
{:else if showFolders && children.length && !tiles}
  <div class="folders">
    {#each children as folder (folder.id)}
      {@const count = booksWithin(books, folders, folder.id).length}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="folder" data-drop-folder={folder.id} oncontextmenu={(e) => openMenuAtPointer(`folder:${folder.id}`, e)}>
        <button class="open" onclick={() => onGo(folder.id)} title="{folder.name}, {t('lib.books', { n: count })}">
          <Icon name="folder" size={18} />
          <span class="name">{folder.name}</span>
          <span class="count">{count}</span>
        </button>
        {@render more(folder)}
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
    display: flex; align-items: center; max-width: 100%; padding-right: 2px; border-radius: 10px;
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

  /* Folders as tiles: items of the books' grid or list (BookShelf.svelte), placed and sized by it. */
  .tiles { display: contents; }
  .tile { position: relative; min-width: 0; }
  .tiles.grid .tile { display: flex; flex-direction: column; gap: 0.6rem; }
  .tiles.list .tile { display: flex; align-items: center; gap: 1rem; padding: 0.6rem; border-radius: 12px; }
  .tiles.list .tile:hover { background: color-mix(in srgb, var(--fg) 5%, transparent); }
  /* A book dropped on it lands in it (BookDrag.svelte): no ring, the box just grows a little to take it. */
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
    background: linear-gradient(160deg, hsl(var(--h) 45% 46%), hsl(calc(var(--h) + 40) 50% 30%));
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
</style>
