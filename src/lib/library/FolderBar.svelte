<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import { bookMenu, menuAction, openMenuAtPointer, toggleMenuAtButton } from './bookMenu.svelte'
  import { booksWithin, childFolders, folderPath, MAX_DEPTH, type Folder } from './folders'
  import type { Book } from './library'

  let {
    folders,
    books,
    current,
    showFolders,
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
    onGo: (id: string | null) => void
    onNew: (parentId: string | null) => void
    onRename: (f: Folder) => void
    onMove: (f: Folder) => void
    onFlatten: (f: Folder) => void
    onDelete: (f: Folder) => void
  } = $props()

  const path = $derived(folderPath(folders, current))
  const children = $derived(childFolders(folders, current))
</script>

{#if current}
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

{#if showFolders && children.length}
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
        <button
          class="more"
          aria-label={t('lib.folderActions', { name: folder.name })}
          aria-haspopup="menu"
          aria-expanded={bookMenu.id === `folder:${folder.id}`}
          onclick={(e) => toggleMenuAtButton(`folder:${folder.id}`, e)}
        >
          <Icon name="more" size={22} />
        </button>
      </div>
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
</style>
