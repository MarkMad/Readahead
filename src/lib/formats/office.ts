import { t } from '../i18n'
import { readRtf } from './rtf'
import { CHAPTER_LINE, decodeText, esc, makeHtmlBook, type TextBook } from './textbook'

/**
 * Word, RTF, PowerPoint and spreadsheet files (all but RTF and CSV are zips of XML), turned into the kind of book object
 * foliate opens:
 *
 * - Word: `mammoth` turns it into plain HTML, which reflows like any other book. RTF goes the same way (rtf.ts).
 * - PowerPoint: one fixed page per slide, with its text boxes, pictures, shapes and tables. Charts, diagrams,
 *   animations and fancy effects are not drawn.
 * - Spreadsheets: fixed pages of cells. Formulas show the value the file was saved with.
 *
 * Everything taken from a file is escaped, and colours are checked, so a file cannot add markup of its own.
 */
export async function makeOfficeBook(bytes: ArrayBuffer, format: string): Promise<TextBook> {
  if (format === 'csv') return sheetBook([{ name: t('fmt.sheet'), rows: parseCsv(decodeText(bytes)) }], {})
  if (format === 'rtf') return rtfBook(bytes)
  const zip = await openZip(bytes)
  const core = await zip.xml('docProps/core.xml')
  const meta = { title: text(core, 'title'), author: text(core, 'creator') }
  if (format === 'docx') return wordBook(bytes, meta)
  if (format === 'pptx') return slideBook(zip, meta)
  return sheetBook(await readSheets(zip), meta)
}

type Meta = { title?: string; author?: string }

// ---- zip and XML ------------------------------------------------------------

type Zip = Awaited<ReturnType<typeof openZip>>

async function openZip(bytes: ArrayBuffer) {
  // @ts-ignore: the vendored zip.js has no types.
  const { configure, ZipReader, BlobReader, TextWriter, BlobWriter } = await import('../../../vendor/foliate-js/vendor/zip.js')
  configure({ useWebWorkers: false })
  const entries: any[] = await new ZipReader(new BlobReader(new Blob([bytes]))).getEntries()
  const map = new Map(entries.map((e) => [e.filename as string, e]))
  return {
    async xml(name: string): Promise<Document | null> {
      const entry = map.get(name)
      return entry ? new DOMParser().parseFromString(await entry.getData(new TextWriter()), 'application/xml') : null
    },
    async blob(name: string, type: string): Promise<Blob | null> {
      return map.get(name)?.getData(new BlobWriter(type)) ?? null
    },
  }
}

type Node_ = Element | Document | null | undefined

/** Direct children with this name, whatever their namespace prefix. */
const kids = (el: Node_, name: string): Element[] => (el ? Array.from(el.children).filter((c) => c.localName === name) : [])
/** The first element down a path of child names. */
function at(el: Node_, ...path: string[]): Element | undefined {
  let here = el as Element | undefined
  for (const name of path) here = kids(here, name)[0]
  return here
}
const all = (el: Node_, name: string): Element[] => (el ? Array.from(el.getElementsByTagNameNS('*', name)) : [])
const text = (el: Node_, name: string) => all(el, name)[0]?.textContent?.trim() ?? ''
const num = (el: Element | undefined, attr: string, fallback = 0) => {
  const v = el?.getAttribute(attr)
  return v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : fallback
}

const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const relId = (el: Element | undefined, name = 'id') => el?.getAttributeNS(REL_NS, name) || el?.getAttribute(`r:${name}`) || ''

/** What a part of the file links to: relationship id to the path in the zip, and its type. */
async function relations(zip: Zip, part: string) {
  const dir = part.slice(0, part.lastIndexOf('/') + 1)
  const doc = await zip.xml(`${dir}_rels/${part.slice(dir.length)}.rels`)
  const map = new Map<string, { path: string; type: string }>()
  for (const r of all(doc, 'Relationship')) {
    if (r.getAttribute('TargetMode') === 'External') continue
    const target = r.getAttribute('Target') ?? ''
    const path: string[] = []
    for (const step of (target.startsWith('/') ? target.slice(1) : dir + target).split('/')) {
      if (step === '..') path.pop()
      else if (step && step !== '.') path.push(step)
    }
    map.set(r.getAttribute('Id') ?? '', { path: path.join('/'), type: (r.getAttribute('Type') ?? '').split('/').pop()! })
  }
  return map
}
const linked = (rels: Map<string, { path: string; type: string }>, type: string) =>
  [...rels.values()].find((r) => r.type === type)?.path

