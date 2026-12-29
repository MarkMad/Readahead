// Words with their looks. A span is { text, b, i, sup, sub, mono, href, note }: only those that are so are there. A line
// break is a '\n' in the text. An empty one with a `page` is where that page starts.

const LOOKS = ['b', 'i', 'sup', 'sub', 'mono', 'href', 'note']
const sameLook = (a, b) => LOOKS.every((k) => a[k] === b[k])

/** Put neighbours of one look together, and take out the spaces nobody needs. */
export function tidy(spans) {
  const out = []
  for (const s of spans) {
    if (s.page) out.push({ ...s })
    if (!s.text) continue
    const last = out.at(-1)
    if (last && !last.page && sameLook(last, s)) last.text += s.text
    else out.push({ ...s })
  }
  let before = ' '
  for (const s of out) {
    s.text = s.text.replace(/[ \t\u00a0]{2,}/g, ' ').replace(/ ?\n ?/g, '\n')
    if (/\s$/.test(before)) s.text = s.text.replace(/^ +/, '')
    before = s.text || before
  }
  if (out.length) out.at(-1).text = out.at(-1).text.replace(/\s+$/, '')
  return out.filter((s) => s.text || s.page)
}

export const textOf = (spans) => spans.map((s) => s.text).join('')

/** About how wide a letter is beside the others, to tell where in a run something is. */
const wide = (c) => (/[ilj.,:;'|!()[\]\s]/.test(c) ? 0.5 : /[mwMWЖШЩЮжшщю@%]/.test(c) ? 1.5 : /\p{Lu}/u.test(c) ? 1.25 : 1)

/** A run cut where a link starts and ends in it: [{ text, link }]. */
function linked(run, links) {
  const middle = run.y - run.size * 0.3
  const mine = links.filter((l) => middle >= l.y0 && middle <= l.y1 && Math.min(l.x1, run.x1) - Math.max(l.x0, run.x0) > run.size * 0.2)
  if (!mine.length) return [{ text: run.text }]
  const letters = [...run.text]
  const all = letters.reduce((sum, c) => sum + wide(c), 0)
  // Where each letter starts.
  const at = [run.x0]
  for (const c of letters) at.push(at.at(-1) + (wide(c) / all) * (run.x1 - run.x0))
  const nearest = (x) => at.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(at[best] - x) ? i : best), 0)
  const isEdge = (i) => i === 0 || i === letters.length || /[\s()[\],;.–—]/.test(letters[i - 1]) !== /[\s()[\],;.–—]/.test(letters[i])
  /** The widths are only about right: a link starts and ends with a word. */
  const edge = (x) => {
    const i = nearest(x)
    for (let d = 0; d < 5; d++) for (const j of [i - d, i + d]) if (j >= 0 && j <= letters.length && isEdge(j)) return j
    return i
  }
  const out = []
  let done = 0
  for (const link of mine.sort((a, b) => a.x0 - b.x0)) {
    let from = Math.max(done, link.x0 <= run.x0 + 1 ? 0 : edge(link.x0))
    let to = link.x1 >= run.x1 - 1 ? letters.length : edge(link.x1)
    while (from < to && /[\s.,;]/.test(letters[from])) from++
    while (to > from && /[\s,;]/.test(letters[to - 1])) to--
    if (to <= from) continue
    if (from > done) out.push({ text: letters.slice(done, from).join('') })
    out.push({ text: letters.slice(from, to).join(''), link })
    done = to
  }
  if (done < letters.length) out.push({ text: letters.slice(done).join('') })
  return out
}

/** The runs of one line as spans. `links` are the places on the page that lead somewhere. */
export function spansOf(line, links = [], plain = false) {
  const spans = []
  let last = null
  for (const r of line.runs) {
    const spaced = last && (r.spaced || r.x0 - last.x1 > Math.min(r.size, last.size) * 0.22)
    const off = line.y - r.y
    const small = r.size < line.size * 0.86
    const span = {}
    // In a heading, all of it is bold: then it says nothing.
    if (r.bold && !plain) span.b = true
    if (r.italic) span.i = true
    if (r.mono && !(plain && line.mono)) span.mono = true
    if (small && off > line.size * 0.14) span.sup = true
    else if (small && off < -line.size * 0.06) span.sub = true
    if (spaced) {
      // The space between two bold words is bold, and that before one is not.
      const before = spans.at(-1)
      const space = { text: ' ' }
      for (const k of LOOKS) if (span[k] && before?.[k] === span[k]) space[k] = span[k]
      spans.push(space)
    }
    // Letters of the font's own mean nothing in another.
    for (const { text, link } of linked(r, links)) spans.push({ ...span, text: text.replace(/[\ue000-\uf8ff]/g, ''), ...(link && { href: link.url ?? link.to }) })
    last = r
  }
  return spans
}

const LETTERS = /[\p{L}\p{M}]+$/u

/**
 * Put the next line behind the spans of the ones before it. A word that was split at the end of the line is whole again:
 * `words` are those of the book, to tell a split "mountain" from a real "well-known".
 */
export function joined(spans, next, words) {
  if (!spans.length) return next
  if (!next.length) return spans
  const last = spans.at(-1)
  const text = last.text.trimEnd()
  const first = textOf(next).trimStart()
  const split = /[\p{L}\p{M}][-\u00ad\u2010]$/u.test(text) && !last.sup && /^\p{L}/u.test(first)
  if (split) {
    const before = LETTERS.exec(text.slice(0, -1))?.[0] ?? ''
    const after = /^[\p{L}\p{M}]+/u.exec(first)[0]
    const soft = text.endsWith('\u00ad')
    const whole = (before + after).toLowerCase()
    const hyphened = `${before}-${after}`.toLowerCase()
    const count = (word) => words?.get(word.toLowerCase()) ?? 0
    // "high-" and "level" in English, if the book never has "highlevel": two words it does have. The second is counted
    // once for being right here. In "English-" and "to-German" the next hyphen tells the same.
    const isTwo = words?.isEnglish && !count(whole) && before.length > 2 && count(before) > 0 && ((after.length > 2 && count(after) > 1) || /^\p{L}+-\p{L}/u.test(first))
    const keeps = !soft && (/^\p{Lu}/u.test(after) || count(hyphened) > count(whole) || isTwo)
    return tidy([...spans.slice(0, -1), { ...last, text: keeps ? text : text.slice(0, -1) }, { ...next[0], text: next[0].text.trimStart() }, ...next.slice(1)])
  }
  // "152-" and "layer", "CIFAR-" and "10": the hyphen is a real one.
  const hyphen = /[\p{L}\d]-$/u.test(text) && !/\s-$/.test(text) && /^[\p{L}\d]/u.test(first)
  // Chinese and Japanese have no spaces between words, nor between lines.
  const none = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]$/.test(text) && /^[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/.test(first)
  return tidy([...spans, ...(none || hyphen || /[\u2014/]$/.test(text) ? [] : [{ text: ' ' }]), ...next])
}
