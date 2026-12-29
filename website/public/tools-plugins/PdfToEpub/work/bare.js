// What pdf.js takes from a page to draw with, for a thread, which has none: canvases, fonts, filters, and what unpacks
// JPEG pictures.

/** What each filter does to the pixels, by the name a canvas is given. */
const filters = new Map()
let count = 0
const named = (work) => {
  const name = `filter-${++count}`
  filters.set(name, work)
  return name
}

/** In a page these are SVG, which a thread's canvas does not know. `map` has a new value for each of the 256 there are. */
class Filters {
  #names = new Map()
  #name(kind, map, work) {
    const key = `${kind} ${map ?? ''}`
    if (!this.#names.has(key)) this.#names.set(key, named(work))
    return this.#names.get(key)
  }
  addFilter(maps) {
    if (!maps) return 'none'
    const [red, green = red, blue = red] = maps
    return this.#name('colors', maps.map((m) => m.join()).join('|'), (data) => {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = red[data[i]]
        data[i + 1] = green[data[i + 1]]
        data[i + 2] = blue[data[i + 2]]
      }
    })
  }
  addAlphaFilter(map) {
    return this.#name('alpha', map, (data) => {
      for (let i = 3; i < data.length; i += 4) data[i] = map[data[i]]
    })
  }
  /** What is light is seen, and what is dark is not. */
  addLuminosityFilter(map) {
    return this.#name('light', map, (data) => {
      for (let i = 0; i < data.length; i += 4) {
        const light = Math.round(data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11)
        data[i] = data[i + 1] = data[i + 2] = 0
        data[i + 3] = map ? map[light] : light
      }
    })
  }
  addHCMFilter() {
    return 'none'
  }
  addHighlightHCMFilter() {
    return 'none'
  }
  destroy() {
    for (const name of this.#names.values()) filters.delete(name)
    this.#names.clear()
  }
}

/** Have the canvas of `context` know the filters above. */
function withFilters(context) {
  const { save, restore, drawImage } = OffscreenCanvasRenderingContext2D.prototype
  let now = 'none'
  const kept = []
  Object.defineProperty(context, 'filter', { configurable: true, get: () => now, set: (name) => (now = filters.has(name) ? name : 'none') })
  context.save = () => {
    kept.push(now)
    save.call(context)
  }
  context.restore = () => {
    now = kept.pop() ?? now
    restore.call(context)
  }
  context.drawImage = (picture, ...at) => {
    const work = filters.get(now)
    if (!work) return drawImage.call(context, picture, ...at)
    const [x, y, w, h] = at.length === 8 ? at : [0, 0, picture.width, picture.height]
    const [toX, toY, toW = w, toH = h] = at.length === 8 ? at.slice(4) : at
    if (!(w >= 1 && h >= 1)) return
    const part = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
    part.drawImage(picture, -x, -y)
    const pixels = part.getImageData(0, 0, part.canvas.width, part.canvas.height)
    work(pixels.data)
    part.putImageData(pixels, 0, 0)
    drawImage.call(context, part.canvas, toX, toY, toW, toH)
  }
  /** Its size was set, and with that it starts anew. */
  context.anew = () => {
    now = 'none'
    kept.length = 0
  }
  return context
}

class Canvases {
  create(width, height) {
    const canvas = new OffscreenCanvas(width, height)
    return { canvas, context: withFilters(canvas.getContext('2d', { willReadFrequently: true })) }
  }
  reset(made, width, height) {
    made.canvas.width = width
    made.canvas.height = height
    made.context.anew()
  }
  destroy(made) {
    made.canvas.width = made.canvas.height = 0
    made.canvas = made.context = null
  }
}

/** The browser's own way to unpack a JPEG, by the name that pdf.js knows. This one is there in a thread like ours, too. */
class Decoder {
  static isTypeSupported = async (type) => type === 'image/jpeg' || type === 'image/bmp'
  #picture
  constructor({ data, type }) {
    this.#picture = new Blob([data], { type })
  }
  decode = async () => ({ image: await createImageBitmap(this.#picture) })
  close() {}
}

/** Load the parts of pdf.js. The one that reads files would take the thread for its own if it knew that it is on one. */
export async function loaded(load) {
  globalThis.ImageDecoder ??= Decoder
  globalThis.window = globalThis
  try {
    return await load()
  } finally {
    delete globalThis.window
  }
}

/** A canvas for a page to be drawn on. */
export function pageCanvas(width, height) {
  const canvas = new OffscreenCanvas(width, height)
  withFilters(canvas.getContext('2d', { alpha: false, willReadFrequently: true }))
  return canvas
}

/** What pdf.js is given to open a file with. */
export const PARTS = { ownerDocument: { fonts: globalThis.fonts }, CanvasFactory: Canvases, FilterFactory: Filters }
