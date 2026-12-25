/**
 * RTF files as plain HTML: words, headings, lists, tables, links, footnotes and PNG or JPEG pictures. Fonts, colours and
 * sizes are left out, as they are for Word files: a book is read in the reader's own.
 *
 * An RTF file is groups in braces with control words in them (`{\b bold}`). A group takes over the formatting around it,
 * and what it changes ends with it. Some groups are not text but something to keep apart (a "destination"): the fonts,
 * the styles, a picture, a footnote.
 *
 * Everything from the file is escaped, so it cannot add markup of its own.
 */

export interface RtfText {
  html: string
  title: string
  author: string
}

/** What to do with the text of a group. */
type Dest = 'body' | 'skip' | 'fonts' | 'styles' | 'info' | 'title' | 'author' | 'pict' | 'shape' | 'fieldcode' | 'bookmark'

interface State {
  dest: Dest
  /** Where text went before a `\upr` group, which holds it twice. */
  outer: Dest
  // Letters
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  raised: '' | 'sup' | 'sub'
  caps: boolean
  hidden: boolean
  font: number
  /** How many characters after a `\u` stand in for it, for readers that do not know it. */
  uc: number
  link: string
  // The paragraph
  align: '' | 'center' | 'right' | 'justify'
  first: number
  left: number
  style: number
  /** Its level as a heading, 0 for none; undefined to go by its style. */
  level: number | undefined
  table: boolean
  rtl: boolean
}

interface Font {
  name: string
  charset: number
  codepage: number
}

/** Somewhere paragraphs are gathered: the book, or one footnote. */
interface Flow {
  blocks: string[]
  /** The paragraph being read, as pieces of one format each. */
  runs: { open: string; close: string; html: string }[]
  /** The table being read: its rows, the cells of the last one, and the paragraphs of the last of those. */
  rows: string[][]
  cells: string[]
  cell: string[]
  /** An empty line came before. */
  gap: boolean
}

const CHARSETS: Record<number, number> = {
  0: 1252, 77: 10000, 128: 932, 129: 949, 130: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250,
}
const LABELS: Record<number, string> = {
  866: 'ibm866', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 10007: 'x-mac-cyrillic', 20866: 'koi8-r', 21866: 'koi8-u', 65001: 'utf-8',
}
const decoders = new Map<number, TextDecoder>()
function decoderOf(codepage: number): TextDecoder {
  let decoder = decoders.get(codepage)
  if (!decoder) {
    decoder = new TextDecoder(LABELS[codepage] ?? (codepage >= 1250 && codepage <= 1258 ? `windows-${codepage}` : 'windows-1252'))
    decoders.set(codepage, decoder)
  }
  return decoder
}

const CHARS: Record<string, string> = {
  tab: '\u2003', emdash: '—', endash: '–', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”',
  zwj: '\u200d', zwnj: '\u200c', zwbo: '\u200b', zwnbo: '\u2060', ltrmark: '\u200e', rtlmark: '\u200f', nestcell: '\u2003',
}

/** Letters of the Symbol font are Greek; the other fonts of signs are mostly used for the dots of lists. */
const GREEK = new Map([...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c, i) => [c.charCodeAt(0), [...'αβχδεφγηιϕκλμνοπθρστυϖωξψζΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ'][i]!]))
const SIGNS = new Map([[0xa7, '▪'], [0xa8, '◻'], [0xd8, '➢'], [0xfc, '✓'], [0xe0, '→'], [0x6f, '◦']])
const SYMBOLS = new Map([[0xa3, '≤'], [0xb0, '°'], [0xb1, '±'], [0xb3, '≥'], [0xb4, '×'], [0xb9, '≠'], [0xbb, '≈'], [0xae, '→'], [0xac, '←'], [0xa5, '∞'], [0xd6, '√'], [0xe5, '∑']])
function signOf(code: number, font: string): string {
  if (code < 0x21) return ' '
  if (code === 0xb7) return '•'
  if (/^symbol/i.test(font)) return GREEK.get(code) ?? SYMBOLS.get(code) ?? (code < 0x7f ? String.fromCharCode(code) : '•')
  return SIGNS.get(code) ?? '•'
}

