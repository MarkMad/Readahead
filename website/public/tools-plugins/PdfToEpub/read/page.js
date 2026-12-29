// What is on a page of a PDF: its words, pictures, lines and drawings, and where each is. Nothing is made of it yet.
//
// A page is { number, turn, width, height, runs, pictures, rules, drawings, links, kind }. All places are in points from
// the top left corner of the page as it is seen. A run is a few words in one font:
// { text, x0, x1, y (its baseline), size, bold, italic, mono, math, spaced (there was a space before it) }.

import { areaOf, around, clustered, cut, heightOf, shareIn, widthOf } from './box.js'
import { toText } from './bytes.js'
import { bytesOf } from './canvas.js'

const BOLD = /bold|black|heavy|demi|semibold|\bbd\b|cmbx|-bd|sfbx|-medi(ital)?$/i
const ITALIC = /ital|oblique|cmti|cmmi|slanted|-it\b|sfti/i
const MONO = /mono|courier|consol|menlo|typewriter|cmtt|lmtt|code|fixed|sftt/i
const MATH = /cmmi|cmsy|cmex|msam|msbm|symbol|math|euler|stix.*(siz|int)|mtsy|mtmi|rsfs|wasy/i

const multiplied = (a, b) => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]
/** The box around a rectangle that has been moved, turned or stretched. */
function placed(m, x0, y0, x1, y1) {
  const points = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]])
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

// ---- Words

function readRuns({ items }, view, fonts) {
  const runs = []
  const turned = [0, 0, 0, 0]
  /** Where words stand on their side, such as at a chart. */
  const sides = []
  let spaced = false
  for (const item of items) {
    if (item.str === undefined) continue
    if (!item.str.trim()) {
      spaced = true
      continue
    }
    const m = multiplied(view.transform, item.transform)
    const size = Math.hypot(m[2], m[3])
    const quarter = Math.round(Math.atan2(m[1], m[0]) / (Math.PI / 2))
    const letters = item.str.replace(/\s/g, '').length
    turned[(quarter + 4) % 4] += letters
    const upright = Math.abs(m[1]) < Math.abs(m[0]) * 0.05 && m[0] > 0
    if (upright && size > 0.5) {
      const font = fonts(item.fontName)
      const start = item.str.length - item.str.trimStart().length
      // The spaces at its ends are not part of it.
      const each = item.width / item.str.length
      runs.push({
        text: item.str.trim(),
        x0: m[4] + start * each,
        x1: m[4] + (start + item.str.trim().length) * each,
        y: m[5],
        size,
        ...font,
        rtl: item.dir === 'rtl',
        spaced: spaced || start > 0,
      })
      spaced = item.str !== item.str.trimEnd()
    } else {
      spaced = true
      if (size > 0.5) sides.push(placed(m, 0, 0, item.width / Math.max(Math.hypot(m[0], m[1]), 0.01), 1))
    }
    if (item.hasEOL) spaced = true
  }
  return { runs, turned, sides }
}

/** What the name of a font tells about it. */
const fontsOf = (page) => {
  const known = new Map()
  return (id) => {
    if (!known.has(id)) {
      let font = null
      try {
        font = page.commonObjs.get(id)
      } catch {
        // It was not loaded: the words are read all the same.
      }
      const name = String(font?.name ?? '').replace(/^[A-Z]{6}\+/, '')
      known.set(id, {
        font: name,
        bold: !!font?.bold || !!font?.black || BOLD.test(name),
        italic: !!font?.italic || (ITALIC.test(name) && !MATH.test(name)),
        mono: MONO.test(name),
        math: MATH.test(name),
      })
    }
    return known.get(id)
  }
}

// ---- Pictures, lines and drawings

/** Thinner than this, a shape is a line. */
const THIN = 2.5

/** The parts of a path, each a list of points. pdf.js has them one after the other in one list, after what each is. */
function* partsOf(data) {
  let points = []
  let curved = false
  for (let i = 0; i < data.length; ) {
    const op = data[i++]
    if (op === 0) {
      if (points.length > 1) yield { points, curved }
      points = [[data[i], data[i + 1]]]
      curved = false
      i += 2
    } else if (op === 1) {
      points.push([data[i], data[i + 1]])
      i += 2
    } else if (op === 2 || op === 3) {
      const last = op === 2 ? 4 : 2
      points.push([data[i + last], data[i + last + 1]])
      curved = true
      i += last + 2
    } else if (op === 4) points.push(points[0])
    else return
  }
  if (points.length > 1) yield { points, curved }
}

