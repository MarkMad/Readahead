<script lang="ts">
  import { t } from '../i18n'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { fitsIn, flatten, subtree, type Folder } from './folders'

  let {
    title,
    folders,
    current,
    moving = [],
    withBooks = false,
    onPick,
    onCancel,
  }: {
    title: string
    folders: Folder[]
    /** Where it is now, which is not offered; undefined for books in different places. */
    current: string | null | undefined
    /** The folders being moved; none when it is only books. */
    moving?: string[]
    /** Books are moved with the folders. */
    withBooks?: boolean
    onPick: (folderId: string | null) => void
    onCancel: () => void
  } = $props()

  // A folder cannot go into itself, nor so deep that its own subfolders pass the limit. Of several, some may go.
  const targets = $derived.by(() => {
    const inside = new Set(moving.flatMap((id) => [...subtree(folders, id)]))
    const goes = (to: string) => withBooks || !moving.length || moving.some((id) => fitsIn(folders, id, to))
    return flatten(folders).filter(({ folder }) => !inside.has(folder.id) && goes(folder.id))
  })
</script>

<Dialog {title} compact width={380} onClose={onCancel}>
  <div class="targets">
    <button type="button" disabled={current === null} onclick={() => onPick(null)}>
      <Icon name="book" size={15} /> {t('move.top')}
    </button>
    {#each targets as { folder, depth } (folder.id)}
      <button type="button" style="padding-left: {0.6 + depth * 1.1}rem" disabled={current === folder.id} onclick={() => onPick(folder.id)}>
        <Icon name="folder" size={15} /> <span>{folder.name}</span>
      </button>
    {/each}
  </div>
  {#if !folders.length}<p>{t('move.noFolders')}</p>{/if}
</Dialog>

<style>
  .targets { display: flex; flex-direction: column; max-height: 45vh; overflow-y: auto; }
  button {
    display: flex; flex-shrink: 0; align-items: center; gap: 0.5rem; min-height: 34px; padding: 0.35rem 0.6rem;
    border: none; border-radius: 8px; text-align: left; font-size: 0.9rem; color: var(--fg);
  }
  button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button:hover:not(:disabled) { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); }
  button:disabled { opacity: 0.4; cursor: default; }
  p { margin: 0.6rem 0 0; font-size: 0.82rem; color: var(--muted); }
</style>
