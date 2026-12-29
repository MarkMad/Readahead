// Generates compact, standards-compliant sample PDF and EPUB 3 files right in the browser so visitors can
// test-drive PDF to EPUB and Book Translator in one click without digging for a local file.

const enc = new TextEncoder()

// ---- CRC-32 + minimal uncompressed ZIP writer for a valid EPUB 3

const CRC_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[i] = c >>> 0
}
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function buildStoredZip(files: { name: string; data: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const file of files) {
    const nameBytes = enc.encode(file.name)
    const crc = crc32(file.data)
    const size = file.data.byteLength

    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(8, 0, true) // store
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    localParts.push(local, file.data)

    const central = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(10, 0, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    central.set(nameBytes, 46)
    centralParts.push(central)

    offset += local.byteLength + size
  }

  const centralSize = centralParts.reduce((s, p) => s + p.byteLength, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, files.length, true)
  ev.setUint16(10, files.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)

  const total = offset + centralSize + 22
  const out = new Uint8Array(total)
  let ptr = 0
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, ptr)
    ptr += p.byteLength
  }
  return out
}

/** Generate a valid, well-structured 2-page public-domain sample PDF (Pride and Prejudice opening). */
export function makeSamplePdf(): { name: string; bytes: Uint8Array<ArrayBuffer> } {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')

  const pageStream = (lines: { font: 'F1' | 'F2'; size: number; x: number; y: number; text: string }[]) =>
    lines
      .map((l) => `BT /${l.font} ${l.size} Tf 1 0 0 1 ${l.x} ${l.y} Tm (${esc(l.text)}) Tj ET`)
      .join('\n')

  const p1 = pageStream([
    { font: 'F2', size: 22, x: 72, y: 720, text: 'Pride and Prejudice' },
    { font: 'F1', size: 13, x: 72, y: 696, text: 'by Jane Austen (Public Domain Sample)' },
    { font: 'F2', size: 15, x: 72, y: 650, text: 'Chapter I' },
    { font: 'F1', size: 12, x: 72, y: 622, text: 'It is a truth universally acknowledged, that a single man in possession of a' },
    { font: 'F1', size: 12, x: 72, y: 604, text: 'good fortune, must be in want of a wife.' },
    { font: 'F1', size: 12, x: 72, y: 576, text: 'However little known the feelings or views of such a man may be on his first' },
    { font: 'F1', size: 12, x: 72, y: 558, text: 'entering a neighbourhood, this truth is so well fixed in the minds of the' },
    { font: 'F1', size: 12, x: 72, y: 540, text: 'surrounding families, that he is considered the rightful property of some one' },
    { font: 'F1', size: 12, x: 72, y: 522, text: 'or other of their daughters.' },
    { font: 'F1', size: 12, x: 72, y: 494, text: '"My dear Mr. Bennet," said his lady to him one day, "have you heard that' },
    { font: 'F1', size: 12, x: 72, y: 476, text: 'Netherfield Park is let at last?"' },
    { font: 'F1', size: 12, x: 72, y: 448, text: 'Mr. Bennet replied that he had not.' },
    { font: 'F1', size: 12, x: 72, y: 420, text: '"But it is," returned she; "for Mrs. Long has just been here, and she told' },
    { font: 'F1', size: 12, x: 72, y: 402, text: 'me all about it."' },
    { font: 'F1', size: 12, x: 72, y: 374, text: 'Mr. Bennet made no answer.' },
    { font: 'F1', size: 12, x: 72, y: 346, text: '"Do you not want to know who has taken it?" cried his wife impatiently.' },
    { font: 'F1', size: 12, x: 72, y: 318, text: '"You want to tell me, and I have no objection to hearing it."' },
    { font: 'F1', size: 12, x: 72, y: 290, text: 'This was invitation enough.' },
    { font: 'F1', size: 10, x: 296, y: 44, text: '1' },
  ])

  const p2 = pageStream([
    { font: 'F1', size: 10, x: 72, y: 760, text: 'Pride and Prejudice' },
    { font: 'F1', size: 12, x: 72, y: 720, text: '"Why, my dear, you must know, Mrs. Long says that Netherfield is taken by a' },
    { font: 'F1', size: 12, x: 72, y: 702, text: 'young man of large fortune from the north of England; that he came down on' },
    { font: 'F1', size: 12, x: 72, y: 684, text: 'Monday in a chaise and four to see the place, and was so much delighted with' },
    { font: 'F1', size: 12, x: 72, y: 666, text: 'it, that he agreed with Mr. Morris immediately; that he is to take possession' },
    { font: 'F1', size: 12, x: 72, y: 648, text: 'before Michaelmas, and some of his servants are to be in the house by the end' },
    { font: 'F1', size: 12, x: 72, y: 630, text: 'of next week."' },
    { font: 'F1', size: 12, x: 72, y: 602, text: '"What is his name?"' },
    { font: 'F1', size: 12, x: 72, y: 574, text: '"Bingley."' },
    { font: 'F1', size: 12, x: 72, y: 546, text: '"Is he married or single?"' },
    { font: 'F1', size: 12, x: 72, y: 518, text: '"Oh! Single, my dear, to be sure! A single man of large fortune; four or five' },
    { font: 'F1', size: 12, x: 72, y: 500, text: 'thousand a year. What a fine thing for our girls!"' },
    { font: 'F1', size: 12, x: 72, y: 472, text: '"How so? How can it affect them?"' },
    { font: 'F1', size: 12, x: 72, y: 444, text: '"My dear Mr. Bennet," replied his wife, "how can you be so tiresome! You must' },
    { font: 'F1', size: 12, x: 72, y: 426, text: 'know that I am thinking of his marrying one of them."' },
    { font: 'F1', size: 10, x: 296, y: 44, text: '2' },
  ])

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 7 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 8 0 R >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n',
    `7 0 obj\n<< /Length ${enc.encode(p1).length} >>\nstream\n${p1}\nendstream\nendobj\n`,
    `8 0 obj\n<< /Length ${enc.encode(p2).length} >>\nstream\n${p2}\nendstream\nendobj\n`,
    '9 0 obj\n<< /Title (Pride and Prejudice - Sample) /Author (Jane Austen) >>\nendobj\n',
  ]

  let body = '%PDF-1.4\n'
  const offsets: number[] = [0]
  for (const obj of objects) {
    offsets.push(enc.encode(body).length)
    body += obj
  }
  const xrefPos = enc.encode(body).length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 9 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`

  return { name: 'Pride and Prejudice (Sample).pdf', bytes: enc.encode(body) as Uint8Array<ArrayBuffer> }
}

/** Generate a clean, valid EPUB 3 sample (Frankenstein opening) for quick translation testing. */
export function makeSampleEpub(): { name: string; bytes: Uint8Array<ArrayBuffer> } {
  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`

  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:readahead:sample:frankenstein</dc:identifier>
    <dc:title>Frankenstein (Sample Chapter)</dc:title>
    <dc:creator>Mary Shelley</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="style" href="style.css" media-type="text/css"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>`

  const nav = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><meta charset="utf-8"/><title>Contents</title><link rel="stylesheet" href="style.css"/></head>
<body>
  <nav epub:type="toc">
    <h1>Contents</h1>
    <ol>
      <li><a href="ch1.xhtml">Letter I — St. Petersburg</a></li>
      <li><a href="ch2.xhtml">Chapter V — A Dreary Night of November</a></li>
    </ol>
  </nav>
</body>
</html>`

  const css = `body { font-family: Georgia, serif; line-height: 1.7; margin: 1.2em; }
h1, h2 { line-height: 1.25; }
p { margin: 0 0 1em; }`

  const ch1 = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head><meta charset="utf-8"/><title>Letter I</title><link rel="stylesheet" href="style.css"/></head>
