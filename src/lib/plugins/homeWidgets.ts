/**
 * Pictures for the widgets on an Android home screen (PluginWidget.kt). A widget there cannot run a page, so a plugin, or
 * the app for the ones of the library's page (library/homeScreen.svelte.ts), draws a picture of it, as large as the widget
 * is, and the widget shows that until there is a newer one. So it changes only while the app runs.
 */
import { base64 } from '../platform/widget'

interface AndroidWidgets {
  /** What there is to choose from when one is placed: [{key, name, from}]. */
  offer(json: string): void
  /** The ones on the home screen: [{id, key, width, height, scale}]. */
  placed(): string
  /** {id, key, light, dark}: the pictures as base64 PNG. */
  show(json: string): void
}
const bridge = (window as unknown as { ReadaheadPluginWidgets?: AndroidWidgets }).ReadaheadPluginWidgets
export const homeWidgetsHere = !!bridge

/** One on the home screen: its size in dp (CSS pixels), and how many pixels its picture has for each. */
export interface Placed {
  id: number
  key: string
  width: number
  height: number
  scale: number
}

/** The app rounds the corners, like those of its own widgets. */
const RADIUS = 24
/** Drawing may wait for a website. */
const LONGEST_MS = 20_000
/** Many books change at once in a sync. */
const SOON_MS = 400

let offered = ''
export function offerHomeWidgets(all: { key: string; name: string; from: string }[]) {
  const now = JSON.stringify(all)
  if (!bridge || now === offered) return
  offered = now
  bridge.offer(now)
}

/** A plugin's picture as the app's own: what is given to Android is made here, and never larger than was asked for. */
async function asPng(picture: unknown, { width, height, scale }: Placed): Promise<string | null> {
  if (!(picture instanceof ImageBitmap)) return null
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.beginPath()
  ctx.roundRect(0, 0, canvas.width, canvas.height, RADIUS * scale)
  ctx.clip()
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
  return blob && base64(new Uint8Array(await blob.arrayBuffer()))
}

/** Draws the widget with this key: an ImageBitmap, or anything else if it could not. */
type Draw = (key: string, size: { width: number; height: number; scale: number; dark: boolean }) => Promise<unknown>

/** What each showed last, so the home screen is not told the same again. */
const shown = new Map<number, string>()

let draw: Draw | null = null
export const drawWith = (by: Draw) => void (draw = by)

async function drawOne(one: Placed, draw: Draw) {
  const { id, key, width, height, scale } = one
  const pictures: (string | null)[] = []
  for (const dark of [false, true]) {
    const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`The home screen widget ${key} was not drawn in ${LONGEST_MS / 1000} seconds`)), LONGEST_MS))
    pictures.push(await asPng(await Promise.race([draw(key, { width, height, scale, dark }), late]), one))
  }
  const [light, dark] = pictures
  if (!light || !dark) return // an error in the plugin: the last picture stays
  const now = JSON.stringify({ id, key, light, dark })
  if (shown.get(id) === now) return
  shown.set(id, now)
  bridge!.show(now)
}

/** The keys to draw next; '' for all. */
const wanted = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined
let drawing = false

/** Draw those that are on the home screen anew, soon: all of them, or only the ones with this key. */
export function drawHomeWidgets(key = '') {
  if (!bridge || !draw) return
  wanted.add(key)
  clearTimeout(timer)
  timer = setTimeout(async () => {
    if (drawing) return // it looks again when it is done
    drawing = true
    try {
      while (wanted.size) {
        const keys = new Set(wanted)
        wanted.clear()
        for (const one of JSON.parse(bridge.placed()) as Placed[])
          if (keys.has('') || keys.has(one.key)) await drawOne(one, draw!).catch(console.warn)
      }
    } finally {
      drawing = false
    }
  }, SOON_MS)
}
