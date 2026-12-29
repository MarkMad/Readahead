<script lang="ts">
  import { t, locale } from '../i18n'
  import { onDestroy, onMount } from 'svelte'
  import { TTS } from '../../../vendor/foliate-js/tts.js'
  import { textWalker } from '../../../vendor/foliate-js/text-walker.js'
  import Icon from '../ui/Icon.svelte'
  import AloudPill, { formatRate } from './AloudPill.svelte'
  import SpeedPanel from './SpeedPanel.svelte'
  import { speaker, baseLang, speaks, type Voice } from './speech'
  import { cleanSpeechText, detectLangFromText, LINE_END, normalizeLang, shouldMergeWithNext } from './speechText'
  import { voicesHere } from './voices.svelte'
  import PillSelect from '../ui/PillSelect.svelte'
  import { settings, updateSettings, SPEECH_RATE, SPEECH_PITCH } from '../settings/settings.svelte'
  import { isMobile } from '../platform/platform'
  import { userActive } from '../platform/keepAwake'
  import { hasPhonePlayer, phonePlayer } from '../platform/phonePlayer'
  import { ALOUD_MARK, ALOUD_STRENGTH, paintAloud } from './aloudMark'
  import { voicePace, type Pace } from './pace.svelte'
  import { letters } from './textIndex'
  import type { FoliateView } from '../formats/foliate'
  import type { Book } from '../library/library'
  import type { VoiceTime } from './readingLeft.svelte'

  // Reading the book aloud from the page that is open: a paragraph at a time, the sentence being said marked and kept
  // in view, on into the next chapter. foliate's TTS (vendor/foliate-js/tts.js) splits a chapter into paragraphs and
  // sentences; speech.ts says them.
  let {
    view,
    book,
    chapter,
    time,
    startAt = null,
    onClose,
    onSwitch,
    onPlace,
    wordsAt,
  }: {
    view: FoliateView
    book: Book
    /** The chapter on screen. */
    chapter: string
    /** How far into it, or into the book, the voice is. */
    time: VoiceTime | null
    startAt?: Range | null
    onClose: () => void
    /** A narrated book (EPUB 3 media overlays): go back to its recording, from the sentence being said. */
    onSwitch?: (from: Range | null) => void
    /** The sentence it has got to, and how fast the voice goes: for the time left to listen. */
    onPlace?: (at: Range, pace: Pace, text?: string) => void
    /** How many words a minute that is at a speed; null until it is known. */
    wordsAt: (rate: number) => number | null
  } = $props()

  const voice = speaker()
  const MARK = ALOUD_MARK
  const XML_NS = 'http://www.w3.org/XML/1998/namespace'

  let playing = $state(false)
  let voices = $state<Voice[]>([])
  let lang = $state('')
  let failed = $state('')

  interface Line { id: string; text: string; mark: string | null }
  let tts: InstanceType<typeof TTS> | null = null
  let doc: Document | null = null
  let section = -1
  let lines: Line[] = []
  /** Which of `lines` is being said. */
  let at = 0
  /** Paused, it went to another paragraph, which is not in `lines`. */
  let stepped = false
  let round = 0
  let marked: Window | null = null
  /** The sentence being said, for the recording to carry on from if the reader switches to it. */
  let saying: Range | null = null
  /** The same as a link, to find it again when its chapter was closed and opened since. */
  let spot = ''
  /** The reader went somewhere else: the voice reads on, and the page stays where they put it. */
  let away = $state(false)
  /** The player itself is going to another chapter. */
  let going = false

  const bookLang = () => {
    const l = (view.book.metadata as { language?: string | string[] } | undefined)?.language
    const raw = (Array.isArray(l) ? l[0] : l) ?? ''
    return normalizeLang(raw)
  }

  /** The voices for the language being read; the chosen one is remembered for that language. */
  const forLang = $derived(voices.filter((v) => speaks(v, lang)))
  const chosen = $derived(settings.speechVoices[baseLang(lang)] ?? null)
  /** The voice that reads: the one picked, else a downloaded one, else Android's natural, else the system's default. */
  const inUse = $derived(
    (
      forLang.find((v) => v.id === chosen) ??
      forLang.find((v) => v.local) ??
      forLang.find((v) => v.natural && !v.online) ??
      forLang.find((v) => v.natural) ??
      forLang.find((v) => v.isDefault) ??
      forLang[0]
    )?.id ?? null,
  )

  /** Mark the sentence being said, and bring it into view when the voice has gone past the page. */
  function highlight(said: Range) {
    saying = said
    try {
      spot = view.getCFI(section, said)
    } catch {
      spot = ''
    }
    onPlace?.(said, pace(), lines.map((l) => l.text).join(' '))
    // A PDF page cropped to two areas is open twice: the mark goes where the words are to be seen.
    const range = view.renderer.inSight?.(said) ?? said
    const win = range.startContainer.ownerDocument?.defaultView as (Window & typeof globalThis) | null
    if (!win?.CSS?.highlights) return
    if (marked && marked !== win) (marked as Window & typeof globalThis).CSS.highlights.delete(MARK)
    marked = win
    paintAloud(win.document, settings.aloudColor)
    if (waiting) pulseStart(range, win)
    else {
      pulseStop()
      win.CSS.highlights.set(MARK, new win.Highlight(range))
    }
    if (away && inView(range, true)) away = false
    if (!away) follow(range, win)
  }

  // The voice is getting ready (a natural voice takes a moment to make its first sentence): the sentence it is about to
  // say is marked and its mark breathes, slowly and not by much, until the voice starts, so something shows that it is
  // working. The page's highlights cannot be animated with CSS, so the mark's colour is rewritten a few times a second.
  let waiting = false
  let pulse: ReturnType<typeof setInterval> | undefined
  let pulsing: { range: Range; win: Window & typeof globalThis } | null = null
  const PERIOD = 2800
  function setStrength(win: Window, strength: number) {
    paintAloud(win.document, settings.aloudColor, strength)
  }
  // The colour was changed in the settings while it is on the page.
  $effect(() => {
    const color = settings.aloudColor
    if (marked && !pulsing) paintAloud((marked as Window).document, color)
  })
  function pulseStart(range: Range, win: Window & typeof globalThis) {
    pulseStop(false)
    pulsing = { range, win }
    win.CSS.highlights.set(MARK, new win.Highlight(range))
    const t0 = performance.now()
    const tick = () => {
      // Between about half and the whole of the mark's colour, easing at both ends.
      const wave = (1 - Math.cos(((performance.now() - t0) / PERIOD) * 2 * Math.PI)) / 2
      setStrength(win, ALOUD_STRENGTH * (0.5 + 0.5 * wave))
    }
    tick()
    pulse = setInterval(tick, 90)
  }
  /** Stop pulsing; the sentence stays marked, in the full colour, unless `keep` is false. */
  function pulseStop(keep = true) {
    clearInterval(pulse)
    pulse = undefined
    if (!pulsing) return
    const { range, win } = pulsing
    pulsing = null
    setStrength(win, ALOUD_STRENGTH)
    if (!keep) win.CSS.highlights.delete(MARK)
    else win.CSS.highlights.set(MARK, new win.Highlight(range))
  }

  /** As much of a line has to be on screen for it to count: the next page's begins in the last pixels of this one. */
  const ENOUGH = 24
  /** Whether words are on screen: `whole`, from their first line to their last, or else any of them. */
  function inView(range: Range, whole: boolean) {
    const frame = range.startContainer.ownerDocument?.defaultView?.frameElement as HTMLElement | null | undefined
    if (!frame) return false // its chapter is closed
    const box = view.getBoundingClientRect()
    const f = frame.getBoundingClientRect()
    const sx = f.width / (frame.clientWidth || f.width)
    const sy = f.height / (frame.clientHeight || f.height)
    if (whole) {
      const r = range.getBoundingClientRect()
      const top = f.top + r.top * sy
      const left = f.left + r.left * sx
      return r.height > 0 && top >= box.top - 2 && f.top + r.bottom * sy <= box.bottom + 2 && left >= box.left - 2 && left + Math.min(ENOUGH, r.width * sx) <= box.right + 2
    }
    return [...range.getClientRects()].some(
      (r) =>
        r.height > 0 &&
        f.top + r.bottom * sy > box.top + 2 && f.top + r.top * sy < box.bottom - 2 &&
        Math.min(f.left + r.right * sx, box.right) - Math.max(f.left + r.left * sx, box.left) >= Math.min(ENOUGH, r.width * sx) - 2,
    )
  }

  function follow(range: Range, win: Window) {
    if (win.frameElement && inView(range, true)) return
    if (view.renderer.scrollToAnchor) void view.renderer.scrollToAnchor(range)
    else if (view.renderer.showWords) void view.renderer.showWords(range)
    else void view.renderer.goTo({ index: section })
  }

  /**
   * The chapter being read was closed and is open again, as another document: go on in that one, from the same sentence.
   * What the voice is saying is not interrupted. The marks are numbered the same in both.
   */
  function reopen() {
    const open = view.renderer.getContents?.().filter((c) => c.index === section) ?? []
    if (!tts || !spot || !open.length || open.some((c) => c.doc === doc)) return
    if (!wordsReady(section)) {
      // A PDF page's words come a moment after the page.
      open[0]!.doc.addEventListener('readahead:text', reopen, { once: true })
      return
    }
    try {
      const target = view.resolveNavigation(spot) as { anchor?: (doc: Document) => unknown } | null
      const range = target?.anchor?.(open[0]!.doc) as Range | null
      if (!range?.startContainer || !setUp(section, open[0]!.doc)) return
      tts.from(range)
      const mark = stepped ? null : lines[at]?.mark
      if (mark) tts.setMark(mark)
      else highlight(range)
    } catch (e) {
      console.error(e)
    }
  }

  // The page moved. Where the sentence being said is no longer on it, the reader went elsewhere; where it is again, they
  // have come back. A page laid out anew ('anchor') moved by itself.
  function onRelocate(e: Event) {
    if (going || !saying) return
    reopen()
    const seen = inView(view.renderer.inSight?.(saying) ?? saying, false)
    if (seen) away = false
    else if ((e as CustomEvent<{ reason?: string }>).detail?.reason !== 'anchor') away = true
  }

  /** Back to the sentence being said, in whichever chapter it is. */
  async function back() {
    if (!spot) return
    going = true
    try {
      await view.goTo(spot)
      await wordsOf(section)
    } finally {
      going = false
    }
    away = false
    reopen()
    const range = saying && (view.renderer.inSight?.(saying) ?? saying)
    const win = range?.startContainer.ownerDocument?.defaultView
    if (range && win) follow(range, win)
  }

  function unmark() {
    waiting = false
    pulseStop(false)
    ;(marked as (Window & typeof globalThis) | null)?.CSS?.highlights?.delete(MARK)
    marked = null
  }

  /** Get ready to read chapter `index`, as it is on screen now (in `from`, if it is open more than once). */
  function setUp(index: number, from?: Document | null) {
    const open = view.renderer.getContents?.().filter((c) => c.index === index)
    const content = open?.find((c) => c.doc === from) ?? open?.[0]
    if (!content) return false
    doc = content.doc
    section = index
    const fallback = lang || bookLang() || detectLangFromText(doc.body?.textContent?.slice(0, 600) ?? '')
    if (!lang && fallback) lang = fallback
    tts = new TTS(doc, textWalker, highlight, 'sentence', fallback || 'en')
    return true
  }

  /** A paragraph's SSML as the sentences to say, each with the mark that shows it, and the language they are in. */
  function parse(ssml: string): { lines: Line[]; lang: string } {
    const x = new DOMParser().parseFromString(ssml, 'application/xml')
    const raw: Line[] = []
    let current: Line = { id: '', text: '', mark: null }
    const walk = (node: Node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) current.text += child.textContent
        else if (child.nodeType === Node.ELEMENT_NODE) {
          if ((child as Element).localName === 'mark') {
            raw.push(current)
            current = { id: '', text: '', mark: (child as Element).getAttribute('name') }
          } else if ((child as Element).localName === 'break') current.text += LINE_END
          else walk(child)
        }
      }
    }
    walk(x.documentElement)
    raw.push(current)

    const sample = raw.map((l) => l.text).join(' ')
    const detected = normalizeLang(x.documentElement.getAttributeNS(XML_NS, 'lang')) || bookLang() || detectLangFromText(sample) || lang

    // Clean text and merge false splits after initials/abbreviations ("А. С. Пушкин", "и т. д.").
    const cleaned = raw
      .map((l) => ({ ...l, text: cleanSpeechText(l.text, detected) }))
      .filter((l) => /[\p{L}\p{N}]/u.test(l.text))
    const merged: Line[] = []
    for (const item of cleaned) {
      const prev = merged.at(-1)
      if (prev && shouldMergeWithNext(prev.text, detected)) {
        prev.text = `${prev.text} ${item.text}`
      } else {
        merged.push(item)
      }
    }
    return { lines: merged.map((l, i) => ({ ...l, id: `${round}:${i}` })), lang: detected }
  }

  /** Warm up the next paragraph's audio so there is no pause across paragraph boundaries. */
  function prefetchNext() {
    if (!playing || !voice?.prefetch || !tts) return
    const nextSsml = tts.peekNext?.()
    if (!nextSsml) return
    const next = parse(nextSsml)
    // In another language it may be another voice's to say.
    if (next.lines.length && (!next.lang || next.lang === lang)) voice.prefetch(next.lines, options())
  }

  /** Say a paragraph; none left in the chapter: on to the next one. */
  function say(ssml: string | undefined) {
    if (!playing || !voice) return
    if (!ssml) return void nextChapter()
    round++
    const parsed = parse(ssml)
    lines = parsed.lines
    if (parsed.lang) lang = parsed.lang
    if (!lines.length) return say(tts?.next())
    at = 0
    stepped = false
    voice.speak(lines, options())
    waiting = true
    if (lines[0]?.mark) tts?.setMark(lines[0].mark)
  }

  function wordsReady(index: number) {
    const page = view.renderer.getContents?.().find((c) => c.index === index)?.doc?.documentElement
    return !!page && (!view.book.words || page.dataset.words === 'ready')
  }

  /** Wait for the words of a PDF page: they come a moment after it, a few at a time. */
  async function wordsOf(i: number) {
    // (With the screen off the timers are slow, so the page tells too.)
    for (let tries = 0; tries < 50 && !wordsReady(i); tries++) {
      await new Promise((r) => {
        view.renderer.getContents?.().find((c) => c.index === i)?.doc?.addEventListener('readahead:text', r, { once: true })
        setTimeout(r, 100)
      })
    }
  }

  async function nextChapter() {
    const sections = view.book.sections
    let i = section + 1
    while (i < sections.length && sections[i]?.linear === 'no') i++
    if (i >= sections.length || sleep === 'chapter') {
      if (sleep === 'chapter') setSleep(null)
      return stop()
    }
    going = true
    onPhone.awake(true)
    try {
      // Only an open chapter can be read. A reader who is elsewhere is left there if it is that one; if not, they are
      // taken along, and the way back is kept.
      if (!away) await view.renderer.goTo({ index: i })
      else if (!view.renderer.getContents?.().some((c) => c.index === i)) {
        away = false
        await view.goTo(i)
      }
      // Reading only the words that are there already would skip the rest.
      await wordsOf(i)
    } finally {
      going = false
      onPhone.awake(false)
    }
    if (!setUp(i)) return stop()
    say(tts?.start())
  }

  /** Start from the top of the page on screen. */
  function fromPage() {
    const range = view.renderer.firstWords ?? view.lastLocation?.range
    const owner = range?.startContainer.ownerDocument
    const content = view.renderer.getContents?.() ?? []
    const here = content.find((c) => c.doc === owner) ?? content[0]
    if (!here || !setUp(here.index ?? 0, owner)) return null
    try {
      if (range && range.startContainer.ownerDocument === doc) return tts!.from(range)
    } catch {
      // The page is past the chapter's last paragraph.
    }
    return tts!.start()
  }

  function play() {
    if (!voice) return
    failed = ''
    playing = true
    away = false
    // The chapter was left (the contents, a link): read from where the book is now.
    const stillHere = view.renderer.getContents?.().some((c) => c.doc === doc)
    say(tts && stillHere ? tts.resume() : fromPage() ?? undefined)
  }

  function pause() {
    waiting = false
    pulseStop()
    playing = false
    round++
    voice?.stop()
  }

  function stop() {
    pause()
    unmark()
  }

  /** The paragraph before or after; paused, it is only marked. */
  function step(by: -1 | 1) {
    if (!tts) return
    round++
    voice?.stop()
    if (playing) say(by < 0 ? tts.prev() : tts.next())
    else {
      stepped = true
      by < 0 ? tts.prev(true) : tts.next(true)
    }
  }

  /** The sentence before or after the one being said; past the paragraph's ends, the paragraph before or after. */
  function sentence(by: -1 | 1) {
    const k = at + by
    const line = lines[k]
    if (!line || !voice) return step(by)
    at = k
    stepped = false
    if (line.mark) tts?.setMark(line.mark)
    if (playing) voice.speak(lines.slice(k), options())
  }

  /** How fast the voice that reads has turned out to be. */
  const pace = () => voicePace(inUse ?? 'default')
  /** The sentence being said, and since when, to learn that from. */
  let timing: { id: string; since: number; rate: number; pace: Pace } | null = null
  /** A shorter one says little about the pace. */
  const MIN_LETTERS = 12

  const options = () => ({ rate: settings.speechRate, pitch: settings.speechPitch, voice: inUse ?? chosen, lang })

  /** Settings changed while reading: the sentence starts again with them. */
  function again() {
    if (playing) say(tts?.resume())
  }

  function setVoice(id: string) {
    updateSettings({ speechVoices: { ...settings.speechVoices, [baseLang(lang)]: id } })
    again()
  }

  /** Read from `range` (text picked on the page), whatever was being read. */
  export function readFrom(range: Range) {
    const content = view.renderer.getContents?.().find((c) => c.doc === range.startContainer.ownerDocument)
    if (!voice || !content || !setUp(content.index ?? 0, content.doc)) return
    round++
    voice.stop()
    failed = ''
    playing = true
    away = false
    let ssml: string | undefined
    try {
      ssml = tts!.from(range)
    } catch {
      ssml = tts!.start()
    }
    say(ssml)
  }

  // Sleep timer: stop after a while, or at the end of the chapter.
  let sleep = $state<number | 'chapter' | null>(null)
  let sleepAt = 0
  let left = $state('')
  let ticking: ReturnType<typeof setInterval> | undefined
  function setSleep(choice: number | 'chapter' | null) {
    sleep = choice
    clearInterval(ticking)
    left = ''
    if (typeof choice !== 'number') return
    sleepAt = Date.now() + choice * 60_000
    const tick = () => {
      const ms = sleepAt - Date.now()
      if (ms <= 0) {
        setSleep(null)
        return pause()
      }
      const m = Math.floor(ms / 60_000)
      left = `${m}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`
    }
    tick()
    ticking = setInterval(tick, 1000)
  }
  const SLEEP: { id: number | 'chapter' | null; label: string }[] = [
    { id: null, label: t('aloud.noSleep') },
    { id: 10, label: t('aloud.min', { n: 10 }) },
    { id: 20, label: t('aloud.min', { n: 20 }) },
    { id: 30, label: t('aloud.min', { n: 30 }) },
    { id: 60, label: t('aloud.hour') },
    { id: 'chapter', label: t('aloud.endChapter') },
  ]

  // The panel over the player: the voice, pitch and sleep timer with the speed, or the speed alone.
  let panel = $state<'all' | 'speed' | null>(null)
  /** Close the panel over the player; says whether there was one. */
  export function closePanel() {
    const open = panel !== null
    panel = null
    return open
  }
  // While a slider is dragged it shows its value; the voice takes it when let go.
  let rateDraft = $state<number | null>(null)
  let pitchDraft = $state<number | null>(null)
  const rateShown = $derived(rateDraft ?? settings.speechRate)
  const pitchShown = $derived(pitchDraft ?? settings.speechPitch)
  const fmtPitch = (p: number) => (Math.abs(p - 1) < 0.001 ? t('aloud.normal') : `${p > 1 ? '+' : '−'}${Math.round(Math.abs(p - 1) * 100)}%`)
  function setRate(r: number) {
    rateDraft = null
    updateSettings({ speechRate: Math.min(SPEECH_RATE.max, Math.max(SPEECH_RATE.min, Math.round(r * 100) / 100)) })
    again()
  }
  function setPitch(p: number) {
    pitchDraft = null
    updateSettings({ speechPitch: Math.min(SPEECH_PITCH.max, Math.max(SPEECH_PITCH.min, Math.round(p * 100) / 100)) })
    again()
  }

  const langName = (tag: string) => {
    try {
      return new Intl.DisplayNames([locale], { type: 'language' }).of(tag) ?? tag
    } catch {
      return tag
    }
  }
  // A voice of many languages is only offered for the book's.
  const others = $derived(voices.filter((v) => !speaks(v, lang) && !v.langs))
  const voiceLabel = (v: Voice) =>
    `${v.name.replace(/^Microsoft /, '').replace(/ - .*$/, '')}${v.natural ? t('aloud.natural') : ''}${v.online ? t('aloud.online') : ''}`
  /** The language being read first, then the rest. */
  const voiceOptions = $derived([
    ...forLang.map((v) => ({ id: v.id, label: voiceLabel(v), group: langName(lang) })),
    ...others.map((v) => ({ id: v.id, label: `${voiceLabel(v)} (${langName(v.lang)})`, group: t('aloud.otherLanguages') })),
  ])

  // The voice moved on: show the sentence; a paragraph said: the next one. The screen stays on while it reads.
  if (voice) {
    voice.onStart = (id) => {
      const i = lines.findIndex((l) => l.id === id)
      if (i < 0) return
      waiting = false
      pulseStop()
      at = i
      timing = { id, since: performance.now(), rate: settings.speechRate, pace: pace() }
      if (lines[i]!.mark) tts?.setMark(lines[i]!.mark!)
      userActive()
      // Prefetch the next paragraph while the last sentence plays (or sooner, where it only joins a queue) so there is
      // no pause between paragraphs.
      if (voice.queues || i === lines.length - 1) prefetchNext()
    }
    voice.onDone = (id) => {
      const said = lines.find((l) => l.id === id)
      if (said && timing?.id === id) {
        const n = letters(said.text)
        // At 1×: twice as fast takes half the time.
        const seconds = ((performance.now() - timing.since) / 1000) * timing.rate
        if (n >= MIN_LETTERS && seconds > n / 60) timing.pace.learn(n, seconds)
      }
      timing = null
      if (playing && lines.at(-1)?.id === id) say(tts?.next())
    }
    voice.onError = (message) => {
      failed = message
      pause()
    }
  }

  const refreshVoices = () => {
    void voice?.voices().then((v) => {
      voices = v
    })
  }

  onMount(() => {
    if (!voice) return
    let alive = true
    lang = bookLang()
    addEventListener('readahead-speech-voices', refreshVoices)
    view.addEventListener('relocate', onRelocate)
    void voice.voices().then((v) => {
      if (!alive) return
      voices = v
      if (startAt) readFrom(startAt)
      else play()
    })
    return () => {
      alive = false
      removeEventListener('readahead-speech-voices', refreshVoices)
      view.removeEventListener('relocate', onRelocate)
    }
  })
  onDestroy(() => {
    clearInterval(ticking)
    stop()
    onPhone.close()
  })

  const onPhone = phonePlayer({
    play: () => playing || play(),
    pause: () => playing && pause(),
    previous: () => sentence(-1),
    next: () => sentence(1),
    stop: close,
  })
  $effect(() => onPhone.show({ book, chapter, time, playing }))

  function close() {
    stop()
    onClose()
  }
