// The pictures of the book. Each is a part of a page, drawn again as sharp as is wanted: so a photograph, a drawing made of
// a thousand lines and a part cut out by hand are all the same thing.

import { around } from '../read/box.js'
import { breathe } from '../read/breathe.js'
import { bytesOf, canvasOf } from '../read/canvas.js'

/** Pixels to a point, and the widest a picture can be. */
export const QUALITY = { small: { scale: 1.5, most: 1000 }, standard: { scale: 2.6, most: 1700 }, sharp: { scale: 4.2, most: 2600 } }

/** Whether a picture has large plain areas, as a drawing has and a photograph has not. */
function isPlain(canvas) {
  const [w, h] = [Math.min(160, canvas.width), Math.min(160, canvas.height)]
  const context = canvasOf(w, h).getContext('2d', { willReadFrequently: true })
  // Without smoothing: it would make greys that are not there.
  context.imageSmoothingEnabled = false
  context.drawImage(canvas, 0, 0, w, h)
  const { data } = context.getImageData(0, 0, w, h)
  const counts = new Map()
  for (let i = 0; i < data.length; i += 4) {
    const key = (data[i] >> 3) * 1024 + (data[i + 1] >> 3) * 32 + (data[i + 2] >> 3)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const most = [...counts.values()].sort((a, b) => b - a).slice(0, 4)
  return most.reduce((a, b) => a + b, 0) > w * h * 0.55
}

/** A canvas as a file: { type, bytes, ending }. Drawings and formulas keep their sharp edges as PNG, if it is not much larger. */
async function fileOf(canvas) {
  const photo = await bytesOf(canvas, 'image/jpeg', 0.85)
  if (isPlain(canvas)) {
    await breathe()
    const plain = await bytesOf(canvas, 'image/png')
    if (plain.length < photo.length * 1.6 || plain.length < 40_000) return { type: 'image/png', ending: 'png', bytes: plain }
  }
  return { type: 'image/jpeg', ending: 'jpg', bytes: photo }
}

/** The part of a page that a block is, on a canvas. `page` has { turn, tilt }. */
function drawPart(pdf, number, page, box, { scale, most }) {
  const width = Math.max(box.x1 - box.x0, 1)
  return pdf.draw(number, { box, turn: page.turn, tilt: page.tilt, scale: Math.min(scale, most / width) })
}

/** A part of a page as a file: { type, bytes, ending }. */
export const pictureOf = async (pdf, number, page, box, how) => fileOf(await drawPart(pdf, number, page, box, how))

/** What `picturesOf` has to know of each picture in `blocks`. `heldAs` says how a page is held: { turn, tilt }. */
export const wantedIn = (blocks, heldAs) =>
  blocks
    .filter((b) => b.type === 'picture')
    // A part that was cut out may be of another page than the one it stands on, and says how that was held then.
    .map(({ id, page, from = page, held = heldAs(from), formula, x0, y0, x1, y1 }) => ({ id, number: from, held: { turn: held.turn, tilt: held.tilt }, formula, x0, y0, x1, y1 }))

/** Every picture that is `wanted` (wantedIn): a Map from the id of its block to its file. `progress` is told how much is done. */
export async function picturesOf(pdf, wanted, quality, { progress = () => {}, stopped = () => false }) {
  const found = new Map()
  // A formula is small, and is looked at closely.
  const scaleOf = (b) => Math.min(b.formula ? Math.max(quality.scale, 3) : quality.scale, quality.most / Math.max(b.x1 - b.x0, 1))
  let sheet = null
  for (const [i, b] of wanted.entries()) {
    if (stopped()) return null
    const { number, held: page } = b
    const others = wanted.filter((o) => o.number === number && o.held.turn === page.turn && o.held.tilt === page.tilt)
    let canvas
    if (others.length > 1) {
      // Drawing a page takes long, and cutting a part out of it does not: it is drawn once for all of them.
      if (sheet?.page !== number || sheet.turn !== page.turn || sheet.tilt !== page.tilt) {
        const box = around(others)
        const scale = Math.max(...others.map(scaleOf))
        const all = await pdf.draw(number, { box, turn: page.turn, tilt: page.tilt, scale })
        sheet = { page: number, turn: page.turn, tilt: page.tilt, box, canvas: all, scale: all.width / (box.x1 - box.x0) }
      }
      canvas = cutOut(sheet, b, scaleOf(b))
    } else canvas = await drawPart(pdf, number, page, b, { scale: scaleOf(b), most: quality.most })
    const { type, ending, bytes } = await fileOf(canvas)
    canvas.width = 0
    found.set(b.id, { name: `images/picture-${i + 1}.${ending}`, type, bytes })
    progress((i + 1) / wanted.length)
    await breathe()
  }
  return found
}

/** A part of a page that is drawn already: { canvas, box, scale }. `wanted`: pixels to a point. */
export function cutOut({ canvas: from, box, scale }, b, wanted) {
  const by = Math.min(scale, wanted)
  const canvas = canvasOf(Math.max(1, Math.round((b.x1 - b.x0) * by)), Math.max(1, Math.round((b.y1 - b.y0) * by)))
  const context = canvas.getContext('2d')
  context.imageSmoothingQuality = 'high'
  context.drawImage(from, (b.x0 - box.x0) * scale, (b.y0 - box.y0) * scale, (b.x1 - b.x0) * scale, (b.y1 - b.y0) * scale, 0, 0, canvas.width, canvas.height)
  return canvas
}
