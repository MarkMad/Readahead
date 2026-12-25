import type { Book } from '../library/library'

// What is being read aloud, on an Android phone's lock screen and in its notifications (Player.kt): the book, its cover
// and the player's buttons, which a headset has too. It also keeps the reading going with the screen off.

interface AndroidPlayer {
  /** {title, about, cover as a file path, playing, recorded}. Shown from the first time it plays. */
  show(json: string): void
  hide(): void
}
const bridge = (window as unknown as { ReadaheadPlayer?: AndroidPlayer }).ReadaheadPlayer

export type PlayerButton = 'play' | 'pause' | 'previous' | 'next' | 'stop'

export interface InPlayer {
  book: Pick<Book, 'title' | 'author' | 'coverPath'>
  chapter: string
  playing: boolean
  /** A narrator's recording, not a voice of the phone. */
  recorded?: boolean
}

/** The phone keeps itself awake for 10 minutes at a time, and has to hear that the reading goes on. */
const SAY_AGAIN_MS = 60_000

/** The player of an open book, for as long as it is up. Elsewhere than on Android it does nothing. */
export function phonePlayer(buttons: Record<PlayerButton, () => void>) {
  if (!bridge) return { show(_: InPlayer) {}, goesOn() {}, close() {} }
  let last = ''
  let at = 0
  const pressed = (e: Event) => buttons[(e as CustomEvent<PlayerButton>).detail]?.()
  addEventListener('readahead-player', pressed)
  const send = (json: string) => {
    last = json
    at = Date.now()
    bridge.show(json)
  }
  return {
    show({ book, chapter, playing, recorded = false }: InPlayer) {
      const json = JSON.stringify({ title: book.title, about: chapter || book.author, cover: book.coverPath ?? '', playing, recorded })
      if (json !== last) send(json)
    },
    /** Another sentence is being said. */
    goesOn() {
      if (last && Date.now() - at > SAY_AGAIN_MS) send(last)
    },
    close() {
      removeEventListener('readahead-player', pressed)
      bridge.hide()
    },
  }
}
