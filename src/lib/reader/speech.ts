import { LOCAL, localSpeaker, voicesHere } from './voices.svelte'

// Speaking text with the system's voices: the webview's own on Windows and macOS, Android's text to speech through
// MainActivity.kt (`Speech`) on a phone, whose webview has none. One sentence at a time, so the reader can follow.

export interface Voice {
  id: string
  name: string
  /** A BCP 47 tag, such as ru-RU. */
  lang: string
  /** The system's own choice for its language. */
  isDefault?: boolean
  /** Said by a server (Android's network voices), so it needs the internet. */
  online?: boolean
  /** A voice the system rates as natural sounding (Android's high quality ones). */
  natural?: boolean
  /** One of the downloaded natural voices (voices.svelte.ts). */
  local?: boolean
  /** The languages (base tags) it speaks, where it speaks several; `lang` is then "mul". */
  langs?: string[]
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
  stop(): void
  onStart: (id: string) => void
  onDone: (id: string) => void
  onError: (message: string) => void
}

/** The language part of a tag: "ru" for "ru-RU". */
export const baseLang = (tag: string | null | undefined) => (tag ?? '').toLowerCase().split(/[-_]/)[0] ?? ''

/** Whether a voice reads `lang`. */
export const speaks = (v: Voice, lang: string) => baseLang(v.lang) === baseLang(lang) || !!v.langs?.includes(baseLang(lang))

interface AndroidSpeech {
  voices(): string
  speak(lines: string, rate: number, pitch: number, voice: string, lang: string): void
  stop(): void
}

function android(bridge: AndroidSpeech): Speaker {
  const speaker: Speaker = {
    async voices() {
      // The engine starts in the background: ask again until it is ready.
      for (let i = 0; i < 40; i++) {
        const list = JSON.parse(bridge.voices()) as Voice[] | null
        if (list) return list
        await new Promise((r) => setTimeout(r, 150))
      }
      return []
    },
    speak(lines, { rate, pitch, voice, lang }) {
      bridge.speak(JSON.stringify(lines), rate, pitch, voice ?? '', lang ?? '')
    },
    stop: () => bridge.stop(),
    onStart: () => {},
    onDone: () => {},
    onError: () => {},
  }
  addEventListener('readahead-speech', (e) => {
    const { type, id, message } = (e as CustomEvent<{ type: string; id?: string; message?: string }>).detail
    if (type === 'start') speaker.onStart(id!)
    else if (type === 'done') speaker.onDone(id!)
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
  const bridge = (window as unknown as { ReadaheadSpeech?: AndroidSpeech }).ReadaheadSpeech
  const system = bridge ? android(bridge) : 'speechSynthesis' in window ? web() : null
  made = voicesHere ? both(system, localSpeaker()) : system
  return made
}
