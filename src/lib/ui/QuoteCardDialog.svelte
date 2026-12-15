<script lang="ts">
  import { onMount } from 'svelte'
  import { fade } from 'svelte/transition'
  import { t } from '../i18n'
  import Dialog from './Dialog.svelte'
  import Icon from './Icon.svelte'
  import { isMobile } from '../platform/platform'
  import { settings } from '../settings/settings.svelte'
  import { canSharePicture, savePictureBlob, sharePictureBlob } from './picture'
  import {
    QUOTE_RATIOS,
    QUOTE_THEMES,
    canvasToPng,
    loadCoverImage,
    loadLogoImage,
    loadQuoteOptions,
    readyCardFonts,
    renderQuoteCard,
    saveQuoteOptions,
    type QuoteCardData,
    type QuoteCardOptions,
    type QuoteRatioId,
    type QuoteThemeId,
  } from './quoteCard'

  let { quote, onClose }: { quote: QuoteCardData; onClose: () => void } = $props()

  let opts = $state<QuoteCardOptions>(loadQuoteOptions())
  let canvas = $state<HTMLCanvasElement>()
  let cover = $state<HTMLImageElement | null>(null)
  let logo = $state<HTMLImageElement | null>(null)
  let fontsReady = $state(false)
  let busy = $state(false)
  let note = $state('')
  let noteTimer = 0

  const themes = $derived(cover ? QUOTE_THEMES : QUOTE_THEMES.filter((x) => x.id !== 'cover'))

  const RATIO_LABELS: Record<QuoteRatioId, { tag: string; name: () => string }> = {
    square: { tag: '1:1', name: () => t('quote.square') },
    portrait: { tag: '4:5', name: () => t('quote.portrait') },
    story: { tag: '9:16', name: () => t('quote.story') },
    wide: { tag: '16:9', name: () => t('quote.wide') },
  }

  function tell(text: string) {
    note = text
    clearTimeout(noteTimer)
    noteTimer = window.setTimeout(() => (note = ''), 3200)
  }

  function update(patch: Partial<QuoteCardOptions>) {
    opts = { ...opts, ...patch }
    saveQuoteOptions(opts)
  }

  onMount(() => {
    let alive = true
    readyCardFonts().then(() => {
      if (alive) fontsReady = true
    })
    loadCoverImage(quote.coverUrl).then((img) => {
      if (!alive) return
      cover = img
      if (!img && opts.theme === 'cover') opts = { ...opts, theme: 'midnight' }
    })
    loadLogoImage().then((img) => {
      if (alive) logo = img
    })
    return () => {
      alive = false
      clearTimeout(noteTimer)
    }
  })

  $effect(() => {
    // Re-draw whenever options, fonts, cover, logo, or quote change.
    void fontsReady
    if (!canvas) return
    renderQuoteCard(canvas, quote, opts, cover, logo)
  })

  const fileBase = $derived(`${quote.title || 'Readahead'} - quote`)

  async function saveCard() {
    if (!canvas || busy) return
    busy = true
    try {
      const blob = await canvasToPng(canvas)
      const where = await savePictureBlob(blob, fileBase)
      if (where) tell(isMobile ? t('ui.savedToDownloads') : t('ui.savedTo', { where }))
    } catch (e) {
      console.error(e)
      tell(t('quote.failed', { error: String(e) }))
    } finally {
      busy = false
    }
  }

  async function shareCard() {
    if (!canvas || busy) return
    busy = true
    try {
      const blob = await canvasToPng(canvas)
      await sharePictureBlob(blob, fileBase)
    } catch (e) {
      console.error(e)
      tell(t('quote.failed', { error: String(e) }))
    } finally {
      busy = false
    }
  }

  async function copyCard() {
    if (!canvas || busy) return
    busy = true
    try {
      const blob = await canvasToPng(canvas)
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      tell(t('quote.copied'))
    } catch (e) {
      console.error(e)
      tell(t('quote.copyFailed'))
    } finally {
      busy = false
    }
  }

  const canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
  const time = (ms: number) => (settings.animations ? ms : 0)
</script>

<Dialog
  title={t('quote.title')}
  width={540}
  {onClose}
  action={canSharePicture
    ? { label: t('quote.share'), run: shareCard, disabled: busy }
    : { label: t('quote.save'), run: saveCard, disabled: busy }}
