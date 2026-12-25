import { t } from '../i18n'
// @ts-ignore: vendored, without types.
import { makeBookOf } from '../../../vendor/foliate-js/pdf.js'
import type { Answers, Ask } from './djvu.worker'
import type { DjvuInfo, DjvuPage, DjvuRefusal, TextItem } from './djvuFile'
import type { TextBook } from './textbook'

/**
 * A DjVu file is shown as a PDF is: it is wrapped in what vendor/foliate-js/pdf.js uses of pdf.js's document, so zooming,
 * cropping, dark pages, the layouts, highlights and the search are the same for both. A page is measured in points, 72 to
 * an inch.
 */

type Send = <K extends keyof Answers>(ask: Extract<Ask, Record<K, unknown>>, transfer?: Transferable[]) => Promise<Answers[K]>

interface View {
  width: number
  height: number
  scale: number
}
interface Drawing {
  canvasContext: CanvasRenderingContext2D
  viewport: View
  /** Only ever a move, for a part of the page. */
  transform?: number[]
}

class Page {
  #page: DjvuPage
  #queue: Queue
  #send: Send
  pageNumber: number

  constructor(pageNumber: number, page: DjvuPage, queue: Queue, send: Send) {
    this.pageNumber = pageNumber
    this.#page = page
    this.#queue = queue
    this.#send = send
  }

  getViewport({ scale }: { scale: number }) {
    const pageWidth = (this.#page.width * 72) / this.#page.dpi
    const pageHeight = (this.#page.height * 72) / this.#page.dpi
    return {
      width: pageWidth * scale,
      height: pageHeight * scale,
      scale,
      rotation: 0,
      rawDims: { pageWidth, pageHeight, pageX: 0, pageY: 0 },
      convertToViewportPoint: (x: number, y: number) => [x * scale, (pageHeight - y) * scale],
    }
  }

  render({ canvasContext, viewport, transform }: Drawing) {
    const { width, height } = canvasContext.canvas
    const [left, top] = transform ? [-transform[4]!, -transform[5]!] : [0, 0]
    return this.#queue.add(async () => {
      const wanted = viewport.width / this.#page.width
      // Closer than its own dots there is nothing more to see: those are made bigger.
      const scale = Math.min(1, wanted)
      const k = wanted / scale
      const [x, y] = [Math.floor(left / k), Math.floor(top / k)]
      const [w, h] = [Math.ceil((left + width) / k) - x, Math.ceil((top + height) / k) - y]
      const pixels = await this.#send<'draw'>({ draw: this.pageNumber - 1, scale, part: { x, y, width: w, height: h } })
      const picture = new ImageData(new Uint8ClampedArray(pixels), w, h)
      return () => {
        if (k === 1) return canvasContext.putImageData(picture, 0, 0)
        const small = document.createElement('canvas')
        small.width = w
        small.height = h
        small.getContext('2d')!.putImageData(picture, 0, 0)
        canvasContext.imageSmoothingQuality = 'high'
        canvasContext.drawImage(small, x * k - left, y * k - top, w * k, h * k)
      }
    })
  }

  #words: Promise<TextItem[]> | undefined
  async getTextContent() {
    const items = await (this.#words ??= this.#send<'text'>({ text: this.pageNumber - 1 }).catch((e) => {
      console.warn('The words of a DjVu page could not be read', e)
      return []
    }))
    return { items, styles: { text: { fontFamily: 'sans-serif', ascent: 0.81, descent: -0.19, vertical: false } }, lang: null }
  }
  streamTextContent = () => this.getTextContent()
  getAnnotations = async () => []
}

/** Pages are drawn one at a time, so that one no longer wanted is not drawn at all. */
class Queue {
  #jobs: (() => Promise<void>)[] = []
  #busy = false

  /** `draw` gets the picture, and gives what puts it on the canvas. */
  add(draw: () => Promise<() => void>) {
    let stopped = false
    let reject: (e: Error) => void
    const promise = new Promise<void>((resolve, no) => {
      reject = no
      this.#jobs.push(async () => {
        if (stopped) return
        try {
          const put = await draw()
          if (!stopped) put()
          resolve()
        } catch (e) {
          no(e as Error)
        }
      })
    })
    void this.#next()
    return {
      promise,
      cancel: () => {
        stopped = true
        reject(new Error('Rendering cancelled'))
      },
    }
  }

  async #next() {
    if (this.#busy) return
    this.#busy = true
    for (let job = this.#jobs.shift(); job; job = this.#jobs.shift()) await job()
    this.#busy = false
  }
}

const REFUSALS: Record<DjvuRefusal, () => string> = { 'djvu-pieces': () => t('fmt.djvuPieces') }

export async function makeDjvuBook(bytes: ArrayBuffer): Promise<TextBook> {
  const worker = new Worker(new URL('./djvu.worker.ts', import.meta.url), { type: 'module' })
  const waiting = new Map<number, { resolve: (value: any) => void; reject: (e: Error) => void }>()
  let asked = 0
  let closed = false
  const send: Send = (ask, transfer = []) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(new Error('The book is closed'))
      waiting.set(++asked, { resolve, reject })
      worker.postMessage({ id: asked, ask }, transfer)
    })
  const failAll = (why: string) => {
    for (const { reject } of waiting.values()) reject(new Error(why))
    waiting.clear()
  }
  worker.onmessage = ({ data }: MessageEvent<{ id: number; value?: unknown; error?: string }>) => {
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.error === undefined) asker?.resolve(data.value)
    else asker?.reject(new Error(REFUSALS[data.error as DjvuRefusal]?.() ?? data.error))
  }
  worker.onerror = (e) => failAll(e.message || 'The DjVu file could not be read')
  const destroy = () => {
    closed = true
    worker.terminate()
    failAll('The book is closed')
  }

  try {
    const info: DjvuInfo = await send<'open'>({ open: bytes }, [bytes])
    if (!info.pages.length) throw new Error(t('fmt.empty'))
    const queue = new Queue()
    const pages = info.pages.map((page, i) => new Page(i + 1, page, queue, send))
    return (await makeBookOf({
      numPages: pages.length,
      getPage: async (n: number) => pages[n - 1],
      getMetadata: async () => ({ info: { Title: info.title, Author: info.author } }),
      getOutline: async () => info.outline,
      getPageIndex: async (at: number) => at,
      getPageLayout: async () => '',
      getPageLabels: async () => null,
      destroy,
    })) as unknown as TextBook
  } catch (e) {
    destroy()
    throw e
  }
}