// ---- fixed pages ------------------------------------------------------------

interface Page {
  html: string
  width: number
  height: number
  /** Listed in the table of contents when set. */
  label?: string
}

function pagedBook(pages: Page[], css: string, meta: Meta, urls: string[]): TextBook {
  if (!pages.length) pages = [{ html: '', width: 800, height: 600, label: t('fmt.empty') }]
  const docs = pages.map((p) => {
    const str =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${p.width}, height=${p.height}">` +
      `<style>html, body { margin: 0; padding: 0; width: ${p.width}px; height: ${p.height}px; overflow: hidden; background: #fff; color: #000; }` +
      ` * { box-sizing: border-box; } ${css}</style></head><body>${p.html}</body></html>`
    const blob = new Blob([str], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    urls.push(url)
    return { str, url, size: blob.size }
  })
  return {
    metadata: { title: meta.title ?? '', author: meta.author ?? '', language: '' },
    rendition: { layout: 'pre-paginated', spread: 'none' },
    sections: docs.map((d, id) => ({
      id,
      load: () => d.url,
      createDocument: () => new DOMParser().parseFromString(d.str, 'text/html'),
      size: d.size,
    })),
    toc: pages.flatMap((p, i) => (p.label ? [{ label: p.label, href: String(i), subitems: null }] : [])),
    getCover: () => null,
    resolveHref: (href) => ({ index: Number(href.split('#')[0]) || 0 }),
    splitTOCHref: (href) => [Number(href), undefined],
    getTOCFragment: (doc) => doc.documentElement,
    isExternal: (uri) => /^\w+:/i.test(uri),
    destroy: () => urls.forEach((u) => URL.revokeObjectURL(u)),
  }
}

// ---- Word -------------------------------------------------------------------

async function wordBook(bytes: ArrayBuffer, meta: Meta): Promise<TextBook> {
  const mammoth = (await import('mammoth')).default
  const urls: string[] = []
  const { value } = await mammoth.convertToHtml(
    { arrayBuffer: bytes },
    {
      styleMap: ["p[style-name='Title'] => h1:fresh"],
      // As links to the pictures, so a document full of them is not one enormous string.
      convertImage: mammoth.images.imgElement(async (image) => {
        const url = URL.createObjectURL(new Blob([await image.readAsArrayBuffer()], { type: image.contentType }))
        urls.push(url)
        return { src: url }
      }),
    },
  )
  return makeHtmlBook(value, { ...meta, h1IsTitle: true, urls })
}

// ---- RTF --------------------------------------------------------------------

function rtfBook(bytes: ArrayBuffer): TextBook {
  const urls: string[] = []
  const { html, ...meta } = readRtf(new Uint8Array(bytes), (type, data) => {
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type }))
    urls.push(url)
    return url
  })
  // Many files have no heading styles: then a line that says "Chapter 3" is one.
  const chapters = /<h[1-6]/.test(html)
    ? html
    : html.replace(/^<p([^>]*)>(.{1,200})<\/p>$/gm, (all, how, inside) => (CHAPTER_LINE.test(inside.replace(/<[^>]*>/g, '').trim()) ? `<h2${how}>${inside}</h2>` : all))
  return makeHtmlBook(chapters, { ...meta, h1IsTitle: true, urls })
}

// ---- spreadsheets -----------------------------------------------------------

interface Sheet {
  name: string
  rows: string[][]
}

/** More rows than this in one sheet would be too slow to lay out. */
const MAX_ROWS = 20_000

/** "B12" is the second column. */
function columnOf(ref: string): number {
  let n = 0
  for (const c of ref) {
    const code = c.charCodeAt(0) - 64
    if (code < 1 || code > 26) break
    n = n * 26 + code
  }
  return n - 1
}
const columnName = (i: number): string => (i >= 26 ? columnName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))

