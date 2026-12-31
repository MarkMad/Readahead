<script lang="ts">
  import { t } from '../i18n'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { fitsIn, flatten, height, MAX_DEPTH, MAX_FOLDER_NAME, subtree, type Folder } from './folders'

  let {
    title,
    folders,
    current,
    moving = [],
    withBooks = false,
    onPick,
    onNew,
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
    /** Make a folder and move there. Rejects with the reason when the name is not accepted. */
    onNew: (name: string, parent: string | null) => Promise<unknown>
    onCancel: () => void
  } = $props()

  // A folder cannot go into itself, nor so deep that its own subfolders pass the limit. Of several, some may go.
  const targets = $derived.by(() => {
    const inside = new Set(moving.flatMap((id) => [...subtree(folders, id)]))
    const goes = (to: string) => withBooks || !moving.length || moving.some((id) => fitsIn(folders, id, to))
    return flatten(folders).filter(({ folder }) => !inside.has(folder.id) && goes(folder.id))
  })

  /** The least levels that what is moved takes up: a new folder is offered only where it can go in. */
  const levels = $derived(withBooks || !moving.length ? 0 : Math.min(...moving.map((id) => height(folders, id))))
  const canHold = (depth: number) => depth + 1 + levels <= MAX_DEPTH

  /** The place a new folder is being named for. */
  let making = $state<{ parent: string | null } | null>(null)
  let name = $state('')
  let error = $state('')
  function begin(parent: string | null) {
    making = { parent }
    name = error = ''
  }
  async function make() {
    if (!name.trim()) return
    try {
      await onNew(name, making!.parent)
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
  }
  function keys(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault()
      void make()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      making = null
    }
  }
  const focused = (input: HTMLInputElement) => input.focus({ preventScroll: true })
</script>

{#snippet add(parent: string | null, depth: number, inside: string)}
  {#if canHold(depth)}
    <button type="button" class="add" aria-label={inside} title={inside} onclick={() => begin(parent)}><Icon name="folderPlus" size={17} /></button>
  {/if}
{/snippet}

{#snippet naming(parent: string | null, depth: number)}
  {#if making?.parent === parent && making}
    <div class="naming" style="padding-left: {0.6 + (depth + 1) * 1.1}rem">
      <Icon name="folder" size={15} />
      <input type="text" bind:value={name} oninput={() => (error = '')} onkeydown={keys} maxlength={MAX_FOLDER_NAME} placeholder={t('lib.folderName')} aria-label={t('lib.folderName')} {@attach focused} />
      <button type="button" class="go" disabled={!name.trim()} onclick={make}>{t('pick.move')}</button>
    </div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  {/if}
{/snippet}

<Dialog {title} compact width={380} onClose={onCancel}>
  <div class="targets">
    <div class="target">
      <button type="button" class="to" disabled={current === null} onclick={() => onPick(null)}>
        <Icon name="book" size={15} /> <span>{t('move.top')}</span>
      </button>
      {@render add(null, 0, t('lib.newFolder'))}
    </div>
    {@render naming(null, 0)}
    {#each targets as { folder, depth } (folder.id)}
      <div class="target">
        <button type="button" class="to" style="padding-left: {0.6 + depth * 1.1}rem" disabled={current === folder.id} onclick={() => onPick(folder.id)}>
          <Icon name="folder" size={15} /> <span>{folder.name}</span>
        </button>
        {@render add(folder.id, depth, `${t('lib.newFolderInside')}: ${folder.name}`)}
      </div>
      {@render naming(folder.id, depth)}
    {/each}
  </div>
</Dialog>

<style>
  .targets { display: flex; flex-direction: column; max-height: 45vh; overflow-y: auto; }
  .target { display: flex; flex-shrink: 0; align-items: center; }
  .to {
    display: flex; flex: 1; min-width: 0; align-items: center; gap: 0.5rem; min-height: 34px; padding: 0.35rem 0.6rem;
    border: none; border-radius: 8px; text-align: left; font-size: 0.9rem; color: var(--fg);
  }
  .to span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .to:hover:not(:disabled), .add:hover { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); }
  button:disabled { opacity: 0.4; cursor: default; }
  .add { display: grid; flex-shrink: 0; place-items: center; width: 34px; height: 34px; padding: 0; border: none; border-radius: 8px; color: var(--muted); }
  :global(html.mobile) .add { width: 44px; height: 44px; }
  .naming { display: flex; flex-shrink: 0; align-items: center; gap: 0.5rem; padding-block: 0.2rem; }
  .naming input {
    flex: 1; min-width: 0; padding: 0.4rem 0.6rem; border: 1px solid color-mix(in srgb, var(--fg) 18%, transparent); border-radius: 8px;
    background: transparent; color: var(--fg); font: inherit; font-size: 0.9rem;
  }
  .naming input:focus { outline: none; border-color: var(--accent); }
  .go { flex-shrink: 0; padding: 0.4rem 0.7rem; border: none; border-radius: 8px; background: var(--accent); color: #fff; font-size: 0.85rem; font-weight: 600; }
  :global(html:not(.mobile)) .go:hover:not(:disabled) { color: #fff; filter: brightness(1.08); }
  .error { margin: 0.2rem 0 0.4rem 0.6rem; font-size: 0.82rem; color: var(--danger); }
</style>
