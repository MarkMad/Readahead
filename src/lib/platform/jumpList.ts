import { t } from '../i18n'
// The books read last, and "Open a book…", one press from the app's icon:
// - Windows: right-clicking Readahead on the taskbar (jumplist.rs);
// - Android: holding the app's icon on the home screen (Shortcuts in MainActivity.kt).
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { coverUrl, listBooks, type Book } from '../library/library'
import { base64, listForWidgets, showInWidget } from './widget'

interface AndroidShortcuts {
  /** {books: [{id, title, icon}], add} with the icons as base64 PNG. */
  set(json: string): void
  /** What a shortcut or a widget asked for since the last time, as a JSON list ("book:<id>", "add", "widget:<key>"). */
  asks(): string
}
const android = (window as unknown as { ReadaheadShortcuts?: AndroidShortcuts }).ReadaheadShortcuts
const windows = !android && /Windows/i.test(navigator.userAgent)
/** A taskbar list has room for five; a home screen menu shows four in all, "Open a book" being one. */
const SHOWN = android ? 3 : 5
let last = ''

/**
 * Windows: 64px, the cover centred with the sides left clear. Android: an adaptive icon, 216px, which the home screen
 * cuts to its own shape, so the cover sits small in the middle of a paper coloured square.
 */
const SIZE = android ? 216 : 64

async function png(draw: (ctx: CanvasRenderingContext2D) => void): Promise<Uint8Array | null> {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  if (android) {
    ctx.fillStyle = '#f3efe6'
    ctx.fillRect(0, 0, SIZE, SIZE)
  }
  draw(ctx)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null
}

/** The cover as an icon. Null when there is none. */
async function icon(book: Book): Promise<Uint8Array | null> {
  const url = coverUrl(book)
  if (!url) return null
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = url
    await img.decode()
    // An adaptive icon's middle two thirds are always shown.
    const room = android ? SIZE * 0.58 : SIZE
    const scale = room / Math.max(img.naturalWidth, img.naturalHeight)
    const w = img.naturalWidth * scale
    const h = img.naturalHeight * scale
    return await png((ctx) => ctx.drawImage(img, (SIZE - w) / 2, (SIZE - h) / 2, w, h))
  } catch {
    return null
  }
}

/** A plus for "Open a book…": on Windows in the colour of the list's text (it follows light or dark mode). */
function plusIcon() {
  return png((ctx) => {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches
    ctx.strokeStyle = android ? '#1a1a1a' : dark ? '#ffffff' : '#1a1a1a'
    ctx.lineWidth = SIZE / (android ? 18 : 10)
    ctx.lineCap = 'round'
    const [a, b] = android ? [0.36, 0.64] : [0.2, 0.8]
    ctx.beginPath()
    ctx.moveTo(SIZE / 2, SIZE * a)
    ctx.lineTo(SIZE / 2, SIZE * b)
    ctx.moveTo(SIZE * a, SIZE / 2)
    ctx.lineTo(SIZE * b, SIZE / 2)
    ctx.stroke()
  })
}


/** Keep the list to the books read last, newest first, with their covers. Only sent when it changed. */
export async function showRecentBooks(books: Book[]) {
  if (!windows && !android) return
  const recent = books
    .filter((b) => b.lastReadAt)
    .sort((a, b) => b.lastReadAt! - a.lastReadAt!)
    .slice(0, SHOWN)
  showInWidget(recent[0]).catch(console.warn)
  listForWidgets(books)
  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  const now = JSON.stringify([dark, recent.map((b) => [b.id, b.title, b.coverPath])])
  if (now === last) return
  last = now
  const icons = await Promise.all(recent.map(icon))
  const add = await plusIcon()
  if (now !== last) return // the list changed again meanwhile
  if (android) {
    const books = recent.map((b, i) => ({ id: b.id, title: b.title, icon: base64(icons[i]!) }))
    android.set(JSON.stringify({ books, add: base64(add), open: t('jump.open') }))
  } else {
    const books = recent.map((b, i) => ({ id: b.id, title: b.title, icon: icons[i] ? [...icons[i]!] : null }))
    invoke('set_recent_books', { books, addIcon: add ? [...add] : null, recentLabel: t('jump.recent'), openLabel: t('jump.open') }).catch(console.warn)
  }
}

/**
 * Do what the list was used for: open a book, or pick books to add. Both when the app was started from it and when
 * it was running already. Returns how to stop listening.
 */
export function onJumpList(open: (b: Book) => void, add: () => void, widget: (key: string) => void): () => void {
  const handle = async (asks: string[]) => {
    for (const ask of asks) {
      if (ask === 'add') add()
      else if (ask.startsWith('widget:')) widget(ask.slice(7))
      else if (ask.startsWith('book:')) {
        const book = (await listBooks()).find((b) => b.id === ask.slice(5))
        if (book) open(book)
      }
    }
  }
  if (android) {
    const check = () => handle(JSON.parse(android.asks()) as string[]).catch(console.error)
    check()
    addEventListener('readahead-asks', check)
    return () => removeEventListener('readahead-asks', check)
  }
  if (!windows) return () => {}
  const check = async () => handle((await invoke<string[] | null>('take_asks')) ?? [])
  check().catch(console.error)
  const off = listen('open-asks', () => check().catch(console.error))
  return () => off.then((stop) => stop(), console.error)
}
