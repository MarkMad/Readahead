<script lang="ts">
  import type { Snippet } from 'svelte'
  import { t } from '../i18n'
  import Icon from './Icon.svelte'

  // A page's name in the title bar and the arrow back from it: one button, no box around it, the arrow nudges left on
  // hover.
  let { onclick, onpointerdown, children }: { onclick: (e: MouseEvent) => void; onpointerdown?: (e: PointerEvent) => void; children: Snippet } = $props()
</script>

<button class="bar-back" {onclick} {onpointerdown} title="{t('ui.back')} (Esc)">
  <Icon name="back" />
  <span class="bar-title">{@render children()}</span>
</button>

<style>
  .bar-back {
    display: flex; align-items: center; gap: 0.25rem; min-width: 0; height: 36px; padding: 0 0.5rem 0 0.35rem;
    border: none; background: none; color: var(--fg); cursor: pointer;
  }
  .bar-back:hover { background: none; border: none; color: var(--fg); }
  .bar-back > :global(svg) { flex-shrink: 0; transition: translate 160ms ease; }
  .bar-back:hover > :global(svg) { translate: -3px 0; }
  .bar-back:active { opacity: 0.7; }
  :global(html.mobile) .bar-back { height: 44px; }
  .bar-title {
    display: block; margin: 0; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 1.05rem; font-weight: 600;
    animation: from-right 240ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes from-right { from { opacity: 0; transform: translateX(48px); } }
</style>
