// A minimal glyphless Unicode font for invisible OCR text in a PDF (Type0 / CIDFontType2 + ToUnicode CMap).
// Every character seen in the document gets a sequential CID (and matching GID) with proportional width metrics and an
// empty TrueType outline, so text in any script — Latin with diacritics, Cyrillic, Greek, symbols — searches, selects
// and copies cleanly without embedding a large font file.

const encoder = new TextEncoder()

/** Approximate em-width (in 1/1000 units) of a Unicode character, for well-proportioned partial-word selection. */
export function widthOfChar(ch) {
  if (ch === ' ' || ch === '\u00a0') return 250
  if (/[iljI.,:;'|!()[\]{}`´·]/.test(ch)) return 280
  if (/[frtJ\-–]/.test(ch)) return 360
  if (/[mwMWЖШЩЮжшщю@%—]/.test(ch)) return 760
  if (/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch)) return 1000
  if (/\p{Lu}/u.test(ch)) return 640
  return 520
}

/** Encode a string as a PDF text string: ASCII literal if safe, else UTF-16BE with BOM as hex (PDF 1.7 §7.9.2.2). */
export function pdfString(value) {
  const text = String(value ?? '')
  let ascii = true
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x20 || c > 0x7e) {
      ascii = false
      break
    }
  }
  if (ascii) return `(${text.replace(/[\\()]/g, '\\$&')})`
  let hex = 'FEFF'
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')
  return `<${hex}>`
}

