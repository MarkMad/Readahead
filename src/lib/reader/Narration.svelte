<script lang="ts">
  import { t } from '../i18n'
  import { onDestroy, onMount } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import { settings, updateSettings, SPEECH_RATE, SPEECH_RATE_PRESETS } from '../settings/settings.svelte'
  import { userActive } from '../platform/keepAwake'
  import type { FoliateView } from '../formats/foliate'

  // The narration of an EPUB 3 book that has a recording synced to its text (media overlays): a person's voice, not a
  // synthetic one. foliate's player (vendor/foliate-js/epub.js) plays the clips and marks the sentence being said;
  // this is its controls. It starts from the page on screen and goes on into the next chapter by itself.
  let { view, onClose, onSwitch }: { view: FoliateView; onClose: () => void; onSwitch: () => void } = $props()

  const overlay = view.mediaOverlay!
  let playing = $state(false)
  let started = false
  /** Why nothing is being said, when it isn't. */
  let note = $state('')
  /** Something was said since the last start. */
  let heard = false

  const fmtRate = (r: number) => `${Number(r.toFixed(2))}×`
  const rate = () => Math.min(SPEECH_RATE.max, Math.max(SPEECH_RATE.min, settings.speechRate))

  /** The first narrated passage at or after the top of the page on screen. */
  async function fromPage() {
    const range = view.lastLocation?.range
    const content = view.renderer.getContents?.() ?? []
    const here = content.find((c) => c.doc === range?.startContainer.ownerDocument) ?? content[0]
    if (!here) return
    const filter = (item: { text: string }) => {
      if (!range) return true
      try {
        const target = view.resolveNavigation(item.text) as { anchor?: (doc: Document) => unknown } | null
        const el = target?.anchor?.(here.doc)
        return el instanceof Node ? range.comparePoint(el, 0) >= 0 : true
      } catch {
        return true
      }
    }
    started = true
    heard = false
    overlay.setRate(rate())
    // This chapter has nothing narrated on or after the page: the player goes on to the next that has.
    await overlay.start(here.index ?? 0, filter)
  }

  function play() {
    note = ''
    playing = true
    if (started) overlay.resume()
    else void fromPage().catch((e) => fail(e))
  }

  function pause() {
    playing = false
    overlay.pause()
  }

  function fail(e: unknown) {
    note = t('narration.stopped', { reason: e instanceof Error ? e.message : String(e) })
    playing = false
    started = false
    overlay.stop()
  }

  function close() {
    overlay.stop()
    onClose()
  }

  function setRate(r: number) {
    updateSettings({ speechRate: r })
    overlay.setRate(rate())
  }

  /** The rate button: the next of the usual speeds, back to the slowest after the fastest. */
  function nextPreset() {
    setRate(SPEECH_RATE_PRESETS.find((r) => r > settings.speechRate + 0.001) ?? SPEECH_RATE_PRESETS[0]!)
  }

  const onHighlight = () => {
    heard = true
    userActive()
  }
  // Nothing more to say: the narration is over, or the book has none from this page on.
  const onEnd = () => {
    playing = false
    started = false
    if (!heard) note = t('narration.none')
  }
  const onError = (e: Event) => fail((e as CustomEvent).detail)

  onMount(() => {
    overlay.addEventListener('highlight', onHighlight)
    overlay.addEventListener('end', onEnd)
    overlay.addEventListener('error', onError)
    play()
  })
  onDestroy(() => {
    overlay.removeEventListener('highlight', onHighlight)
    overlay.removeEventListener('end', onEnd)
    overlay.removeEventListener('error', onError)
    overlay.stop()
  })
</script>

<div class="aloud" role="toolbar" aria-label={t('narration.label')}>
  {#if note}<p class="msg" role="status">{note}</p>{/if}
  <div class="pill">
    <button onclick={() => overlay.prev()} title={t('aloud.prev')} aria-label={t('aloud.prev')}><Icon name="back" size={18} /></button>
    <button class="main" onclick={() => (playing ? pause() : play())} title={playing ? t('aloud.pause') : t('aloud.play')} aria-label={playing ? t('aloud.pause') : t('aloud.play')}>
      <Icon name={playing ? 'pause' : 'play'} size={18} />
    </button>
    <button onclick={() => overlay.next()} title={t('aloud.next')} aria-label={t('aloud.next')}><Icon name="chevron" size={18} /></button>
    <button class="rate" onclick={nextPreset} title={t('aloud.speedTap')}>{fmtRate(settings.speechRate)}</button>
    <button onclick={onSwitch} title={t('narration.toSynthetic')} aria-label={t('narration.toSynthetic')}><Icon name="swap" size={16} /></button>
    <button onclick={close} title={t('narration.stop')} aria-label={t('narration.stop')}><Icon name="close" size={16} /></button>
  </div>
</div>

<style>
  .aloud {
    margin: 0 auto; width: max-content; max-width: calc(100% - 1.5rem); box-sizing: border-box;
    display: flex; flex-direction: column; align-items: center; gap: 0.5rem;
    font-family: system-ui, sans-serif; font-size: 0.85rem; color: var(--fg);
  }
  .pill {
    background: var(--bg); border: 1px solid color-mix(in srgb, var(--fg) 12%, transparent);
    box-shadow: 0 8px 30px rgb(0 0 0 / 0.22), 0 2px 6px rgb(0 0 0 / 0.12);
    display: flex; align-items: center; gap: 0.2rem; padding: 0.35rem 0.45rem; border-radius: 999px; max-width: 100%;
    animation: rise 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes rise { from { opacity: 0; translate: 0 12px; } }
  :global(html.no-motion) .pill { animation: none; }
  button {
    display: grid; place-items: center; min-width: 36px; height: 36px; padding: 0 0.4rem; border: none; border-radius: 999px;
    background: transparent; color: inherit; font: inherit; font-variant-numeric: tabular-nums;
  }
  button:hover { background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .main { background: var(--accent); color: #fff; width: 40px; height: 40px; }
  .main:hover { background: color-mix(in srgb, var(--accent) 85%, #000); }
  .rate { min-width: 52px; font-weight: 600; }
  /* Why nothing is playing: on its own line over the controls, so a narrow screen can wrap it instead of cutting it. */
  .msg {
    margin: 0; box-sizing: border-box; max-width: min(21rem, calc(100vw - 1.5rem)); padding: 0.5rem 0.9rem; border-radius: 14px;
    text-align: center; line-height: 1.35; color: var(--muted);
    background: var(--bg); border: 1px solid color-mix(in srgb, var(--fg) 12%, transparent);
    box-shadow: 0 8px 30px rgb(0 0 0 / 0.22), 0 2px 6px rgb(0 0 0 / 0.12);
    animation: rise 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  :global(html.no-motion) .msg { animation: none; }
</style>
