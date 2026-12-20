<script lang="ts">
  import { t } from '../i18n'
  import { onDestroy, onMount } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import { settings, updateSettings, SPEECH_RATE, SPEECH_RATE_PRESETS } from '../settings/settings.svelte'
  import { userActive } from '../platform/keepAwake'
  import { paintAloud } from './aloudMark'
  import type { FoliateView } from '../formats/foliate'

  // The narration of an EPUB 3 book that has a recording synced to its text (media overlays): a person's voice, not a
  // synthetic one. foliate's player (vendor/foliate-js/epub.js) plays the clips and marks the sentence being said;
  // this is its controls. It starts from the page on screen and goes on into the next chapter by itself.
  let {
    view,
    startAt = null,
    onClose,
    onSwitch,
  }: {
    view: FoliateView
    /** Where to start (text picked on the page, or where the synthetic voice was); else the page on screen. */
    startAt?: Range | null
    onClose: () => void
    /** Hand over to the synthetic voice, from the sentence being said. */
    onSwitch: (from: Range | null) => void
  } = $props()

  const overlay = view.mediaOverlay!
  let playing = $state(false)
  let started = false
  /** Why nothing is being said, when it isn't. */
  let note = $state('')
  /** Something was said since the last start. */
  let heard = false
  /** The reader went somewhere else while it was playing: the page stays where they put it (see `follow`). */
  let away = $state(false)
  /** The link of the sentence being said, and when it was last moved to, to tell the player's own page turns from the reader's. */
  let current = ''
  let movedAt = 0

  const fmtRate = (r: number) => `${Number(r.toFixed(2))}×`
  const rate = () => Math.min(SPEECH_RATE.max, Math.max(SPEECH_RATE.min, settings.speechRate))

  /** A node of the book's page. It is in a frame of its own, so `instanceof Node` does not hold for it. */
  const isNode = (x: unknown): x is Node => typeof (x as Node | null)?.nodeType === 'number'

  /** Follow the narration again: the page goes where it goes. */
  const follow = (on: boolean) => {
    ;(view as unknown as { followMediaOverlay?: boolean }).followMediaOverlay = on
    away = !on
  }

  /**
   * The first narrated passage at or after `range`; the top of the page on screen when there is none. From a place
   * that was named (picked text, where the other voice was) a passage that is partway through is begun again, as the
   * recording is in paragraphs; from the top of a page it is left, so the page is not turned back for it.
   */
  async function startFrom(from: Range | null) {
    const range = from ?? view.lastLocation?.range ?? null
    const content = view.renderer.getContents?.() ?? []
    const here = content.find((c) => c.doc === range?.startContainer.ownerDocument) ?? content[0]
    if (!here) return
    const filter = (item: { text: string }) => {
      if (!range) return true
      try {
        const target = view.resolveNavigation(item.text) as { anchor?: (doc: Document) => unknown } | null
        const el = target?.anchor?.(here.doc)
        if (!isNode(el)) return true
        return from ? range.comparePoint(el, el.childNodes.length) >= 0 : range.comparePoint(el, 0) >= 0
      } catch {
        return true
      }
    }
    follow(true)
    started = true
    heard = false
    // A player that was paused starts the next passage paused too; this one is to be played.
    overlay.stop()
    overlay.setRate(rate())
    // This chapter has nothing narrated on or after the page: the player goes on to the next that has.
    await overlay.start(here.index ?? 0, filter)
  }

  /** Start from `range` (text picked on the page), whatever was being said. */
  export function readFrom(range: Range) {
    note = ''
    playing = true
    void startFrom(range).catch((e) => fail(e))
  }

  /** The sentence being said, as a range, for the other voice to carry on from. */
  function sentence(): Range | null {
    if (!current) return null
    try {
      const target = view.resolveNavigation(current) as { index?: number; anchor?: (doc: Document) => unknown } | null
      const content = view.renderer.getContents?.().find((c) => c.index === target?.index)
      const el = content && target?.anchor?.(content.doc)
      if (!content || !isNode(el)) return null
      const range = content.doc.createRange()
      range.selectNodeContents(el)
      return range
    } catch {
      return null
    }
  }

  /** Back to where the narration is. */
  function back() {
    follow(true)
    if (current) void view.goTo(current)
  }

  function play() {
    note = ''
    playing = true
    // Moved away since it was paused: the page in front of the reader is where it goes on from, not the old place.
    if (started && !away) overlay.resume()
    else void startFrom(null).catch((e) => fail(e))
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

  /** The colour of the mark on every page of the book that is open (a new page has none until the next sentence). */
  const paint = () => view.renderer.getContents?.().forEach((c) => paintAloud(c.doc, settings.aloudColor))
  $effect(() => {
    settings.aloudColor
    paint()
  })

  const onHighlight = (e: Event) => {
    paint()
    heard = true
    current = (e as CustomEvent<{ text: string }>).detail?.text ?? current
    movedAt = performance.now()
    userActive()
  }
  // A page the player did not turn to (after it has begun to speak: before, pages are still settling): the reader went
  // there. It stops following, and says how to come back.
  const onRelocate = () => {
    if (started && heard && !away && performance.now() - movedAt > 600) follow(false)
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
    view.addEventListener('relocate', onRelocate)
    if (startAt) readFrom(startAt)
    else play()
  })
  onDestroy(() => {
    overlay.removeEventListener('highlight', onHighlight)
    overlay.removeEventListener('end', onEnd)
    overlay.removeEventListener('error', onError)
    view.removeEventListener('relocate', onRelocate)
    follow(true)
    overlay.stop()
  })
</script>

<div class="aloud" role="toolbar" aria-label={t('narration.label')}>
  {#if away}
    <div class="msg away" role="status">
      <span>{t('narration.away')}</span>
      <span class="actions">
        <button onclick={() => play()}>{t('narration.playHere')}</button>
        <button onclick={back}>{t('narration.back')}</button>
      </span>
    </div>
  {/if}
  {#if note}<p class="msg" role="status">{note}</p>{/if}
  <div class="pill">
    <button onclick={() => overlay.prev()} title={t('aloud.prev')} aria-label={t('aloud.prev')}><Icon name="back" size={18} /></button>
    <button class="main" onclick={() => (playing ? pause() : play())} title={playing ? t('aloud.pause') : t('aloud.play')} aria-label={playing ? t('aloud.pause') : t('aloud.play')}>
      <Icon name={playing ? 'pause' : 'play'} size={18} />
    </button>
    <button onclick={() => overlay.next()} title={t('aloud.next')} aria-label={t('aloud.next')}><Icon name="chevron" size={18} /></button>
    <button class="rate" onclick={nextPreset} title={t('aloud.speedTap')}>{fmtRate(settings.speechRate)}</button>
    <button onclick={() => onSwitch(sentence())} title={t('narration.toSynthetic')} aria-label={t('narration.toSynthetic')}><Icon name="swap" size={16} /></button>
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
  .msg.away { display: flex; flex-direction: column; align-items: center; gap: 0.35rem; }
  .msg.away .actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.25rem; }
  .msg.away button { height: auto; min-width: 0; padding: 0.35rem 0.8rem; color: var(--accent); font-weight: 600; background: color-mix(in srgb, var(--accent) 10%, transparent); }
</style>