/** How a number is meant to be shown, from its number format. */
function formatter(id: number, code: string, date1904: boolean): ((v: number) => string) | null {
  const plain = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')
  if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[ydhs]|m/i.test(plain.replace(/general/i, ''))) {
    return (v) => {
      const iso = new Date(Date.UTC(1899, 11, 30) + (v + (date1904 ? 1462 : 0)) * 86_400_000).toISOString()
      if (v >= 0 && v < 1) return iso.slice(11, 16)
      return v % 1 ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10)
    }
  }
  const percent = id === 9 || id === 10 || plain.includes('%')
  const decimals = id === 10 || id === 2 || id === 4 ? 2 : (/\.(0+)/.exec(plain)?.[1]?.length ?? (plain.includes('0') || percent ? 0 : -1))
  const grouped = id === 3 || id === 4 || plain.includes('#,#')
  if (decimals < 0 && !percent) return null
  return (v) =>
    (percent ? v * 100 : v).toLocaleString('en-US', {
      minimumFractionDigits: Math.max(0, decimals),
      maximumFractionDigits: Math.max(0, decimals),
      useGrouping: grouped,
    }) + (percent ? '%' : '')
}

async function readSheets(zip: Zip): Promise<Sheet[]> {
  const workbook = await zip.xml('xl/workbook.xml')
  const rels = await relations(zip, 'xl/workbook.xml')
  const strings = kids((await zip.xml('xl/sharedStrings.xml'))?.documentElement, 'si').map((si) =>
    // Not the phonetic guides, which repeat the text in another script.
    all(si, 't')
      .filter((t) => t.parentElement?.localName !== 'rPh')
      .map((t) => t.textContent)
      .join(''),
  )
  const styles = (await zip.xml('xl/styles.xml'))?.documentElement
  const codes = new Map(kids(at(styles, 'numFmts'), 'numFmt').map((f) => [num(f, 'numFmtId'), f.getAttribute('formatCode') ?? '']))
  const date1904 = ['1', 'true'].includes(at(workbook?.documentElement, 'workbookPr')?.getAttribute('date1904') ?? '')
  const formats = kids(at(styles, 'cellXfs'), 'xf').map((xf) => {
    const id = num(xf, 'numFmtId')
    return id ? formatter(id, codes.get(id) ?? '', date1904) : null
  })

  const sheets: Sheet[] = []
  for (const sheet of all(workbook, 'sheet')) {
    if ((sheet.getAttribute('state') ?? 'visible') !== 'visible') continue
    const path = rels.get(relId(sheet))?.path
    const doc = path ? await zip.xml(path) : null
    const rows: string[][] = []
    let next = 0
    for (const row of all(doc, 'row')) {
      const r = num(row, 'r', next + 1) - 1
      next = r + 1
      if (r >= MAX_ROWS) break
      const cells: string[] = []
      let column = 0
      for (const c of kids(row, 'c')) {
        const ref = c.getAttribute('r')
        const i = ref ? columnOf(ref) : column
        column = i + 1
        const type = c.getAttribute('t')
        const raw = at(c, 'v')?.textContent ?? ''
        let value = raw
        if (type === 's') value = strings[Number(raw)] ?? ''
        else if (type === 'inlineStr') value = all(c, 't').map((t) => t.textContent).join('')
        else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE'
        else if (!type || type === 'n') {
          const v = Number(raw)
          if (raw !== '' && Number.isFinite(v)) value = formats[num(c, 's')]?.(v) ?? String(Number(v.toPrecision(12)))
        }
        if (value !== '' && i >= 0 && i < 702) cells[i] = value
      }
      if (cells.length) rows[r] = cells
    }
    sheets.push({ name: sheet.getAttribute('name') ?? t('fmt.sheet'), rows })
  }
  return sheets
}

function parseCsv(source: string): string[][] {
  const first = source.slice(0, source.indexOf('\n') + 1 || source.length)
  const delimiter = [';', '\t'].reduce((best, d) => (first.split(d).length > first.split(best).length ? d : best), ',')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < source.length && rows.length < MAX_ROWS; i++) {
    const c = source[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (source[i + 1] === '"') cell += source[++i]
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === delimiter) {
      row.push(cell)
      cell = ''
    } else if (c === '\n') {
      row.push(cell.replace(/\r$/, ''))
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell || row.length) rows.push([...row, cell])
  return rows
}

