import { normalizeLang } from './speechText'
import { LOCAL, localSpeaker, voicesHere } from './voices.svelte'
import { settings } from '../settings/settings.svelte'

// Speaking text with downloaded offline neural voices (desktop) and the system's voices (WebView speechSynthesis
// on desktop, Android TextToSpeech via MainActivity.kt on phones).

export interface Voice {
  id: string
  name: string
  /** A BCP 47 tag, such as ru-RU. */
  lang: string
  /** The system's own choice for its language. */
  isDefault?: boolean
  /** Said by a server (Android's network voices), so it needs the internet. */
  online?: boolean
  /** A voice rated as natural sounding (Android's high quality ones). */
  natural?: boolean
  /** One of the downloaded natural voices (voices.svelte.ts). */
  local?: boolean
  /** The languages (base tags) it speaks, where it speaks several; `lang` is then "mul". */
  langs?: string[]
}

export interface AndroidEngine {
  id: string
  name: string
  isDefault: boolean
}

export interface Line {
  id: string
  text: string
}

export interface SpeakOptions {
  /** 1 is the voice's own pace. */
  rate: number
  /** 1 is the voice's own pitch; 0.5 to 1.5. */
  pitch: number
  /** A `Voice.id`; null for the system's choice for `lang`. */
  voice: string | null
  lang: string | null
}

export interface Speaker {
  voices(): Promise<Voice[]>
  /** Say `lines` one after another, in place of anything being said. */
  speak(lines: Line[], options: SpeakOptions): void
  /** Warm up the next paragraph's audio while the current one plays (optional). */
  prefetch?(lines: Line[], options: SpeakOptions): void
  /** Prefetching only adds to the engine's queue, so it may be done as soon as a paragraph starts. */
  queues?: boolean
  stop(): void
  onStart: (id: string) => void
  onDone: (id: string) => void
  onError: (message: string) => void
}

/** The normalized 2-letter base language of a tag: "ru" for "ru-RU" or "rus". */
export const baseLang = (tag: string | null | undefined) => normalizeLang(tag)

/** Whether a voice reads `lang`. */
export const speaks = (v: Voice, lang: string) => {
  const b = baseLang(lang)
  return !!b && (baseLang(v.lang) === b || !!v.langs?.includes(b))
}

interface AndroidSpeech {
  voices(): string
  engines?(): string
  engine?(): string
  setEngine?(pkg: string): void
  openSettings?(): void
  speak(lines: string, rate: number, pitch: number, voice: string, lang: string): void
  enqueue?(lines: string, rate: number, pitch: number, voice: string, lang: string): void
  stop(): void
}

const androidBridge = () => (window as unknown as { ReadaheadSpeech?: AndroidSpeech }).ReadaheadSpeech

/** Whether the Android TTS engine picker is available on this device. */
export const hasAndroidEngines = !!androidBridge()?.engines

/** Installed Android TTS engines (Google, Samsung, MultiTTS, RHVoice, etc.). */
export async function androidEngines(): Promise<AndroidEngine[]> {
  const bridge = androidBridge()
  if (!bridge?.engines) return []
  for (let i = 0; i < 40; i++) {
    const list = JSON.parse(bridge.engines()) as AndroidEngine[] | null
    if (list) return list
    await new Promise((r) => setTimeout(r, 150))
  }
  return []
}

/** Switch the Android TTS engine ("" for the system default). */
export function setAndroidEngine(pkg: string) {
  androidBridge()?.setEngine?.(pkg)
}

/** Open Android's system Text-to-speech settings screen. */
export function openAndroidSpeechSettings() {
  androidBridge()?.openSettings?.()
}

