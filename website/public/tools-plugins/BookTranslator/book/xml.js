// Pure-JavaScript XML/XHTML parser and serializer.
// Readahead's plugin sandbox disables DOMParser, so EPUB XHTML, OPF, NCX, and FB2 files are parsed cleanly here.

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', shy: '\u00ad',
  mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', laquo: '\u00ab', raquo: '\u00bb',
  ldquo: '\u201c', rdquo: '\u201d', lsquo: '\u2018', rsquo: '\u2019', bdquo: '\u201e', sbquo: '\u201a',
  lsaquo: '\u2039', rsaquo: '\u203a', bull: '\u2022', middot: '\u00b7', copy: '\u00a9', reg: '\u00ae',
  trade: '\u2122', sect: '\u00a7', deg: '\u00b0', plusmn: '\u00b1', times: '\u00d7', divide: '\u00f7',
  euro: '\u20ac', pound: '\u00a3', yen: '\u00a5', cent: '\u00a2', para: '\u00b6', dagger: '\u2020',
  Dagger: '\u2021', thinsp: '\u2009', ensp: '\u2002', emsp: '\u2003', zwj: '\u200d', zwnj: '\u200c',
  aacute: 'á', Aacute: 'Á', agrave: 'à', Agrave: 'À', acirc: 'â', Acirc: 'Â', auml: 'ä', Auml: 'Ä',
  atilde: 'ã', Atilde: 'Ã', aring: 'å', Aring: 'Å', aelig: 'æ', AElig: 'Æ', ccedil: 'ç', Ccedil: 'Ç',
  eacute: 'é', Eacute: 'É', egrave: 'è', Egrave: 'È', ecirc: 'ê', Ecirc: 'Ê', euml: 'ë', Euml: 'Ë',
  iacute: 'í', Iacute: 'Í', igrave: 'ì', Igrave: 'Ì', icirc: 'î', Icirc: 'Î', iuml: 'ï', Iuml: 'Ï',
  ntilde: 'ñ', Ntilde: 'Ñ', oacute: 'ó', Oacute: 'Ó', ograve: 'ò', Ograve: 'Ò', ocirc: 'ô', Ocirc: 'Ô',
  ouml: 'ö', Ouml: 'Ö', otilde: 'õ', Otilde: 'Õ', oslash: 'ø', Oslash: 'Ø', oelig: 'œ', OElig: 'Œ',
  uacute: 'ú', Uacute: 'Ú', ugrave: 'ù', Ugrave: 'Ù', ucirc: 'û', Ucirc: 'Û', uuml: 'ü', Uuml: 'Ü',
  yacute: 'ý', Yacute: 'Ý', yuml: 'ÿ', szlig: 'ß',
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

export function decodeEntities(text) {
  if (!text || !text.includes('&')) return text
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10)
      if (!Number.isNaN(code) && code >= 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code)
        } catch {
          return whole
        }
      }
      return whole
    }
    return ENTITIES[body] ?? whole
  })
}

export function escapeXml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export function escapeAttr(text) {
  return escapeXml(text).replaceAll('"', '&quot;')
}

/** Parse attributes string inside an opening tag into `[name, value][]` preserving original order. */
function parseAttrs(raw) {
  const attrs = []
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m
  while ((m = re.exec(raw))) {
    const val = m[2] ?? m[3] ?? m[4] ?? ''
    attrs.push([m[1], decodeEntities(val)])
  }
  return attrs
}

/**
 * Parse an XML or XHTML document into a lightweight node tree:
 * - `{ type: 'root', children }`
 * - `{ type: 'element', name, local, attrs: [[k, v], ...], children, selfClosing }`
 * - `{ type: 'text', value }`
 * - `{ type: 'raw', value }` (XML decl, DOCTYPE, comments, CDATA, processing instructions)
 */