function readShapes(list, view, OPS) {
  const page = { x0: 0, y0: 0, x1: view.width, y1: view.height }
  const pictures = []
  const rules = []
  const drawings = []
  /** Letters drawn to be seen, and those that are only there to be searched. */
  const letters = { seen: 0, hidden: 0 }
  let now = { m: view.transform, clip: page, fill: '#000000', stroke: '#000000', width: 1, mode: 0 }
  const saved = []
  let clips = false

  const picture = (m, x0 = 0, y0 = 0, x1 = 1, y1 = 1) => {
    const box = cut(placed(m, x0, y0, x1, y1), now.clip)
    if (widthOf(box) > 1 && heightOf(box) > 1) pictures.push(box)
  }
  const isPale = (color) => /^#(f[a-f0-9]){3}$/i.test(String(color))

  function path(op, data, around4) {
    const whole = around4 && placed(now.m, around4[0], around4[1], around4[2], around4[3])
    if (clips) {
      if (whole) now.clip = cut(now.clip, whole)
      clips = false
    }
    if (!whole || op === OPS.endPath) return
    const strokes = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(op)
    const fills = ![OPS.stroke, OPS.closeStroke].includes(op)
    const pale = (!fills || isPale(now.fill)) && (!strokes || isPale(now.stroke))
    if (pale) return
    const scale = Math.sqrt(Math.abs(now.m[0] * now.m[3] - now.m[1] * now.m[2]))
    const thick = strokes ? now.width * scale : 0
    for (const { points, curved } of data?.[0] instanceof Float32Array ? partsOf(data[0]) : [{ points: [], curved: true }]) {
      const box = points.length ? around(points.map(([x, y]) => placed(now.m, x, y, x, y))) : whole
      const seen = cut(box, now.clip)
      if (seen.x1 < seen.x0 || seen.y1 < seen.y0) continue
      const [w, h] = [widthOf(seen), heightOf(seen)]
      if (!curved && Math.min(w, h) + (fills && !strokes ? 0 : thick) <= THIN && Math.max(w, h) > 3 * THIN) rules.push(seen)
      // A frame of four lines is four lines.
      else if (!curved && strokes && !fills && points.length === 5 && w > 6 && h > 6 && isUpright(points))
        rules.push({ ...seen, y1: seen.y0 }, { ...seen, y0: seen.y1 }, { ...seen, x1: seen.x0 }, { ...seen, x0: seen.x1 })
      else drawings.push({ ...seen, plain: !curved && points.length <= 5 && isUpright(points) && !strokes })
    }
  }

  for (let i = 0; i < list.fnArray.length; i++) {
    const args = list.argsArray[i]
    switch (list.fnArray[i]) {
      case OPS.save:
        saved.push({ ...now })
        break
      case OPS.restore:
        now = saved.pop() ?? now
        break
      case OPS.transform:
        now.m = multiplied(now.m, args)
        break
      case OPS.paintFormXObjectBegin:
        saved.push({ ...now })
        if (args[0]) now.m = multiplied(now.m, args[0])
        if (args[1]) now.clip = cut(now.clip, placed(now.m, ...args[1]))
        break
      case OPS.beginGroup:
        saved.push({ ...now })
        if (args[0]?.matrix) now.m = multiplied(now.m, args[0].matrix)
        break
      case OPS.paintFormXObjectEnd:
      case OPS.endGroup:
        now = saved.pop() ?? now
        break
      case OPS.setFillRGBColor:
        now.fill = args[0]
        break
      case OPS.setStrokeRGBColor:
        now.stroke = args[0]
        break
      case OPS.setLineWidth:
        now.width = args[0]
        break
      case OPS.setTextRenderingMode:
        now.mode = args[0]
        break
      case OPS.showText:
        letters[now.mode === 3 || now.mode === 7 ? 'hidden' : 'seen'] += args[0].length
        break
      case OPS.clip:
      case OPS.eoClip:
        clips = true
        break
      case OPS.constructPath:
        path(...args)
        break
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
        picture(now.m)
        break
      case OPS.paintImageXObjectRepeat: {
        const [, sx, sy, places] = args
        for (let k = 0; k < places.length; k += 2) picture(multiplied(now.m, [sx, 0, 0, sy, places[k], places[k + 1]]))
        break
      }
      case OPS.paintImageMaskXObjectRepeat: {
        const [, sx, kx, ky, sy, places] = args
        for (let k = 0; k < places.length; k += 2) picture(multiplied(now.m, [sx, kx, ky, sy, places[k], places[k + 1]]))
        break
      }
      case OPS.paintImageMaskXObjectGroup:
        for (const one of args[0]) picture(multiplied(now.m, one.transform))
        break
      case OPS.paintInlineImageXObjectGroup:
        for (const one of args[1]) picture(multiplied(now.m, one.transform))
        break
      case OPS.shadingFill:
        if (areaOf(now.clip) < areaOf(page) * 0.8) drawings.push({ ...now.clip, plain: true })
        break
    }
  }
  return { pictures, rules, drawings, letters }
}

const isUpright = (points) => points.every(([x, y], i) => !i || Math.abs(x - points[i - 1][0]) < 0.1 || Math.abs(y - points[i - 1][1]) < 0.1)

// ---- Links

