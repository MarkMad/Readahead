// Reads an existing PDF's cross-reference table and page tree, and appends a lossless incremental update (new OCR text
// streams, updated /Rotate, skipped pages, and metadata) while keeping the original pages and images byte-for-byte.
// Returns null for encrypted or unusual PDFs so book/pdf.js can fall back to a clean rebuild.

import { pdfString, xmpOf } from './font.js'

const encoder = new TextEncoder()

/** Compress bytes with zlib (PDF /FlateDecode), or return null if CompressionStream is unavailable. */
export async function flate(bytes) {
  if (typeof CompressionStream === 'undefined') return null
  try {
    const out = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
    return new Uint8Array(await new Response(out).arrayBuffer())
  } catch {
    return null
  }
}

async function inflate(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('No DecompressionStream')
  const run = async (algo, data) => {
    const out = new Blob([data]).stream().pipeThrough(new DecompressionStream(algo))
    return new Uint8Array(await new Response(out).arrayBuffer())
  }
  try {
    return await run('deflate', bytes)
  } catch {
    // Some PDFs include trailing bytes after the zlib stream or skip the Adler32 checksum: strip the 2-byte header.
    if (bytes.length > 2 && (bytes[0] & 0x0f) === 8 && ((bytes[0] << 8) | bytes[1]) % 31 === 0) {
      const start = bytes[1] & 0x20 ? 6 : 2
      return run('deflate-raw', bytes.subarray(start))
    }
    throw new Error('Could not inflate PDF stream')
  }
}