export function parseXml(source, { htmlVoid = true } = {}) {
  const root = { type: 'root', children: [] }
  const stack = [root]
  const n = source.length
  let i = 0

  const top = () => stack[stack.length - 1]
  const localOf = (name) => {
    const idx = name.indexOf(':')
    return (idx >= 0 ? name.slice(idx + 1) : name).toLowerCase()
  }

  while (i < n) {
    const lt = source.indexOf('<', i)
    if (lt < 0) {
      if (i < n) top().children.push({ type: 'text', value: decodeEntities(source.slice(i)) })
      break
    }
    if (lt > i) {
      top().children.push({ type: 'text', value: decodeEntities(source.slice(i, lt)) })
    }

    // Comments, CDATA, DOCTYPE, XML/PI declarations
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4)
      const to = end < 0 ? n : end + 3
      top().children.push({ type: 'raw', value: source.slice(lt, to) })
      i = to
      continue
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9)
      const to = end < 0 ? n : end + 3
      top().children.push({ type: 'cdata', value: source.slice(lt + 9, end < 0 ? n : end) })
      i = to
      continue
    }
    if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2)
      const to = end < 0 ? n : end + 2
      top().children.push({ type: 'raw', value: source.slice(lt, to) })
      i = to
      continue
    }
    if (source.startsWith('<!', lt)) {
      // DOCTYPE (may contain internal subset `[...]`)
      let p = lt + 2
      let depth = 0
      while (p < n) {
        const ch = source[p]
        if (ch === '[') depth++
        else if (ch === ']' && depth > 0) depth--
        else if (ch === '>' && depth === 0) break
        p++
      }
      const to = p < n ? p + 1 : n
      top().children.push({ type: 'raw', value: source.slice(lt, to) })
      i = to
      continue
    }

    // Find closing `>` respecting quoted attribute values.
    let gt = lt + 1
    let quote = ''
    while (gt < n) {
      const ch = source[gt]
      if (quote) {
        if (ch === quote) quote = ''
      } else if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === '>') {
        break
      }
      gt++
    }
    if (gt >= n) {
      top().children.push({ type: 'text', value: source.slice(lt) })
      break
    }

    const inner = source.slice(lt + 1, gt).trim()
    i = gt + 1

    if (!inner) continue
    if (inner[0] === '/') {
      const closeName = inner.slice(1).trim().toLowerCase()
      const closeLocal = localOf(closeName)
      // Unwind to the matching open element if present.
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].name.toLowerCase() === closeName || stack[s].local === closeLocal) {
          stack.length = s
          break
        }
      }
      continue
    }

    const selfClosing = inner.endsWith('/')
    const body = selfClosing ? inner.slice(0, -1).trim() : inner
    const sp = body.search(/\s/)
    const name = sp < 0 ? body : body.slice(0, sp)
    if (!name || !/^[A-Za-z_:]/.test(name)) {
      top().children.push({ type: 'text', value: source.slice(lt, i) })
      continue
    }
    const local = localOf(name)
    const attrs = sp < 0 ? [] : parseAttrs(body.slice(sp + 1))
    const node = { type: 'element', name, local, attrs, children: [], selfClosing: selfClosing || (htmlVoid && VOID_TAGS.has(local)) }
    top().children.push(node)

    if (!node.selfClosing) {
      // Raw-text elements (`script`, `style`) should not have `<` inside parsed as tags.
      if (local === 'script' || local === 'style') {
        const closeRe = new RegExp(`</\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*>`, 'i')
        const rest = source.slice(i)
        const m = closeRe.exec(rest)
        if (m) {
          node.children.push({ type: 'raw', value: rest.slice(0, m.index) })
          i += m.index + m[0].length
        } else {
          node.children.push({ type: 'raw', value: rest })
          i = n
        }
      } else {
        stack.push(node)
      }
    }
  }
  return root
}

/** Serialize a parsed XML/XHTML node tree back to valid XML. */
export function serializeXml(node) {
  if (!node) return ''
  if (node.type === 'root') return node.children.map(serializeXml).join('')
  if (node.type === 'text') return escapeXml(node.value)
  if (node.type === 'raw') return node.value
  if (node.type === 'cdata') return `<![CDATA[${node.value}]]>`
  if (node.type === 'element') {
    const attrs = node.attrs.length
      ? ' ' + node.attrs.map(([k, v]) => `${k}="${escapeAttr(v)}"`).join(' ')
      : ''
    if (node.selfClosing && !node.children.length) return `<${node.name}${attrs}/>`
    return `<${node.name}${attrs}>${node.children.map(serializeXml).join('')}</${node.name}>`
  }
  return ''
}

export function getAttr(node, name) {
  if (!node?.attrs) return null
  const low = name.toLowerCase()
  const found = node.attrs.find(([k]) => k.toLowerCase() === low)
  return found ? found[1] : null
}

export function setAttr(node, name, value) {
  if (!node?.attrs) return
  const low = name.toLowerCase()
  const found = node.attrs.find(([k]) => k.toLowerCase() === low)
  if (found) found[1] = value
  else node.attrs.push([name, value])
}

export function findFirst(node, localName) {
  if (!node?.children) return null
  const low = localName.toLowerCase()
  for (const child of node.children) {
    if (child.type === 'element') {
      if (child.local === low) return child
      const deeper = findFirst(child, low)
      if (deeper) return deeper
    }
  }
  return null
}

export function findAll(node, localName, out = []) {
  if (!node?.children) return out
  const low = localName.toLowerCase()
  for (const child of node.children) {
    if (child.type === 'element') {
      if (child.local === low) out.push(child)
      findAll(child, low, out)
    }
  }
  return out
}

export function textContent(node) {
  if (!node) return ''
  if (node.type === 'text' || node.type === 'cdata') return node.value
  if (node.type === 'element' || node.type === 'root') {
    if (node.local === 'br') return '\n'
    return node.children.map(textContent).join('')
  }
  return ''
}

/** Decode raw bytes using the XML declaration's encoding (handles Windows-1251 Russian FB2s too). */
export function decodeXmlBytes(bytes) {
  // Check UTF-16 BOM
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  // Peek ASCII header for `encoding="..."`
  const head = new TextDecoder('ascii').decode(bytes.subarray(0, Math.min(256, bytes.length)))
  const match = /encoding\s*=\s*["']([^"']+)["']/i.exec(head)
  const enc = match ? match[1].trim().toLowerCase() : 'utf-8'
  try {
    return new TextDecoder(enc).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}
