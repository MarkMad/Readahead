/**
 * Whether a PDF's first page stands alone when two are side by side, as the cover of a book does, so that the pages after
 * it face each other as they do on paper. A PDF seldom says so. What does tell, best first:
 *
 * 1. The layout it asks to be opened with.
 * 2. The numbers printed on its pages: in a book the odd ones are on the right. That only counts for a book. A paper or a
 *    report that starts at once with page 1 is read as pages 1 and 2, 3 and 4.
 * 3. Its first page: one with hardly any words, or of another size, is a cover.
 */

/** What is needed of pdf.js's document (vendor/foliate-js/pdf.js, `book.pdf`). */
export interface PdfFile {
  numPages: number
  getPageLayout(): Promise<string>
  getPageLabels(): Promise<string[] | null>
  getPage(n: number): Promise<{
    getViewport(o: { scale: number }): { width: number; height: number; convertToViewportPoint(x: number, y: number): number[] }
    getTextContent(): Promise<{ items: { str?: string; transform?: number[]; width?: number }[] }>
  }>
}

/** What a page has that tells something. */
export interface PageLook {
  /** Its place in the file, from 1. */
  at: number
  width: number
  height: number
  /** How many letters are on it. */
  letters: number
  /** The numbers at the ends of the lines at its top and bottom, one of which may be its own, and how far across they are (0..1). */
  numbers: { value: number; x: number }[]
}

/** The part of a page's height, at its top and at its bottom, where its number is looked for. */
const EDGE = 0.13
/** Pages looked at in a row, and how many such rows, spread over the file. */
const RUN = 4
const RUNS = 3
/** A file of pictures, without words, is taken for a scanned book or a comic from this many pages. */
const MANY = 40

/** The pages to look at: the first, and a few rows of neighbours from the middle, past the title pages and the contents. */
export function pagesToLookAt(total: number): number[] {
  if (total <= 1 + RUN * RUNS) return Array.from({ length: total }, (_, i) => i + 1)
  const runs = Array.from({ length: RUNS }, (_, r) => Math.min(total - RUN, Math.round((total * (r + 1)) / (RUNS + 1))))
  return [...new Set([1, ...runs.flatMap((from) => Array.from({ length: RUN }, (_, i) => from + i))])].sort((a, b) => a - b)
}

const median = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0

/** How far the printed number is from the page's place in the file: the same on every page, unlike any other number there. */
function offsetOf(pages: PageLook[]) {
  const seen = new Map<number, PageLook[]>()
  for (const p of pages) for (const offset of new Set(p.numbers.map((n) => n.value - p.at))) seen.set(offset, [...(seen.get(offset) ?? []), p])
  // Three pages agreeing is no chance. A book numbered anew in each chapter has several.
  const sure = [...seen].filter(([, on]) => on.length >= 3).sort((a, b) => b[1].length - a[1].length)
  if (!sure.length) return null
  const odd = sure.filter(([offset]) => offset % 2).reduce((n, [, on]) => n + on.length, 0)
  const all = sure.reduce((n, [, on]) => n + on.length, 0)
  if (odd > all * 0.25 && odd < all * 0.75) return null
  const [offset, on] = sure[0]!
  const across = (parity: number) =>
    on.filter((p) => (p.at + offset) % 2 === parity).map((p) => p.numbers.find((n) => n.value - p.at === offset)!.x)
  const [left, right] = [across(0), across(1)]
  // On facing pages the numbers are at the outer corners, or at least move with the margins: nearly all of the one kind
  // are on the same side of the other.
  const before = left.flatMap((l) => right.map((r) => l < r)).filter(Boolean).length / (left.length * right.length)
  const facing = left.length > 1 && right.length > 1 && Math.abs(median(left) - median(right)) > 0.015 && Math.abs(before - 0.5) > 0.3
  return { offset, facing, oddFirst: odd * 2 < all }
}

