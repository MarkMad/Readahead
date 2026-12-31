<script lang="ts">
  import { t } from '../i18n'
  import { cubicOut } from 'svelte/easing'
  import Icon from '../ui/Icon.svelte'
  import { animDuration } from '../ui/motion'
  import { isLetter } from '../platform/keys'
  import { bookMenu } from '../ui/menuState.svelte'

  // What to do with the books and folders picked in the library, all at once. It rises from the bottom while any are
  // picked. What a choice does not go for (a folder cannot be pinned) is left out.
  let {
    count,
    total,
    allPinned,
    allSynced,
    onPin,
    onMove,
    onMerge,
    onTags,
    onSync,
    onRemove,
    onAll,
    onClear,
  }: {
    count: number
    /** How many books and folders are shown, for "Select all". */
    total: number
    allPinned: boolean
    allSynced: boolean
    onPin?: () => void
    onMove: () => void
    /** Several folders into one. */
    onMerge?: () => void
    onTags?: () => void
    onSync?: () => void
    onRemove: () => void
    onAll: () => void
    onClear: () => void
  } = $props()

  // A keyboard does what the buttons do, while books are picked: Ctrl and the action's letter, Delete to remove. Not
  // while typing, nor over a dialog or a menu. (Ctrl+A and Esc are the library's: Home.svelte.)
  function keys(e: KeyboardEvent) {
    if (!count || bookMenu.id || document.querySelector('[aria-modal="true"], [role="listbox"]')) return
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]')) return
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey
    const letter = ctrl && (['p', 'm', 't', 's'] as const).find((l) => isLetter(e, l))
    if (letter) {
      e.preventDefault() // Ctrl+P would print, Ctrl+S save the page
      ;({ p: onPin, m: onMove, t: onTags, s: onSync })[letter]?.()
    } else if (e.key === 'Delete' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      onRemove()
    }
  }

  const rise = (_node: Element) => ({
    duration: animDuration(200),
    easing: cubicOut,
    css: (t: number, u: number) => `opacity: ${t}; translate: 0 ${u * 24}px`,
  })
</script>

<svelte:window onkeydown={keys} />

<div class="bar" role="toolbar" aria-label={t('pick.bar')} transition:rise>
  <button class="icon" onclick={onClear} aria-label={t('pick.clear')} title="{t('pick.clear')} (Esc)"><Icon name="close" size={16} /></button>
  <span class="count">{count ? t('pick.count', { n: count }) : t('pick.none')}</span>
  {#if count < total}
    <button class="text" onclick={onAll} title="{t('pick.all')} (Ctrl+Alt+A)">{t('pick.all')}</button>
  {/if}
  <span class="gap"></span>
  <fieldset class="actions" disabled={!count}>
  {#if onPin}
    <button onclick={onPin} title="{allPinned ? t('book.unpin') : t('book.pinTop')} (Ctrl+P)"><Icon name="pin" size={16} /><span>{allPinned ? t('pick.unpin') : t('pick.pin')}</span></button>
  {/if}
  <button onclick={onMove} title="{t('pick.moveTitle')} (Ctrl+M)"><Icon name="folder" size={16} /><span>{t('pick.move')}</span></button>
  {#if onMerge}<button onclick={onMerge}><Icon name="merge" size={16} /><span>{t('tags.merge')}</span></button>{/if}
  {#if onTags}<button onclick={onTags} title="{t('pick.tags')} (Ctrl+T)"><Icon name="tag" size={16} /><span>{t('pick.tags')}</span></button>{/if}
  {#if onSync}
    <button onclick={onSync} title="{allSynced ? t('pick.stopSync') : t('pick.sync')} (Ctrl+S)">
      <Icon name={allSynced ? 'cloudOff' : 'cloud'} size={16} /><span>{allSynced ? t('pick.stopSync') : t('pick.sync')}</span>
    </button>
  {/if}
  <button class="danger" onclick={onRemove} title="{t('pick.remove')} (Delete)"><Icon name="trash" size={16} /><span>{t('pick.remove')}</span></button>
  </fieldset>
</div>

<style>
  .bar {
    position: fixed; left: 50%; bottom: calc(1.25rem + env(safe-area-inset-bottom)); z-index: 40;
    transform: translateX(-50%); width: max-content; max-width: calc(100vw - 1.5rem); box-sizing: border-box;
    display: flex; align-items: center; gap: 0.25rem; padding: 0.4rem 0.5rem;
    border-radius: 14px; background: var(--panel, var(--bg)); color: var(--fg);
    border: 1px solid color-mix(in srgb, var(--fg) 12%, transparent);
    box-shadow: 0 8px 30px rgb(0 0 0 / 0.22), 0 2px 6px rgb(0 0 0 / 0.12);
    font-family: system-ui, sans-serif; font-size: 0.85rem;
  }
  /* The actions, dimmed until a book is picked. */
  .actions { display: flex; align-items: center; gap: 0.25rem; min-width: 0; border: none; margin: 0; padding: 0; }
  button:disabled { opacity: 0.4; pointer-events: none; }
  .count { padding: 0 0.35rem; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .gap { width: 0.5rem; flex-shrink: 0; }
  button {
    display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.45rem 0.6rem; border: none; border-radius: 9px;
    background: transparent; color: inherit; font: inherit; white-space: nowrap;
  }
  button :global(svg) { color: var(--muted); transition: color 120ms ease; }
  button:hover { background: color-mix(in srgb, var(--fg) 8%, transparent); }
  button:hover :global(svg) { color: var(--fg); }
  .icon { padding: 0.45rem; }
  .text { color: var(--accent); }
  .danger:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
  .danger:hover :global(svg) { color: var(--danger); }
  /* Narrow (a phone): the actions get a row of their own under the count, each with its name under its icon, so all
     of them fit whatever the width. */
  @media (max-width: 640px) {
    .bar { left: 0.75rem; right: 0.75rem; transform: none; width: auto; max-width: none; flex-wrap: wrap; row-gap: 0.3rem; }
    .gap { flex: 1; }
    .actions {
      flex-basis: 100%; justify-content: space-around; gap: 0; padding-top: 0.3rem;
      border-top: 1px solid color-mix(in srgb, var(--fg) 10%, transparent);
    }
    .actions button { flex: 1; min-width: 0; flex-direction: column; gap: 0.15rem; padding: 0.4rem 0.1rem; font-size: 0.72rem; }
    .actions button span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
    .actions button :global(svg) { width: 20px; height: 20px; }
  }
</style>