/** Undo PDF FlateDecode /Predictor (PNG 10..15 or TIFF 2) used by /Type /XRef and /ObjStm streams. */
function unpredict(data, parms) {
  const predictor = parms?.get('Predictor')?.value ?? 1
  if (predictor <= 1) return data
  const colors = parms?.get('Colors')?.value ?? 1
  const bits = parms?.get('BitsPerComponent')?.value ?? 8
  const columns = parms?.get('Columns')?.value ?? 1
  const bpp = Math.max(1, Math.ceil((colors * bits) / 8))
  const row = Math.ceil((columns * colors * bits) / 8)
  if (predictor === 2 && bits === 8) {
    const out = data.slice()
    for (let off = 0; off + row <= out.length; off += row) {
      for (let i = bpp; i < row; i++) out[off + i] = (out[off + i] + out[off + i - bpp]) & 0xff
    }
    return out
  }
  if (predictor >= 10 && predictor <= 15) {
    const stride = row + 1
    const rows = Math.floor(data.length / stride)
    const out = new Uint8Array(rows * row)
    let prev = new Uint8Array(row)
    for (let r = 0; r < rows; r++) {
      const filter = data[r * stride]
      const src = r * stride + 1
      const dst = r * row
      for (let i = 0; i < row; i++) {
        const x = data[src + i]
        const a = i >= bpp ? out[dst + i - bpp] : 0
        const b = prev[i]
        const c = i >= bpp ? prev[i - bpp] : 0
        let v = x
        if (filter === 1) v = (x + a) & 0xff
        else if (filter === 2) v = (x + b) & 0xff
        else if (filter === 3) v = (x + ((a + b) >> 1)) & 0xff
        else if (filter === 4) {
          const p = a + b - c
          const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
          v = (x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff
        }
        out[dst + i] = v
      }
      prev = out.subarray(dst, dst + row)
    }
    return out
  }
  throw new Error(`Unsupported PDF predictor ${predictor}`)
}

// ---- Low-level PDF tokenizer & value AST

const isSpace = (b) => b === 0 || b === 9 || b === 10 || b === 12 || b === 13 || b === 32
const isDelim = (b) => b === 40 || b === 41 || b === 60 || b === 62 || b === 91 || b === 93 || b === 123 || b === 125 || b === 47 || b === 37

function ascii(bytes, from, to) {
  let out = ''
  for (let i = from; i < to; i++) out += String.fromCharCode(bytes[i])
  return out
}

function skipWs(bytes, s) {
  const n = bytes.length
  while (s.p < n) {
    const b = bytes[s.p]
    if (isSpace(b)) s.p++
    else if (b === 37) {
      while (s.p < n && bytes[s.p] !== 10 && bytes[s.p] !== 13) s.p++
    } else break
  }
}

function readToken(bytes, s) {
  skipWs(bytes, s)
  const start = s.p
  const n = bytes.length
  if (start >= n) return null
  while (s.p < n && !isSpace(bytes[s.p]) && !isDelim(bytes[s.p])) s.p++
  return ascii(bytes, start, s.p)
}

function readValue(bytes, s) {
  skipWs(bytes, s)
  const n = bytes.length
  if (s.p >= n) return null
  const b = bytes[s.p]

  // Literal string (...)
  if (b === 40) {
    s.p++
    const start = s.p
    let depth = 1
    while (s.p < n && depth > 0) {
      const c = bytes[s.p++]
      if (c === 92) s.p++ // skip escaped byte
      else if (c === 40) depth++
      else if (c === 41) depth--
    }
    return { type: 'str', raw: bytes.subarray(start, s.p - 1) }
  }

  // Dictionary << ... >> or hex string <...>
  if (b === 60) {
    if (bytes[s.p + 1] === 60) {
      s.p += 2
      const entries = new Map()
      while (s.p < n) {
        skipWs(bytes, s)
        if (bytes[s.p] === 62 && bytes[s.p + 1] === 62) {
          s.p += 2
          return { type: 'dict', entries }
        }
        const key = readValue(bytes, s)
        if (!key || key.type !== 'name') throw new Error('Expected dictionary key')
        const val = readValue(bytes, s)
        if (!val) throw new Error('Expected dictionary value')
        entries.set(key.value, val)
      }
      throw new Error('Unterminated dictionary')
    }
    s.p++
    const start = s.p
    while (s.p < n && bytes[s.p] !== 62) s.p++
    const raw = ascii(bytes, start, s.p)
    if (bytes[s.p] === 62) s.p++
    return { type: 'hex', raw }
  }

  // Array [ ... ]
  if (b === 91) {
    s.p++
    const items = []
    while (s.p < n) {
      skipWs(bytes, s)
      if (bytes[s.p] === 93) {
        s.p++
        return { type: 'array', items }
      }
      const item = readValue(bytes, s)
      if (!item) throw new Error('Unterminated array')
      items.push(item)
    }
    throw new Error('Unterminated array')
  }

  // Name /...
  if (b === 47) {
    s.p++
    const start = s.p
    while (s.p < n && !isSpace(bytes[s.p]) && !isDelim(bytes[s.p])) s.p++
    return { type: 'name', value: ascii(bytes, start, s.p) }
  }

  // Keyword, boolean, null, number, or indirect reference (N G R)
  const tok = readToken(bytes, s)
  if (!tok) return null
  if (tok === 'true' || tok === 'false') return { type: 'bool', value: tok === 'true' }
  if (tok === 'null') return { type: 'null' }
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) {
    const val = Number(tok)
    if (/^\d+$/.test(tok)) {
      const saved = s.p
      const gen = readToken(bytes, s)
      const r = gen && /^\d+$/.test(gen) ? readToken(bytes, s) : null
      if (r === 'R') return { type: 'ref', num: val, gen: Number(gen) }
      s.p = saved
    }
    return { type: 'num', raw: tok, value: val }
  }
  return { type: 'kw', value: tok }
}

/** Serialize any AST value back into exact PDF bytes (preserves raw literal string bytes). */
function writeValue(val, chunks) {
  const push = (str) => chunks.push(encoder.encode(str))
  switch (val.type) {
    case 'null':
      return push('null')
    case 'bool':
      return push(val.value ? 'true' : 'false')
    case 'num':
      return push(val.raw ?? String(val.value))
    case 'name':
      return push(`/${val.value}`)
    case 'ref':
      return push(`${val.num} ${val.gen} R`)
    case 'hex':
      return push(`<${val.raw}>`)
    case 'str':
      chunks.push(new Uint8Array([40]), val.raw, new Uint8Array([41]))
      return
    case 'raw':
      return push(val.text)
    case 'array':
      push('[')
      val.items.forEach((item, i) => {
        if (i) push(' ')
        writeValue(item, chunks)
      })
      return push(']')
    case 'dict':
      push('<<')
      for (const [k, v] of val.entries) {
        push(` /${k} `)
        writeValue(v, chunks)
      }
      return push(' >>')
    default:
      throw new Error(`Cannot serialize PDF value ${val.type}`)
  }
}

