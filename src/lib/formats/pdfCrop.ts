/**
 * Cropping a PDF's pages: which part of each is shown. By itself, the white margins go: what is printed is found on a
 * small picture of a page, and a few pages from all over the file tell how the book is laid out. Every page is then cut
 * the same, so that turning does not change the size of the words, but for one with something further out (a wide
 * picture, a cover), which gets the room it needs: nothing printed is ever cut off. By hand, the reader draws one area,
 * or two that are read one after the other, as the columns of a paper are.
 *
 * The left and right pages of a book have their margins mirrored, so odd and even pages are looked at apart.
 */

/** Part of a page, in shares of its width and height (0..1). */
export interface Area {
  x: number
  y: number
  width: number
  height: number
}

export const WHOLE: Area = { x: 0, y: 0, width: 1, height: 1 }

/** What is printed on a page. */
export interface Ink {
  box: Area
  /** From left to right: how much of the page's height, past its header and footer, has something on it (0..1). */
  columns: number[]
}

/** How the pages of a PDF are to be cut by themselves. */
export interface Trim {
  odd: Area
  even: Area
  /** The empty strip between two columns, on odd pages: where it begins and ends. */
  gutter: [number, number] | null
}

/** What the reader drew. */
export interface HandCrop {
  /** One area or two, in the order they are read, as they are on odd pages. */
  areas: Area[]
  /** The even pages have their margins the other way round. */
  mirror: boolean
  /** Pages shown whole, from 1. */
  whole: number[]
}

/** How the pages are cut, as the renderer asks for it (vendor/foliate-js/fixed-layout.js). Pages from 0. */
export interface PageCrop {
  /** Another key is another cut. */
  key: string
  /** How many areas a page has. */
  parts(index: number): number
  /** Its areas, as far as is known without looking at the page. */
  guess(index: number): Area[]
  of(index: number): Promise<Area[]> | Area[]
}

/** What is needed of pdf.js's document (vendor/foliate-js/pdf.js, `book.pdf`). */
export interface PdfPages {
  numPages: number
  getPage(n: number): Promise<{
    getViewport(o: { scale: number }): { width: number; height: number }
    render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void>; cancel(): void }
  }>
}

/** Pictures of pages are looked at in squares of this many pixels, or a speck of dust would count as much as a word. */
const CELL = 4
/** How far from the paper's colour a pixel has to be (of 255). */
const CONTRAST = 36
/** A mark with fewer pixels than this, with nothing near it, is dirt. A page number of one digit has about twenty. */
const SPECK = 10
/** The dark edge a scanner leaves is at most this share of the page; a picture that runs off the page goes on. */
const EDGE = 0.06
const COLUMNS = 200
/** The paper is looked at in blocks of this many pixels: on a scan it is darker towards the spine. */
const BLOCK = 24
/** Shade on paper leaves at least this much of its light; what is darker is printed. */
const SHADE = 0.55
/** How far from the paper's hue a pixel has to be, however light: a pale blue sky is a picture, not a shadow. */
const HUE = 26
/** Room left around what is printed. */
const PAD = 0.012

