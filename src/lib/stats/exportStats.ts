import { daysOf } from './compute'
import type { Session } from './session'

/** The files the statistics are saved as. docs/stats.md describes them: other programs read these, so fields stay. */

export const FORMAT = 'readahead-stats'
export const FORMAT_VERSION = 1

const tidy = (n: number) => Math.round(n * 10_000) / 10_000

export function toJson(sessions: Session[], at = new Date()): string {
  const books = new Map(sessions.map((s) => [s.bookId, { id: s.bookId, title: s.title, author: s.author }]))
  const days = [...daysOf(sessions).values()].map(({ day, seconds, words, pages, sessions, books }) => ({
    date: day, seconds: Math.round(seconds), words: Math.round(words), pages: Math.round(pages), sessions, books,
  }))
  return JSON.stringify(
    { format: FORMAT, version: FORMAT_VERSION, exportedAt: at.toISOString(), books: [...books.values()], days, sessions: sessions.map((s) => ({ ...s, from: tidy(s.from), to: tidy(s.to) })) },
    null, 2,
  )
}

/** The reader's clock, and how far it was from UTC: 2026-12-27T21:40:00+02:00. */
export function stamp(at: number, offset: number): string {
  const ahead = Math.abs(offset)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${new Date(at + offset * 60_000).toISOString().slice(0, 19)}${offset < 0 ? '-' : '+'}${two(Math.floor(ahead / 60))}:${two(ahead % 60)}`
}

const cell = (v: string | number) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v))
const COLUMNS = ['started', 'ended', 'title', 'author', 'mode', 'seconds', 'words', 'pages', 'from', 'to', 'book_id', 'session_id']

export function toCsv(sessions: Session[]): string {
  const rows = sessions.map((s) => [
    stamp(s.startedAt, s.offset), stamp(s.endedAt, s.offset), s.title, s.author, s.mode, s.seconds, s.words, s.pages, tidy(s.from), tidy(s.to), s.bookId, s.id,
  ])
  // Excel takes a file for UTF-8 only with this mark in front.
  return '\ufeff' + [COLUMNS, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
