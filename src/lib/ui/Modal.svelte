<script lang="ts">
  import { t } from '../i18n'
  import type { Snippet } from 'svelte'

  let {
    title,
    confirmLabel = t('ui.save'),
    onConfirm,
    onCancel,
    children,
  }: {
    title: string
    /** null: no confirm button (picking something in the body is the answer). */
    confirmLabel?: string | null
    onConfirm?: () => void
    onCancel: () => void
    children: Snippet
  } = $props()

  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onCancel()
    }
  }
</script>

<svelte:window onkeydown={keydown} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="backdrop" onclick={onCancel}>
  <div class="dialog" role="dialog" tabindex="-1" aria-modal="true" aria-label={title} onclick={(e) => e.stopPropagation()}>
    <form
      onsubmit={(e) => {
        e.preventDefault()
        onConfirm?.()
      }}
    >
      <h2>{title}</h2>
      {@render children()}
      <div class="buttons">
        <button type="button" onclick={onCancel}>{t('ui.cancel')}</button>
        {#if confirmLabel}<button type="submit" class="confirm">{confirmLabel}</button>{/if}
      </div>
    </form>
  </div>
</div>

<style>
  .backdrop {
    position: fixed; inset: 0; z-index: 100; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; padding: 1rem;
    /* Taller than the screen (a phone on its side, the keyboard up): it scrolls, and starts at its top, not cut off. */
    align-content: safe center; overflow-y: auto; overscroll-behavior: contain;
    background: rgb(0 0 0 / 0.45); backdrop-filter: blur(2px);
  }
  .dialog {
    width: 100%; max-width: 380px; padding: 1.2rem 1.2rem 1rem; border-radius: 16px; color: var(--fg);
    background: color-mix(in srgb, var(--fg) 5%, var(--bg));
    border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent);
    box-shadow: 0 20px 60px rgb(0 0 0 / 0.35);
  }
  h2 { margin: 0 0 0.8rem; font-size: 1.05rem; overflow-wrap: anywhere; }
  .buttons { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 1.1rem; }
  .buttons button { padding: 0.5rem 1rem; border-radius: 9px; font-size: 0.9rem; border-color: color-mix(in srgb, var(--muted) 40%, transparent); }
  .buttons .confirm { background: var(--accent); border-color: transparent; color: var(--bg); font-weight: 600; }
  .buttons .confirm:hover { filter: brightness(1.08); color: var(--bg); border-color: transparent; }

  /* Text fields inside any dialog. */
  .dialog :global(input[type='text']) {
    width: 100%; height: 36px; padding: 0 0.7rem; border-radius: 9px; font: inherit; font-size: 0.9rem; color: var(--fg);
    background: var(--bg); border: 1px solid color-mix(in srgb, var(--muted) 40%, transparent); outline: none;
  }
  .dialog :global(input[type='text']:focus) { border-color: var(--accent); }

  :global(html.mobile) .dialog { max-width: 440px; }
  :global(html.mobile) .dialog :global(input[type='text']) { height: 46px; font-size: 1rem; }
  :global(html.mobile) .buttons button { min-height: 46px; font-size: 1rem; }
</style>