>
  {#snippet tools()}
    {#if canSharePicture}
      <button type="button" class="tool" title={t('quote.save')} aria-label={t('quote.save')} disabled={busy} onclick={saveCard}>
        <Icon name="download" size={19} />
      </button>
    {:else if canCopy}
      <button type="button" class="tool" title={t('quote.copy')} aria-label={t('quote.copy')} disabled={busy} onclick={copyCard}>
        <Icon name="copy" size={18} />
      </button>
    {/if}
  {/snippet}

  <div class="studio">
    <div class="preview">
      <div class="stage">
        <canvas bind:this={canvas} aria-label={t('quote.preview')}></canvas>
      </div>
      {#if note}
        <p class="toast" role="status" transition:fade={{ duration: time(140) }}>{note}</p>
      {/if}
    </div>

    <div class="controls">
      <div class="row">
        <div class="swatches" role="radiogroup" aria-label={t('quote.style')}>
          {#each themes as th (th.id)}
            <button
              type="button"
              class="swatch"
              class:active={opts.theme === th.id}
              class:cover-swatch={th.id === 'cover'}
              role="radio"
              aria-checked={opts.theme === th.id}
              title={t(`quote.theme.${th.id}`)}
              aria-label={t(`quote.theme.${th.id}`)}
              style:background={th.id === 'cover' && quote.coverUrl
                ? `url("${quote.coverUrl}") center / cover`
                : `linear-gradient(145deg, ${th.bg[0]}, ${th.bg[1]})`}
              style:--ring={th.accent}
              onclick={() => update({ theme: th.id as QuoteThemeId })}
            >
              {#if opts.theme === th.id}
                <span class="dot" style:color={th.dark ? '#fff' : '#1f1b16'}><Icon name="check" size={14} /></span>
              {/if}
            </button>
          {/each}
        </div>
      </div>

      <div class="row">
        <div class="pills" role="radiogroup" aria-label={t('quote.size')}>
          {#each QUOTE_RATIOS as r (r.id)}
            <button
              type="button"
              class="pill"
              class:active={opts.ratio === r.id}
              role="radio"
              aria-checked={opts.ratio === r.id}
              title={RATIO_LABELS[r.id].name()}
              onclick={() => update({ ratio: r.id })}
            >
              {RATIO_LABELS[r.id].tag}
            </button>
          {/each}
        </div>
      </div>
    </div>
  </div>
</Dialog>

<style>
  .studio { display: flex; flex-direction: column; gap: 1rem; min-height: 0; flex: 1; }

  .preview {
    position: relative;
    height: min(460px, calc(100dvh - 260px)); min-height: 180px;
    border-radius: 16px; background: color-mix(in srgb, var(--fg) 5%, transparent);
    overflow: hidden;
  }
  .stage {
    position: absolute; inset: 0.75rem;
    display: flex; align-items: center; justify-content: center;
  }
  canvas {
    display: block; max-width: 100%; max-height: 100%; width: auto; height: auto;
    border-radius: 10px; box-shadow: 0 10px 30px rgb(0 0 0 / 0.24);
  }

  .toast {
    position: absolute; left: 50%; bottom: 0.75rem; translate: -50% 0; margin: 0;
    max-width: calc(100% - 1.5rem); padding: 0.45rem 0.9rem; border-radius: 999px;
    font-size: 0.84rem; color: #fff; background: rgb(28 28 32 / 0.9);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    pointer-events: none;
  }

  .controls { display: flex; flex-direction: column; gap: 0.8rem; }
  .row { display: flex; align-items: center; justify-content: center; gap: 0.6rem; flex-wrap: wrap; }

  .swatches { display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap; justify-content: center; }
  .swatch {
    display: grid; place-items: center; width: 34px; height: 34px; min-height: 0; padding: 0;
    border-radius: 50%; border: 1px solid color-mix(in srgb, var(--fg) 18%, transparent);
    transition: transform 120ms ease, box-shadow 120ms ease;
  }
  .swatch:hover { transform: scale(1.08); }
  .swatch.active { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--ring, var(--accent)); }
  .dot { display: grid; place-items: center; filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.35)); }

  .pills {
    display: inline-flex; padding: 3px; border-radius: 999px;
    background: color-mix(in srgb, var(--fg) 7%, transparent);
  }
  .pill {
    min-height: 0; height: 30px; padding: 0 0.72rem; border: none; border-radius: 999px;
    font-size: 0.82rem; font-weight: 500; font-variant-numeric: tabular-nums;
    color: var(--muted); background: transparent;
  }
  .pill:hover { color: var(--fg); }
  .pill.active {
    color: var(--fg); background: var(--bg);
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.14);
  }

  :global(html.mobile) .studio { flex: 1; min-height: 0; }
  :global(html.mobile) .preview { flex: 1; height: auto; min-height: 200px; }
  :global(html.mobile) .swatch { width: 40px; height: 40px; }
  :global(html.mobile) .pill { height: 36px; padding: 0 0.85rem; font-size: 0.88rem; }
</style>
