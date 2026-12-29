import type { Session } from './session'

/** Everything the statistics page shows, worked out from the sessions. No words and no page here: npm test runs it. */

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export type Measure = 'seconds' | 'words' | 'pages'

export interface Sum {
  seconds: number
  words: number
  pages: number
}
const nothing = (): Sum => ({ seconds: 0, words: 0, pages: 0 })
function add(to: Sum, s: Sum, share = 1) {
  to.seconds += s.seconds * share
  to.words += s.words * share
  to.pages += s.pages * share
}

// ---- Days, as '2026-12-27'. They are counted in UTC, on the reader's own clock, so no day has 23 hours.

/** The time on the reader's clock, as if it were UTC. */
export const local = (at: number, offset: number) => at + offset * 60_000
export const dayOf = (localTime: number) => new Date(localTime).toISOString().slice(0, 10)
export const timeOf = (day: string) => Date.parse(`${day}T00:00:00Z`)
export const plusDays = (day: string, n: number) => dayOf(timeOf(day) + n * DAY)
/** 0 is Monday. */
export const weekday = (day: string) => (new Date(timeOf(day)).getUTCDay() + 6) % 7
export const today = (now = Date.now()) => dayOf(local(now, -new Date(now).getTimezoneOffset()))
export const startDay = (s: Session) => dayOf(local(s.startedAt, s.offset))

/** A session cut at every hour of the clock. What was read is spread evenly over the time it took. */
export function hoursOf(s: Session): (Sum & { day: string; hour: number })[] {
  const start = local(s.startedAt, s.offset)
  const end = Math.max(start + 1, local(s.endedAt, s.offset))
  const out = []
  for (let at = start; at < end; ) {
    const next = Math.min(end, (Math.floor(at / HOUR) + 1) * HOUR)
    const piece = { ...nothing(), day: dayOf(at), hour: new Date(at).getUTCHours() }
    add(piece, s, (next - at) / (end - start))
    out.push(piece)
    at = next
  }
  return out
}

/** The sessions with any reading on a day: one may have begun the evening before. */
export const sessionsOn = (sessions: Session[], day: string) => sessions.filter((s) => hoursOf(s).some((piece) => piece.day === day))
/** Whether a session went on past midnight. */
export const overMidnight = (s: Session) => hoursOf(s).at(-1)!.day !== startDay(s)

export interface Day extends Sum {
  day: string
  sessions: number
  books: string[]
}
/** Every day something was read on, in order. */
export function daysOf(sessions: Session[]): Map<string, Day> {
  const days = new Map<string, Day>()
  for (const s of sessions) {
    let before = ''
    for (const piece of hoursOf(s)) {
      const day = days.get(piece.day) ?? { ...nothing(), day: piece.day, sessions: 0, books: [] }
      add(day, piece)
      if (before !== piece.day) day.sessions++
      if (!day.books.includes(s.bookId)) day.books.push(s.bookId)
      days.set((before = piece.day), day)
    }
  }
  return new Map([...days].sort(([a], [b]) => (a < b ? -1 : 1)))
}

/** Seven days of 24 hours, from Monday. */
export function weekHours(sessions: Session[]): Sum[][] {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, nothing))
  for (const s of sessions) for (const piece of hoursOf(s)) add(grid[weekday(piece.day)]![piece.hour]!, piece)
  return grid
}

/** A day counts for a streak from this many seconds on. */
export const STREAK_LEAST = 60
export interface Streaks {
  /** Up to today; or yesterday, as today is not over. */
  now: number
  longest: number
  /** The last day of the longest. */
  until: string
}
export function streaks(days: Map<string, Day>, thisDay: string): Streaks {
  const read = [...days.values()].filter((d) => d.seconds >= STREAK_LEAST).map((d) => d.day)
  let [run, longest, until, now] = [0, 0, '', 0]
  read.forEach((day, i) => {
    run = i && plusDays(read[i - 1]!, 1) === day ? run + 1 : 1
    if (run >= longest) [longest, until] = [run, day]
    if (day === thisDay || day === plusDays(thisDay, -1)) now = run
  })
  return { now, longest, until }
}

/** The weeks of a calendar, Monday first; null for the days outside it. */
export function weeksOf(from: string, to: string): (string | null)[][] {
  const weeks: (string | null)[][] = []
  for (let day = plusDays(from, -weekday(from)); day <= to; day = plusDays(day, 7))
    weeks.push(Array.from({ length: 7 }, (_, i) => plusDays(day, i)).map((d) => (d < from || d > to ? null : d)))
  return weeks
}

/** How dark a square is, 0 to 4: the quarter it is in, of everything that is not nothing. One long day does not make the rest pale. */
export function levels(values: number[]): (v: number) => number {
  const some = values.filter((v) => v > 0).sort((a, b) => a - b)
  const cuts = [0.25, 0.5, 0.75].map((q) => some[Math.floor(q * (some.length - 1))] ?? 0)
  // With little to compare, by its share of the most.
  if (some.length < 8) return (v) => (v > 0 ? Math.max(1, Math.ceil((v / some.at(-1)!) * 4)) : 0)
  return (v) => (v > 0 ? 1 + cuts.filter((c) => v > c).length : 0)
}

// ---- Pace

export type Step = 'day' | 'week' | 'month'
export const stepStart = (day: string, step: Step) => (step === 'day' ? day : step === 'week' ? plusDays(day, -weekday(day)) : `${day.slice(0, 7)}-01`)
/** Less reading than this says little about the pace, in seconds. */
const PACE_LEAST = 120

export const pace = (s: Sum) => (s.seconds >= PACE_LEAST && s.words > 0 ? (s.words * 60) / s.seconds : null)

