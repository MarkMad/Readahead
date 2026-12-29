import type { Session } from './session'

/**
 * Turns page turns into sessions. Time counts from one sign of the reader to the next: a page left open for longer than
 * PATIENCE says they have gone, and only a little of it counts. Words count when the text went by no faster than anyone
 * reads, so leafing through a book, or jumping in it, adds time and nothing else.
 */

/** A session ends when nothing has been read for this long. */
export const AWAY = 5 * 60_000
/** How long there may be no sign, by how it is read (a voice gives one with every sentence), and what longer counts for. */
const PATIENCE = { read: [AWAY, 60_000], listen: [90_000, 10_000] } as const
/** A session is kept once it is this long, in seconds: less is a look at a book, not reading. */
export const LEAST = 15
/** Letters a second nobody reads at; a voice at its fastest is under it. */
const LEAFING = 60
/** Seconds a page of a comic or a PDF is looked at, at least. */
const GLANCE = 2
/** Text that went by too fast may still be read: scrolling moves a screen at once, and then it is read. Up to so many
 *  letters, or pages, it waits to see. More than that was a jump. */
const AHEAD = { letters: 4000, pages: 4 }

/** Where the reader is, in numbers that go up through the book. */
export interface Spot {
  /** Bytes before the page (from any fixed point), and how many letters one makes, and a letter words. */
  bytes: number
  /** 0 for a book without text. */
  lettersPerByte: number
  wordsPerLetter: number
  /** The page, from 0. */
  page: number | null
  /** Pages are screens, and are counted anew when the font changes. */
  flows: boolean
  progress: number
}

export interface TrackerOptions {
  book: { id: string; title: string; author: string }
  /** Keep the session as it is now. False: it was deleted meanwhile, and what follows is a new one. */
  save: (s: Session) => Promise<boolean>
  now?: () => number
  newId?: () => string
}

export function createTracker({ book, save, now = Date.now, newId = () => crypto.randomUUID() }: TrackerOptions) {
  let session: (Session & { ms: number; exactWords: number }) | null = null
  let saved = 0
  /** The last sign of the reader; null while they are not reading. */
  let last: number | null = null
  let spot: Spot | null = null
  /** Where they were last known to have read to, and the time counted since. */
  let onSpot = 0
  /** Where they are now: further than `spot` while it is not clear that they read what is between. */
  let ahead: Spot | null = null
  let mode: Session['mode'] = 'read'

  /** Count the time up to now. */
  function count() {
    if (last === null) return
    const at = now()
    const gap = Math.max(0, at - last)
    const [most, instead] = PATIENCE[mode]
    const counted = gap > most ? instead : gap
    if (session) {
      session.ms += counted
      session.endedAt = last + counted
    }
    onSpot += counted
    last = at
    if (gap > AWAY) finish()
  }

  function begin() {
    const at = now()
    // A short break, and it goes on.
    if (session && session.mode === mode && at - session.endedAt <= AWAY) return
    finish()
    const progress = spot?.progress ?? 0
    session = {
      id: newId(), bookId: book.id, title: book.title, author: book.author, mode, startedAt: at, endedAt: at,
      seconds: 0, words: 0, pages: 0, from: progress, to: progress, offset: -new Date(at).getTimezoneOffset(), ms: 0, exactWords: 0,
    }
    saved = 0
  }

  function keep() {
    if (!session) return
    const s = session
    s.seconds = Math.round(s.ms / 1000)
    s.words = Math.round(s.exactWords)
    if (s.seconds < LEAST || s.ms === saved) return
    saved = s.ms
    const { ms: _ms, exactWords: _words, ...plain } = s
    save(plain).then(
      (there) => {
        if (there || session !== s) return
        session = null
        if (last !== null) begin()
      },
      (e) => console.error('The reading session was not kept', e),
    )
  }

  /** Count what is between `spot` and `ahead`, if it can have been read by now. */
  function settle() {
    if (!session || !spot || !ahead) return
    const [from, to, seconds] = [spot, ahead, onSpot / 1000]
    const letters = (to.bytes - from.bytes) * to.lettersPerByte
    const pages = to.page !== null && from.page !== null ? to.page - from.page : 0
    const forward = letters > 0 || (pages > 0 && !to.flows)
    const read = letters > 0 ? letters <= LEAFING * seconds : pages * GLANCE <= seconds
    if (forward && !read && letters <= AHEAD.letters && pages <= AHEAD.pages) return // wait and see
    if (forward && read) {
      session.exactWords += Math.max(0, letters) * to.wordsPerLetter
      // After a change of font the number of the page says nothing about how many were read.
      session.pages += Math.max(0, to.flows ? Math.min(AHEAD.pages, pages) : pages)
    }
    // A jump at the very start (to where the reader left off, or to a note) is where the session begins.
    else if (!session.exactWords && !session.pages && session.ms < LEAST * 1000) session.from = to.progress
    spot = to
    ahead = null
    onSpot = 0
  }

  function finish() {
    settle()
    keep()
    session = null
  }

  return {
    /** The reader is at the book, reading it or having it read. */
    resume(how: Session['mode']) {
      if (last !== null && how === mode) return
      count()
      mode = how
      last = now()
      begin()
    },
    /** They are not: the book is out of sight, or closed. */
    pause() {
      if (last === null) return
      count()
      last = null
      settle()
      keep()
    },
    /** A sign that they are still there, such as a press on the page. */
    here() {
      if (last === null) return
      count()
      if (!session) begin()
    },
    /** The page changed. */
    moved(to: Spot) {
      if (last === null || !spot) {
        spot = to
        ahead = null
        onSpot = 0
        if (session && session.ms < LEAST * 1000) session.from = to.progress
        if (session) session.to = to.progress
        return
      }
      count()
      if (!session) begin()
      ahead = to
      session!.to = to.progress
      settle()
    },
    /** The page they are on has another number now: the pages are guessed at first, and counted anew after a change of font. */
    renumbered(page: number | null) {
      const at = ahead ?? spot
      if (!at || at.page === page) return
      const by = page !== null && at.page !== null ? page - at.page : null
      if (ahead && spot) spot = { ...spot, page: by === null || spot.page === null ? null : spot.page + by }
      if (ahead) ahead = { ...ahead, page }
      else spot = { ...at, page }
    },
    /** Every so often: keep what there is. */
    beat: keep,
  }
}

export type Tracker = ReturnType<typeof createTracker>
