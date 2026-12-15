<script lang="ts">
  import { t } from '../i18n'
  import { onMount } from 'svelte'

  let {
    title,
    message,
    confirmLabel = t('ui.delete'),
    danger = true,
    altLabel,
    onAlt,
    onConfirm,
    onCancel,
  }: {
    title: string
    message: string
    confirmLabel?: string
    /** Style the confirm button as destructive. */
    danger?: boolean
    /** A second way to go ahead (a milder one than the confirm button): the buttons are then stacked. */
    altLabel?: string
    onAlt?: () => void
    onConfirm: () => void
    onCancel: () => void
  } = $props()

  let cancelButton: HTMLButtonElement

  // Focus starts on Cancel, so a stray Enter never deletes anything.
  onMount(() => cancelButton.focus())

  /** At the page's root, above what asked: a dialog (which moves itself there too) must not cover its own question. */
  function toBody(node: HTMLElement) {
    document.body.appendChild(node)
    return () => node.remove()
  }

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
    <div class="buttons" class:stacked={!!altLabel}>
      <button bind:this={cancelButton} onclick={onCancel}>{t('ui.cancel')}</button>
      {#if altLabel}<button class="alt" onclick={onAlt}>{altLabel}</button>{/if}
      <button class="confirm" class:danger onclick={onConfirm}>{confirmLabel}</button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed; inset: 0; z-index: 110; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; align-content: center; padding: 1rem;
    background: rgb(0 0 0 / 0.45); backdrop-filter: blur(2px); animation: fade 120ms ease-out;
  }
  .dialog {
    width: 100%; max-width: 380px; padding: 1.2rem 1.2rem 1rem; border-radius: 16px; color: var(--fg);
    background: color-mix(in srgb, var(--fg) 5%, var(--bg));
    border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent);
    box-shadow: 0 20px 60px rgb(0 0 0 / 0.35); animation: pop 140ms ease-out;
  }
  h2 { margin: 0 0 0.5rem; font-size: 1.05rem; }
  p { margin: 0 0 1.1rem; color: var(--muted); font-size: 0.9rem; line-height: 1.5; overflow-wrap: anywhere; }
  .buttons { display: flex; justify-content: flex-end; gap: 0.5rem; }
  /* Stacked: the strongest choice on top, Cancel last. */
  .buttons.stacked { flex-direction: column-reverse; }
  .buttons.stacked button { width: 100%; }
  .alt { color: #e5484d; border-color: color-mix(in srgb, #e5484d 55%, transparent); }
  .alt:hover { background: color-mix(in srgb, #e5484d 12%, transparent); color: #e5484d; }
  button { padding: 0.5rem 1rem; border-radius: 9px; font-size: 0.9rem; border-color: color-mix(in srgb, var(--muted) 40%, transparent); }
  .confirm { background: var(--accent); border-color: transparent; color: var(--bg); font-weight: 600; }
  .confirm.danger { background: #e5484d; color: #fff; }
  .confirm:hover { filter: brightness(1.08); color: #fff; border-color: transparent; }
  .confirm:not(.danger):hover { color: var(--bg); }

  /* A phone's own dialogs: round, the title large, and the choices plain coloured words at the bottom right, never
     filled boxes across the width. Too long for one row, they stand one under the other, still at the right. */
  :global(html.mobile) .backdrop { padding: 1.5rem; background: rgb(0 0 0 / 0.5); backdrop-filter: none; }
  :global(html.mobile) .dialog {
    max-width: 400px; padding: 1.5rem 1.5rem 1rem; border-radius: 28px; border: none;
    background: color-mix(in srgb, var(--fg) 8%, var(--bg)); box-shadow: 0 8px 32px rgb(0 0 0 / 0.3);
  }
  :global(html.mobile) h2 { margin-bottom: 0.9rem; font-size: 1.4rem; font-weight: 500; line-height: 1.3; }
  :global(html.mobile) p { margin-bottom: 1.4rem; font-size: 0.95rem; }
  :global(html.mobile) .buttons { flex-wrap: wrap; gap: 0.25rem 0.5rem; margin-right: -0.6rem; }
  :global(html.mobile) .buttons.stacked { align-items: flex-end; }
  :global(html.mobile) button,
  :global(html.mobile) .buttons.stacked button {
    width: auto; min-height: 44px; padding: 0 0.75rem; border: none; border-radius: 22px; background: none;
    color: var(--accent); font-size: 0.95rem; font-weight: 600; filter: none;
  }
  :global(html.mobile) .confirm.danger { color: #e5484d; }
  :global(html.mobile) button:active { background: color-mix(in srgb, currentColor 14%, transparent); }

  @keyframes fade { from { opacity: 0; } }
  @keyframes pop { from { opacity: 0; transform: translateY(8px) scale(0.98); } }
</style>