/** Whether the first page stands alone. `labels`: the names the file gives its pages, such as i, ii, 1, 2. */
export function standsAlone(total: number, layout: string, labels: string[] | null, looks: PageLook[]): boolean {
  if (/Right$/.test(layout)) return true
  if (/^Two.*Left$/.test(layout)) return false
  const [first, ...rest] = looks
  if (total < 3 || !first || !rest.length) return false

  const wide = (p: { width: number; height: number }) => p.width > p.height * 1.1
  // Slides, or scans of two pages at once: nothing faces anything. A cover of one page before them is still a cover.
  if (rest.filter(wide).length > rest.length / 2) return !wide(first)

  const asFirst = (p: PageLook) => Math.abs(p.width / first.width - 1) < 0.03 && Math.abs(p.height / first.height - 1) < 0.03
  const otherSize = rest.filter(asFirst).length < rest.length * 0.2
  const letters = median(rest.map((p) => p.letters))
  const cover = otherSize || (letters >= 300 ? first.letters < letters / 2 : letters < 30 && total >= MANY)

  const named = labels?.map((label, i) => ({ at: i + 1, width: 0, height: 0, letters: 0, numbers: /^\d+$/.test(label) ? [{ value: +label, x: 0 }] : [] }))
  const printed = offsetOf(rest) ?? (named && offsetOf(named))
  if (!printed) return cover
  // Numbered from its first page, on one side of the paper, and that page is full of words: not a book.
  if (!printed.facing && !printed.offset && !cover) return false
  return printed.oddFirst
}

/** The numbers a line starts and ends with: "12", "- 12 -", "Page 12 of 30", "12 | THE WHALE", "Chapter 3. Cetology 12". */
export function numbersOf(line: string): { value: number; end: boolean }[] {
  const plain = line.trim()
  const start = /^(?:page|p\.)?[\s\-–—|[(•·]*(\d{1,4})(?![\d.,:/]*\d)/i.exec(plain)
  const end = /(?:^|[^\d.,:/])(\d{1,4})[\s\-–—|\])•·]*$/.exec(plain)
  return [start && { value: +start[1]!, end: false }, end && { value: +end[1]!, end: true }].filter((n) => !!n)
}

async function lookAt(pdf: PdfFile, at: number): Promise<PageLook> {
  const page = await pdf.getPage(at)
  const view = page.getViewport({ scale: 1 })
  const { items } = await page.getTextContent()
  let letters = 0
  /** The words near the top and the bottom, by their line. */
  const lines = new Map<number, { x: number; right: number; str: string }[]>()
  for (const { str, transform, width = 0 } of items) {
    if (!str?.trim() || !transform) continue
    letters += str.replace(/\s/g, '').length
    const [x, y] = view.convertToViewportPoint(transform[4]!, transform[5]!) as [number, number]
    if (y > view.height * EDGE && y < view.height * (1 - EDGE)) continue
    const line = Math.round(y / 3)
    const key = [line, line - 1, line + 1].find((k) => lines.has(k)) ?? line
    lines.set(key, [...(lines.get(key) ?? []), { x, right: x + width, str }])
  }
  const numbers = [...lines.values()].flatMap((words) => {
    words.sort((a, b) => a.x - b.x)
    const from = words[0]!.x, to = Math.max(...words.map((w) => w.right))
    const found = numbersOf(words.map((w) => w.str).join(' '))
    const alone = to - from < view.width * 0.1
    return found.map(({ value, end }) => ({ value, x: (alone ? (from + to) / 2 : end ? to : from) / view.width }))
  })
  return { at, width: view.width, height: view.height, letters, numbers }
}

export async function firstPageAlone(pdf: PdfFile): Promise<boolean> {
  const layout = (await pdf.getPageLayout().catch(() => '')) ?? ''
  if (/^Two/.test(layout)) return standsAlone(pdf.numPages, layout, null, [])
  const labels = await pdf.getPageLabels().catch(() => null)
  const looks: PageLook[] = []
  for (const at of pagesToLookAt(pdf.numPages)) looks.push(await lookAt(pdf, at))
  return standsAlone(pdf.numPages, layout, labels, looks)
}