/** What is printed on a picture of a page (RGBA), or null on an empty one. */
export function inkOf(pixels: ArrayLike<number>, width: number, height: number): Ink | null {
  const light = new Uint8Array(width * height)
  const shades = new Uint32Array(256)
  for (let i = 0; i < light.length; i++) {
    const at = i * 4
    const l = (pixels[at]! * 77 + pixels[at + 1]! * 150 + pixels[at + 2]! * 29) >> 8
    light[i] = l
    shades[l]!++
  }
  // The paper: the shade most of the page has, give or take a few.
  let paper = 255
  let most = -1
  for (let l = 0; l < 256; l++) {
    let near = 0
    for (let k = Math.max(0, l - 6); k <= Math.min(255, l + 6); k++) near += shades[k]!
    if (near >= most) [paper, most] = [l, near]
  }

  const lightHere = paper < 170 ? null : lightOfPaper(light, width, height, paper)
  // The paper's own hue, yellow in an old book: how much more red and less blue it has than grey.
  let [red, blue, some] = [0, 0, 0]
  for (let i = 0; i < light.length; i += 7) {
    if (Math.abs(light[i]! - paper) > 6) continue
    red += pixels[i * 4]! - light[i]!
    blue += pixels[i * 4 + 2]! - light[i]!
    some++
  }
  red /= some || 1
  blue /= some || 1
  const printed = (i: number, x: number, y: number) => {
    const l = light[i]!
    const here = lightHere ? lightHere[Math.floor(y / BLOCK) * Math.ceil(width / BLOCK) + Math.floor(x / BLOCK)]! : paper
    return Math.abs(l - here) > CONTRAST || Math.abs(pixels[i * 4]! - l - red) > HUE || Math.abs(pixels[i * 4 + 2]! - l - blue) > HUE
  }

  const across = Math.ceil(width / CELL)
  const down = Math.ceil(height / CELL)
  const cells = new Uint8Array(across * down) // the pixels printed on in each square
  // Not the outermost pixels: the picture of a scanned page often ends just short of the page.
  for (let y = 2; y < height - 2; y++) {
    const row = Math.floor(y / CELL) * across
    for (let x = 2; x < width - 2; x++) if (printed(y * width + x, x, y)) cells[row + Math.floor(x / CELL)]!++
  }
  // A single pixel is noise.
  for (let i = 0; i < cells.length; i++) if (cells[i]! < 2) cells[i] = 0

  // The dark edges of a scan: lines full of ink that begin at the edge of the page and soon end.
  const wipe = (lines: number, length: number, at: (line: number, i: number) => number) => {
    const full = (line: number) => {
      let n = 0
      for (let i = 0; i < length; i++) if (cells[at(line, i)]) n++
      return n > length * 0.3
    }
    const limit = Math.ceil(lines * EDGE)
    let last = -1
    for (let line = 0; line <= limit; line++) {
      if (!full(line)) {
        if (last < 0 && line >= Math.max(1, lines * 0.015)) return
        if (last >= 0) break
      } else last = line
    }
    if (last < 0 || last >= limit) return
    for (let line = 0; line <= Math.min(lines - 1, last + 1); line++) for (let i = 0; i < length; i++) cells[at(line, i)] = 0
  }
  wipe(across, down, (line, i) => i * across + line)
  wipe(across, down, (line, i) => i * across + across - 1 - line)
  wipe(down, across, (line, i) => line * across + i)
  wipe(down, across, (line, i) => (down - 1 - line) * across + i)

  // Marks: squares that touch.
  const seen = new Uint8Array(cells.length)
  const box = { left: across, top: down, right: -1, bottom: -1 }
  const columns = new Uint32Array(across)
  const [from, to] = [Math.floor(down * 0.12), Math.ceil(down * 0.88)]
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i] || seen[i]) continue
    seen[i] = 1
    const mark = [i]
    let ink = 0
    let [left, top, right, bottom] = [across, down, -1, -1]
    for (let k = 0; k < mark.length; k++) {
      const c = mark[k]!
      const x = c % across
      const y = (c - x) / across
      ink += cells[c]!
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const n = c + dy * across + dx
          if (x + dx < 0 || x + dx >= across || y + dy < 0 || y + dy >= down || seen[n] || !cells[n]) continue
          seen[n] = 1
          mark.push(n)
        }
      }
    }
    if (ink < SPECK) continue
    // A streak down (or along) the edge of a scan.
    const streak = (thick: number, long: number, before: number, after: number, size: number, length: number) =>
      thick <= 2 && long > length * 0.4 && (before < size * 0.08 || after < size * 0.08)
    if (streak(right - left + 1, bottom - top + 1, left, across - 1 - right, across, down)) continue
    if (streak(bottom - top + 1, right - left + 1, top, down - 1 - bottom, down, across) && Math.min(top, down - 1 - bottom) < down * 0.02) continue
    box.left = Math.min(box.left, left)
    box.right = Math.max(box.right, right)
    box.top = Math.min(box.top, top)
    box.bottom = Math.max(box.bottom, bottom)
    for (const c of mark) if (c >= from * across && c < to * across) columns[c % across]!++
  }
  if (box.right < 0) return null
  // Something dark that goes from edge to edge: a picture, and what was taken for the paper is a part of it.
  if (paper < 170 && !box.left && box.right === across - 1 && (!box.top || box.bottom === down - 1)) [box.top, box.bottom] = [0, down - 1]

  const share = (cell: number, size: number) => Math.min(1, (cell * CELL) / size)
  const [x, y] = [share(box.left, width), share(box.top, height)]
  return {
    box: { x, y, width: share(box.right + 1, width) - x, height: share(box.bottom + 1, height) - y },
    columns: Array.from({ length: COLUMNS }, (_, i) => columns[Math.min(across - 1, Math.floor((i * across) / COLUMNS))]! / (to - from)),
  }
}