</script>

<AloudPill label={t('aloud.label')}>
  {#snippet above()}
    {#if panel === 'speed' && voice}
      <SpeedPanel onRate={setRate} {wordsAt} />
    {:else if panel && voice}
      <div class="panel" role="group" aria-label={t('aloud.settings')}>
        <div class="row voice">
          <span class="name">{t('aloud.voice')}</span>
          <PillSelect value={inUse ?? ''} options={voiceOptions} label={t('aloud.voice')} up row onchange={setVoice} />
        </div>
        {#if !forLang.length}
          <p class="hint">{t('aloud.noVoice', { language: langName(lang) })} {isMobile ? t('aloud.addAndroid') : t('aloud.addWindows')}{voicesHere ? ` ${t('aloud.orDownload')}` : ''}</p>
        {/if}
        <div class="slide speed">
          <button class="name" title={t('set.resetLabel', { label: t('aloud.speed') })} onclick={() => setRate(1)}>{t('aloud.speed')}</button>
          <button class="value" title={t('set.resetLabel', { label: t('aloud.speed') })} onclick={() => setRate(1)}>{formatRate(rateShown)}</button>
          <input type="range" min={SPEECH_RATE.min} max={SPEECH_RATE.max} step={SPEECH_RATE.step} value={settings.speechRate}
            style:--fill="{((rateShown - SPEECH_RATE.min) / (SPEECH_RATE.max - SPEECH_RATE.min)) * 100}%"
            oninput={(e) => (rateDraft = +(e.target as HTMLInputElement).value)}
            onchange={(e) => setRate(+(e.target as HTMLInputElement).value)}
            ondblclick={() => setRate(1)} aria-label={t('aloud.speed')} />
        </div>
        <div class="slide pitch">
          <button class="name" title={t('set.resetLabel', { label: t('aloud.pitch') })} onclick={() => setPitch(1)}>{t('aloud.pitch')}</button>
          <button class="value" title={t('set.resetLabel', { label: t('aloud.pitch') })} onclick={() => setPitch(1)}>{fmtPitch(pitchShown)}</button>
          <input type="range" min={SPEECH_PITCH.min} max={SPEECH_PITCH.max} step={SPEECH_PITCH.step} value={settings.speechPitch}
            style:--fill="{((pitchShown - SPEECH_PITCH.min) / (SPEECH_PITCH.max - SPEECH_PITCH.min)) * 100}%"
            oninput={(e) => (pitchDraft = +(e.target as HTMLInputElement).value)}
            onchange={(e) => setPitch(+(e.target as HTMLInputElement).value)}
            ondblclick={() => setPitch(1)} aria-label={t('aloud.pitch')} />
        </div>
        <div class="row sleeps">
          <span class="name">{t('aloud.sleepTimer')}</span>
          <PillSelect
            value={String(SLEEP.findIndex((o) => o.id === sleep))}
            options={SLEEP.map((o, i) => ({ id: String(i), label: o.label }))}
            label={t('aloud.sleepTimer')}
            up
            row
            onchange={(i) => setSleep(SLEEP[+i]!.id)}
          />
        </div>
        {#if hasPhonePlayer}
          <div class="row time">
            <span class="name">{t('aloud.time')}</span>
            <PillSelect
              value={settings.aloudTime}
              options={[{ id: 'chapter', label: t('aloud.timeChapter') }, { id: 'book', label: t('aloud.timeBook') }]}
              label={t('aloud.time')}
              up
              row
              onchange={(id) => updateSettings({ aloudTime: id === 'book' ? 'book' : 'chapter' })}
            />
          </div>
        {/if}
      </div>
    {/if}
  {/snippet}

  {#if !voice}
    <span class="note">{t('aloud.noVoices')}</span>
  {:else}
    {#if !away}
      <button onclick={() => sentence(-1)} title={t('aloud.prev')} aria-label={t('aloud.prev')}><Icon name="back" size={18} /></button>
    {/if}
    <button class="main" onclick={() => (playing ? pause() : play())} title={playing ? t('aloud.pause') : t('aloud.read')} aria-label={playing ? t('aloud.pause') : t('aloud.play')}>
      <Icon name={playing ? 'pause' : 'play'} size={18} />
    </button>
    {#if away}
      <button class="return" onclick={back}>{t('narration.back')}</button>
    {:else}
      <button onclick={() => sentence(1)} title={t('aloud.next')} aria-label={t('aloud.next')}><Icon name="chevron" size={18} /></button>
      <button class="rate" class:on={panel === 'speed'} onclick={() => (panel = panel === 'speed' ? null : 'speed')} title={t('aloud.speed')} aria-expanded={panel === 'speed'}>{formatRate(settings.speechRate)}</button>
    {/if}
    {#if sleep !== null}<span class="sleep" title={t('aloud.stopsThen')}>{sleep === 'chapter' ? t('aloud.endChapter') : left}</span>{/if}
    <button class:on={panel === 'all'} onclick={() => (panel = panel === 'all' ? null : 'all')} title={t('aloud.panelTitle')} aria-label={t('aloud.settings')} aria-expanded={panel === 'all'}>
      <Icon name="sliders" size={16} />
    </button>
    {#if onSwitch}
      <button onclick={() => onSwitch(saying)} title={t('narration.toRecorded')} aria-label={t('narration.toRecorded')}><Icon name="swap" size={16} /></button>
    {/if}
    {#if failed}<span class="note">{t('aloud.stopped', { reason: failed })}</span>{/if}
  {/if}
  <button onclick={close} title={t('aloud.stop')} aria-label={t('aloud.stop')}><Icon name="close" size={16} /></button>
</AloudPill>

<style>
  /* Rows as wide as the panel, what they are on the left and how it is set on the right, as in a phone's own menus. */
  .panel {
    background: var(--surface); border: 1px solid var(--edge);
    width: min(21rem, calc(100vw - 1.5rem)); box-sizing: border-box; padding: 0.4rem 0; border-radius: 16px;
    display: flex; flex-direction: column;
    animation: rise 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes rise { from { opacity: 0; translate: 0 12px; } }
  :global(html.no-motion) .panel { animation: none; }
  /* The reader is elsewhere: the way back, in place of what is of no use there. */
  :global(.aloud .pill) button.return {
    min-width: 0; margin: 0 0.2rem; padding: 0 1rem; font-weight: 600; white-space: nowrap;
    background: color-mix(in srgb, var(--fg) 10%, transparent);
  }
  :global(.aloud .pill) button.return:hover { background: color-mix(in srgb, var(--fg) 16%, transparent); }
  .sleep { padding: 0 0.3rem; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .note { padding: 0 0.6rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .row, .slide { --inset: 1rem; padding: 0 var(--inset); }
  .row { position: relative; display: flex; align-items: center; gap: 0.8rem; min-height: 38px; }
  .row .name { flex-shrink: 0; }
  .slide { display: grid; grid-template-columns: auto 1fr; align-items: center; padding-bottom: 0.3rem; }
  .slide input { grid-column: 1 / -1; width: 100%; min-width: 0; margin: 0; accent-color: var(--accent); }
  /* Pressed, the speed or the pitch is the voice's own again. */
  .slide button { min-height: 0; padding: 0.4rem 0 0.1rem; border: none; font: inherit; }
  .slide .name { text-align: left; }
  .slide .value { justify-self: end; color: var(--muted); font-variant-numeric: tabular-nums; }
  .hint { margin: 0; padding: 0 1rem 0.4rem; color: var(--muted); font-size: 0.8rem; }

  :global(html.mobile) .panel { width: min(20rem, calc(100vw - 1.5rem)); border-radius: 24px; font-size: 0.95rem; }
  :global(html.mobile) .row, :global(html.mobile) .slide { --inset: 1.15rem; }
  :global(html.mobile) .row { min-height: 42px; }
  :global(html.mobile) .slide { padding-bottom: 0; }
  :global(html.mobile) .hint { padding: 0 1.15rem 0.4rem; font-size: 0.85rem; }
  /* A phone on its side is not high enough for them all under each other. */
  @media (max-height: 480px) and (min-width: 600px) {
    .panel { display: grid; grid-template-columns: 1fr 1fr; align-items: center; width: min(40rem, calc(100vw - 1.5rem)); }
    .sleeps { order: 1; }
    .slide { order: 2; }
    .time, .hint { order: 3; grid-column: 1 / -1; }
    :global(html.mobile) .panel { width: min(38rem, calc(100vw - 1.5rem)); }
  }
</style>