function android(bridge: AndroidSpeech): Speaker {
  // Apply saved Android engine preference on startup (no-op if default "").
  if (settings.speechEngine && bridge.setEngine) bridge.setEngine(settings.speechEngine)

  // The next paragraph waits in the engine's queue while this one is said, so there is no pause between them. It is
  // queued under ids of its own; when speak() is asked for it, those stand for the ids it is asked with.
  let queued: { key: string; ids: string[] } | null = null
  let batch = 0
  const asked = new Map<string, string>()
  /** The last line speak() was given, and whether it has been said: only then is the queued paragraph the one playing. */
  let last = ''
  let finished = false
  const keyOf = (lines: Line[], o: SpeakOptions) => JSON.stringify([lines.map((l) => l.text), o.rate, o.pitch, o.voice, o.lang])

  const speaker: Speaker = {
    queues: !!bridge.enqueue,
    async voices() {
      // The engine starts in the background: ask again until it is ready.
      for (let i = 0; i < 40; i++) {
        const list = JSON.parse(bridge.voices()) as Voice[] | null
        if (list) return list
        await new Promise((r) => setTimeout(r, 150))
      }
      return []
    },
    prefetch(lines, options) {
      if (!bridge.enqueue || queued || finished || !last || !lines.length) return
      const { rate, pitch, voice, lang } = options
      const ids = lines.map((_, i) => `queued-${batch}:${i}`)
      batch++
      queued = { key: keyOf(lines, options), ids }
      bridge.enqueue(JSON.stringify(lines.map((l, i) => ({ id: ids[i], text: l.text }))), rate, pitch, voice ?? '', lang ?? '')
    },
    speak(lines, options) {
      const { rate, pitch, voice, lang } = options
      const waiting = finished && queued?.key === keyOf(lines, options) ? queued : null
      queued = null
      finished = false
      last = lines.at(-1)?.id ?? ''
      asked.clear()
      if (waiting) waiting.ids.forEach((id, i) => asked.set(id, lines[i]!.id))
      else bridge.speak(JSON.stringify(lines), rate, pitch, voice ?? '', lang ?? '')
    },
    stop() {
      queued = null
      finished = false
      last = ''
      asked.clear()
      bridge.stop()
    },
    onStart: () => {},
    onDone: () => {},
    onError: () => {},
  }
  addEventListener('readahead-speech', (e) => {
    const { type, id: said, message } = (e as CustomEvent<{ type: string; id?: string; message?: string }>).detail
    const id = asked.get(said!) ?? said
    if (type === 'start') speaker.onStart(id!)
    else if (type === 'done') {
      if (id === last) finished = true
      speaker.onDone(id!)
    }
    else if (type === 'error') speaker.onError(message ?? 'The voice stopped')
  })
  return speaker
}

function web(): Speaker {
  const synth = speechSynthesis
  // Each speak() starts a new round; what an older one's utterances report after stop() is not heard.
  let round = 0
  const all = async () => {
    let list = synth.getVoices()
    if (!list.length) {
      await new Promise((r) => {
        synth.addEventListener('voiceschanged', r, { once: true })
        setTimeout(r, 1500)
      })
      list = synth.getVoices()
    }
    return list
  }
  const speaker: Speaker = {
    async voices() {
      return (await all()).map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang, isDefault: v.default }))
    },
    speak(lines, { rate, pitch, voice, lang }) {
      const mine = ++round
      synth.cancel()
      void all().then((voices) => {
        const chosen =
          voices.find((v) => v.voiceURI === voice) ??
          voices.find((v) => v.default && baseLang(v.lang) === baseLang(lang)) ??
          voices.find((v) => baseLang(v.lang) === baseLang(lang))
        const say = (i: number) => {
          const line = lines[i]
          if (!line || mine !== round) return
          const u = new SpeechSynthesisUtterance(line.text)
          u.rate = rate
          u.pitch = pitch
          if (chosen) u.voice = chosen
          if (lang) u.lang = chosen?.lang ?? lang
          u.onstart = () => mine === round && speaker.onStart(line.id)
          u.onend = () => {
            if (mine !== round) return
            speaker.onDone(line.id)
            say(i + 1)
          }
          u.onerror = (e) => {
            if (mine !== round || e.error === 'interrupted' || e.error === 'canceled') return
            speaker.onError(e.error)
          }
          synth.speak(u)
        }
        say(0)
      })
    },
    stop() {
      round++
      synth.cancel()
    },
    onStart: () => {},
    onDone: () => {},
    onError: () => {},
  }
  return speaker
}

/** The system's voices and the downloaded ones as one: each line goes to the one whose voice was chosen. */
function both(system: Speaker | null, local: Speaker): Speaker {
  const speaker: Speaker = {
    async voices() {
      const [mine, its] = await Promise.all([local.voices().catch(() => []), system?.voices() ?? []])
      return [...mine, ...its]
    },
    speak(lines, options) {
      if (options.voice?.startsWith(LOCAL)) {
        system?.stop()
        local.speak(lines, options)
      } else {
        local.stop()
        system?.speak(lines, options)
      }
    },
    prefetch(lines, options) {
      if (options.voice?.startsWith(LOCAL)) local.prefetch?.(lines, options)
    },
    stop() {
      local.stop()
      system?.stop()
    },
    onStart: () => {},
    onDone: () => {},
    onError: () => {},
  }
  for (const s of [system, local]) {
    if (!s) continue
    s.onStart = (id) => speaker.onStart(id)
    s.onDone = (id) => speaker.onDone(id)
    s.onError = (message) => speaker.onError(message)
  }
  return speaker
}

let made: Speaker | null | undefined

/** The way to speak here, or null where there is none. */
export function speaker(): Speaker | null {
  if (made !== undefined) return made
  const bridge = androidBridge()
  const system = bridge ? android(bridge) : 'speechSynthesis' in window ? web() : null
  made = voicesHere ? both(system, localSpeaker()) : system
  return made
}