/** How light the paper is in each block of the page: as its lightest part, and those around it. */
function lightOfPaper(light: Uint8Array, width: number, height: number, paper: number): Float32Array {
  const [across, down] = [Math.ceil(width / BLOCK), Math.ceil(height / BLOCK)]
  const own = new Float32Array(across * down)
  const shades = new Uint16Array(256)
  for (let by = 0; by < down; by++) {
    for (let bx = 0; bx < across; bx++) {
      shades.fill(0)
      let n = 0
      for (let y = by * BLOCK; y < Math.min(height, (by + 1) * BLOCK); y++)
        for (let x = bx * BLOCK; x < Math.min(width, (bx + 1) * BLOCK); x++) (shades[light[y * width + x]!]!++, n++)
      let l = 255
      for (let left = n * 0.2; l > 0 && (left -= shades[l]!) > 0; ) l--
      own[by * across + bx] = l
    }
  }
  return own.map((_, i) => {
    const [bx, by] = [i % across, Math.floor(i / across)]
    let most = 0
    for (let y = Math.max(0, by - 1); y <= Math.min(down - 1, by + 1); y++)
      for (let x = Math.max(0, bx - 1); x <= Math.min(across - 1, bx + 1); x++) most = Math.max(most, own[y * across + x]!)
    return most < paper * SHADE ? paper : Math.min(most, paper)
  })
}

const rightOf = (a: Area) => a.x + a.width
const bottomOf = (a: Area) => a.y + a.height
const between = (left: number, top: number, right: number, bottom: number): Area => {
  const x = Math.max(0, left)
  const y = Math.max(0, top)
  return { x, y, width: Math.min(1, right) - x, height: Math.min(1, bottom) - y }
}

/** The area around several. */
export const around = (areas: Area[]): Area =>
  between(
    Math.min(...areas.map((a) => a.x)),
    Math.min(...areas.map((a) => a.y)),
    Math.max(...areas.map(rightOf)),
    Math.max(...areas.map(bottomOf)),
  )

const padded = (a: Area) => between(a.x - PAD, a.y - PAD, rightOf(a) + PAD, bottomOf(a) + PAD)

/** How to cut the pages of a PDF, from what is printed on some of them; null if nothing is. */
export function trimFrom(pages: { at: number; ink: Ink | null }[]): Trim | null {
  const printed = pages.filter((p): p is { at: number; ink: Ink } => !!p.ink)
  if (!printed.length) return null
  // One page in five may go further out (a wide picture, a table on its side) without all the others showing its room.
  const usual = (group: typeof printed): Area => {
    const edge = (of: (a: Area) => number, outermost: 1 | -1) =>
      group.map((p) => of(p.ink.box)).sort((a, b) => (a - b) * outermost)[Math.floor(group.length * 0.2)]!
    return between(edge((a) => a.x, 1), edge((a) => a.y, 1), edge(rightOf, -1), edge(bottomOf, -1))
  }
  const groups = [1, 0].map((parity) => printed.filter((p) => p.at % 2 === parity))
  let [odd, even] = groups.map((group) => padded(usual(group.length ? group : printed))) as [Area, Area]
  const both = around([odd, even])
  if (Math.abs(odd.x - even.x) < 0.012 && Math.abs(rightOf(odd) - rightOf(even)) < 0.012) odd = even = both
  else {
    // The same size on both, or the words would grow and shrink from page to page.
    const width = Math.max(odd.width, even.width)
    const grown = (a: Area) => ({ ...both, x: Math.min(1 - width, Math.max(0, a.x - (width - a.width) / 2)), width })
    ;[odd, even] = [grown(odd), grown(even)]
  }
  return { odd, even, gutter: gutterIn(odd, (groups[0]!.length ? groups[0]! : printed).map((p) => p.ink)) }
}

/** The empty strip down the middle of `area` that most of the pages have. */
function gutterIn(area: Area, inks: Ink[]): Trim['gutter'] {
  const usual = Array.from({ length: COLUMNS }, (_, i) => inks.map((ink) => ink.columns[i]!).sort((a, b) => a - b)[Math.floor(inks.length / 2)]!)
  const [from, to] = [0.3, 0.7].map((share) => Math.round((area.x + area.width * share) * COLUMNS)) as [number, number]
  let best: [number, number] | null = null
  for (let i = from; i < to; i++) {
    let end = i
    while (end < to && usual[end]! < 0.04) end++
    if (end - i >= 2 && (!best || end - i > best[1] - best[0])) best = [i, end]
    i = end
  }
  // Two columns have something on both sides of it; a page of short lines, or an empty one, does not.
  const filled = (a: number, b: number) => usual.slice(a, b).filter((n) => n > 0.2).length > (b - a) * 0.5
  if (!best || !filled(Math.round(area.x * COLUMNS), best[0]) || !filled(best[1], Math.round(rightOf(area) * COLUMNS))) return null
  return [best[0] / COLUMNS, best[1] / COLUMNS]
}