const ROWS_PER_PAGE = 36
const ROW = 24
const NUMBERS = 44
const PAGE_WIDTH = 760

const SHEET_CSS = `
  body { font: 13px/1.3 'Segoe UI', Roboto, sans-serif; }
  table { border-collapse: collapse; table-layout: fixed; }
  td, th { height: ${ROW}px; padding: 0 6px; border: 1px solid #d0d4d9; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  th { background: #f1f3f5; color: #6b7280; font-weight: 500; text-align: center; }
  td.n { text-align: right; font-variant-numeric: tabular-nums; }
`

/** Each sheet as pages of rows; a wide sheet's columns are spread over several. */
function sheetBook(sheets: Sheet[], meta: Meta): TextBook {
  const pages: Page[] = []
  for (const sheet of sheets) {
    const count = sheet.rows.reduce((n, r) => Math.max(n, r?.length ?? 0), 0)
    const widths = Array.from({ length: count }, (_, i) => {
      let longest = 0
      for (let r = 0; r < Math.min(sheet.rows.length, 500); r++) longest = Math.max(longest, sheet.rows[r]?.[i]?.length ?? 0)
      return Math.min(420, Math.max(56, longest * 7 + 16))
    })
    const groups: number[][] = []
    let used = Infinity
    widths.forEach((w, i) => {
      if (used + w > PAGE_WIDTH - NUMBERS) {
        groups.push([])
        used = 0
      }
      groups[groups.length - 1]!.push(i)
      used += w
    })
    let first = true
    for (const columns of groups.length ? groups : [[]]) {
      for (let start = 0; start === 0 || start < sheet.rows.length; start += ROWS_PER_PAGE) {
        const rows = Math.min(ROWS_PER_PAGE, sheet.rows.length - start)
        const width = NUMBERS + columns.reduce((n, i) => n + widths[i]!, 0)
        let body = `<tr><th></th>${columns.map((i) => `<th>${columnName(i)}</th>`).join('')}</tr>`
        for (let r = start; r < start + rows; r++) {
          body += `<tr><th>${r + 1}</th>`
          for (const i of columns) {
            const value = sheet.rows[r]?.[i] ?? ''
            const number = /^-?[\d.,]+%?$/.test(value)
            body += `<td${number ? ' class="n"' : ''}>${esc(value)}</td>`
          }
          body += '</tr>'
        }
        const cols = `<col style="width:${NUMBERS}px">${columns.map((i) => `<col style="width:${widths[i]}px">`).join('')}`
        pages.push({
          html: `<table style="width:${width}px"><colgroup>${cols}</colgroup>${body}</table>`,
          width: Math.max(480, width + 1),
          height: Math.max(360, (rows + 1) * (ROW + 1) + 1),
          label: first ? sheet.name : undefined,
        })
        first = false
      }
    }
  }
  return pagedBook(pages, SHEET_CSS, meta, [])
}

// ---- PowerPoint -------------------------------------------------------------

/** EMUs, the file's unit of length, to CSS pixels. */
const px = (emu: number) => Math.round((emu / 9525) * 100) / 100

interface Theme {
  /** Colour names (accent1, tx1, bg1…) to hex. */
  colors: Map<string, string>
}

/** Darken or lighten a colour, as the file's "luminance" modifiers ask. */
function shade(hex: string, mod: number, off: number): string {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const target = Math.min(1, Math.max(0, l * mod + off))
  const scale = (c: number) => (target <= l ? c * (l ? target / l : 0) : c + (1 - c) * ((target - l) / (1 - l || 1)))
  return [r, g, b].map((c) => Math.round(scale(c) * 255).toString(16).padStart(2, '0')).join('')
}

/** The colour inside an element such as <a:solidFill>, as #rrggbb. */
function colorOf(el: Element | undefined, theme: Theme): string | undefined {
  const c = el && Array.from(el.children).find((x) => /Clr$/.test(x.localName))
  if (!c) return
  let hex =
    c.localName === 'schemeClr'
      ? theme.colors.get(c.getAttribute('val') ?? '')
      : (c.getAttribute(c.localName === 'sysClr' ? 'lastClr' : 'val') ?? undefined)
  if (c.localName === 'prstClr') hex = hex === 'white' ? 'ffffff' : '000000'
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return
  const mod = at(c, 'lumMod')
  const off = at(c, 'lumOff')
  return `#${mod || off ? shade(hex, num(mod, 'val', 100000) / 1e5, num(off, 'val') / 1e5) : hex}`
}