<body>
  <h1>Letter I</h1>
  <p>You will rejoice to hear that no disaster has accompanied the commencement of an enterprise which you have regarded with such evil forebodings.</p>
  <p>I arrived here yesterday, and my first task is to assure my dear sister of my welfare and increasing confidence in the success of my undertaking.</p>
  <p>I am already far north of London, and as I walk in the streets of Petersburgh, I feel a cold northern breeze play upon my cheeks, which braces my nerves and fills me with delight.</p>
</body>
</html>`

  const ch2 = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head><meta charset="utf-8"/><title>Chapter V</title><link rel="stylesheet" href="style.css"/></head>
<body>
  <h1>Chapter V</h1>
  <p>It was on a dreary night of November that I beheld the accomplishment of my toils. With an anxiety that almost amounted to agony, I collected the instruments of life around me, that I might infuse a spark of being into the lifeless thing that lay at my feet.</p>
  <p>It was already one in the morning; the rain pattered dismally against the panes, and my candle was nearly burnt out, when, by the glimmer of the half-extinguished light, I saw the dull yellow eye of the creature open; it breathed hard, and a convulsive motion agitated its limbs.</p>
  <p>How can I describe my emotions at this catastrophe, or how delineate the wretch whom with such infinite pains and care I had endeavoured to form?</p>
</body>
</html>`

  const bytes = buildStoredZip([
    { name: 'mimetype', data: enc.encode('application/epub+zip') },
    { name: 'META-INF/container.xml', data: enc.encode(containerXml) },
    { name: 'OEBPS/content.opf', data: enc.encode(opf) },
    { name: 'OEBPS/nav.xhtml', data: enc.encode(nav) },
    { name: 'OEBPS/style.css', data: enc.encode(css) },
    { name: 'OEBPS/ch1.xhtml', data: enc.encode(ch1) },
    { name: 'OEBPS/ch2.xhtml', data: enc.encode(ch2) },
  ])

  return { name: 'Frankenstein (Sample).epub', bytes }
}