export function concat(parts) {
  let len = 0
  for (const p of parts) len += p.length
  const out = new Uint8Array(len)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const numVal = (n) => ({ type: 'num', raw: String(n), value: n })
const refVal = (num, gen = 0) => ({ type: 'ref', num, gen })
const nameVal = (value) => ({ type: 'name', value })
const rawVal = (text) => ({ type: 'raw', text })
const cloneDict = (d) => ({ type: 'dict', entries: new Map(d.entries) })

function findLastAscii(bytes, needle, from, to) {
  const m = needle.length
  outer: for (let i = Math.min(to, bytes.length - m); i >= from; i--) {
    for (let j = 0; j < m; j++) if (bytes[i + j] !== needle.charCodeAt(j)) continue outer
    return i
  }
  return -1
}

function findFirstAscii(bytes, needle, from, to) {
  const m = needle.length
  outer: for (let i = from; i <= Math.min(to, bytes.length - m); i++) {
    for (let j = 0; j < m; j++) if (bytes[i + j] !== needle.charCodeAt(j)) continue outer
    return i
  }
  return -1
}

/** Read an integer of `w` big-endian bytes (0..6 bytes). */
function readBE(bytes, at, w) {
  let v = 0
  for (let i = 0; i < w; i++) v = v * 256 + bytes[at + i]
  return v
}

// ---- Document parser

async function parsePdf(bytes) {
  const header = findFirstAscii(bytes, '%PDF-', 0, Math.min(1024, bytes.length))
  if (header < 0) return null
  const tailFrom = Math.max(header, bytes.length - 4096)
  const startxrefAt = findLastAscii(bytes, 'startxref', tailFrom, bytes.length)
  if (startxrefAt < 0) return null
  const s = { p: startxrefAt + 9 }
  const startXref = Number(readToken(bytes, s))
  if (!Number.isFinite(startXref) || startXref < 0) return null

  const xref = new Map()
  const visited = new Set()
  let trailer = null
  let isXrefStream = false

  async function readIndirectAt(offset) {
    const st = { p: header + offset }
    const num = Number(readToken(bytes, st))
    const gen = Number(readToken(bytes, st))
    if (readToken(bytes, st) !== 'obj') throw new Error('Expected obj')
    const value = readValue(bytes, st)
    let stream = null
    const saved = st.p
    if (value?.type === 'dict' && readToken(bytes, st) === 'stream') {
      if (bytes[st.p] === 13 && bytes[st.p + 1] === 10) st.p += 2
      else if (bytes[st.p] === 10 || bytes[st.p] === 13) st.p += 1
      const lenVal = await deref(value.entries.get('Length'))
      const len = lenVal?.value
      if (!Number.isFinite(len) || len < 0 || st.p + len > bytes.length) throw new Error('Bad stream length')
      stream = bytes.subarray(st.p, st.p + len)
    } else st.p = saved
    return { num, gen, value, stream }
  }

  async function decodeStream(dict, raw) {
    const f = await deref(dict.entries.get('Filter'))
    const filters = !f ? [] : f.type === 'array' ? f.items.map((x) => x.value) : f.type === 'name' ? [f.value] : null
    if (!filters) throw new Error('Unsupported filter')
    let data = raw
    const dp = await deref(dict.entries.get('DecodeParms'))
    for (let i = 0; i < filters.length; i++) {
      if (filters[i] !== 'FlateDecode') throw new Error(`Unsupported filter ${filters[i]}`)
      const parmsVal = dp?.type === 'array' ? await deref(dp.items[i]) : dp
      data = unpredict(await inflate(data), parmsVal?.type === 'dict' ? parmsVal.entries : null)
    }
    return data
  }

  async function loadXref(offset, first) {
    if (visited.has(offset)) return
    visited.add(offset)
    const st = { p: header + offset }
    skipWs(bytes, st)
    const peek = ascii(bytes, st.p, st.p + 4)
    if (peek === 'xref') {
      st.p += 4
      while (true) {
        const tok = readToken(bytes, st)
        if (!tok || tok === 'trailer') break
        const start = Number(tok)
        const count = Number(readToken(bytes, st))
        if (!Number.isFinite(start) || !Number.isFinite(count)) throw new Error('Bad xref subsection')
        for (let i = 0; i < count; i++) {
          const off = Number(readToken(bytes, st))
          const gen = Number(readToken(bytes, st))
          const flag = readToken(bytes, st)
          const num = start + i
          if (!xref.has(num)) xref.set(num, flag === 'n' ? { kind: 1, offset: off, gen } : { kind: 0, gen })
        }
      }
      const tr = readValue(bytes, st)
      if (tr?.type !== 'dict') throw new Error('Bad trailer')
      if (first) trailer = tr
      const stm = tr.entries.get('XRefStm')?.value
      if (Number.isFinite(stm)) await loadXref(stm, false)
      const prev = tr.entries.get('Prev')?.value
      if (Number.isFinite(prev)) await loadXref(prev, false)
      return
    }
    // Cross-reference stream (PDF 1.5+)
    if (first) isXrefStream = true
    const obj = await readIndirectAt(offset)
    if (obj.value?.type !== 'dict' || obj.value.entries.get('Type')?.value !== 'XRef' || !obj.stream) throw new Error('Bad XRef stream')
    if (first) trailer = obj.value
    const dict = obj.value.entries
    const wArr = dict.get('W')?.items?.map((x) => x.value)
    if (!wArr || wArr.length !== 3) throw new Error('Bad XRef /W')
    const [w0, w1, w2] = wArr
    const rowSize = w0 + w1 + w2
    const size = dict.get('Size')?.value
    const idx = dict.get('Index')?.items?.map((x) => x.value) ?? [0, size]
    const data = await decodeStream(obj.value, obj.stream)
    let pos = 0
    for (let k = 0; k < idx.length; k += 2) {
      const [start, count] = [idx[k], idx[k + 1]]
      for (let i = 0; i < count; i++) {
        if (pos + rowSize > data.length) break
        const type = w0 ? readBE(data, pos, w0) : 1
        const f1 = w1 ? readBE(data, pos + w0, w1) : 0
        const f2 = w2 ? readBE(data, pos + w0 + w1, w2) : 0
        pos += rowSize
        const num = start + i
        if (!xref.has(num)) {
          if (type === 1) xref.set(num, { kind: 1, offset: f1, gen: f2 })
          else if (type === 2) xref.set(num, { kind: 2, stm: f1, index: f2 })
          else xref.set(num, { kind: 0, gen: f2 })
        }
      }
    }
    const prev = dict.get('Prev')?.value
    if (Number.isFinite(prev)) await loadXref(prev, false)
  }

  const objStms = new Map()
  async function loadObjStm(stmNum) {
    if (objStms.has(stmNum)) return objStms.get(stmNum)
    const entry = xref.get(stmNum)
    if (entry?.kind !== 1) throw new Error(`Missing ObjStm ${stmNum}`)
    const obj = await readIndirectAt(entry.offset)
    const data = await decodeStream(obj.value, obj.stream)
    const count = obj.value.entries.get('N')?.value
    const first = obj.value.entries.get('First')?.value
    const st = { p: 0 }
    const items = []
    for (let i = 0; i < count; i++) items.push({ num: Number(readToken(data, st)), off: first + Number(readToken(data, st)) })
    const parsed = { data, items }
    objStms.set(stmNum, parsed)
    return parsed
  }

  const cache = new Map()
  async function getObj(num) {
    if (cache.has(num)) return cache.get(num)
    const entry = xref.get(num)
    if (!entry || entry.kind === 0) return null
    let res
    if (entry.kind === 1) res = await readIndirectAt(entry.offset)
    else {
      const stm = await loadObjStm(entry.stm)
      const item = stm.items[entry.index]
      if (!item) return null
      res = { num, gen: 0, value: readValue(stm.data, { p: item.off }), stream: null }
    }
    cache.set(num, res)
    return res
  }

  async function deref(val) {
    if (!val) return null
    return val.type === 'ref' ? (await getObj(val.num))?.value ?? null : val
  }

  await loadXref(startXref, true)
  if (!trailer || trailer.entries.has('Encrypt')) return null

  const rootRef = trailer.entries.get('Root')
  if (rootRef?.type !== 'ref') return null
  const root = await deref(rootRef)
  if (root?.type !== 'dict') return null
  const pagesRef = root.entries.get('Pages')
  if (pagesRef?.type !== 'ref') return null

  // Walk the page tree, propagating inheritable keys (/MediaBox, /CropBox, /Rotate, /Resources).
  const pages = []
  const seenNodes = new Set()
  async function walkPages(ref, inherited) {
    if (ref?.type !== 'ref' || seenNodes.has(ref.num)) return
    seenNodes.add(ref.num)
    const dict = await deref(ref)
    if (dict?.type !== 'dict') return
    const next = { ...inherited }
    for (const k of ['MediaBox', 'CropBox', 'Rotate', 'Resources']) if (dict.entries.has(k)) next[k] = dict.entries.get(k)
    const type = dict.entries.get('Type')?.value
    if (type === 'Page') {
      pages.push({ ref, dict, inherited: next })
      return
    }
    const kids = await deref(dict.entries.get('Kids'))
    if (kids?.type === 'array') for (const kid of kids.items) await walkPages(kid, next)
  }
  await walkPages(pagesRef, {})
  if (!pages.length) return null

  let maxNum = trailer.entries.get('Size')?.value ?? 0
  for (const num of xref.keys()) if (num + 1 > maxNum) maxNum = num + 1

  return { header, startXref, isXrefStream, trailer, xref, rootRef, root, pagesRef, pages, nextObj: maxNum, deref, getObj }
}

// ---- Incremental patch writer

/**
 * Append OCR text streams, page rotations, skipped-page removal, and metadata to `originalBytes`.
 * `plan`: { pages: [{ number, skip, turn, ocrStream, replace }], font, about: { title, author, language } }.
 * Returns a Uint8Array of the patched PDF, or null if the original cannot be safely patched.
 */
export async function patchPdf(originalBytes, plan) {
  let doc
  try {
    doc = await parsePdf(originalBytes)
  } catch {
    return null
  }
  if (!doc || doc.pages.length !== plan.pages.length) return null

  let nextObj = doc.nextObj
  const alloc = () => nextObj++
  /** Map of objNum -> { gen, body: Uint8Array } */
  const updates = new Map()
  const putDict = (num, dict, gen = doc.xref.get(num)?.gen ?? 0) => {
    const chunks = []
    writeValue(dict, chunks)
    updates.set(num, { gen, body: concat(chunks) })
  }
  const putRaw = (num, text, gen = 0) => updates.set(num, { gen, body: encoder.encode(text) })
  const putStream = async (num, dictPairs, data, { compress = true, gen = 0 } = {}) => {
    const packed = compress ? await flate(data) : null
    const body = packed && packed.length < data.length ? packed : data
    const filter = body === packed ? ' /Filter /FlateDecode' : ''
    const head = `<< ${dictPairs}${filter} /Length ${body.length} >>\nstream\n`
    updates.set(num, { gen, body: concat([encoder.encode(head), body, encoder.encode('\nendstream')]) })
  }

  // ---- Shared glyphless Unicode font (only when at least one page has OCR text)
  let fontRef = null
  if (plan.font) {
    const ttfNum = alloc()
    const descNum = alloc()
    const cidNum = alloc()
    const uniNum = alloc()
    const type0Num = alloc()
    await putStream(ttfNum, `/Length1 ${plan.font.ttf.length}`, plan.font.ttf)
    putRaw(
      descNum,
      `<< /Type /FontDescriptor /FontName /AAAAAA+GlyphLessFont /Flags 4 /FontBBox [0 -200 1000 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 ${ttfNum} 0 R >>`,
    )
    putRaw(
      cidNum,
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /AAAAAA+GlyphLessFont /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descNum} 0 R /DW 500 /W ${plan.font.widths} /CIDToGIDMap /Identity >>`,
    )
    await putStream(uniNum, '', plan.font.toUnicode)
    putRaw(
      type0Num,
      `<< /Type /Font /Subtype /Type0 /BaseFont /AAAAAA+GlyphLessFont /Encoding /Identity-H /DescendantFonts [${cidNum} 0 R] /ToUnicode ${uniNum} 0 R >>`,
    )
    fontRef = refVal(type0Num)
  }

  // ---- Pages
  const anySkipped = plan.pages.some((p) => p.skip)
  const keptRefs = []
  for (let i = 0; i < plan.pages.length; i++) {
    const spec = plan.pages[i]
    const orig = doc.pages[i]
    if (spec.skip) continue
    keptRefs.push(orig.ref)

    const needsRewrite = anySkipped || !!spec.replace || !!spec.ocrStream || !!spec.turn
    if (!needsRewrite) continue

    const dict = cloneDict(orig.dict)
    if (anySkipped) {
      dict.entries.set('Parent', doc.pagesRef)
      // Materialize inherited attributes because intermediate /Pages nodes are flattened away.
      for (const k of ['MediaBox', 'CropBox', 'Rotate', 'Resources']) {
        if (!dict.entries.has(k) && orig.inherited[k]) dict.entries.set(k, orig.inherited[k])
      }
    }

    if (spec.replace) {
      // Page previously had bad text and was re-OCRed: replace its content with a clean rendered JPEG + OCR text.
      const imgNum = alloc()
      const { bytes: jpg, pxWidth, pxHeight, width, height } = spec.replace
      await putStream(
        imgNum,
        `/Type /XObject /Subtype /Image /Width ${pxWidth} /Height ${pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
        jpg,
        { compress: false },
      )
      const streamNum = alloc()
      const draw = `q\n${width.toFixed(3)} 0 0 ${height.toFixed(3)} 0 0 cm\n/Im0 Do\nQ\n`
      await putStream(streamNum, '', encoder.encode((spec.ocrStream ?? '') + draw))
      dict.entries.set('MediaBox', { type: 'array', items: [numVal(0), numVal(0), numVal(Number(width.toFixed(3))), numVal(Number(height.toFixed(3)))] })
      dict.entries.delete('CropBox')
      dict.entries.set('Rotate', numVal(0))
      dict.entries.set('Contents', refVal(streamNum))
      const fontPart = fontRef ? ` /Font << /RaOcrF0 ${fontRef.num} 0 R >>` : ''
      dict.entries.set('Resources', rawVal(`<< /XObject << /Im0 ${imgNum} 0 R >>${fontPart} >>`))
      putDict(orig.ref.num, dict, orig.ref.gen)
      continue
    }

    if (spec.turn) {
      const curRotate = (await doc.deref(orig.inherited.Rotate))?.value ?? 0
      dict.entries.set('Rotate', numVal((curRotate + spec.turn + 360) % 360))
    }

    if (spec.ocrStream && fontRef) {
      // Pick a font resource name that does not collide with existing fonts on the page.
      const resVal = await doc.deref(dict.entries.get('Resources') ?? orig.inherited.Resources)
      const res = resVal?.type === 'dict' ? cloneDict(resVal) : { type: 'dict', entries: new Map() }
      const fontsVal = await doc.deref(res.entries.get('Font'))
      const fonts = fontsVal?.type === 'dict' ? cloneDict(fontsVal) : { type: 'dict', entries: new Map() }
      let fontName = 'RaOcrF0'
      for (let k = 1; fonts.entries.has(fontName); k++) fontName = `RaOcrF${k}`
      fonts.entries.set(fontName, fontRef)
      res.entries.set('Font', fonts)
      dict.entries.set('Resources', res)

      const ocrData = encoder.encode(fontName === 'RaOcrF0' ? spec.ocrStream : spec.ocrStream.replaceAll('/RaOcrF0 ', `/${fontName} `))
      const ocrNum = alloc()
      await putStream(ocrNum, '', ocrData)

      // Prepend invisible OCR stream in its own q..Q block before the existing content streams so an unbalanced CTM in
      // the original page stream can never shift our text coordinates.
      const oldContents = dict.entries.get('Contents')
      let existing = []
      if (oldContents?.type === 'array') existing = oldContents.items
      else if (oldContents?.type === 'ref') {
        const resolved = await doc.deref(oldContents)
        existing = resolved?.type === 'array' ? resolved.items : [oldContents]
      }
      dict.entries.set('Contents', { type: 'array', items: [refVal(ocrNum), ...existing] })
    }

    putDict(orig.ref.num, dict, orig.ref.gen)
  }

  if (!keptRefs.length) return null

  if (anySkipped) {
    const pagesDict = cloneDict((await doc.deref(doc.pagesRef)) ?? { type: 'dict', entries: new Map() })
    pagesDict.entries.set('Type', nameVal('Pages'))
    pagesDict.entries.set('Kids', { type: 'array', items: keptRefs })
    pagesDict.entries.set('Count', numVal(keptRefs.length))
    putDict(doc.pagesRef.num, pagesDict, doc.pagesRef.gen)
  }

  // ---- Metadata (/Info + XMP /Metadata + /Lang on /Root)
  const infoNum = alloc()
  const oldInfo = await doc.deref(doc.trailer.entries.get('Info'))
  const info = oldInfo?.type === 'dict' ? cloneDict(oldInfo) : { type: 'dict', entries: new Map() }
  if (plan.about.title) info.entries.set('Title', rawVal(pdfString(plan.about.title)))
  if (plan.about.author) info.entries.set('Author', rawVal(pdfString(plan.about.author)))
  else info.entries.delete('Author')
  info.entries.set('Producer', rawVal(pdfString('Readahead')))
  putDict(infoNum, info, 0)

  const xmpNum = alloc()
  const xmpBytes = encoder.encode(xmpOf(plan.about))
  await putStream(xmpNum, '/Type /Metadata /Subtype /XML', xmpBytes, { compress: false })
  const rootDict = cloneDict(doc.root)
  rootDict.entries.set('Metadata', refVal(xmpNum))
  if (plan.about.language) rootDict.entries.set('Lang', rawVal(pdfString(plan.about.language)))
  putDict(doc.rootRef.num, rootDict, doc.rootRef.gen)

  // ---- Assemble incremental update
  const parts = [originalBytes, encoder.encode('\n')]
  let pos = originalBytes.length + 1
  const offsets = new Map()
  const sortedNums = [...updates.keys()].sort((a, b) => a - b)
  for (const num of sortedNums) {
    const { gen, body } = updates.get(num)
    offsets.set(num, { offset: pos - doc.header, gen })
    const head = encoder.encode(`${num} ${gen} obj\n`)
    const tail = encoder.encode('\nendobj\n')
    parts.push(head, body, tail)
    pos += head.length + body.length + tail.length
  }

  const idVal = await doc.deref(doc.trailer.entries.get('ID'))
  const idChunks = []
  if (idVal?.type === 'array') {
    idChunks.push(encoder.encode(' /ID '))
    writeValue(idVal, idChunks)
  }
  const idBytes = concat(idChunks)

  const xrefPos = pos - doc.header
  if (!doc.isXrefStream) {
    // Group modified/new object numbers into contiguous classic xref subsections.
    const lines = ['xref\n']
    for (let i = 0; i < sortedNums.length; ) {
      let j = i + 1
      while (j < sortedNums.length && sortedNums[j] === sortedNums[j - 1] + 1) j++
      lines.push(`${sortedNums[i]} ${j - i}\n`)
      for (let k = i; k < j; k++) {
        const { offset, gen } = offsets.get(sortedNums[k])
        lines.push(`${String(offset).padStart(10, '0')} ${String(gen).padStart(5, '0')} n \n`)
      }
      i = j
    }
    parts.push(
      encoder.encode(`${lines.join('')}trailer\n<< /Size ${nextObj} /Root ${doc.rootRef.num} ${doc.rootRef.gen} R /Info ${infoNum} 0 R /Prev ${doc.startXref}`),
      idBytes,
      encoder.encode(` >>\nstartxref\n${xrefPos}\n%%EOF\n`),
    )
  } else {
    // Match the original PDF's XRef stream format (PDF 1.7 §7.5.8).
    const xrefNum = alloc()
    offsets.set(xrefNum, { offset: xrefPos, gen: 0 })
    const allNums = [...sortedNums, xrefNum].sort((a, b) => a - b)
    const index = []
    for (let i = 0; i < allNums.length; ) {
      let j = i + 1
      while (j < allNums.length && allNums[j] === allNums[j - 1] + 1) j++
      index.push(allNums[i], j - i)
      i = j
    }
    const raw = new Uint8Array(allNums.length * 7)
    const view = new DataView(raw.buffer)
    allNums.forEach((num, i) => {
      const { offset, gen } = offsets.get(num)
      raw[i * 7] = 1
      view.setUint32(i * 7 + 1, offset)
      view.setUint16(i * 7 + 5, gen)
    })
    const packed = await flate(raw)
    const body = packed && packed.length < raw.length ? packed : raw
    const filter = body === packed ? ' /Filter /FlateDecode' : ''
    parts.push(
      encoder.encode(`${xrefNum} 0 obj\n<< /Type /XRef /Size ${nextObj} /Root ${doc.rootRef.num} ${doc.rootRef.gen} R /Info ${infoNum} 0 R /Prev ${doc.startXref}`),
      idBytes,
      encoder.encode(` /W [1 4 2] /Index [${index.join(' ')}]${filter} /Length ${body.length} >>\nstream\n`),
      body,
      encoder.encode(`\nendstream\nendobj\nstartxref\n${xrefPos}\n%%EOF\n`),
    )
  }

  return concat(parts)
}
