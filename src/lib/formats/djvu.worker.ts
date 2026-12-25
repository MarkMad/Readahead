// Draws the pages of a DjVu file away from the page on screen (djvu.ts asks it), with djvu-rs.
import init, { WasmDocument, WasmPixmap, WasmRenderRequest, wasmSimd128Supported } from 'djvu-rs'
import plain from '../../../node_modules/djvu-rs/scalar/djvu_rs_bg.wasm?url'
import fast from '../../../node_modules/djvu-rs/simd128/djvu_rs_bg.wasm?url'
import { readDjvu, textItems, type DjvuInfo, type TextItem, type Zone } from './djvuFile'
import { areaFor, shrink, type Area } from './shrink'

export type Ask =
  | { open: ArrayBuffer }
  /** A part of a page drawn `scale` times as big as its own dots (at most as big as they are). */
  | { draw: number; scale: number; part: Area }
  | { text: number }
export interface Answers {
  open: DjvuInfo
  draw: ArrayBuffer
  text: TextItem[]
}

let bytes = new Uint8Array()
let info: DjvuInfo
let file: WasmDocument | undefined
let pixels: WasmPixmap

/** What it unpacks for a page is kept until the file is closed, up to 10 MB of it, so now and then it is opened anew. */
const PAGES = 12
/** The most dots to draw at once, four bytes each. */
const MOST = 16e6
let used = new Set<number>()
function page(at: number) {
  if (used.size >= PAGES && !used.has(at)) {
    file?.free()
    file = undefined
    used = new Set()
  }
  used.add(at)
  return (file ??= WasmDocument.from_bytes(bytes)).page(at)
}

const answer = {
  async open({ open }: { open: ArrayBuffer }): Promise<DjvuInfo> {
    bytes = new Uint8Array(open)
    info = readDjvu(bytes)
    await init(wasmSimd128Supported() ? fast : plain)
    pixels = new WasmPixmap()
    file = WasmDocument.from_bytes(bytes)
    return info
  },
  /**
   * djvu-rs leaves the edges of letters ragged when it makes a page smaller, and puts them a little off their place, so the
   * page is drawn with all its dots and made smaller here. In one go if possible: a few rows take it as long as many.
   */
  draw({ draw, scale, part }: { draw: number; scale: number; part: Area }): ArrayBuffer {
    const p = page(draw)
    const { width, height } = info.pages[draw]!
    const all = areaFor(part, scale, width, height)
    // Half the dots of a huge scan are enough, and those it gets right if they come out even.
    let k = 1
    while (all.width * all.height * k * k > MOST && scale <= k / 2 && [width, height, p.dpi()].every((n) => Number.isInteger((n * k) / 2))) k /= 2
    const request = new WasmRenderRequest(p.dpi() * k)
    const out = new Uint8ClampedArray(part.width * part.height * 4)
    try {
      const rows = Math.max(1, Math.floor((MOST / (all.width * k || 1)) * (scale / k)))
      for (let y = 0; y < part.height; y += rows) {
        const band = { ...part, y: part.y + y, height: Math.min(rows, part.height - y) }
        const area = areaFor(band, scale / k, width * k, height * k)
        if (area.width && area.height) {
          request.set_region(area.x, area.y, area.width, area.height)
          p.render_request(request, pixels)
          out.set(shrink(pixels.view(), area, scale / k, band), y * part.width * 4)
        } else out.fill(255, y * part.width * 4, (y + band.height) * part.width * 4)
      }
      return out.buffer
    } finally {
      request.free()
      p.free()
    }
  },
  text({ text }: { text: number }): TextItem[] {
    const p = page(text)
    try {
      return textItems(JSON.parse(p.text_zones_json(p.dpi()) ?? '[]') as Zone[], info.pages[text]!)
    } finally {
      p.free()
    }
  },
}

addEventListener('message', async ({ data }: MessageEvent<{ id: number; ask: Ask }>) => {
  const { id, ask } = data
  try {
    const value = 'open' in ask ? await answer.open(ask) : 'draw' in ask ? answer.draw(ask) : answer.text(ask)
    postMessage({ id, value }, { transfer: value instanceof ArrayBuffer ? [value] : [] })
  } catch (e) {
    postMessage({ id, error: e instanceof Error ? e.message : String(e) })
  }
})
