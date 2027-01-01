<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import PageStrip from './PageStrip.svelte'
  import type { PdfPages } from '../formats/pdfCrop'
  import SettingsPanel from '../settings/SettingsPanel.svelte'
  import { formatPage, formatPercent } from './pageinfo'
  import { isMobile } from '../platform/platform'
  import type { PageInfo } from '../formats/foliate'
  import { isPaged, type Book } from '../library/library'

  let {
    book,
    narrow = false,
    split = false,
    atOnce = false,
    visible,
    settingsOpen,
    canGoBack,
    canGoForward,
    position,
    ticks,
    hoverShown,
    scrub,
    page,
    previewPage,
    fixedLayout,
    pdf,
    invert = false,
    el = $bindable(),
    onBackHistory,
    onForwardHistory,
    onScrub,
    onSeek,
    onToggleSettings,
    onCrop,
    onAuto,
    onPointerEnter,
    onPointerLeave,
  }: {
    book: Book
    /** The book has too little width for the three parts side by side. */
    narrow?: boolean
    /** One of several books on screen. */
    split?: boolean
    /** Come up without moving. */
    atOnce?: boolean
    visible: boolean
    settingsOpen: boolean
    canGoBack: boolean
    canGoForward: boolean
    position: number
    ticks: number[]
    hoverShown: boolean
    scrub: number | null
    page: PageInfo | null
    previewPage: PageInfo | null
    fixedLayout: boolean
    /** A PDF, whose pages stand on the progress line. */
    pdf?: PdfPages
    /** Its pages are shown in dark colours. */
    invert?: boolean
    el?: HTMLDivElement
    onBackHistory: () => void
    onForwardHistory: () => void
    onScrub: (v: number | null) => void
    onSeek: (f: number) => void
    onToggleSettings: () => void
    /** Draw the areas a PDF's pages are cropped to. */
    onCrop: () => void
    /** The book is to move by itself. */
    onAuto: () => void
    onPointerEnter: () => void
    onPointerLeave: () => void
  } = $props()

  /** A small book has no height for two rows either, and its title is on its tab: one row, the line and the settings. */
  const slim = $derived(split && (narrow || isMobile))
  /** The mouse is on the progress line, or on the pages over it. */
  let onLine = $state(false)
  /** The page pointed at, or dragged to, is shown. */
  const numbers = $derived(hoverShown || scrub !== null)
  const strip = $derived(visible && !slim && !!pdf && pdf.numPages > 1 && (isMobile || onLine || scrub !== null))
</script>

<div
  class="controls"
  bind:this={el}
  class:visible
  class:narrow={narrow && !slim}
  class:slim
  class:at-once={atOnce}
  class:settings={settingsOpen}
  role="toolbar"
  tabindex="-1"
  aria-label={t('reader.controls')}
  aria-hidden={!visible}
  onpointerenter={onPointerEnter}
  onpointerleave={onPointerLeave}
