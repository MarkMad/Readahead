<script lang="ts">
  import { fade } from 'svelte/transition'
  import { t } from '../i18n'
  import Dialog from './Dialog.svelte'
  import Icon from './Icon.svelte'
  import { isMobile } from '../platform/platform'
  import { onHold } from './hold'
  import { openMenuAtPointer } from './menuState.svelte'
  import PictureMenu, { PICTURE_MENU } from './PictureMenu.svelte'
  import { animDuration } from './motion'
  import { canSharePicture, savePictureBlob, sharePictureBlob } from './picture'
  import { QUOTE_RATIOS, canvasToPng, type QuoteCardOptions, type QuoteRatioId, type QuoteTheme } from './quoteCard'

  // The dialog a picture card is made in (a quote, the reading statistics): the card, its colours and its size, and
  // saving, copying or sharing it. On a phone, holding the card asks which.
  let {
    title,
    name,
    themes,
    coverUrl = null,
    opts,
    onOpts,
    canvas = $bindable(),
    ready = () => {},
    record,
    onReplay,
    kinds = [],
    kind = '',
    onKind = () => {},
    onClose,
  }: {
    title: string
    /** Of the file, without its extension. */
    name: string
    themes: QuoteTheme[]
    coverUrl?: string | null
    opts: QuoteCardOptions
    onOpts: (opts: QuoteCardOptions) => void
    canvas?: HTMLCanvasElement
    /** Called before the picture is taken, for a card that moves to be drawn whole. */
    ready?: () => void
    /** Makes a video of a card that moves. */
    record?: () => Promise<Blob>
    /** Plays a card that moves once more. */
    onReplay?: () => void
    /** What the card can show, if there is a choice. */
    kinds?: { id: string; label: string }[]
    kind?: string
    onKind?: (id: string) => void
    onClose: () => void
  } = $props()

  let busy = $state(false)
  let recording = $state(false)
  let note = $state('')
  let noteTimer = 0
  $effect(() => () => clearTimeout(noteTimer))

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

  async function withBlob(make: () => Promise<Blob>, run: (blob: Blob) => Promise<void>, onError = (e: unknown) => t('quote.failed', { error: String(e) })) {
    if (!canvas || busy) return
    busy = true
    try {
      await run(await make())
    } catch (e) {
      console.error(e)
      tell(onError(e))
    } finally {
      busy = false
    }
  }
  const png = () => (ready(), canvasToPng(canvas!))
  const keep = async (blob: Blob) => {
    const where = await savePictureBlob(blob, name)
    if (where) tell(isMobile ? t('ui.savedToDownloads') : t('ui.savedTo', { where }))
  }

  const saveCard = () => withBlob(png, keep)
  const saveVideo = () =>
    withBlob(
      async () => {
        recording = true
        try {
          return await record!()
        } finally {
          recording = false
        }
      },
      keep,
      (e) => t('quote.videoFailed', { error: String(e) }),
    )
  const shareCard = () => withBlob(png, (blob) => sharePictureBlob(blob, name))
  const copyCard = () =>
    withBlob(
      png,
      async (blob) => {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        tell(t('quote.copied'))
      },
      () => t('quote.copyFailed'),
    )

  const canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
  const time = animDuration
</script>

<Dialog
  {title}
  width={540}
  {onClose}
  action={canSharePicture
    ? { label: t('quote.share'), run: shareCard, disabled: busy }
    : { label: t('quote.save'), run: saveCard, disabled: busy }}
>
  {#snippet tools()}
    {#if onReplay}
      <button type="button" class="tool" title={t('quote.replay')} aria-label={t('quote.replay')} disabled={busy} onclick={onReplay}>
        <Icon name="play" size={18} />
      </button>
    {/if}
    {#if record}
      <button type="button" class="tool" title={t('quote.video')} aria-label={t('quote.video')} disabled={busy} onclick={saveVideo}>
        <Icon name="video" size={19} />
      </button>
    {/if}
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
        <canvas bind:this={canvas} {@attach isMobile && onHold((e) => busy || openMenuAtPointer(PICTURE_MENU, e))} aria-label={t('quote.preview')}></canvas>
      </div>
      {#if note || recording}
        <p class="toast" role="status" transition:fade={{ duration: time(140) }}>{recording ? t('quote.recording') : note}</p>
      {/if}
    </div>
    <PictureMenu onSave={saveCard} onShare={canSharePicture ? shareCard : undefined} />

    <div class="controls">
      {#if kinds.length > 1}
        <div class="row">
          <div class="pills" role="radiogroup" aria-label={title}>
            {#each kinds as k (k.id)}
              <button type="button" class="pill" class:active={kind === k.id} role="radio" aria-checked={kind === k.id} disabled={busy} onclick={() => onKind(k.id)}>{k.label}</button>
            {/each}
          </div>
        </div>
      {/if}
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
              disabled={recording}
              title={t(`quote.theme.${th.id}`)}
              aria-label={t(`quote.theme.${th.id}`)}
              style:background={th.id === 'cover' && coverUrl
                ? `url("${coverUrl}") center / cover`
                : `linear-gradient(145deg, ${th.bg[0]}, ${th.bg[1]})`}
              style:--ring={th.accent}
              onclick={() => onOpts({ ...opts, theme: th.id })}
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
              disabled={recording}
              title={RATIO_LABELS[r.id].name()}
              onclick={() => onOpts({ ...opts, ratio: r.id })}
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
    -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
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
