import type { Book } from '../library/library'
import type { VoiceTime } from '../reader/readingLeft.svelte'
import { settings, updateSettings } from '../settings/settings.svelte'

// What is being read aloud, on an Android phone's lock screen and in its notifications (Player.kt): the book, its cover,
// how far into the chapter or the book it is, and the player's buttons, which a headset has too. It also keeps the reading going with
// the screen off.

interface AndroidPlayer {
  /** {title, about, cover as a file path, playing, recorded, book, at, of in ms}: `book` if the time is the book's, not the
   *  chapter's. Shown from the first time it plays. */
  show(json: string): void
  hide(): void
  awake?(on: boolean): void
}
const bridge = (window as unknown as { ReadaheadPlayer?: AndroidPlayer }).ReadaheadPlayer
// The page was loaded again while a book was read aloud: that player is gone.
bridge?.hide()

/** There is such a player here. */
export const hasPhonePlayer = !!bridge

export type PlayerButton = 'play' | 'pause' | 'previous' | 'next' | 'stop'

export interface InPlayer {
  book: Pick<Book, 'title' | 'author' | 'coverPath'>
  chapter: string
  time: VoiceTime | null
  playing: boolean
  /** A narrator's recording, not a voice of the phone. */
  recorded?: boolean
}

/** The phone keeps itself awake for 10 minutes at a time, and has to hear that the reading goes on. */
const SAY_AGAIN_MS = 60_000
/** The phone counts the seconds itself. It is put right when it is this far off, in seconds and as a share of the chapter. */
const OFF = 3
const OFF_SHARE = 0.03

/** The player of an open book, for as long as it is up. Elsewhere than on Android it does nothing. */
export function phonePlayer(buttons: Record<PlayerButton, () => void>) {
  if (!bridge) return { show(_: InPlayer) {}, awake(_: boolean) {}, close() {} }
  let last: { what: string; playing: boolean; time: VoiceTime | null; sent: number } | null = null
  const pressed = (e: Event) => {
    const button = (e as CustomEvent<PlayerButton | 'time'>).detail
    if (button === 'time') updateSettings({ aloudTime: settings.aloudTime === 'book' ? 'chapter' : 'book' })
    else buttons[button]?.()
  }
  addEventListener('readahead-player', pressed)

  /** Whether the time on the phone is about right. */
  const right = (time: VoiceTime | null, was: NonNullable<typeof last>) => {
    if (!time || !was.time) return time === was.time
    const at = was.time.at + (was.playing ? (Date.now() - was.sent) / 1000 : 0)
    const off = Math.max(OFF, time.of * OFF_SHARE)
    return Math.abs(time.at - at) < off && Math.abs(time.of - was.time.of) < off
  }

  return {
    /** Called for every sentence; the phone hears only of what is new. */
    show({ book, chapter, time, playing, recorded = false }: InPlayer) {
      const what = { title: book.title, about: chapter || book.author, cover: book.coverPath ?? '', playing, recorded, book: settings.aloudTime === 'book' }
      const key = JSON.stringify(what)
      if (last?.what === key && right(time, last) && Date.now() - last.sent < SAY_AGAIN_MS) return
      last = { what: key, playing, time, sent: Date.now() }
      bridge.show(JSON.stringify({ ...what, at: Math.round((time?.at ?? 0) * 1000), of: Math.round((time?.of ?? 0) * 1000) }))
    },
    /** Something has to be loaded, or is: with the screen off Android freezes the page, and it would never come. */
    awake(on: boolean) {
      bridge.awake?.(on)
    },
    close() {
      removeEventListener('readahead-player', pressed)
      bridge.hide()
    },
  }
}
