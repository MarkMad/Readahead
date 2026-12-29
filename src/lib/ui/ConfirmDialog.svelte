<script lang="ts">
  import { t } from '../i18n'
  import { onMount, untrack } from 'svelte'
  import { toBody } from './motion'

  let {
    title,
    message,
    confirmLabel = t('ui.delete'),
    danger = true,
    altLabel,
    altDanger,
    row = false,
    wait = 0,
    onAlt,
    onConfirm,
    onCancel,
  }: {
    title: string
    message: string
    confirmLabel?: string
    /** Style the confirm button as destructive. */
    danger?: boolean
    /** A second way to go ahead: stacked by default, or tucked on the left when `row` is set. */
    altLabel?: string
    /** Style the alt button as destructive (defaults to `danger`). */
    altDanger?: boolean
    /** Keep three buttons on one horizontal row (e.g. Leave … Cancel / Save), matching native OS dialogs. */
    row?: boolean
    /** So many seconds pass before it can be confirmed, to have the message read. The button counts them. */
    wait?: number
    onAlt?: () => void
    onConfirm: () => void
    onCancel: () => void
  } = $props()

  const isAltDanger = $derived(altDanger ?? danger)

  let cancelButton = $state<HTMLButtonElement>()

  // Focus starts on Cancel, so a stray Enter never deletes anything.
  onMount(() => cancelButton?.focus())

  let left = $state(untrack(() => wait))
  onMount(() => {
    if (!left) return
    const end = performance.now() + left * 1000
    const clock = setInterval(() => {
      left = Math.max(0, Math.ceil((end - performance.now()) / 1000))
      if (!left) clearInterval(clock)
    }, 200)
    return () => clearInterval(clock)
  })

  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onCancel()
    }
  }
</script>

<svelte:window onkeydown={keydown} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="backdrop" onclick={onCancel} {@attach toBody}>
  <div class="dialog" role="alertdialog" tabindex="-1" aria-modal="true" aria-label={title} onclick={(e) => e.stopPropagation()}>
    <h2>{title}</h2>
    <p>{message}</p>
    <div class="buttons" class:stacked={!!altLabel && !row} class:row={!!altLabel && row}>
      {#if altLabel && row}
        <button class="alt" class:danger={isAltDanger} onclick={onAlt}>{altLabel}</button>
        <button class="cancel" bind:this={cancelButton} onclick={onCancel}>{t('ui.cancel')}</button>
      {:else}
        <button class="cancel" bind:this={cancelButton} onclick={onCancel}>{t('ui.cancel')}</button>
        {#if altLabel}<button class="alt" class:danger={isAltDanger} onclick={onAlt}>{altLabel}</button>{/if}
      {/if}
      <button class="confirm" class:danger disabled={left > 0} onclick={onConfirm}>{confirmLabel}{#if left}{" "}<span class="left">({left})</span>{/if}</button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed; inset: 0; z-index: 110; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; align-content: center; padding: 1rem;
    background: rgb(0 0 0 / 0.45); animation: fade 140ms ease-out;
  }
  .dialog {
    width: 100%; max-width: 400px; padding: 1.2rem 1.3rem; border-radius: 12px; color: var(--fg);
    background: color-mix(in srgb, var(--fg) 4%, var(--bg));
    border: 1px solid color-mix(in srgb, var(--fg) 12%, transparent);
    box-shadow: 0 24px 70px rgb(0 0 0 / 0.4); animation: pop 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  h2 { margin: 0 0 0.45rem; font-size: 1.05rem; font-weight: 600; }
  p { margin: 0 0 1.25rem; color: var(--muted); font-size: 0.9rem; line-height: 1.5; overflow-wrap: anywhere; }
  .buttons { display: flex; justify-content: flex-end; align-items: center; gap: 0.5rem; }
  /* Stacked: the strongest choice on top, Cancel last. */
  .buttons.stacked { flex-direction: column-reverse; }
  .buttons.stacked button { width: 100%; }
  /* Horizontal 3-action row: secondary/discard tucked to the left, Cancel + primary on the right. */
  .buttons.row .alt { margin-right: auto; background: none; }
  .buttons.row .alt:hover { background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .buttons.row .alt.danger:hover { background: color-mix(in srgb, var(--danger) 12%, transparent); }

  /* As in the other dialogs (Dialog.svelte). */
  button {
    min-width: 5.5rem; padding: 0.45rem 1rem; border: none; border-radius: 7px; font-size: 0.9rem;
    color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 13%, transparent); }
  .alt.danger { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
  .alt.danger:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 18%, transparent); }
  .confirm { font-weight: 600; color: #fff; background: var(--accent); }
  .confirm.danger { background: var(--danger); }
  .confirm:disabled { opacity: 0.45; cursor: default; }
  .left { font-variant-numeric: tabular-nums; }
  :global(html:not(.mobile)) .confirm:hover:not(:disabled) { color: #fff; background: var(--accent); filter: brightness(1.08); }
  :global(html:not(.mobile)) .confirm.danger:hover { background: var(--danger); }

  /* A phone's own dialogs: round, the title large, and the choices plain coloured words at the bottom right, never
     filled boxes across the width. Too long for one row, they stand one under the other, still at the right. */
  :global(html.mobile) .backdrop { padding: 1.5rem; background: rgb(0 0 0 / 0.5); }
  :global(html.mobile) .dialog {
    max-width: 400px; padding: 1.5rem 1.5rem 1rem; border-radius: 28px; border: none;
    background: color-mix(in srgb, var(--fg) 8%, var(--bg)); box-shadow: 0 8px 32px rgb(0 0 0 / 0.3);
  }
  :global(html.mobile) h2 { margin-bottom: 0.9rem; font-size: 1.4rem; font-weight: 500; line-height: 1.3; }
  :global(html.mobile) p { margin-bottom: 1.4rem; font-size: 0.95rem; }
  :global(html.mobile) .buttons { flex-wrap: wrap; gap: 0.25rem 0.5rem; margin-right: -0.6rem; }
  :global(html.mobile) .buttons.stacked { align-items: flex-end; }
  :global(html.mobile) .buttons.row .alt { margin-right: auto; }
  :global(html.mobile) button,
  :global(html.mobile) .buttons.stacked button {
    width: auto; min-width: 0; min-height: 44px; padding: 0 0.75rem; border: none; border-radius: 22px; background: none;
    color: var(--accent); font-size: 0.95rem; font-weight: 600; filter: none;
  }
  :global(html.mobile) .cancel { color: var(--muted); }
  :global(html.mobile) .confirm.danger, :global(html.mobile) .alt.danger { color: var(--danger); background: none; }
  :global(html.mobile) .buttons button:active:not(:disabled) { background: color-mix(in srgb, currentColor 14%, transparent); }

  @keyframes fade { from { opacity: 0; } }
  @keyframes pop { from { opacity: 0; transform: scale(0.96); } }
</style>
