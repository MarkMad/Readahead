// Natural voices made on this computer (voices.rs): the packs on offer, downloading them, and a Speaker that reads
// with them. The sound is made in Rust a sentence at a time and played here, the next sentence made while one plays.

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { isMobile } from '../platform/platform'
import { t } from '../i18n'
import type { Speaker, Voice } from './speech'

export interface VoicePack {
  id: string
  engine: 'supertonic' | 'kokoro' | 'piper'
  /** The download, in MB. */
  size: number
  installed: boolean
  /** `lang` is "mul" for a voice that speaks all of `langs` (Supertonic's). */
  voices: { id: string; name: string; lang: string }[]
  langs: string[]
}

/** Not on phones yet. */
export const voicesHere = !isMobile && '__TAURI_INTERNALS__' in window

/** A voice id of these voices: they are told apart from the system's by it. */
export const LOCAL = 'local:'

export const packs = $state<{
  list: VoicePack[]
  progress: Record<string, number>
  failed: Record<string, string>
  /** A download that has just finished, for a page other than Settings to say so. */
  finished: string | null
}>({
  list: [],
  progress: {},
  failed: {},
  finished: null,
})

export async function loadPacks() {
  if (voicesHere) packs.list = await invoke<VoicePack[]>('voice_packs')
  return packs.list
}

if (voicesHere) {
  void listen<{ pack: string; received: number; total: number }>('voice-download', ({ payload }) => {
    if (payload.pack in packs.progress) packs.progress[payload.pack] = payload.total ? payload.received / payload.total : 0
  })
}

export async function downloadPack(id: string) {
  packs.progress[id] = 0
  delete packs.failed[id]
  try {
    await invoke('voice_download', { packId: id })
    packs.finished = id
  } catch (e) {
    if (e !== 'cancelled') packs.failed[id] = String(e)
  } finally {
    delete packs.progress[id]
    await loadPacks()
  }
}

export const cancelPack = (id: string) => invoke('voice_cancel', { packId: id })

export async function deletePack(id: string) {
  await invoke('voice_delete', { packId: id })
  await loadPacks()
}

export const engineName = (p: VoicePack) => ({ supertonic: 'Supertonic', kokoro: 'Kokoro', piper: 'Piper' })[p.engine]

/** What a pack is called: Piper's by its one voice, Russian Kokoro with its speaker names. */
export const packName = (p: VoicePack) =>
  p.engine === 'piper'
    ? p.voices[0]!.name
    : p.id.startsWith('kokoro-ru')
      ? `${engineName(p)} (${p.voices.map((v) => v.name).join(', ')})`
      : engineName(p)

/** Supertonic's voices are called F1…M5. */
export const voiceName = (name: string) =>
  name.replace(/^([FM])(\d)$/, (_, kind: string, n: string) => t(kind === 'F' ? 'voices.woman' : 'voices.man', { n }))

/** The downloaded voices, as the reader lists voices. */
export async function localVoices(): Promise<Voice[]> {
  const list = await loadPacks()
  return list
    .filter((p) => p.installed)
    .flatMap((p) =>
      p.voices.map((v) => ({
        id: LOCAL + v.id,
        name: `${voiceName(v.name)} · ${engineName(p)}`,
        lang: v.lang,
        langs: p.langs.length ? p.langs : undefined,
        local: true,
      })),
    )
}

/** A new speaker with these voices (each keeps its own handlers). Pitch: the sound is played faster or slower, and made that much slower or faster. */
export function localSpeaker(): Speaker {
  let round = 0
  let context: AudioContext | null = null
  let playing: AudioBufferSourceNode | null = null
  let prefetched: { key: string; promise: Promise<ArrayBuffer> } | null = null
  const keyOf = (voice: string, text: string, speed: number, lang: string | null) =>
    `${voice}|${speed.toFixed(2)}|${lang ?? ''}|${text}`
  const make = (voice: string, text: string, speed: number, lang: string | null) => {
    const k = keyOf(voice, text, speed, lang)
    if (prefetched?.key === k) {
      const p = prefetched.promise
      prefetched = null
      return p
    }
    return invoke<ArrayBuffer>('voice_say', { voice, text, speed, lang })
  }
  const speaker: Speaker = {
    voices: localVoices,
    prefetch(lines, { rate, pitch, voice, lang }) {
      if (!voice?.startsWith(LOCAL) || !lines.length) return
      const id = voice.slice(LOCAL.length)
      const speed = rate / pitch
      const text = lines[0]!.text
      const k = keyOf(id, text, speed, lang)
      if (prefetched?.key === k) return
      const promise = invoke<ArrayBuffer>('voice_say', { voice: id, text, speed, lang })
      promise.catch(() => {
        if (prefetched?.key === k) prefetched = null
      })
      prefetched = { key: k, promise }
    },
    speak(lines, { rate, pitch, voice, lang }) {
      const mine = ++round
      playing?.stop()
      playing = null
      if (!voice?.startsWith(LOCAL)) return
      const id = voice.slice(LOCAL.length)
      const ctx = (context ??= new AudioContext())
      void ctx.resume()
      const sound = (i: number) => (lines[i] ? make(id, lines[i]!.text, rate / pitch, lang) : null)
      let next = sound(0)
      const play = async (i: number) => {
        const line = lines[i]
        if (!line || mine !== round) return
        let bytes: ArrayBuffer
        try {
          bytes = await next!
        } catch (e) {
          if (mine === round) speaker.onError(String(e))
          return
        }
        if (mine !== round) return
        next = sound(i + 1)
        const samples = new Float32Array(bytes, 4)
        speaker.onStart(line.id)
        if (!samples.length) {
          speaker.onDone(line.id)
          void play(i + 1)
          return
        }
        const buffer = ctx.createBuffer(1, samples.length, new DataView(bytes).getUint32(0, true))
        buffer.copyToChannel(samples, 0)
        const source = ctx.createBufferSource()
        source.buffer = buffer
        source.playbackRate.value = pitch
        source.connect(ctx.destination)
        source.onended = () => {
          if (mine !== round) return
          playing = null
          speaker.onDone(line.id)
          void play(i + 1)
        }
        playing = source
        source.start()
      }
      void play(0)
    },
    stop() {
      round++
      playing?.stop()
      playing = null
    },
    onStart: () => {},
    onDone: () => {},
    onError: () => {},
  }
  return speaker
}