/** Where in the book a link leads: { page, y, x } in points from the top and the left, or null. `x` may not be known. */
async function placeOf(pdf, dest) {
  try {
    const place = typeof dest === 'string' ? await pdf.file.getDestination(dest) : dest
    if (!place) return null
    const index = typeof place[0] === 'number' ? place[0] : await pdf.file.getPageIndex(place[0])
    const kind = place[1]?.name
    const top = kind === 'XYZ' ? place[3] : kind === 'FitH' || kind === 'FitBH' ? place[2] : null
    if (top == null) return { page: index + 1, y: 0 }
    const view = await pdf.view(index + 1)
    const left = kind === 'XYZ' ? place[2] : null
    const [x, y] = view.convertToViewportPoint(left ?? 0, top)
    return { page: index + 1, y, ...(left && { x }) }
  } catch {
    // It leads nowhere, which happens.
    return null
  }
}

/** The contents the PDF has itself: [{ title, level, page, y, x }]. */
export async function outlineOf(pdf) {
  const out = []
  const walk = async (nodes, level) => {
    for (const n of nodes) {
      if (out.length > 3000) return
      const title = String(n.title ?? '').replace(/\s+/g, ' ').trim()
      const to = n.dest ? await placeOf(pdf, n.dest) : null
      if (title) out.push({ title, level, page: to?.page, y: to?.y, x: to?.x })
      if (n.items?.length) await walk(n.items, level + 1)
    }
  }
  await walk((await pdf.file.getOutline().catch(() => null)) ?? [], 1)
  const list = out.filter((o) => o.page)
  // Scanners write one that only counts the pages, such as 'scan0001', 'scan0002': those are not chapters.
  const names = new Set(list.map((o) => o.title.replace(/\d+/g, '')))
  return list.length > 5 && list.length > pdf.pages * 0.7 && names.size < 3 ? [] : list
}

async function readLinks(pdf, page, view) {
  const all = await page.getAnnotations().catch(() => [])
  const links = await Promise.all(
    all
      .filter((a) => a.subtype === 'Link' && (a.url || a.dest))
      .map(async (a) => ({ ...placed(view.transform, ...a.rect), url: a.url, to: a.url ? undefined : await placeOf(pdf, a.dest) })),
  )
  return links.filter((l) => l.url || l.to)
}

// ---- The page

/** With fewer letters than this, a page is not one of text. */
const FEW = 30

/**
 * 'text': its words can be taken as they are. 'scan': it is a picture of a page, and has to be read. 'searchable': a
 * scan that has been read already, with the words behind the picture. 'blank': there is nothing on it.
 */
function kindOf({ runs, pictures, drawings, letters, width, height }) {
  const count = runs.reduce((sum, r) => sum + r.text.length, 0)
  const page = { x0: 0, y0: 0, x1: width, y1: height }
  const covered = Math.max(0, ...clustered(pictures, 2).map((g) => areaOf(cut(g.box, page)))) / areaOf(page)
  if (count >= FEW) return covered > 0.5 && letters.hidden > letters.seen ? 'searchable' : 'text'
  if (covered > 0.3 || drawings.length > 150) return 'scan'
  return count || pictures.length || drawings.some((d) => !d.plain) ? 'text' : 'blank'
}

/** How wide the small picture of a page is, in pixels. */
const SMALL = 160

/** What is drawn on a page, as a list, and `small`. */
export async function lookAt(pdf, number, turn) {
  const { canvas, list } = await pdf.look(number, { turn, wide: SMALL })
  return { list, small: `data:image/jpeg;base64,${toText(await bytesOf(canvas, 'image/jpeg', 0.7))}` }
}

/** What is on a page, and `small`, a picture of it as an address. */
export async function readPage(pdf, number, turn = 0) {
  const page = await pdf.page(number)
  const view = await pdf.view(number, turn)
  // The fonts are there once the page has been drawn.
  const { small, list } = await lookAt(pdf, number, turn)
  const content = await page.getTextContent()
  const { runs, turned, sides } = readRuns(content, view, fontsOf(page))
  // A wide table is often put on its side: then so is the page, once.
  const side = turned.indexOf(Math.max(...turned))
  if (!turn && side && turned[side] > 200 && turned[side] > 3 * turned[0]) return readPage(pdf, number, 360 - side * 90)
  const shapes = readShapes(list, view, pdf.pdfjs.OPS)
  const links = await readLinks(pdf, page, view)
  const { width, height } = view
  const inside = (b) => shareIn(b, { x0: 0, y0: 0, x1: width, y1: height }) > 0
  const read = {
    number,
    turn,
    width,
    height,
    runs: runs.filter((r) => r.x1 > 0 && r.x0 < width && r.y > 0 && r.y < height),
    pictures: shapes.pictures.filter(inside),
    rules: shapes.rules,
    drawings: shapes.drawings,
    links,
    sides,
    small,
  }
  return { ...read, kind: kindOf({ ...read, letters: shapes.letters }) }
}
