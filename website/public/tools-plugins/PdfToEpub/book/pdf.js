// Builds a searchable PDF with an invisible Unicode OCR text layer (rendering mode 3).
// Prefers a lossless incremental update onto the original PDF bytes (keeping original page images, vector text, links
// and outlines untouched), and falls back to a clean rebuilt PDF when the original is encrypted or cannot be patched.

import { shareIn } from '../read/box.js'
import { breathe } from '../read/breathe.js'
import { bytesOf } from '../read/canvas.js'
import { ordered } from '../read/order.js'
import { piecesOf } from '../read/pieces.js'
import { textOf } from '../read/spans.js'
import { makeFont, pdfString, widthOfChar, xmpOf } from './font.js'
import { QUALITY } from './images.js'
import { concat, flate, patchPdf } from './pdfParse.js'

const encoder = new TextEncoder()
const fmt = (n) => (Math.abs(n) < 1e-6 ? '0' : Number(n.toFixed(4)).toString())

const mul = (a, b) => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]

function invert([a, b, c, d, e, f]) {
  const det = a * d - b * c
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

/** Inverse of the deskew rotation applied in read/pdf.js: maps straightened OCR viewport back to un-tilted viewport. */
function unTilt(tilt, cx, cy) {
  if (!tilt) return [1, 0, 0, 1, 0, 0]
  const rad = (tilt * Math.PI) / 180
  const [c, s] = [Math.cos(rad), Math.sin(rad)]
  return [c, s, -s, c, cx - cx * c + cy * s, cy - cx * s - cy * c]
}

// ---- Preparing runs (column reading order + user-edited blocks)

const cleanText = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const compact = (s) => cleanText(s).replace(/\s+/g, '')

/** Synthesize word-level runs laid out neatly inside a block's bounding box when the reader edited or added its text. */
function runsForBlock(b, body) {
  const raw =
    b.type === 'table'
      ? (b.rows ?? []).map((row) => row.map((c) => cleanText(textOf(c.spans))).filter(Boolean).join(' ')).filter(Boolean).join('\n')
      : b.spans
        ? textOf(b.spans)
        : ''
  const trimmed = raw.trim()
  if (!trimmed || b.x0 === undefined || b.x1 <= b.x0 || b.y1 <= b.y0) return []
  const explicit = trimmed.split('\n').map(cleanText).filter(Boolean)
  let lines = explicit
  if (explicit.length === 1) {
    const words = explicit[0].split(' ')
    const target = Math.max(1, Math.min(words.length, Math.round((b.y1 - b.y0) / Math.max(6, body * 1.3))))
    if (target > 1) {
      const perLine = explicit[0].length / target
      lines = []
      let cur = []
      let len = 0
      for (const w of words) {
        if (cur.length && len + 1 + w.length > perLine * 1.15 && lines.length < target - 1) {
          lines.push(cur.join(' '))
          cur = []
          len = 0
        }
        cur.push(w)
        len += (cur.length > 1 ? 1 : 0) + w.length
      }
      if (cur.length) lines.push(cur.join(' '))
    }
  }
  const lineH = (b.y1 - b.y0) / lines.length
  const size = Math.max(4, Math.min(lineH * 0.82, b.type === 'heading' ? Math.max(body, b.size ?? body) : body))
  const out = []
  lines.forEach((line, li) => {
    const words = line.split(' ').filter(Boolean)
    if (!words.length) return
    const y = b.y0 + (li + 0.8) * lineH
    const weights = words.map((w) => [...w].reduce((s, c) => s + widthOfChar(c), 0))
    const gapW = 250
    const total = weights.reduce((a, c) => a + c, 0) + Math.max(0, words.length - 1) * gapW
    const boxW = b.x1 - b.x0
    let cursor = b.x0
    words.forEach((text, wi) => {
      const w = (weights[wi] / Math.max(1, total)) * boxW
      out.push({ text, x0: cursor, x1: cursor + w, y, size, spaced: wi > 0 })
      cursor += w + (gapW / Math.max(1, total)) * boxW
    })
  })
  return out
}

/** Combine scan runs and user-edited blocks so unchanged blocks keep word-accurate boxes and edits are reflected. */
export function runsForEdited(blocks, scanRuns, marginRuns, body) {
  const out = []
  const used = new Set()
  const runBox = (r) => ({ x0: r.x0, y0: r.y - r.size * 0.8, x1: r.x1, y1: r.y + r.size * 0.2 })
  for (const b of blocks) {
    if (b.from || b.type === 'picture' || b.x0 === undefined) continue
    const blockText =
      b.type === 'table'
        ? (b.rows ?? []).flat().map((c) => textOf(c.spans)).join(' ')
        : b.spans
          ? textOf(b.spans)
          : ''
    const inside = scanRuns.filter((r) => !used.has(r) && shareIn(runBox(r), b) > 0.5)
    if (inside.length && compact(inside.map((r) => r.text).join(' ')) === compact(blockText)) {
      for (const r of inside) used.add(r)
      out.push(...inside)
    } else {
      out.push(...runsForBlock(b, body))
    }
  }
  for (const r of marginRuns) {
    if (!used.has(r) && !blocks.some((b) => !b.from && b.x0 !== undefined && shareIn(runBox(r), b) > 0.5)) out.push(r)
  }
  return out
}

/** Blocks newly added via "Read its words" on a native text page (no overlap with existing native text). */
export function runsForAdded(blocks, nativeRuns, body) {
  const out = []
  const runBox = (r) => ({ x0: r.x0, y0: r.y - r.size * 0.8, x1: r.x1, y1: r.y + r.size * 0.2 })
  for (const b of blocks) {
    if (b.from || b.type === 'picture' || b.x0 === undefined || !String(b.id ?? '').includes('-x')) continue
    const hasNative = nativeRuns.some((r) => shareIn(runBox(r), b) > 0.5)
    if (!hasNative) out.push(...runsForBlock(b, body))
  }
  return out
}

/** Group word runs into column-ordered lines using the plugin's own layout order. */
function linesFromRuns(runs, body) {
  const valid = runs.filter((r) => r.text && r.text.trim() && r.x1 > r.x0)
  if (!valid.length) return []
  const pieces = piecesOf(valid, 1.9)
  return ordered(pieces, body || 11).flat().map((piece) => piece.runs)
}

/** Build the invisible PDF text operator stream (rendering mode 3) for a page's column-ordered lines. */
function ocrStreamOf(lines, font, toPdf) {
  if (!lines.length) return ''
  const out = ['q\nBT\n3 Tr\n']
  const space = font.encode(' ')
  let curSize = 0
  let curTz = 0
  const setSize = (size) => {
    const s = Number(size.toFixed(2))
    if (s !== curSize) {
      curSize = s
      out.push(`/RaOcrF0 ${s} Tf\n`)
    }
  }
  const setTz = (tz) => {
    const t = Number(tz.toFixed(1))
    if (t !== curTz) {
      curTz = t
      out.push(`${t} Tz\n`)
    }
  }
  const place = (x, y) => {
    const m = mul(toPdf, [1, 0, 0, -1, x, y])
    out.push(`${fmt(m[0])} ${fmt(m[1])} ${fmt(m[2])} ${fmt(m[3])} ${fmt(m[4])} ${fmt(m[5])} Tm\n`)
  }

  for (const line of lines) {
    const runs = line.filter((r) => r.text && r.text.trim())
    if (!runs.length) continue
    // Split a line only where baseline or font size changes (e.g. a raised footnote mark); keeping all words on a
    // baseline in one TJ with a single Tz keeps spaces intact in pdf.js even on tilted pages.
    const segs = []
    for (const r of runs) {
      const size = Math.max(1, r.size || 10)
      const prev = segs.at(-1)
      if (prev && Math.abs(prev.size - size) < 0.25 && Math.abs(prev.y - r.y) < size * 0.15) prev.runs.push(r)
      else segs.push({ size, y: r.y, runs: [r] })
    }
    for (const seg of segs) {
      const { size, y, runs: words } = seg
      const encoded = words.map((r) => ({ r, ...font.encode(r.text.trim()) }))
      const sumW = encoded.reduce((s, e) => s + Math.max(0.5, e.r.x1 - e.r.x0), 0)
      const sumEm = encoded.reduce((s, e) => s + Math.max(0.05, e.emWidth), 0)
      const tz = Math.min(800, Math.max(10, (sumW / (sumEm * size)) * 100))
      const unit = size * (tz / 100)
      setSize(size)
      setTz(tz)
      place(words[0].x0, y)
      const tj = []
      let curX = words[0].x0
      for (let i = 0; i < encoded.length; i++) {
        const { r, hex, emWidth } = encoded[i]
        const dx = r.x0 - curX
        if (i > 0 && Math.abs(dx) > 0.05) {
          // Positive TJ value moves left, negative moves right (PDF 1.7 §9.4.3).
          const adj = Math.round((-dx / unit) * 1000)
          if (adj) tj.push(String(adj))
          curX += (-adj / 1000) * unit
        }
        tj.push(hex)
        curX += emWidth * unit
        const next = encoded[i + 1]?.r
        if (next && (next.spaced || next.x0 - r.x1 > size * 0.15)) {
          tj.push(space.hex)
          curX += space.emWidth * unit
        }
      }
      out.push(`[${tj.join(' ')}] TJ\n`)
    }
  }
  out.push('ET\nQ\n')
  return out.join('')
}

/** Render one page to JPEG bytes at the requested quality (for clean rebuild or replacing a re-OCRed page). */
async function renderJpeg(pdf, number, { turn, tilt }, quality) {
  const view = await pdf.view(number, turn)
  const scale = Math.min(quality.scale, quality.most / Math.max(view.width, 1))
  const canvas = await pdf.draw(number, { scale, turn, tilt })
  const [pxWidth, pxHeight] = [canvas.width, canvas.height]
  const bytes = await bytesOf(canvas, 'image/jpeg', 0.85)
  canvas.width = 0
  return { bytes, pxWidth, pxHeight, width: view.width, height: view.height }
}

// ---- Clean PDF rebuild fallback (encrypted or unpatchable PDFs)

async function rebuildPdf(pdf, plan, { progress, stopped }) {
  const quality = QUALITY[plan.about.quality] ?? QUALITY.standard
  const kept = plan.pages.filter((p) => !p.skip)
  if (!kept.length) return null

  const allLines = new Map()
  const texts = []
  for (const p of kept) {
    const lines = linesFromRuns(p.runs.length ? p.runs : p.fallbackRuns ?? [], plan.body)
    allLines.set(p.number, lines)
    for (const line of lines) for (const r of line) texts.push(r.text)
  }
  const font = texts.length ? makeFont(texts) : null

  let nextObj = 3 // 1 = Catalog, 2 = Pages
  const alloc = () => nextObj++
  const objects = new Map()
  const setRaw = (num, text) => objects.set(num, encoder.encode(text))
  const setStream = async (num, dictPairs, data, compress = true) => {
    const packed = compress ? await flate(data) : null
    const body = packed && packed.length < data.length ? packed : data
    const filter = body === packed ? ' /Filter /FlateDecode' : ''
    const head = `<< ${dictPairs}${filter} /Length ${body.length} >>\nstream\n`
    objects.set(num, concat([encoder.encode(head), body, encoder.encode('\nendstream')]))
  }

  let fontNum = 0
  if (font) {
    const ttfNum = alloc()
    const descNum = alloc()
    const cidNum = alloc()
    const uniNum = alloc()
    fontNum = alloc()
    await setStream(ttfNum, `/Length1 ${font.ttf.length}`, font.ttf)
    setRaw(
      descNum,
      `<< /Type /FontDescriptor /FontName /AAAAAA+GlyphLessFont /Flags 4 /FontBBox [0 -200 1000 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 ${ttfNum} 0 R >>`,
    )
    setRaw(
      cidNum,
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /AAAAAA+GlyphLessFont /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descNum} 0 R /DW 500 /W ${font.widths} /CIDToGIDMap /Identity >>`,
    )
    await setStream(uniNum, '', font.toUnicode)
    setRaw(
      fontNum,
      `<< /Type /Font /Subtype /Type0 /BaseFont /AAAAAA+GlyphLessFont /Encoding /Identity-H /DescendantFonts [${cidNum} 0 R] /ToUnicode ${uniNum} 0 R >>`,
    )
  }

  // Reserve page object numbers up front so internal links and outline destinations can point to them.
  const pageNumOf = new Map(kept.map((p) => [p.number, alloc()]))
  const pageHeightOf = new Map()
  const rendered = []
  for (let i = 0; i < kept.length; i++) {
    if (stopped()) return null
    const p = kept[i]
    const img = await renderJpeg(pdf, p.number, { turn: p.turn, tilt: p.tilt }, quality)
    pageHeightOf.set(p.number, img.height)
    rendered.push({ p, img })
    progress(((i + 1) / kept.length) * 0.92)
    await breathe()
  }

  for (const { p, img } of rendered) {
    if (stopped()) return null
    const imgNum = alloc()
    await setStream(
      imgNum,
      `/Type /XObject /Subtype /Image /Width ${img.pxWidth} /Height ${img.pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      img.bytes,
      false,
    )
    const toPdf = [1, 0, 0, -1, 0, img.height]
    const ocr = font ? ocrStreamOf(allLines.get(p.number), font, toPdf) : ''
    const draw = `q\n${img.width.toFixed(3)} 0 0 ${img.height.toFixed(3)} 0 0 cm\n/Im0 Do\nQ\n`
    const contentNum = alloc()
    await setStream(contentNum, '', encoder.encode(ocr + draw))

    // Preserve hyperlinks on native text pages when rebuilding.
    const annotRefs = []
    for (const link of p.links ?? []) {
      const rect = `[${fmt(link.x0)} ${fmt(img.height - link.y1)} ${fmt(link.x1)} ${fmt(img.height - link.y0)}]`
      if (link.url) {
        const aNum = alloc()
        setRaw(aNum, `<< /Type /Annot /Subtype /Link /Rect ${rect} /Border [0 0 0] /A << /S /URI /URI ${pdfString(link.url)} >> >>`)
        annotRefs.push(`${aNum} 0 R`)
      } else if (link.to?.page && pageNumOf.has(link.to.page)) {
        const aNum = alloc()
        const th = pageHeightOf.get(link.to.page)
        const ty = link.to.y ? fmt(th - link.to.y) : 'null'
        const tx = link.to.x != null ? fmt(link.to.x) : 'null'
        setRaw(aNum, `<< /Type /Annot /Subtype /Link /Rect ${rect} /Border [0 0 0] /Dest [${pageNumOf.get(link.to.page)} 0 R /XYZ ${tx} ${ty} null] >>`)
        annotRefs.push(`${aNum} 0 R`)
      }
    }

    const fontPart = fontNum ? ` /Font << /RaOcrF0 ${fontNum} 0 R >>` : ''
    const annotsPart = annotRefs.length ? ` /Annots [${annotRefs.join(' ')}]` : ''
    setRaw(
      pageNumOf.get(p.number),
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${img.width.toFixed(3)} ${img.height.toFixed(3)}] /Resources << /XObject << /Im0 ${imgNum} 0 R >>${fontPart} >> /Contents ${contentNum} 0 R${annotsPart} >>`,
    )
  }

  // Optional outline (PDF bookmarks)
  let outlineNum = 0
  const validOutline = (plan.outline ?? []).filter((o) => o.title && pageNumOf.has(o.page))
  if (validOutline.length) {
    outlineNum = alloc()
    const itemNums = validOutline.map(() => alloc())
    validOutline.forEach((o, i) => {
      const th = pageHeightOf.get(o.page)
      const ty = o.y ? fmt(th - o.y) : 'null'
      const prev = i > 0 ? ` /Prev ${itemNums[i - 1]} 0 R` : ''
      const next = i + 1 < validOutline.length ? ` /Next ${itemNums[i + 1]} 0 R` : ''
      setRaw(
        itemNums[i],
        `<< /Title ${pdfString(o.title)} /Parent ${outlineNum} 0 R${prev}${next} /Dest [${pageNumOf.get(o.page)} 0 R /XYZ null ${ty} null] >>`,
      )
    })
    setRaw(outlineNum, `<< /Type /Outlines /First ${itemNums[0]} 0 R /Last ${itemNums.at(-1)} 0 R /Count ${itemNums.length} >>`)
  }

  const xmpNum = alloc()
  await setStream(xmpNum, '/Type /Metadata /Subtype /XML', encoder.encode(xmpOf(plan.about)), false)
  const infoNum = alloc()
  const infoParts = [
    plan.about.title && `/Title ${pdfString(plan.about.title)}`,
    plan.about.author && `/Author ${pdfString(plan.about.author)}`,
    `/Producer ${pdfString('Readahead')}`,
  ].filter(Boolean)
  setRaw(infoNum, `<< ${infoParts.join(' ')} >>`)

  const langPart = plan.about.language ? ` /Lang ${pdfString(plan.about.language)}` : ''
  const outPart = outlineNum ? ` /Outlines ${outlineNum} 0 R` : ''
  setRaw(1, `<< /Type /Catalog /Pages 2 0 R /Metadata ${xmpNum} 0 R${langPart}${outPart} >>`)
  setRaw(2, `<< /Type /Pages /Kids [${kept.map((p) => `${pageNumOf.get(p.number)} 0 R`).join(' ')}] /Count ${kept.length} >>`)

  // Assemble PDF file
  const header = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])
  const parts = [header]
  let pos = header.length
  const offsets = new Array(nextObj)
  for (let num = 1; num < nextObj; num++) {
    offsets[num] = pos
    const head = encoder.encode(`${num} 0 obj\n`)
    const body = objects.get(num)
    const tail = encoder.encode('\nendobj\n')
    parts.push(head, body, tail)
    pos += head.length + body.length + tail.length
  }
  const xrefPos = pos
  const xref = [`xref\n0 ${nextObj}\n0000000000 65535 f \n`]
  for (let num = 1; num < nextObj; num++) xref.push(`${String(offsets[num]).padStart(10, '0')} 00000 n \n`)
  xref.push(`trailer\n<< /Size ${nextObj} /Root 1 0 R /Info ${infoNum} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`)
  parts.push(encoder.encode(xref.join('')))
  progress(1)
  return concat(parts)
}

// ---- Orchestrator

const safeName = (title) => title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Book'

/**
 * Build a searchable PDF from `pdf` (read/pdf.js) and `plan`:
 * { pages: [{ number, skip, turn, tilt, replace, runs, fallbackRuns, links }], outline, body, about }.
 * Gives back { name, bytes }, or null if stopped.
 */
export async function buildPdf(pdf, plan, { progress = () => {}, stopped = () => false } = {}) {
  const quality = QUALITY[plan.about.quality] ?? QUALITY.standard
  const kept = plan.pages.filter((p) => !p.skip)
  if (!kept.length) throw new Error('There are no pages left to save')

  // Prepare OCR text lines for every page that adds or replaces an OCR layer.
  const linesByPage = new Map()
  const texts = []
  for (const p of kept) {
    if (!p.runs.length) continue
    const lines = linesFromRuns(p.runs, plan.body)
    linesByPage.set(p.number, lines)
    for (const line of lines) for (const r of line) texts.push(r.text)
  }
  const font = texts.length ? makeFont(texts) : null

  // Try lossless incremental patch first.
  let patched = null
  try {
    const original = await pdf.file.getData()
    if (stopped()) return null
    const patchPages = []
    for (let i = 0; i < plan.pages.length; i++) {
      if (stopped()) return null
      const p = plan.pages[i]
      if (p.skip) {
        patchPages.push({ number: p.number, skip: true })
        continue
      }
      const lines = linesByPage.get(p.number) ?? []
      let replace = null
      let ocrStream = ''
      if (p.replace) {
        replace = await renderJpeg(pdf, p.number, { turn: p.turn, tilt: p.tilt }, quality)
        if (lines.length && font) ocrStream = ocrStreamOf(lines, font, [1, 0, 0, -1, 0, replace.height])
      } else if (lines.length && font) {
        const view = await pdf.view(p.number, p.turn)
        const toPdf = mul(invert(view.transform), unTilt(p.tilt, view.width / 2, view.height / 2))
        ocrStream = ocrStreamOf(lines, font, toPdf)
      }
      patchPages.push({ number: p.number, skip: false, turn: p.turn, replace, ocrStream })
      progress(((i + 1) / plan.pages.length) * 0.8)
      await breathe()
    }
    if (stopped()) return null
    patched = await patchPdf(original, { pages: patchPages, font, about: plan.about })
  } catch (e) {
    console.warn('Lossless PDF patch fell back to rebuild:', e)
  }

  if (stopped()) return null
  const bytes = patched ?? (await rebuildPdf(pdf, plan, { progress, stopped }))
  if (!bytes || stopped()) return null
  progress(1)
  return { name: `${safeName(plan.about.title)}.pdf`, bytes }
}