/** Groups that are not part of the text. Any other group marked `\*` is left out too: it says that it may be. */
const SKIPPED = new Set([
  'colortbl', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'ftnsep', 'ftnsepc', 'ftncn', 'aftnsep', 'aftnsepc', 'aftncn', 'nonshppict',
  'shprslt', 'tc', 'tcn', 'xe', 'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'filetbl', 'objdata', 'objclass', 'objname', 'falt', 'panose', 'annotation', 'pnseclvl', 'pn', 'private',
])
const UNDERLINES = /^ul(d|dash|dashd|dashdd|db|hwave|ldash|th|thd|thdash|thdashd|thdashdd|thldash|ululdbwave|w|wave)?$/
const HEADING_STYLE = /^(?:heading|заголовок|titre|titlu|überschrift)\s*([1-6])\b/i

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** A bookmark's name as an element's id: only characters that need no care anywhere. */
const idOf = (name: string) => `bk-${name.trim().replace(/[^a-zA-Z0-9]/g, (c) => `-${c.charCodeAt(0).toString(16)}-`)}`
const twipsToEm = (n: number, most: number) => Math.round(Math.max(-most, Math.min(most, n / 240)) * 100) / 100
const emptyFlow = (): Flow => ({ blocks: [], runs: [], rows: [], cells: [], cell: [], gap: false })