>
  <div class="labels">
    <div class="side left">
      <div class="hist">
        <button disabled={!canGoBack} onclick={onBackHistory} title="{t('reader.goBackTitle')} (Alt+Left)" aria-label={t('reader.goBack')}>
          <Icon name="undo" size={16} />
        </button>
        <button disabled={!canGoForward} onclick={onForwardHistory} title="{t('reader.goForwardTitle')} (Alt+Right)" aria-label={t('reader.goForward')}>
          <Icon name="redo" size={16} />
        </button>
      </div>
      <!-- On a phone the page number takes their place. -->
      {#if !isMobile || !numbers}
        <div class="about" title={book.author ? `${book.author} - ${book.title}` : book.title}>
          <span class="book-title">{book.title}</span>
          {#if book.author}<span class="book-author">{book.author}</span>{/if}
        </div>
      {/if}
    </div>
    <div class="track-slot" role="presentation" onpointerenter={(e) => (onLine = e.pointerType === 'mouse')} onpointerleave={() => (onLine = false)}>
      {#if strip && pdf}
        <PageStrip {pdf} {invert} at={scrub ?? position} moving={scrub !== null} onPick={(n) => onSeek(n / (pdf.numPages - 1))} />
      {/if}
      <ProgressBar value={position} {ticks} {onScrub} {onSeek} />
    </div>
    <div class="side right">
      {#if numbers}
        <span class="nums">
          <span class="num">{formatPage(previewPage ?? page)}</span>
          <span class="num pct">{formatPercent(previewPage ?? page)}</span>
        </span>
      {/if}
      <button
        class="aa"
        class:active={settingsOpen}
        aria-label={t('reader.settings')}
        aria-expanded={settingsOpen}
        title={t('reader.settingsTitle')}
        onclick={onToggleSettings}
      >
        <Icon name="gear" size={18} />
      </button>
    </div>
  </div>
  {#if settingsOpen}<SettingsPanel {fixedLayout} pdf={isPaged(book.format) ? book.id : null} {onCrop} {onAuto} />{/if}
</div>

<style>
  .controls {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 10;
    padding: 0 0.9rem; /* one slim row, so the last line of text stays free to select */
    background: color-mix(in srgb, var(--bg) 92%, transparent);
    backdrop-filter: blur(10px);
    border-top: 1px solid color-mix(in srgb, var(--muted) 22%, transparent);
    box-shadow: 0 -10px 28px rgb(0 0 0 / 0.08);
    opacity: 0; transform: translateY(10px); pointer-events: none;
    transition: opacity 150ms ease, transform 150ms ease;
  }
  .controls.visible { opacity: 1; transform: none; pointer-events: auto; }
  .controls.at-once { transition: none; }
  /* Three parts: history at the left, the progress line exactly in the middle, the page and settings at the right. */
  .labels {
    display: grid; grid-template-columns: minmax(0, 1fr) min(520px, 100% - 380px) minmax(0, 1fr);
    align-items: center; gap: 0.75rem; height: 38px; font-size: 0.85rem; color: var(--muted);
  }
  .side { display: flex; align-items: center; gap: 0.75rem; min-width: 0; }
  .side.right { justify-content: flex-end; }
  .hist { display: flex; gap: 2px; margin-right: -0.25rem; }
  .hist button {
    display: grid; place-items: center; width: 34px; height: 30px; padding: 0;
    border: none; border-radius: 8px; color: var(--fg);
  }
  .hist button:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
  .hist button:disabled { opacity: 0.3; cursor: default; }
  .track-slot { position: relative; min-width: 0; }
  .about { flex: 1; display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
  .about span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .book-title { color: var(--fg); font-size: 0.82rem; }
  .book-author { font-size: 0.72rem; }
  .nums { display: contents; }
  .labels .num { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .pct { min-width: 3.5em; text-align: right; }
  .aa {
    display: grid; place-items: center; width: 36px; height: 30px; padding: 0; margin-right: -6px;
    border: none; border-radius: 8px; color: var(--fg);
  }
  .hist :global(svg) { width: 20px; height: 20px; }
  .aa :global(svg) { width: 22px; height: 22px; }
  .aa:hover, .aa.active { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }

  /* Phones: full-width bar in two rows (the progress line on its own row, then history, page, text settings) with big buttons. */
  :global(html.mobile) .controls { padding: 0 0.6rem; }
  /* A phone's settings take the room: the progress bar steps aside. */
  :global(html.mobile) .controls.settings .track-slot { display: none; }
  :global(html.mobile) .labels { display: flex; flex-wrap: wrap; height: auto; gap: 0 0.6rem; padding: 0.1rem 0 0.3rem; font-size: 0.95rem; }
  :global(html.mobile) .side { display: contents; }
  :global(html.mobile) .track-slot { order: -1; flex: 1 1 100%; }
  :global(html.mobile) .hist { gap: 0.25rem; margin-right: 0; }
  /* The page dragged to, in the middle of the screen: there are two buttons at its left and one at its right. */
  :global(html.mobile) .controls:not(.slim) .nums { display: flex; flex: 1; justify-content: center; gap: 0.75rem; padding-right: 50px; }
  :global(html.mobile) .controls:not(.slim) .pct { min-width: 0; }
  :global(html.mobile) .book-title { font-size: 0.9rem; }
  :global(html.mobile) .book-author { font-size: 0.78rem; }
  :global(html.mobile) .hist button, :global(html.mobile) .aa { width: 46px; height: 46px; margin: 0; }
  :global(html.mobile) .aa { margin-left: auto; }
  /* A narrow window has no room for three parts side by side: the progress line gets a row of its own, as on a phone. */
  :global(html:not(.mobile)) .narrow .labels { display: flex; flex-wrap: wrap; height: auto; gap: 0 0.6rem; padding: 0.15rem 0 0.25rem; }
  :global(html:not(.mobile)) .narrow .side { display: contents; }
  :global(html:not(.mobile)) .narrow .track-slot { order: -1; flex: 1 1 100%; }
  :global(html:not(.mobile)) .narrow .hist { margin-right: 0; }

  /* Full screen: over the phone's own bar, which comes up with this one. */
  :global(html.full) .controls { padding-bottom: var(--bar-bottom); padding-right: calc(0.9rem + var(--bar-right) - var(--cut-right)); }

  .controls.slim .labels { display: flex; flex-wrap: nowrap; gap: 0 0.5rem; padding: 0; }
  .controls.slim .side { display: contents; }
  .controls.slim .about, .controls.slim .hist button:disabled, .controls.slim .hist:not(:has(:enabled)) { display: none; }
  .controls.slim .track-slot { order: 0; flex: 1 1 0; margin-left: 4px; }
  .controls.slim .aa { margin-left: auto; }
  /* The page gone to is over the line: beside it, it would make the line shorter under the finger. */
  .controls.slim .nums {
    position: absolute; bottom: calc(100% + 6px); left: 50%; display: flex; gap: 0.6rem; padding: 0.25rem 0.7rem; border-radius: 9px;
    background: var(--bg); border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent); transform: translateX(-50%); pointer-events: none;
  }
  .controls.slim .pct { min-width: 0; }
</style>
