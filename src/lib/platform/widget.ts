import { t } from '../i18n'
// Android's widgets (ContinueWidget.kt): Continue reading shows the book read last, its cover and how far you are;
// A book shows one picked from the whole library, which is sent along without covers (the widget reads their files).
import { coverUrl, type Book } from '../library/library'
import { settings } from '../settings/settings.svelte'
import { DAY, daysOf, timeOf } from '../stats/compute'
import { listSessions, shownSessions } from '../stats/stats.svelte'

interface AndroidWidget {
  /** {id, title, author, progress, status, cover} with the cover as base64 PNG, or {} for no book. */
  set(json: string): void
  /** Every book, newest first: [{id, title, author, progress, status, cover as a file path}]. */
  books(json: string): void
  /** How long was read on each day: [[day since 1970, seconds]], for the statistics' widgets (StatsWidgets.kt). */
  days?(json: string): void
}
const bridge = (window as unknown as { ReadaheadWidget?: AndroidWidget }).ReadaheadWidget
let last = ''

export function base64(bytes: Uint8Array | null) {
  if (!bytes) return null
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

const HEIGHT = 360
const RADIUS = 14
/** For a book without a cover: one of these, picked by its title, with the title written on it. */
const PLAIN = ['#2f4a5e', '#5b3a52', '#3f5a3c', '#6a4a2c', '#3d3f66']

/** The cover with rounded corners (a widget cannot round them itself on older Android), or a plain one. */
async function cover(book: Book): Promise<string | null> {
  let img: HTMLImageElement | null = null
  const url = coverUrl(book)
  if (url) {
    try {
      img = new Image()
      img.crossOrigin = 'anonymous'
      img.src = url
      await img.decode()
    } catch {
      img = null
    }
  }
  const width = img ? Math.round((HEIGHT * img.naturalWidth) / img.naturalHeight) : Math.round(HEIGHT * (2 / 3))
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(width, HEIGHT)
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')!
  ctx.beginPath()
  ctx.roundRect(0, 0, canvas.width, canvas.height, RADIUS)
  ctx.clip()
  if (img) {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  } else {
    let hash = 0
    for (const c of book.title) hash = (hash * 31 + c.charCodeAt(0)) | 0
    ctx.fillStyle = PLAIN[Math.abs(hash) % PLAIN.length]!
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#f1ead8'
    ctx.font = '600 30px Georgia, serif'
    let line = ''
    let y = 56
    for (const word of book.title.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word
      if (line && ctx.measureText(next).width > canvas.width - 40) {
        ctx.fillText(line, 20, y)
        y += 38
        line = word
      } else line = next
    }
    if (line && y < HEIGHT - 20) ctx.fillText(line, 20, y)
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
  return blob ? base64(new Uint8Array(await blob.arrayBuffer())) : null
}

const status = (book: Book) => {
  const percent = Math.round(book.progress * 100)
  return book.page && book.totalPages ? t('widget.page', { percent, page: book.page, total: book.totalPages }) : t('widget.read', { percent })
}

let lastList = ''
/** The library for the A book widgets: to pick from, and to keep their progress up to date. Sent when it changed. */
export function listForWidgets(books: Book[]) {
  if (!bridge?.books) return
  const list = [...books]
    .sort((a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt))
    .map((b) => ({ id: b.id, title: b.title, author: b.author, progress: b.progress, status: status(b), cover: b.coverPath ?? '' }))
  const now = JSON.stringify(list)
  if (now === lastList) return
  lastList = now
  bridge.books(now)
}

let lastDays = ''
/** The statistics for the Streak, Reading time and Heatmap widgets, which work out the rest. None if the reader hides them. */
export async function daysForWidgets() {
  if (!bridge?.days) return
  const days = settings.statsShown ? daysOf(shownSessions(await listSessions())) : new Map()
  const now = JSON.stringify([...days.values()].map((d) => [timeOf(d.day) / DAY, Math.round(d.seconds)]))
  if (now === lastDays) return
  lastDays = now
  bridge.days(now)
}

/** Show this book on the widget (none: the "Open a book" state). Only sent when something shown changed. */
export async function showInWidget(book: Book | undefined) {
  if (!bridge) return
  const now = JSON.stringify(
    book ? [book.id, book.title, book.author, book.coverPath, Math.round(book.progress * 1000), book.page, book.totalPages] : null,
  )
  if (now === last) return
  last = now
  if (!book) return bridge.set('{}')
  const picture = await cover(book)
  if (now !== last) return // it changed again meanwhile
  bridge.set(JSON.stringify({ id: book.id, title: book.title, author: book.author, progress: book.progress, status: status(book), cover: picture }))
}