/** Words a minute over time. Only what the reader read: a voice has a pace of its own. */
export function paceOver(sessions: Session[], step: Step): { day: string; wpm: number; seconds: number }[] {
  const steps = new Map<string, Sum>()
  for (const s of sessions) {
    if (s.mode !== 'read' || !s.words) continue
    const key = stepStart(startDay(s), step)
    const sum = steps.get(key) ?? nothing()
    add(sum, s)
    steps.set(key, sum)
  }
  return [...steps].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([day, sum]) => {
    const wpm = pace(sum)
    return wpm === null ? [] : [{ day, wpm, seconds: sum.seconds }]
  })
}

// ---- Books

export interface BookStat extends Sum {
  id: string
  title: string
  author: string
  sessions: number
  first: number
  last: number
  /** Words a minute, or null. */
  wpm: number | null
  /** How far it has been read, 0..1. */
  to: number
  /** Seconds spent in each part of the book, from its start to its end. */
  strands: number[]
}
/** How many parts a book is cut into. */
export const STRANDS = 60

/** Each book's time, along its length: where it was read slowly, or twice, or not at all. */
export function booksOf(sessions: Session[]): BookStat[] {
  const books = new Map<string, BookStat & { own: Sum }>()
  for (const s of sessions) {
    const b = books.get(s.bookId) ?? {
      ...nothing(), id: s.bookId, title: s.title, author: s.author, sessions: 0, first: s.startedAt, last: 0, wpm: null, to: 0,
      strands: Array<number>(STRANDS).fill(0), own: nothing(),
    }
    add(b, s)
    if (s.mode === 'read' && s.words) add(b.own, s)
    b.sessions++
    b.first = Math.min(b.first, s.startedAt)
    if (s.endedAt >= b.last) Object.assign(b, { last: s.endedAt, title: s.title, author: s.author })
    b.to = Math.max(b.to, s.to)
    const [low, high] = [Math.min(s.from, s.to), Math.max(s.from, s.to)]
    const [first, last] = [low, high].map((v) => Math.min(STRANDS - 1, Math.floor(v * STRANDS))) as [number, number]
    for (let i = first; i <= last; i++) {
      const part = high > low ? (Math.min(high, (i + 1) / STRANDS) - Math.max(low, i / STRANDS)) / (high - low) : 1
      b.strands[i]! += s.seconds * Math.max(0, part)
    }
    books.set(s.bookId, b)
  }
  return [...books.values()].map(({ own, ...b }) => ({ ...b, wpm: pace(own) })).sort((a, b) => b.seconds - a.seconds)
}

/**
 * Seconds until the end of the book, by how long it has taken so far, or null when too little of it was read to tell.
 * `at` is where the reader is, 0..1.
 */
export function timeLeft(sessions: Session[], at: number): number | null {
  let [seconds, way] = [0, 0]
  for (const s of sessions) {
    // A sitting that went nowhere, or back, or that only leafed ahead, says nothing about the pace.
    if (s.to <= s.from || !(s.words || s.pages)) continue
    seconds += s.seconds
    way += s.to - s.from
  }
  return way >= 0.02 && at < 1 ? (seconds / way) * (1 - at) : null
}

// ---- Lengths

/** Where one kind of length ends and the next begins, in minutes. */
export const LENGTHS = [5, 15, 30, 45, 60, 90, 120]
export function lengthsOf(sessions: Session[]): number[] {
  const out = Array<number>(LENGTHS.length + 1).fill(0)
  for (const s of sessions) {
    const at = LENGTHS.findIndex((m) => s.seconds < m * 60)
    out[at < 0 ? LENGTHS.length : at]!++
  }
  return out
}

// ---- Totals and records

export interface Totals extends Sum {
  sessions: number
  listened: number
  days: number
  books: number
  wpm: number | null
}
export function totalsOf(sessions: Session[]): Totals {
  const [all, own] = [nothing(), nothing()]
  let listened = 0
  for (const s of sessions) {
    add(all, s)
    if (s.mode === 'listen') listened += s.seconds
    else if (s.words) add(own, s)
  }
  return { ...all, sessions: sessions.length, listened, days: daysOf(sessions).size, books: new Set(sessions.map((s) => s.bookId)).size, wpm: pace(own) }
}

export interface Records {
  longest: Session | null
  best: Day | null
  /** The hour of the clock most was read in. */
  hour: number | null
  /** The time on the reader's clock of the latest session of a night, and of the earliest of a morning. */
  latest: Session | null
  earliest: Session | null
  /** Seconds, half of the sessions are longer. */
  median: number
}
export function recordsOf(sessions: Session[]): Records {
  const most = <T>(list: T[], by: (t: T) => number) => list.reduce<T | null>((a, b) => (a === null || by(b) > by(a) ? b : a), null)
  const hours = Array<number>(24).fill(0)
  for (const s of sessions) for (const piece of hoursOf(s)) hours[piece.hour]! += piece.seconds
  // A night ends at five.
  const clock = (time: number, s: Session) => (local(time, s.offset) - 5 * HOUR) % DAY
  const lengths = sessions.map((s) => s.seconds).sort((a, b) => a - b)
  return {
    longest: most(sessions, (s) => s.seconds),
    best: most([...daysOf(sessions).values()], (d) => d.seconds),
    hour: sessions.length ? hours.indexOf(Math.max(...hours)) : null,
    latest: most(sessions, (s) => clock(s.endedAt, s)),
    earliest: most(sessions, (s) => -clock(s.startedAt, s)),
    median: lengths[lengths.length >> 1] ?? 0,
  }
}