/** An area as two side by side: the columns, where they are known, or its halves. */
export function inTwo(area: Area, gutter: Trim['gutter']): [Area, Area] {
  const [a, b] = gutter ?? [area.x + area.width / 2, area.x + area.width / 2]
  const middle = (a + b) / 2
  const [end, start] = [Math.min(middle, a + PAD), Math.max(middle, b - PAD)]
  return [between(area.x, area.y, end, bottomOf(area)), between(start, area.y, rightOf(area), bottomOf(area))]
}

/** The part of a page to show: the usual one, with room for whatever is printed outside it. */
export function areaFor(usual: Area, ink: Ink | null): Area {
  if (!ink) return usual
  const slack = 0.002
  const { box } = ink
  if (box.x >= usual.x - slack && box.y >= usual.y - slack && rightOf(box) <= rightOf(usual) + slack && bottomOf(box) <= bottomOf(usual) + slack)
    return usual
  const area = around([usual, padded(box)])
  return area.width > 0.94 && area.height > 0.94 ? WHOLE : area
}

/** Areas drawn on a page as they are on one facing it, whose margins are the other way round. Doing it twice undoes it. */
export function mirrored(areas: Area[]): Area[] {
  const all = around(areas)
  const by = 1 - rightOf(all) - all.x
  return areas.map((a) => ({ ...a, x: a.x + by }))
}

/** The areas drawn by hand, on page `n` (from 1). */
export function handOn(hand: HandCrop, n: number): Area[] {
  if (hand.whole.includes(n)) return [WHOLE]
  return hand.mirror && n % 2 === 0 ? mirrored(hand.areas) : hand.areas
}

/** Only what is usable of what was kept. */
export function cleanHand(saved: Partial<HandCrop> | undefined): HandCrop | undefined {
  const good = (a: Area | undefined) =>
    !!a && [a.x, a.y, a.width, a.height].every((n) => typeof n === 'number' && n >= 0 && n <= 1) && a.width > 0.02 && a.height > 0.02
  if (!Array.isArray(saved?.areas) || !saved.areas.length || saved.areas.length > 2 || !saved.areas.every(good)) return
  return { areas: saved.areas, mirror: saved.mirror === true, whole: (saved.whole ?? []).filter((n) => Number.isInteger(n)) }
}

const short = (areas: Area[]) => areas.map((a) => [a.x, a.y, a.width, a.height].map((n) => n.toFixed(4)).join(',')).join(';')

export function cropByHand(hand: HandCrop): PageCrop {
  const of = (index: number) => handOn(hand, index + 1)
  return {
    key: `hand ${short(hand.areas)} ${hand.mirror} ${hand.whole.join()}`,
    parts: (index) => of(index).length,
    guess: of,
    of,
  }
}

export function cropByItself(pdf: PdfPages, trim: Trim): PageCrop {
  const usual = (index: number) => (index % 2 ? trim.even : trim.odd)
  return {
    key: `auto ${short([trim.odd, trim.even])}`,
    parts: () => 1,
    guess: (index) => [usual(index)],
    of: async (index) => [areaFor(usual(index), await inkOn(pdf, index + 1))],
  }
}

/** Looked at once while the book is open. */
const looked = new WeakMap<PdfPages, Map<number, Promise<Ink | null>>>()

/** What is printed on page `n` (from 1). */
export function inkOn(pdf: PdfPages, n: number): Promise<Ink | null> {
  let pages = looked.get(pdf)
  if (!pages) looked.set(pdf, (pages = new Map()))
  let ink = pages.get(n)
  if (!ink) {
    ink = look(pdf, n)
    ink.catch(() => pages.delete(n))
    pages.set(n, ink)
  }
  return ink
}

async function look(pdf: PdfPages, n: number): Promise<Ink | null> {
  const page = await pdf.getPage(n)
  const { width, height } = page.getViewport({ scale: 1 })
  // Fine enough to see a page number: the digits are some five pixels across.
  const viewport = page.getViewport({ scale: Math.min(600 / width, 1000 / height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  const canvasContext = canvas.getContext('2d', { willReadFrequently: true })!
  await page.render({ canvasContext, viewport }).promise
  return inkOf(canvasContext.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
}

/** How to cut the pages of a PDF, from some of them. Its first page is left out: it is seldom like the others. */
export async function measureTrim(pdf: PdfPages, some: number[]): Promise<Trim | null> {
  const pages: { at: number; ink: Ink | null }[] = []
  for (const at of some) if (at > 1 || pdf.numPages < 3) pages.push({ at, ink: await inkOn(pdf, at) })
  return trimFrom(pages)
}