async function readTheme(zip: Zip, master: string): Promise<Theme> {
  const path = linked(await relations(zip, master), 'theme')
  const scheme = all(path ? await zip.xml(path) : null, 'clrScheme')[0]
  const colors = new Map<string, string>()
  for (const entry of scheme ? Array.from(scheme.children) : []) {
    const c = entry.children[0]
    const hex = c?.getAttribute(c.localName === 'sysClr' ? 'lastClr' : 'val')
    if (hex) colors.set(entry.localName, hex)
  }
  const map = all(await zip.xml(master), 'clrMap')[0]
  for (const name of ['bg1', 'tx1', 'bg2', 'tx2']) {
    const fallback = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }[name]!
    const hex = colors.get(map?.getAttribute(name) ?? fallback)
    if (hex) colors.set(name, hex)
  }
  return { colors }
}

/** A slide, its layout or its master. */
interface Layer {
  doc: Document
  rels: Awaited<ReturnType<typeof relations>>
}

const placeholder = (sp: Element) => all(sp, 'ph')[0]
const phKind = (type: string | null | undefined) =>
  type === 'ctrTitle' || type === 'title' ? 'title' : !type || type === 'body' || type === 'subTitle' || type === 'obj' ? 'body' : type

/** The shape on a layout or master that a slide's placeholder takes its place and looks from. */
function inherited(layer: Layer | undefined, ph: Element): Element | undefined {
  const shapes = all(layer?.doc, 'sp').filter(placeholder)
  const idx = ph.getAttribute('idx')
  return (
    (idx ? shapes.find((s) => placeholder(s)!.getAttribute('idx') === idx) : undefined) ??
    shapes.find((s) => phKind(placeholder(s)!.getAttribute('type')) === phKind(ph.getAttribute('type')))
  )
}

interface Box {
  x: number
  y: number
  w: number
  h: number
  turn: number
}

function boxOf(xfrm: Element | undefined): Box | undefined {
  const off = at(xfrm, 'off')
  const ext = at(xfrm, 'ext')
  if (!off || !ext) return
  return { x: num(off, 'x'), y: num(off, 'y'), w: num(ext, 'cx'), h: num(ext, 'cy'), turn: num(xfrm, 'rot') / 60000 }
}

const place = (b: Box) =>
  `left:${px(b.x)}px;top:${px(b.y)}px;width:${px(b.w)}px;height:${px(b.h)}px;${b.turn ? `transform:rotate(${b.turn}deg);` : ''}`

const ALIGN: Record<string, string> = { l: 'left', ctr: 'center', r: 'right', just: 'justify' }

