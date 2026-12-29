<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import { fontOf } from '../settings/ownFonts.svelte'
  import { settings, type marginValues } from '../settings/settings.svelte'
  import { refWidth, type PageFootnote } from './pageFootnotes'

  let {
    notes,
    aloud,
    onSheet,
    margins,
    onGo,
    onCollapse,
  }: {
    notes: PageFootnote[]
    aloud: boolean
    onSheet: boolean
    margins: ReturnType<typeof marginValues>
    onGo: (href: string) => void
    onCollapse: () => void
  } = $props()

  const notesFont = $derived(Math.max(12, Math.min(15, Math.round(settings.fontSize * 0.8))))
</script>

<aside
  class="page-notes"
  class:aloud
  class:sheet={onSheet}
  style:--cols-set={settings.layout === 'double' ? 2 : 1}
  style:--max-inline={margins.maxInlineSize}
  style:--page-gap={margins.gap}
  style:--fn-gap={margins.gap}
  style:--fn-max={settings.layout === 'double'
    ? `calc(${margins.maxInlineSize} * 2 - ${margins.gap})`
    : `calc(${margins.maxInlineSize} - ${margins.gap})`}
  style:font-family={fontOf(settings.font)?.stack ?? 'Georgia, serif'}
  style:font-size="{notesFont}px"
  style:--fn-ref={refWidth(notes)}
  aria-label={t('reader.footnote')}
>
  <div class="page-notes-inner">
    <ol>
      {#each notes as fn (fn.key)}
        <li>
          <button type="button" class="fn-item" title={t('reader.goToNote')} onclick={() => onGo(fn.href)}>
            <span class="fn-ref">{fn.marker}</span>
            <span class="fn-text">{fn.text}</span>
          </button>
        </li>
      {/each}
    </ol>
    <button type="button" class="fn-hide" aria-label={t('reader.closeNote')} title="{t('reader.closeNote')} (Esc)" onclick={onCollapse}>
      <Icon name="close" size={14} />
    </button>
  </div>
</aside>

<style>
  /* Footnotes referenced on the current page: floated over the foot of the stage so .reader never resizes or shifts pagination. */
  .page-notes {
    position: absolute; left: 0; right: 0; bottom: var(--footer-h); z-index: 6;
    box-sizing: border-box; max-height: min(22vh, 148px); overflow-y: auto; overscroll-behavior: contain;
    padding: 0.45rem calc(var(--fn-gap, 7%) / 2) 0.4rem;
    background: color-mix(in srgb, var(--bg) 96%, transparent);
    backdrop-filter: blur(8px);
    border-top: 1px solid color-mix(in srgb, var(--muted) 22%, transparent);
    box-shadow: 0 -8px 24px rgb(0 0 0 / 0.14);
    color: var(--fg);
  }
  .page-notes.aloud { bottom: calc(var(--footer-h) + 52px); }
  /* The Book theme: the notes are the foot of the paper, as in a printed book. */
  .page-notes.sheet {
    --cols: var(--cols-set); --inset: min(24px, calc(var(--page-gap) * 0.4));
    left: 50%; right: auto; translate: -50% 0; bottom: calc(var(--footer-h) + 22px);
    width: min(calc(100% - 2 * var(--inset)), calc(var(--cols) * var(--max-inline) + var(--page-gap)));
    background-color: var(--bg); background-image: var(--paper-grain);
    backdrop-filter: none; border-top: none; box-shadow: none; border-radius: 0 0 3px 3px;
  }
  .page-notes.sheet.aloud { bottom: calc(var(--footer-h) + 52px + 22px); }
  .page-notes.sheet .page-notes-inner { border-top: 1px solid color-mix(in srgb, var(--fg) 32%, transparent); padding-top: 0.35rem; }
  @media (orientation: portrait) { .page-notes.sheet { --cols: 1; } }
  :global(html.mobile) .page-notes.sheet { --inset: min(6px, calc(var(--page-gap) * 0.4)); bottom: calc(var(--footer-h) + 6px); }
  .page-notes-inner {
    display: flex; align-items: flex-start; gap: 0.4rem; max-width: var(--fn-max, 720px); margin: 0 auto;
  }
  .page-notes ol {
    flex: 1; min-width: 0; list-style: none; margin: 0; padding: 0;
    display: flex; flex-direction: column; gap: 0.25rem;
  }
  .page-notes li { margin: 0; }
  .page-notes .fn-item {
    display: flex; align-items: baseline; gap: 0.45rem; width: 100%; min-height: 0;
    padding: 0.12rem 0.25rem; margin: 0 -0.25rem; border: none; border-radius: 6px;
    background: none; font: inherit; line-height: 1.42; text-align: left; cursor: pointer;
  }
  .page-notes .fn-item:active { background: color-mix(in srgb, var(--fg) 6%, transparent); }
  /* Not on touch screens, where it would stay on after a press. */
  @media (hover: hover) {
    .page-notes .fn-item:hover { background: color-mix(in srgb, var(--fg) 6%, transparent); }
    .page-notes .fn-item:hover .fn-ref { text-decoration: underline; text-underline-offset: 2px; }
  }
  .page-notes .fn-ref {
    flex-shrink: 0; min-width: var(--fn-ref, 0); font-size: 0.85em; font-weight: 600; font-variant-numeric: tabular-nums;
    color: var(--accent);
  }
  .page-notes .fn-text {
    min-width: 0; white-space: pre-line; overflow-wrap: anywhere;
    color: color-mix(in srgb, var(--fg) 84%, var(--bg));
  }
  .page-notes .fn-hide {
    flex-shrink: 0; display: grid; place-items: center; width: 24px; height: 24px; min-height: 0; padding: 0;
    border: none; border-radius: 6px; background: none; color: var(--muted); cursor: pointer;
  }
  .page-notes .fn-hide:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--fg); }
  :global(html.mobile) .page-notes { padding: 0.4rem calc(var(--fn-gap, 4%) / 2) 0.35rem; max-height: min(24vh, 150px); }
  :global(html.mobile) .page-notes .fn-hide { width: 32px; height: 32px; }
</style>
