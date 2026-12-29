// Opens a PDF with pdf.js, and draws its pages. pdf.js wants a thread of its own to read the file on. Here all of it is on
// the one that this is on (work/thread.js), or in the page.

import { loaded, pageCanvas, PARTS } from '../work/bare.js'
import { partsIn } from './bytes.js'
import { canvasOf } from './canvas.js'

const isThread = typeof document === 'undefined'

let library = null
/** pdf.js is large, so it is loaded when the first book is opened. */
async function load() {
  // The part that reads files puts itself where pdf.js looks for one that is here already.
  const all = () => Promise.all([import('../pdfjs/pdf.js'), import('../pdfjs/worker.js')])
  const [pdfjs] = await (isThread ? loaded(all) : all())
  return pdfjs
}

let tables = null
/** Some PDFs in Chinese, Japanese and Korean name a table of characters rather than have it in them. */
class CharacterTables {
  async fetch({ name }) {
    tables ??= import('../pdfjs/cmaps.js').then((all) => {
      const parts = partsIn(all)
      return new Map(all.sizes.map(([n], i) => [n, parts[i]]))
    })
    const table = (await tables).get(name)
    if (!table) throw new Error(`There is no table of characters called ${name}`)
    return { cMapData: table.slice(), isCompressed: true }
  }
}
/** A font that is not in the PDF is drawn with one of the system’s. */
class NoFonts {
  async fetch({ filename }) {
    throw new Error(`${filename} is one of the system’s fonts`)
  }
}

/** The most pixels a page is drawn with: phones give up on larger ones. */
const MOST_PIXELS = 24_000_000

/**
 * `password` is asked when the file has one: it is given whether the last one was wrong, and gives back a promise of
 * another, or null to give up.
 */
export async function openPdf(bytes, { mobile, password }) {
  library ??= load().catch((e) => {
    library = null
    throw e
  })
  const pdfjs = await library
  const task = pdfjs.getDocument({
    data: bytes,
    isEvalSupported: false,
    useWasm: false,
    enableXfa: false,
    verbosity: 0,
    CMapReaderFactory: CharacterTables,
    StandardFontDataFactory: NoFonts,
    ...(isThread && PARTS),
  })
  task.onPassword = async (again, reason) => {
    const given = await password(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD)
    if (given == null) task.destroy()
    else again(given)
  }
  const file = await task.promise

  /** One page is drawn at a time: two would only take twice the memory. */
  let line = Promise.resolve()
  const inTurn = (work) => {
    const done = line.then(work)
    line = done.catch(() => {})
    return done
  }

  const angleOf = (page, turn) => (page.rotate + turn + 360) % 360

  /** The last pages stay ready to be drawn again: to unpack a scan takes far longer than to draw it. */
  const ready = []
  const mostReady = mobile ? 1 : 3
  function keep(page) {
    if (ready.includes(page)) ready.splice(ready.indexOf(page), 1)
    ready.push(page)
    while (ready.length > mostReady) ready.shift().cleanup()
  }

  async function render(number, { scale, box, turn = 0, tilt = 0 }) {
    const page = await file.getPage(number)
    const rotation = angleOf(page, turn)
    const whole = page.getViewport({ scale: 1, rotation })
    const part = box ?? { x0: 0, y0: 0, x1: whole.width, y1: whole.height }
    const [w, h] = [part.x1 - part.x0, part.y1 - part.y0]
    const by = Math.min(scale, Math.sqrt(MOST_PIXELS / (w * h)))
    const canvas = (isThread ? pageCanvas : canvasOf)(Math.max(1, Math.round(w * by)), Math.max(1, Math.round(h * by)))
    const viewport = page.getViewport({ scale: by, rotation, offsetX: -part.x0 * by, offsetY: -part.y0 * by })
    // Turned back around the middle of the page.
    const [x, y] = [(whole.width / 2 - part.x0) * by, (whole.height / 2 - part.y0) * by]
    const [cos, sin] = [Math.cos((-tilt * Math.PI) / 180), Math.sin((-tilt * Math.PI) / 180)]
    const transform = tilt ? [cos, sin, -sin, cos, x - x * cos + y * sin, y - x * sin - y * cos] : null
    keep(page)
    // As for a printer: drawing for the screen stops while the plugin is not on it.
    await page.render({ canvas, viewport, transform, intent: 'print', annotationMode: pdfjs.AnnotationMode.DISABLE, background: '#fff' }).promise
    return { page, canvas }
  }

  return {
    pdfjs,
    file,
    pages: file.numPages,
    page: (number) => file.getPage(number),
    /** The page as it is seen, one pixel for each point. `turn`: turned further than the file says, in degrees. */
    async view(number, turn = 0) {
      const page = await file.getPage(number)
      return page.getViewport({ scale: 1, rotation: angleOf(page, turn) })
    },
    /**
     * Draw a page, or the part of it in `box` (in points, from the top left corner), `scale` pixels to a point. It is a
     * canvas, and on white. `tilt`: how many degrees the page leans to the right, which is undone.
     */
    draw: (number, how) => inTurn(async () => (await render(number, how)).canvas),
    /** Draw a page small, `wide` pixels across, and give back { canvas, list }: `list` is all that is drawn on it. */
    look: (number, { turn = 0, wide }) =>
      inTurn(async () => {
        const page = await file.getPage(number)
        const { canvas } = await render(number, { turn, scale: wide / page.getViewport({ scale: 1, rotation: angleOf(page, turn) }).width })
        // What pdf.js has just drawn from. To ask for it (getOperatorList) would unpack every picture a second time.
        const list = [...page._intentStates.values()].map((s) => s.operatorList).find((l) => l?.lastChunk)
        return { canvas, list: list ?? (await page.getOperatorList({ intent: 'print', annotationMode: pdfjs.AnnotationMode.DISABLE })) }
      }),
    close: () => task.destroy(),
  }
}