/** The paragraphs of a text body. `levels` give the defaults for a list level, weakest first. */
function paragraphs(body: Element | undefined, levels: (level: number) => (Element | undefined)[], theme: Theme, color: string, scale: number) {
  let numbered = 0
  return kids(body, 'p')
    .map((p) => {
      const pPr = at(p, 'pPr')
      const level = num(pPr, 'lvl')
      const styles = [...levels(level), pPr].filter((s): s is Element => !!s)
      const last = <T>(get: (s: Element) => T | undefined | null) => styles.reduce<T | undefined>((v, s) => get(s) ?? v, undefined)
      const base = styles.map((s) => at(s, 'defRPr')).filter((s): s is Element => !!s)
      const runStyle = (rPr: Element | undefined) => {
        const chain = [...base, rPr].filter((s): s is Element => !!s)
        const get = (name: string) => chain.reduce<string | null>((v, s) => s.getAttribute(name) ?? v, null)
        const fill = chain.reduce<string | undefined>((v, s) => colorOf(at(s, 'solidFill'), theme) ?? v, undefined)
        const size = (Number(get('sz') ?? 1800) / 100) * (4 / 3) * scale
        const bold = ['1', 'true'].includes(get('b') ?? '')
        const italic = ['1', 'true'].includes(get('i') ?? '')
        const underline = !['none', null].includes(get('u'))
        return `font-size:${size.toFixed(1)}px;color:${fill ?? color};${bold ? 'font-weight:700;' : ''}${italic ? 'font-style:italic;' : ''}${underline ? 'text-decoration:underline;' : ''}`
      }
      let html = ''
      for (const run of Array.from(p.children)) {
        if (run.localName === 'br') html += '<br>'
        else if (run.localName === 'r' || run.localName === 'fld')
          html += `<span style="${runStyle(at(run, 'rPr'))}">${esc(at(run, 't')?.textContent ?? '')}</span>`
      }
      const first = runStyle(at(p, 'r', 'rPr') ?? at(p, 'endParaRPr'))
      const bullet = last((s) => Array.from(s.children).find((c) => /^bu(None|Char|AutoNum)$/.test(c.localName)))
      let mark = ''
      if (bullet?.localName === 'buAutoNum') mark = `${++numbered}.`
      else numbered = 0
      if (bullet?.localName === 'buChar') mark = bullet.getAttribute('char') ?? '•'
      const align = ALIGN[last((s) => s.getAttribute('algn')) ?? 'l'] ?? 'left'
      const indent = level * 36
      return (
        `<p style="${first}text-align:${align};margin-left:${indent}px;">` +
        (mark && html ? `<span style="margin-right:0.5em">${esc(mark)}</span>` : '') +
        `${html || '&#8203;'}</p>`
      )
    })
    .join('')
}

const SLIDE_CSS = `
  body { position: relative; font-family: Calibri, Carlito, 'Segoe UI', Roboto, sans-serif; line-height: 1.15; }
  .s { position: absolute; }
  .t { display: flex; flex-direction: column; overflow-wrap: break-word; }
  .t p { margin: 0; white-space: pre-wrap; }
  img.s { display: block; }
  table.s { border-collapse: collapse; table-layout: fixed; }
  table.s td { border: 1px solid #b8bec6; padding: 4px 8px; vertical-align: top; }
  table.s p { margin: 0; }
  .missing { display: grid; place-items: center; border: 1px dashed #aaa; color: #777; font-size: 16px; }
`