/** `picture` gets each picture and returns the address to show it from. */
export function readRtf(bytes: Uint8Array, picture: (type: 'image/png' | 'image/jpeg', data: Uint8Array) => string): RtfText {
  const fonts = new Map<number, Font>()
  /** Heading levels of the styles that are headings. */
  const levels = new Map<number, number>()
  let codepage = 1252
  let usual = 0
  let title = ''
  let author = ''

  const plain = { bold: false, italic: false, underline: false, strike: false, raised: '', caps: false, hidden: false } as const
  const paragraph = { align: '', first: 0, left: 0, style: 0, level: undefined, table: false, rtl: false } as const
  let s: State = { dest: 'body', outer: 'body', ...plain, font: -1, uc: 1, link: '', ...paragraph }

  const book = emptyFlow()
  const notes: Flow[] = []
  let flow = book

  const stack: { state: State; leave?: () => void }[] = []
  /** Called when the group being read ends. */
  let leave: (() => void) | undefined

  // ---- text -----------------------------------------------------------------

  /** Bytes not yet turned into letters: in some alphabets one letter is two of them. */
  let raw: number[] = []
  /** Characters still to pass over after a `\u`. */
  let stand = 0
  /** What the group being read apart holds: a name, a title, a field's code. */
  let apart = ''

  const signs = () => {
    const font = fonts.get(s.font)
    return font && (font.charset === 2 || /^(symbol|wingdings|webdings|zapfdingbats)/i.test(font.name)) ? font : undefined
  }

  function letters(): TextDecoder {
    const font = fonts.get(s.font)
    if (!font) return decoderOf(codepage)
    if (font.codepage) return decoderOf(font.codepage)
    // Charset 0 is Western, but careless programs write it for every font: then the file's own alphabet is meant.
    if (font.charset === 0 && codepage !== 1252 && ![...fonts.values()].some((f) => CHARSETS[f.charset] === codepage)) return decoderOf(codepage)
    return decoderOf(CHARSETS[font.charset] ?? codepage)
  }

  function flushRaw() {
    if (!raw.length) return
    const data = raw
    raw = []
    const font = s.dest === 'body' ? signs() : undefined
    if (font) add(data.map((c) => signOf(c, font.name)).join(''))
    else add(letters().decode(new Uint8Array(data)))
  }

  function add(text: string) {
    switch (s.dest) {
      case 'body':
        if (!s.hidden) put(esc(s.caps ? text.toUpperCase() : text))
        break
      case 'fonts': {
        const font = fonts.get(s.font)
        if (font) font.name += text.replace(/;[\s\S]*/, '')
        break
      }
      case 'title':
      case 'author':
      case 'styles':
      case 'fieldcode':
      case 'bookmark':
        apart += text
    }
  }

  function put(html: string) {
    const wrap = [s.link && `a href="${s.link}"`, s.raised, s.bold && 'b', s.italic && 'i', s.underline && !s.link && 'u', s.strike && 's'].filter(Boolean) as string[]
    const open = wrap.map((w) => `<${w}>`).join('')
    const last = flow.runs.at(-1)
    if (last?.open === open) last.html += html
    else flow.runs.push({ open, close: wrap.reverse().map((w) => `</${w.split(' ')[0]}>`).join(''), html })
  }

  // ---- paragraphs and tables ------------------------------------------------

  /** The paragraph being read, as HTML; '' if there is nothing in it. */
  function takeParagraph(): string {
    const runs = flow.runs
    flow.runs = []
    const level = s.level ?? levels.get(s.style) ?? 0
    const html = runs.map((r) => (r.html.trim() || !r.open ? r.open + r.html + r.close : r.html)).join('')
    if (!html.replace(/<(?!img|a id)[^>]*>|[\s\u2003]|&nbsp;/g, '')) {
      flow.gap = true
      return ''
    }
    const css: string[] = []
    if (s.align) css.push(`text-align:${s.align}`)
    if (s.left > 0) css.push(`margin-left:${twipsToEm(s.left, 6)}em`)
    if (s.first) css.push(`text-indent:${twipsToEm(s.first, 3)}em`)
    // Where paragraphs begin with an indent, there is no space between them, but for an empty line of the file's own.
    if (s.first > 0 && !s.align.match(/center|right/)) css.push(`margin-top:${flow.gap ? 1 : 0}em`, 'margin-bottom:0')
    flow.gap = false
    const tag = level ? `h${level}` : 'p'
    // A heading is bold already, and stands where the reader's own style puts it.
    const inside = level ? html.replace(/<\/?b>/g, '') : html
    const style = (level ? css.filter((c) => c.startsWith('text-align')) : css).join(';')
    return `<${tag}${s.rtl ? ' dir="rtl"' : ''}${style ? ` style="${style}"` : ''}>${inside.trim()}</${tag}>`
  }

  function endTable() {
    if (flow.cell.length || flow.cells.length) endRow()
    if (!flow.rows.length) return
    flow.blocks.push(`<table>${flow.rows.map((cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`)
    flow.rows = []
  }
  function endCell() {
    const last = takeParagraph()
    if (last) flow.cell.push(last)
    // One paragraph needs no box of its own, which would only add space.
    flow.cells.push(flow.cell.length === 1 ? flow.cell[0]!.replace(/^<p>(.*)<\/p>$/s, '$1') : flow.cell.join(''))
    flow.cell = []
    flow.gap = false
  }
  function endRow() {
    if (flow.cell.length) endCell()
    if (flow.cells.some((c) => c)) flow.rows.push(flow.cells)
    flow.cells = []
  }

  function endParagraph() {
    if (s.dest !== 'body') return
    if (s.table) {
      const html = takeParagraph()
      if (html) flow.cell.push(html)
      return
    }
    const html = takeParagraph()
    if (html) {
      endTable()
      flow.blocks.push(html)
    }
  }

  // ---- control words --------------------------------------------------------

  /** Read a group apart from the text, and hand over what it held. */
  function readApart(dest: Dest, done: (text: string) => void) {
    s.dest = dest
    apart = ''
    leave = () => {
      done(apart.trim())
      apart = ''
    }
  }

  let pict = { chunks: [] as Uint8Array[], width: 0, scale: 100 }
  function endPicture() {
    const { chunks, width, scale } = pict
    pict = { chunks: [], width: 0, scale: 100 }
    let data = chunks[0] ?? new Uint8Array()
    if (chunks.length > 1) {
      data = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
      let at = 0
      for (const c of chunks) {
        data.set(c, at)
        at += c.length
      }
    }
    const type = data[0] === 0x89 && data[1] === 0x50 ? 'image/png' : data[0] === 0xff && data[1] === 0xd8 ? 'image/jpeg' : null
    // The rest are Windows drawings (WMF, EMF), which nothing here can show.
    if (!type) return
    const px = Math.round((width * scale) / 1500)
    return `<img src="${esc(picture(type, data))}" alt=""${px > 0 ? ` style="width:${px}px;height:auto"` : ''}>`
  }

  function word(name: string, value: number | undefined, starred: boolean) {
    const on = value !== 0
    const inBody = s.dest === 'body'
    switch (name) {
      // The head of the file
      case 'ansicpg': return void (value && (codepage = value))
      case 'mac': return void (codepage = 10000)
      case 'deff': return void (usual = s.font = value ?? 0)
      case 'fonttbl': return void (s.dest = 'fonts')
      case 'stylesheet': return void (s.dest = 'styles')
      case 'info': return void (s.dest = 'info')
      case 'title': return s.dest === 'info' ? readApart('title', (text) => (title = text)) : undefined
      case 'author': return s.dest === 'info' ? readApart('author', (text) => (author = text)) : undefined
      case 'fcharset': return void (s.dest === 'fonts' && fonts.has(s.font) && (fonts.get(s.font)!.charset = value ?? 0))
      case 'cpg': return void (s.dest === 'fonts' && fonts.has(s.font) && (fonts.get(s.font)!.codepage = value ?? 0))
      case 'f':
        s.font = value ?? 0
        if (s.dest === 'fonts') fonts.set(s.font, { name: '', charset: 1, codepage: 0 })
        return

      // Letters
      case 'plain': return void Object.assign(s, plain, { font: usual })
      case 'b': return void (s.bold = on)
      case 'i': return void (s.italic = on)
      case 'ulnone': return void (s.underline = false)
      case 'strike':
      case 'striked': return void (s.strike = on)
      case 'super': return void (s.raised = on ? 'sup' : '')
      case 'sub': return void (s.raised = on ? 'sub' : '')
      case 'nosupersub': return void (s.raised = '')
      case 'caps': return void (s.caps = on)
      case 'v':
      case 'deleted': return void (s.hidden = on)
      case 'uc': return void (s.uc = Math.max(0, value ?? 1))
      case 'u': {
        const code = (value ?? 0) & 0xffff
        const font = code >= 0xf000 && code <= 0xf0ff ? (fonts.get(s.font)?.name ?? '') : null
        add(font === null ? String.fromCharCode(code) : signOf(code & 0xff, font))
        stand = s.uc
        return
      }

      // Paragraphs
      case 'pard': return void Object.assign(s, paragraph)
      case 'par':
      case 'sect':
      case 'nestrow': return endParagraph()
      case 'line':
      case 'softline': return void (inBody && !s.hidden && put('<br>'))
      case 'ql': return void (s.align = '')
      case 'qc': return void (s.align = 'center')
      case 'qr': return void (s.align = 'right')
      case 'qj': return void (s.align = 'justify')
      case 'fi': return void (s.first = value ?? 0)
      case 'li': return void (s.left = value ?? 0)
      case 'rtlpar': return void (s.rtl = true)
      case 'ltrpar': return void (s.rtl = false)
      case 's': return void (s.style = value ?? 0)
      // Character and table styles are listed among the others, with numbers of their own.
      case 'cs':
      case 'ts':
      case 'ds': return void (s.dest === 'styles' && (s.style = -1))
      case 'outlinelevel': return void (s.level = value !== undefined && value < 6 ? value + 1 : 0)

      // Tables
      case 'intbl': return void (s.table = true)
      case 'cell': return inBody ? endCell() : undefined
      case 'row': return inBody ? endRow() : undefined

      // Pictures and shapes
      case 'shppict': return
      case 'shp':
      case 'shpinst':
      case 'shpgrp': return void (inBody && (s.dest = 'shape'))
      case 'shptxt':
        if (s.dest === 'shape') {
          s.dest = 'body'
          leave = endParagraph
        }
        return
      case 'pict':
        if (s.dest !== 'body' && s.dest !== 'shape') return void (s.dest = 'skip')
        s.dest = 'pict'
        leave = () => {
          const html = endPicture()
          if (html && !s.hidden) put(html)
        }
        return
      case 'picwgoal': return void (pict.width = value ?? 0)
      case 'picscalex': return void (pict.scale = value || 100)

      // Links and footnotes
      case 'fldinst':
        if (!inBody) return void (s.dest = 'skip')
        return readApart('fieldcode', (code) => {
          const to = /^HYPERLINK\s+(\\l\s+)?"([^"]*)"(?:.*?\\l\s+"([^"]*)")?/i.exec(code)
          const inside = to && (to[1] ? to[2] : !to[2] ? to[3] : '')
          // The words it is under are in the next group, inside the same one as this.
          const around = stack.at(-1)
          if (around && to) around.state.link = inside ? `#${idOf(inside)}` : /^(https?|mailto):/i.test(to[2]!) ? esc(to[2]!) : ''
        })
      case 'fldrslt': return
      case 'bkmkstart':
        if (!inBody) return void (s.dest = 'skip')
        return readApart('bookmark', (name) => put(`<a id="${idOf(name)}"></a>`))
      case 'footnote': {
        if (!inBody || flow !== book) return void (s.dest = 'skip')
        const note = emptyFlow()
        notes.push(note)
        const n = notes.length
        const before = { ...s }
        Object.assign(s, plain, { raised: 'sup', link: `#note-${n}` })
        put(String(n))
        Object.assign(s, before, plain, paragraph)
        flow = note
        leave = () => {
          endParagraph()
          endTable()
          flow = book
        }
        return
      }

      // The same text twice, in the file's alphabet and in Unicode: the second is the better one.
      case 'upr':
        s.outer = s.dest
        s.dest = 'skip'
        return
      case 'ud': return void (s.dest = s.outer)
    }
    if (UNDERLINES.test(name)) return void (s.underline = on)
    const char = CHARS[name]
    if (char !== undefined) return add(char)
    if (starred || SKIPPED.has(name)) s.dest = 'skip'
  }

  /** The names of the styles come one to a group, after what they look like. */
  function endStyle() {
    const name = apart.replace(/;[\s\S]*/, '').trim()
    apart = ''
    if (s.style < 0) return
    const level = Number(HEADING_STYLE.exec(name)?.[1] ?? 0) || (/^title$/i.test(name) ? 1 : (s.level ?? 0))
    if (level) levels.set(s.style, level)
  }

  // ---- reading --------------------------------------------------------------

  const letter = (c: number) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90)
  const digit = (c: number) => c >= 48 && c <= 57
  const hex = (c: number) => (digit(c) ? c - 48 : c >= 97 && c <= 102 ? c - 87 : c >= 65 && c <= 70 ? c - 55 : -1)

  let i = 0
  const end = bytes.length
  /** The next control word is marked `\*`: a group that may be passed over if it is not known. */
  let starred = false
  while (i < end) {
    const c = bytes[i]!
    if (c === 0x7b) {
      flushRaw()
      stand = 0
      stack.push({ state: { ...s }, leave })
      leave = undefined
      i++
    } else if (c === 0x7d) {
      flushRaw()
      stand = 0
      if (s.dest === 'styles' && stack.at(-1)?.state.dest === 'styles') endStyle()
      const done = leave
      const around = stack.pop()
      if (!around) break
      if (done) {
        // A picture goes in with the formatting around it; a footnote ends with its own.
        const mine = s
        if (s.dest === 'pict' || s.dest === 'bookmark') s = { ...around.state, dest: 'body' }
        stack.push(around)
        done()
        stack.pop()
        s = mine
      }
      s = around.state
      leave = around.leave
      i++
      if (!stack.length) break
    } else if (c === 0x5c) {
      const next = bytes[i + 1] ?? 0
      if (letter(next)) {
        let j = i + 1
        while (j < end && letter(bytes[j]!) && j - i <= 40) j++
        const name = String.fromCharCode(...bytes.subarray(i + 1, j))
        let value: number | undefined
        const minus = bytes[j] === 0x2d && digit(bytes[j + 1] ?? 0)
        if (minus) j++
        if (digit(bytes[j] ?? 0)) {
          value = 0
          while (j < end && digit(bytes[j]!)) value = value * 10 + bytes[j++]! - 48
          if (minus) value = -value
        }
        if (bytes[j] === 0x20) j++
        i = j
        if (name === 'bin') {
          const data = bytes.subarray(i, Math.min(end, i + Math.max(0, value ?? 0)))
          i += data.length
          if (stand > 0) stand--
          else if (s.dest === 'pict') pict.chunks.push(data)
          continue
        }
        if (stand > 0) {
          stand--
          continue
        }
        flushRaw()
        if (s.dest !== 'skip' || name === 'ud') word(name, value, starred)
        starred = false
        continue
      }
      i += 2
      if (next === 0x27) {
        const [a, b] = [hex(bytes[i] ?? 0), hex(bytes[i + 1] ?? 0)]
        i += 2
        if (stand > 0) stand--
        else if (a >= 0 && b >= 0) raw.push(a * 16 + b)
        continue
      }
      if (next === 0x2a) {
        starred = true
        continue
      }
      if (stand > 0) {
        stand--
        continue
      }
      if (next === 0x5c || next === 0x7b || next === 0x7d) {
        raw.push(next)
        continue
      }
      flushRaw()
      if (next === 0x7e) add('\u00a0')
      else if (next === 0x2d) add('\u00ad')
      else if (next === 0x5f) add('\u2011')
      else if (next === 0x0a || next === 0x0d) word('par', undefined, false)
    } else if (c === 0x0a || c === 0x0d) {
      i++
    } else if (s.dest === 'pict') {
      // Two letters to a byte, up to the next brace or control word.
      let j = i
      while (j < end && bytes[j] !== 0x7d && bytes[j] !== 0x5c && bytes[j] !== 0x7b) j++
      const data = new Uint8Array((j - i) >> 1)
      let n = 0
      let half = -1
      for (; i < j; i++) {
        const h = hex(bytes[i]!)
        if (h < 0) continue
        if (half < 0) half = h
        else {
          data[n++] = half * 16 + h
          half = -1
        }
      }
      if (n) pict.chunks.push(data.subarray(0, n))
    } else {
      i++
      if (stand > 0) stand--
      else if (s.dest !== 'skip' && s.dest !== 'info' && s.dest !== 'shape') raw.push(c)
    }
  }
  flushRaw()
  s = { ...s, dest: 'body' }
  flow = book
  endParagraph()
  endTable()

  if (notes.length) {
    book.blocks.push('<hr>')
    notes.forEach((note, n) => {
      const [first = '<p></p>', ...rest] = note.blocks
      book.blocks.push(first.replace(/^<(\w+)([^>]*)>/, `<$1$2 id="note-${n + 1}">${n + 1}. `), ...rest)
    })
  }
  return { html: book.blocks.join('\n'), title, author }
}