const xmlEscape = (text) =>
  String(text ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** Minimal XMP packet so readers that prefer XMP over /Info (including pdf.js) see the updated title and author. */
export function xmpOf({ title = '', author = '', language = '' }) {
  const dcTitle = title
    ? `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(title)}</rdf:li></rdf:Alt></dc:title>`
    : ''
  const dcAuthor = author
    ? `<dc:creator><rdf:Seq><rdf:li>${xmlEscape(author)}</rdf:li></rdf:Seq></dc:creator>`
    : ''
  const dcLang = language
    ? `<dc:language><rdf:Bag><rdf:li>${xmlEscape(language)}</rdf:li></rdf:Bag></dc:language>`
    : ''
  return `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
${dcTitle}${dcAuthor}${dcLang}<pdf:Producer>Readahead</pdf:Producer>
</rdf:Description>
</rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`
}

const hex4 = (n) => n.toString(16).toUpperCase().padStart(4, '0')

/** UTF-16BE hex representation of one Unicode code point (1 or 2 code units). */
function utf16Hex(ch) {
  let out = ''
  for (let i = 0; i < ch.length; i++) out += hex4(ch.charCodeAt(i))
  return out
}

/** Build a glyphless font table and encoder for all text appearing in the document. */
export function makeFont(texts) {
  const cidOf = new Map()
  const chars = []
  const widths = []
  const add = (ch) => {
    if (cidOf.has(ch)) return cidOf.get(ch)
    // CID 0 is reserved for .notdef; stay within 16-bit CID range.
    if (chars.length >= 65534) return 0
    const cid = chars.length + 1
    cidOf.set(ch, cid)
    chars.push(ch)
    widths.push(widthOfChar(ch))
    return cid
  }
  // Space is always CID 1 so cmap and space separation have a fixed slot.
  add(' ')
  for (const text of texts) for (const ch of text) add(ch)

  const encode = (text) => {
    let hex = ''
    let sum = 0
    for (const ch of text) {
      const cid = cidOf.get(ch) ?? 1
      hex += hex4(cid)
      sum += widths[cid - 1] ?? 500
    }
    return { hex: `<${hex}>`, emWidth: sum / 1000 }
  }

  return {
    encode,
    widths: `[ 1 [ ${widths.join(' ')} ] ]`,
    toUnicode: encoder.encode(toUnicodeCMap(chars)),
    ttf: buildTtf(widths),
  }
}

/** Adobe ToUnicode CMap mapping CIDs 1..N to their UTF-16BE Unicode values, chunked to <= 100 entries per block. */
function toUnicodeCMap(chars) {
  const blocks = []
  for (let i = 0; i < chars.length; i += 100) {
    const slice = chars.slice(i, i + 100)
    const lines = slice.map((ch, k) => `<${hex4(i + k + 1)}> <${utf16Hex(ch)}>`)
    blocks.push(`${slice.length} beginbfchar\n${lines.join('\n')}\nendbfchar`)
  }
  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${blocks.join('\n')}
endcmap
CMapName currentdict /CMap defineresource pop
end
end
`
}

// ---- Minimal TrueType binary builder

function checksum(bytes) {
  let sum = 0
  const len = bytes.length
  for (let i = 0; i < len; i += 4) {
    const word = (((bytes[i] ?? 0) << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0)) >>> 0
    sum = (sum + word) >>> 0
  }
  return sum
}

function buildNameTable() {
  const utf16 = (s) => {
    const out = new Uint8Array(s.length * 2)
    for (let i = 0; i < s.length; i++) {
      out[i * 2] = s.charCodeAt(i) >> 8
      out[i * 2 + 1] = s.charCodeAt(i) & 0xff
    }
    return out
  }
  const records = [
    [1, 'GlyphLessFont'],
    [2, 'Regular'],
    [4, 'GlyphLessFont'],
    [6, 'GlyphLessFont'],
  ].map(([id, text]) => ({ id, data: utf16(text) }))
  const headerLen = 6 + records.length * 12
  const strLen = records.reduce((s, r) => s + r.data.length, 0)
  const buf = new Uint8Array(headerLen + strLen)
  const view = new DataView(buf.buffer)
  view.setUint16(0, 0)
  view.setUint16(2, records.length)
  view.setUint16(4, headerLen)
  let off = 0
  records.forEach((r, i) => {
    const at = 6 + i * 12
    view.setUint16(at, 3) // Windows
    view.setUint16(at + 2, 1) // Unicode BMP
    view.setUint16(at + 4, 0x0409) // en-US
    view.setUint16(at + 6, r.id)
    view.setUint16(at + 8, r.data.length)
    view.setUint16(at + 10, off)
    buf.set(r.data, headerLen + off)
    off += r.data.length
  })
  return buf
}

function buildCmapTable() {
  // Format 4 mapping U+0020 -> GID 1 and sentinel U+FFFF -> GID 0, shared by platform 0/3 and 3/1.
  const buf = new Uint8Array(52)
  const v = new DataView(buf.buffer)
  v.setUint16(0, 0) // version
  v.setUint16(2, 2) // numTables
  v.setUint16(4, 0)
  v.setUint16(6, 3)
  v.setUint32(8, 20)
  v.setUint16(12, 3)
  v.setUint16(14, 1)
  v.setUint32(16, 20)
  // Format 4 subtable at offset 20 (32 bytes)
  v.setUint16(20, 4) // format
  v.setUint16(22, 32) // length
  v.setUint16(24, 0) // language
  v.setUint16(26, 4) // segCountX2 (2 segments)
  v.setUint16(28, 4) // searchRange
  v.setUint16(30, 1) // entrySelector
  v.setUint16(32, 0) // rangeShift
  v.setUint16(34, 0x0020) // endCode[0]
  v.setUint16(36, 0xffff) // endCode[1]
  v.setUint16(38, 0) // reservedPad
  v.setUint16(40, 0x0020) // startCode[0]
  v.setUint16(42, 0xffff) // startCode[1]
  v.setInt16(44, 1 - 0x0020) // idDelta[0]
  v.setInt16(46, 1) // idDelta[1]
  v.setUint16(48, 0) // idRangeOffset[0]
  v.setUint16(50, 0) // idRangeOffset[1]
  return buf
}

function buildTtf(widths) {
  const numGlyphs = widths.length + 1 // GID 0 = .notdef, GID 1..N = chars

  const os2 = new Uint8Array(96)
  const os2v = new DataView(os2.buffer)
  os2v.setUint16(0, 3)
  os2v.setInt16(2, 500)
  os2v.setUint16(4, 400)
  os2v.setUint16(6, 5)
  os2v.setInt16(10, 650)
  os2v.setInt16(12, 600)
  os2v.setInt16(16, 75)
  os2v.setInt16(18, 650)
  os2v.setInt16(20, 600)
  os2v.setInt16(24, 350)
  os2v.setInt16(26, 50)
  os2v.setInt16(28, 300)
  os2v.setUint32(42, 1)
  os2.set([0x52, 0x45, 0x41, 0x44], 58) // 'READ'
  os2v.setUint16(62, 0x0040) // REGULAR
  os2v.setUint16(64, 0x0020)
  os2v.setUint16(66, 0x0020)
  os2v.setInt16(68, 800)
  os2v.setInt16(70, -200)
  os2v.setUint16(74, 800)
  os2v.setUint16(76, 200)
  os2v.setUint32(78, 1)
  os2v.setInt16(86, 500)
  os2v.setInt16(88, 700)
  os2v.setUint16(92, 0x0020)

  const head = new Uint8Array(54)
  const headv = new DataView(head.buffer)
  headv.setUint32(0, 0x00010000)
  headv.setUint32(4, 0x00010000)
  headv.setUint32(12, 0x5f0f3cf5)
  headv.setUint16(16, 0x000b)
  headv.setUint16(18, 1000)
  headv.setInt16(36, 0)
  headv.setInt16(38, -200)
  headv.setInt16(40, 1000)
  headv.setInt16(42, 800)
  headv.setUint16(46, 8)
  headv.setInt16(48, 2)
  headv.setInt16(50, 0) // short loca offsets

  const hhea = new Uint8Array(36)
  const hheav = new DataView(hhea.buffer)
  hheav.setUint32(0, 0x00010000)
  hheav.setInt16(4, 800)
  hheav.setInt16(6, -200)
  hheav.setUint16(10, 1000)
  hheav.setInt16(16, 1000)
  hheav.setInt16(18, 1)
  hheav.setUint16(34, numGlyphs)

  const hmtx = new Uint8Array(numGlyphs * 4)
  const hmtxv = new DataView(hmtx.buffer)
  hmtxv.setUint16(0, 500)
  for (let i = 0; i < widths.length; i++) hmtxv.setUint16((i + 1) * 4, widths[i])

  const loca = new Uint8Array((numGlyphs + 1) * 2) // all 0: every glyph is empty
  const glyf = new Uint8Array(4)

  const maxp = new Uint8Array(32)
  const maxpv = new DataView(maxp.buffer)
  maxpv.setUint32(0, 0x00010000)
  maxpv.setUint16(4, numGlyphs)

  const post = new Uint8Array(32)
  new DataView(post.buffer).setUint32(0, 0x00030000)

  // Strictly sorted in ascending tag order.
  const tables = [
    ['OS/2', os2],
    ['cmap', buildCmapTable()],
    ['glyf', glyf],
    ['head', head],
    ['hhea', hhea],
    ['hmtx', hmtx],
    ['loca', loca],
    ['maxp', maxp],
    ['name', buildNameTable()],
    ['post', post],
  ]

  const headerSize = 12 + tables.length * 16
  let total = headerSize
  for (const [, data] of tables) total += (data.length + 3) & ~3

  const out = new Uint8Array(total)
  const v = new DataView(out.buffer)
  v.setUint32(0, 0x00010000)
  v.setUint16(4, tables.length)
  v.setUint16(6, 128) // 16 * 2^3
  v.setUint16(8, 3) // floor(log2(10))
  v.setUint16(10, tables.length * 16 - 128)

  let offset = headerSize
  let headOffset = 0
  tables.forEach(([tag, data], i) => {
    const rec = 12 + i * 16
    for (let k = 0; k < 4; k++) out[rec + k] = tag.charCodeAt(k)
    v.setUint32(rec + 4, checksum(data))
    v.setUint32(rec + 8, offset)
    v.setUint32(rec + 12, data.length)
    out.set(data, offset)
    if (tag === 'head') headOffset = offset
    offset += (data.length + 3) & ~3
  })

  v.setUint32(headOffset + 8, (0xb1b0afba - checksum(out)) >>> 0)
  return out
}