async function slideBook(zip: Zip, meta: Meta): Promise<TextBook> {
  const presentation = await zip.xml('ppt/presentation.xml')
  const rels = await relations(zip, 'ppt/presentation.xml')
  const size = all(presentation, 'sldSz')[0]
  const width = Math.round(px(num(size, 'cx', 9144000)))
  const height = Math.round(px(num(size, 'cy', 6858000)))
  const urls: string[] = []
  const pictures = new Map<string, string>()
  const layers = new Map<string, Layer>()

  async function layer(path: string | undefined): Promise<Layer | undefined> {
    if (!path) return
    if (!layers.has(path)) {
      const doc = await zip.xml(path)
      if (!doc) return
      layers.set(path, { doc, rels: await relations(zip, path) })
    }
    return layers.get(path)
  }

  async function picture(from: Layer, blip: Element | undefined): Promise<string | undefined> {
    const path = from.rels.get(relId(blip, 'embed'))?.path
    const ext = path?.split('.').pop()?.toLowerCase() ?? ''
    // Windows metafiles (emf, wmf), which browsers cannot show, are left out.
    const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' }[ext]
    if (!path || !type) return
    if (!pictures.has(path)) {
      const blob = await zip.blob(path, type)
      if (!blob) return
      const url = URL.createObjectURL(blob)
      urls.push(url)
      pictures.set(path, url)
    }
    return pictures.get(path)
  }

  const pages: Page[] = []
  const slides = all(presentation, 'sldId')
  for (const [index, id] of slides.entries()) {
    const slidePath = rels.get(relId(id))?.path
    const slide = await layer(slidePath)
    if (!slide) continue
    const layoutPath = linked(slide.rels, 'slideLayout')
    const layout = await layer(layoutPath)
    const masterPath = layout && linked(layout.rels, 'slideMaster')
    const master = await layer(masterPath)
    const theme: Theme = masterPath ? await readTheme(zip, masterPath) : { colors: new Map() }
    const textStyles = all(master?.doc, 'txStyles')[0]
    let title = ''

    /** `map` moves a box from a group's own coordinates to the slide's. */
    async function draw(tree: Element | undefined, from: Layer, map: (b: Box) => Box, own: boolean): Promise<string> {
      let html = ''
      for (const el of tree ? Array.from(tree.children) : []) {
        const spPr = at(el, 'spPr')
        const ph = el.localName === 'sp' || el.localName === 'pic' ? placeholder(el) : undefined
        // A layout's and master's placeholders only say where the slide's own go.
        if (ph && !own) continue
        const onLayout = ph && inherited(layout, ph)
        const onMaster = ph && inherited(master, ph)
        const xfrm = at(spPr, 'xfrm') ?? at(el, 'xfrm') ?? at(onLayout, 'spPr', 'xfrm') ?? at(onMaster, 'spPr', 'xfrm')

        if (el.localName === 'grpSp') {
          const group = at(el, 'grpSpPr', 'xfrm')
          const outer = boxOf(group)
          const chOff = at(group, 'chOff')
          const chExt = at(group, 'chExt')
          const sx = outer && num(chExt, 'cx') ? outer.w / num(chExt, 'cx') : 1
          const sy = outer && num(chExt, 'cy') ? outer.h / num(chExt, 'cy') : 1
          const inner = (b: Box): Box =>
            outer
              ? map({ ...b, x: outer.x + (b.x - num(chOff, 'x')) * sx, y: outer.y + (b.y - num(chOff, 'y')) * sy, w: b.w * sx, h: b.h * sy })
              : map(b)
          html += await draw(el, from, inner, own)
          continue
        }

        const raw = boxOf(xfrm)
        if (!raw) continue
        const box = map(raw)

        if (el.localName === 'pic') {
          const url = await picture(from, all(el, 'blip')[0])
          if (url) html += `<img class="s" style="${place(box)}" src="${url}" alt="">`
        } else if (el.localName === 'cxnSp') {
          const stroke = colorOf(at(spPr, 'ln', 'solidFill'), theme) ?? colorOf(at(el, 'style', 'lnRef'), theme) ?? '#000000'
          const w = Math.max(1, px(box.w))
          const h = Math.max(1, px(box.h))
          const flipH = xfrm?.getAttribute('flipH') === '1'
          const flipV = xfrm?.getAttribute('flipV') === '1'
          html +=
            `<svg class="s" style="${place(box)}overflow:visible" width="${w}" height="${h}">` +
            `<line x1="${flipH ? w : 0}" y1="${flipV ? h : 0}" x2="${flipH ? 0 : w}" y2="${flipV ? 0 : h}" stroke="${stroke}" stroke-width="${Math.max(1, px(num(at(spPr, 'ln'), 'w', 9525)))}"/></svg>`
        } else if (el.localName === 'graphicFrame') {
          const table = all(el, 'tbl')[0]
          if (!table) {
            html += `<div class="s missing" style="${place(box)}">Chart or diagram, not shown</div>`
            continue
          }
          const cols = kids(at(table, 'tblGrid'), 'gridCol').map((c) => `<col style="width:${px(num(c, 'w'))}px">`)
          const rows = kids(table, 'tr').map((tr) => {
            const cells = kids(tr, 'tc')
              .filter((tc) => !tc.getAttribute('hMerge') && !tc.getAttribute('vMerge'))
              .map((tc) => {
                const fill = colorOf(at(tc, 'tcPr', 'solidFill'), theme)
                const content = paragraphs(at(tc, 'txBody'), () => [], theme, theme.colors.has('tx1') ? `#${theme.colors.get('tx1')}` : '#000', 1)
                return `<td colspan="${num(tc, 'gridSpan', 1)}" rowspan="${num(tc, 'rowSpan', 1)}"${fill ? ` style="background:${fill}"` : ''}>${content}</td>`
              })
            return `<tr style="height:${px(num(tr, 'h'))}px">${cells.join('')}</tr>`
          })
          html += `<table class="s" style="${place(box)}height:auto"><colgroup>${cols.join('')}</colgroup>${rows.join('')}</table>`
        } else if (el.localName === 'sp') {
          const style = at(el, 'style')
          const fill = at(spPr, 'noFill')
            ? undefined
            : (colorOf(at(spPr, 'solidFill'), theme) ??
              colorOf(all(at(spPr, 'gradFill'), 'gs')[0], theme) ??
              (num(at(style, 'fillRef'), 'idx') ? colorOf(at(style, 'fillRef'), theme) : undefined))
          const line = at(spPr, 'ln')
          const border = at(line, 'noFill') ? undefined : colorOf(at(line, 'solidFill'), theme)
          const shape = at(spPr, 'prstGeom')?.getAttribute('prst')
          const looks =
            (fill ? `background:${fill};` : '') +
            (border ? `border:${Math.max(1, px(num(line, 'w', 9525)))}px solid ${border};` : '') +
            (shape === 'ellipse' ? 'border-radius:50%;' : shape === 'roundRect' ? 'border-radius:12px;' : '')

          const body = at(el, 'txBody')
          const kind = ph ? phKind(ph.getAttribute('type')) : undefined
          const styleName = kind === 'title' ? 'titleStyle' : kind === 'body' ? 'bodyStyle' : 'otherStyle'
          const levels = (level: number) =>
            [
              // The master's text styles are for placeholders; another shape keeps the colour of its own style.
              ph ? at(textStyles, styleName) : undefined,
              at(onMaster, 'txBody', 'lstStyle'),
              at(onLayout, 'txBody', 'lstStyle'),
              at(body, 'lstStyle'),
            ].map((s) => at(s, `lvl${level + 1}pPr`))
          const bodies = [onMaster, onLayout, el].map((s) => at(s, 'txBody', 'bodyPr'))
          const prop = (name: string) => bodies.reduce<string | null>((v, b) => b?.getAttribute(name) ?? v, null)
          const anchor = { ctr: 'center', b: 'flex-end' }[prop('anchor') ?? ''] ?? 'flex-start'
          const padding = ['tIns', 'rIns', 'bIns', 'lIns'].map((n, i) => `${px(Number(prop(n) ?? (i % 2 ? 91440 : 45720)))}px`).join(' ')
          const scale = num(at(body, 'bodyPr', 'normAutofit'), 'fontScale', 100000) / 1e5
          const color =
            colorOf(at(style, 'fontRef'), theme) ?? (theme.colors.has('tx1') ? `#${theme.colors.get('tx1')}` : '#000000')
          const words = all(body, 't').map((t) => t.textContent).join('').trim()
          if (kind === 'title' && own && !title) title = words
          if (!words && !fill && !border) continue
          const content = words ? paragraphs(body, levels, theme, color, scale) : ''
          html += `<div class="s t" style="${place(box)}${looks}justify-content:${anchor};padding:${padding}">${content}</div>`
        }
      }
      return html
    }

    let background = theme.colors.has('bg1') ? `#${theme.colors.get('bg1')}` : '#ffffff'
    for (const from of [slide, layout, master]) {
      const bg = from && all(from.doc, 'bg')[0]
      if (!from || !bg) continue
      const bgPr = at(bg, 'bgPr')
      const url = await picture(from, all(at(bgPr, 'blipFill'), 'blip')[0])
      const color =
        colorOf(at(bgPr, 'solidFill'), theme) ?? colorOf(all(at(bgPr, 'gradFill'), 'gs')[0], theme) ?? colorOf(at(bg, 'bgRef'), theme)
      if (url) background = `url(${url}) center / 100% 100%`
      else if (color) background = color
      break
    }

    const same = (b: Box) => b
    const shows = (from: Layer | undefined) => from?.doc.documentElement.getAttribute('showMasterSp') !== '0'
    const tree = (from: Layer) => all(from.doc, 'spTree')[0]
    let html = ''
    if (master && shows(slide) && shows(layout)) html += await draw(tree(master), master, same, false)
    if (layout && shows(slide)) html += await draw(tree(layout), layout, same, false)
    html += await draw(tree(slide), slide, same, true)

    pages.push({
      html: `<div style="position:absolute;inset:0;background:${background}"></div>${html}`,
      width,
      height,
      label: title ? `${index + 1}. ${title}` : t('fmt.slide', { n: index + 1 }),
    })
  }
  return pagedBook(pages, SLIDE_CSS, meta, urls)
}
