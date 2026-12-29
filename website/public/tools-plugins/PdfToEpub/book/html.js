// Blocks as XHTML.

import { textOf } from '../read/spans.js'

const CODES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
/** Text for XML: some characters are not allowed in it at all. */
export const escaped = (text) =>
  String(text)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"]/g, (c) => CODES[c])
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')

const isAddress = (url) => /^(https?:\/\/|mailto:)[^\s<>"]+$/i.test(url)
const addressOf = (url) => {
  try {
    return new URL(url).href
  } catch {
    return null
  }
}
export const pageMark = (page, label) => `<span epub:type="pagebreak" role="doc-pagebreak" id="p${page}" aria-label="${escaped(label)}"></span>`

/** `at` tells where things are: { place(to): an address in the book or null, label(page) }. */
export function spansHtml(spans, at) {
  return spans
    .map((s) => {
      if (s.page) return pageMark(s.page, at.label(s.page))
      let html = escaped(s.text).replace(/\n/g, '<br/>')
      if (!html) return ''
      if (s.mono) html = `<code>${html}</code>`
      if (s.i) html = `<i>${html}</i>`
      if (s.b) html = `<b>${html}</b>`
      if (s.note) return `<a epub:type="noteref" role="doc-noteref" id="r${s.note}" href="#n${s.note}"><sup>${html.trim()}</sup></a>`
      if (s.sup) html = `<sup>${html}</sup>`
      if (s.sub) html = `<sub>${html}</sub>`
      const href = !s.href ? null : typeof s.href === 'string' ? isAddress(s.href) && addressOf(s.href) : at.place(s.href)
      return href ? `<a href="${escaped(href)}">${html}</a>` : html
    })
    .join('')
}

/** What kind of list an item is of. */
function listOf({ mark }) {
  if (mark === '•') return { tag: 'ul', open: '<ul>' }
  const number = /^(\d{1,3})\.$/.exec(mark)?.[1]
  if (number) return { tag: 'ol', open: number === '1' ? '<ol>' : `<ol start="${number}">`, number: Number(number) }
  const letter = /^([a-z])\.$/.exec(mark)?.[1]
  if (letter && letter !== 'i') {
    const at = letter.charCodeAt(0) - 96
    return { tag: 'ol', open: at === 1 ? '<ol type="a">' : `<ol type="a" start="${at}">`, number: at }
  }
  // Any other mark is kept as it is written.
  return { tag: 'ul', open: '<ul class="marked">', written: true }
}

function listHtml(items, at) {
  let html = ''
  const open = []
  const close = () => {
    html += `</li></${open.pop().tag}>`
  }
  for (const item of items) {
    const kind = listOf(item)
    while (open.length && open.at(-1).depth > item.depth) close()
    let last = open.at(-1)
    if (last && last.depth === item.depth && (last.tag !== kind.tag || last.written !== kind.written)) {
      close()
      last = open.at(-1)
    }
    if (last && last.depth === item.depth) {
      html += '</li>'
      // A number that does not follow the one before.
      const value = kind.number && kind.number !== last.number + 1 ? ` value="${kind.number}"` : ''
      html += `<li${idOf(item)}${value}>`
      last.number = kind.number
    } else {
      html += `${kind.open}<li${idOf(item)}>`
      open.push({ ...kind, depth: item.depth })
    }
    html += (item.starts ?? '') + (kind.written ? `<span class="mark">${escaped(item.mark)}</span> ` : '') + spansHtml(item.spans, at)
  }
  while (open.length) close()
  return html
}

const idOf = (b) => (b.wanted ? ` id="b${b.id}"` : '')

function tableHtml(b, at) {
  const row = (cells) =>
    `<tr>${cells
      .map((c) => {
        const tag = c.head ? 'th' : 'td'
        const isNumber = !c.head && /^[\s\d.,%$€£+–−×-]+$/.test(textOf(c.spans)) && c.spans.length
        return `<${tag}${c.across > 1 ? ` colspan="${c.across}"` : ''}${c.down > 1 ? ` rowspan="${c.down}"` : ''}${isNumber ? ' class="number"' : ''}>${spansHtml(c.spans, at)}</${tag}>`
      })
      .join('')}</tr>`
  const heads = b.rows.findIndex((r) => !r.every((c) => c.head))
  const [head, body] = heads > 0 ? [b.rows.slice(0, heads), b.rows.slice(heads)] : [[], b.rows]
  return `<div class="table"><table>${head.length ? `<thead>${head.map(row).join('')}</thead>` : ''}<tbody>${body.map(row).join('')}</tbody></table></div>`
}

function pictureHtml(b, at) {
  const image = at.image(b)
  if (!image) return ''
  const alt = escaped(b.alt || '')
  return `<img src="../${image.name}" alt="${alt}" style="width:${image.wide}"/>`
}

/** Blocks as the body of a page of the book. `at` has besides: image(block) → { name, wide }. */
export function blocksHtml(blocks, at) {
  const out = []
  const notes = []
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    const starts = b.starts ?? ''
    const id = idOf(b)
    const next = blocks[i + 1]
    switch (b.type) {
      case 'heading':
        out.push(`${starts}<h${b.level}${id}>${spansHtml(b.spans, at)}</h${b.level}>`)
        break
      case 'item': {
        const items = [b]
        while (blocks[i + 1]?.type === 'item') items.push(blocks[++i])
        out.push(listHtml(items, at))
        break
      }
      case 'quote':
        out.push(`<blockquote${id}><p>${starts}${spansHtml(b.spans, at)}</p></blockquote>`)
        break
      case 'lines':
        out.push(`<p${id} class="lines">${starts}${spansHtml(b.spans, at)}</p>`)
        break
      case 'code':
        out.push(`${starts}<pre${id}>${escaped(textOf(b.spans))}</pre>`)
        break
      case 'note': {
        const own = `${starts}${b.used ? `<a role="doc-backlink" href="#r${b.note}">${escaped(b.mark)}</a>` : `<sup>${escaped(b.mark)}</sup>`} ${spansHtml(b.spans, at)}`
        if (b.used) notes.push(`<aside epub:type="footnote" role="doc-footnote" id="n${b.note}"><p>${own}</p></aside>`)
        else out.push(`<p${id} class="note">${own}</p>`)
        break
      }
      case 'picture':
      case 'table': {
        const own = b.type === 'table' ? tableHtml(b, at) : pictureHtml(b, at)
        if (!own) break
        const caption = next?.type === 'caption' && next.of !== 'after' ? blocks[++i] : null
        const text = caption ? `<figcaption${idOf(caption)}>${caption.starts ?? ''}${spansHtml(caption.spans, at)}</figcaption>` : ''
        out.push(b.formula ? `<p${id} class="formula">${starts}${own}</p>` : `<figure${id}>${starts}${own}${text}</figure>`)
        break
      }
      case 'caption':
        if (next?.type === 'table' || next?.type === 'picture') {
          i++
          const own = next.type === 'table' ? tableHtml(next, at) : pictureHtml(next, at)
          // A caption is the first or the last thing in it, so the mark of the page goes inside.
          out.push(`<figure${id}><figcaption>${starts}${spansHtml(b.spans, at)}</figcaption>${next.starts ?? ''}${own}</figure>`)
        } else out.push(`<p${id} class="caption">${starts}${spansHtml(b.spans, at)}</p>`)
        break
      default: {
        const names = [b.align === 'center' && 'center', b.small && 'small', b.flat && 'flat'].filter(Boolean).join(' ')
        out.push(`<p${id}${names ? ` class="${names}"` : ''}>${starts}${spansHtml(b.spans, at)}</p>`)
      }
    }
  }
  if (notes.length) out.push(`<section epub:type="footnotes" class="notes">\n${notes.join('\n')}\n</section>`)
  return out.join('\n')
}

