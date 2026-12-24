<script lang="ts">
  import { t } from '../i18n'

  // Three dots that rise and fall while something is on its way. They wait a moment before they show, so what comes at
  // once does not flash them. With animations off the words are shown instead. `small`: in a button, in place of its label.
  let { small = false }: { small?: boolean } = $props()
</script>

<span class="dots" class:small role="status">
  <span class="words">{t('cat.loading')}</span>
  <i></i><i></i><i></i>
</span>

<style>
  .dots { display: flex; align-items: center; justify-content: center; gap: 0.5rem; padding: 1.9rem 0; color: var(--accent); animation: show 200ms 180ms ease-out backwards; }
  i { width: 0.55rem; height: 0.55rem; border-radius: 50%; background: currentColor; animation: hop 1.1s ease-in-out infinite; }
  i:nth-of-type(2) { animation-delay: 0.14s; }
  i:nth-of-type(3) { animation-delay: 0.28s; }
  .small { gap: 0.24rem; padding: 0; color: inherit; animation: none; }
  .small i { width: 0.32rem; height: 0.32rem; }
  .words { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  :global(html.no-motion) .dots:not(.small) { padding: 0; justify-content: flex-start; color: var(--muted); font-size: 0.82rem; }
  :global(html.no-motion) .dots:not(.small) .words { position: static; width: auto; height: auto; clip-path: none; }
  :global(html.no-motion) .dots:not(.small) i { display: none; }
  @keyframes show { from { opacity: 0; } }
  @keyframes hop {
    0%, 65%, 100% { opacity: 0.28; transform: none; }
    30% { opacity: 1; transform: translateY(-55%); }
  }
</style>
