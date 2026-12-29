// Finds the pictures on a page: photographs, and drawings made of many lines and shapes, with the words that belong to
// them. A figure is a box with { kind: 'figure', text }: it is drawn from the page when the book is made, so what is seen
// on the page is what is seen in the book, with everything that lies over a picture.

import { areaOf, around, clustered, cut, grown, heightOf, overlapX, overlapY, shareIn, widthOf } from './box.js'

/** Smaller than this, in points, a picture is a bullet or an ornament. */
const SMALL = 14

const NAMES =
  // A scan reads "Fig." as "Fia." now and then.
  /^(fi[ga](ure|\.|,|s\.)?|table|tab\.|plate|chart|map|illustration|abb(ildung|\.)|tabelle|tableau|planche|рис(унок|\.)|табл(ица|\.)|мал(юнок|\.)|tabelul|figura|figuur|rysunek|tabela|tabla|ilustración|ilustrația)\s*([a-z]?\d+([.-]\d+)*|[ivx]+)[a-z]?(?![\p{L}\d])/iu

/** "Figure 3. A house" is a caption, and "Figure 3 shows a house" is a sentence. */
export function isCaption(text) {
  // A scan can have a speck in front of it, or its 1 read as a line.
  text = text.replace(/^[^\p{L}\p{N}(]\s?(?=\p{L})/u, '').replace(/^(\p{L}+\.?) [|lI!](?=[.:])/u, '$1 1')
  const name = NAMES.exec(text)?.[0]
  return !!name && /^(\s*$|\s*[.:,)|—–-]|\s+[\p{Lu}(“"])/u.test(text.slice(name.length))
}

export function figuresOf(page, tables, pieces, body) {
  const whole = { x0: 0, y0: 0, x1: page.width, y1: page.height }
  const free = (b) => !tables.some((t) => shareIn(grown(b, 0.5), grown(t, 4)) > 0.7)
  // A picture behind a whole page of text is its paper: a scan that has been read before.
  const isText = pieces.reduce((sum, p) => sum + p.text.length, 0) > 200
  const pictures = page.pictures.filter((b) => free(b) && !(isText && areaOf(cut(b, whole)) > areaOf(whole) * 0.7)).map((b) => ({ ...cut(b, whole), picture: true }))
  // What is behind the text of the whole page is paper; a coloured box with text in it is only a box.
  const drawings = page.drawings.filter((d) => {
    if (!free(d) || areaOf(d) > areaOf(whole) * 0.7) return false
    const holds = pieces.filter((p) => shareIn(p, d) > 0.9 && p.text.length > 25).length
    return holds < (d.plain ? 1 : 3)
  })
  const rules = page.rules.filter(free)
  // A line belongs to a drawing if it is among its shapes; on its own it is only a line.
  const marks = [...pictures, ...drawings.map((d) => ({ ...d, drawing: true })), ...rules.map((r) => ({ ...r, rule: true }))]
  const figures = []
  for (const { box, of } of clustered(marks, Math.max(5, body * 0.6))) {
    const has = (what) => of.filter((m) => m[what]).length
    const [w, h] = [widthOf(box), heightOf(box)]
    if (has('picture')) {
      if (w < SMALL || h < SMALL) continue
    } else {
      const curves = of.filter((m) => m.drawing && !m.plain).length
      const lines = has('rule')
      // A few boxes and lines are only there to set the text apart. A chart has many.
      if (w < 30 || h < 24 || (curves < 3 && has('drawing') + lines < 8)) continue
      if (curves < 3 && lines === of.length && lines < 12) continue
      // A frame around text is not a drawing.
      if (pieces.filter((p) => shareIn(p, box) > 0.9 && p.text.length > 40).length > 3) continue
    }
    figures.push({ ...cut(box, whole), kind: 'figure', solid: !!has('picture') })
  }

  // The words on it and right beside it are part of it: the names of its parts, and the numbers along a chart.
  const taken = new Set()
  for (const f of figures) {
    let grew = true
    while (grew) {
      grew = false
      for (const p of pieces) {
        if (taken.has(p) || isCaption(p.text)) continue
        const inside = shareIn(p, f)
        const isLabel = p.text.length < 28 && p.size < body * 1.1 && widthOf(p) < Math.max(widthOf(f) * 0.6, 40)
        const beside = !f.solid && isLabel && overlapX(p, f) > -body * 0.7 && overlapY(p, f) > -body * 0.5
        if (inside < 0.5 && !beside) continue
        // A line of the text that only starts at its edge is not.
        if (inside < 0.9 && !isLabel) continue
        taken.add(p)
        const next = around([f, p])
        if (areaOf(next) > areaOf(f) * 1.001) grew = true
        Object.assign(f, next)
      }
    }
  }
  // What stands over one caption is one figure, with the names of its parts: "left" and "right" mean something then.
  for (const c of pieces.filter((p) => /^(fi[ga]|abb|рис|мал|rys)/i.test(p.text) && isCaption(p.text))) {
    const above = [...figures, ...pieces.filter((p) => !taken.has(p))].filter((i) => i !== c && i.y1 <= c.y0 + body * 0.4).sort((a, b) => b.y1 - a.y1)
    let box = { ...cut(c, whole) }
    const mine = []
    for (const i of above) {
      if (overlapX(i, box) <= 0) continue
      if (box.y0 - i.y1 > body * 3.5) break
      const isFigure = i.kind === 'figure'
      if (!isFigure && !(i.text.length < 42 && widthOf(i) < Math.max(widthOf(box) * 0.55, 60) && i.size < body * 1.15 && !isCaption(i.text))) break
      mine.push(i)
      box = around([box, i])
    }
    // Words over the last picture may be the text before it.
    while (mine.length && mine.at(-1).kind !== 'figure' && mine.at(-1).text.length > 25) mine.pop()
    const parts = mine.filter((i) => i.kind === 'figure')
    if (!parts.length || mine.length < 2) continue
    const [first] = parts
    for (const i of mine) {
      if (i.kind === 'figure') {
        first.solid ||= i.solid
        if (i !== first) figures.splice(figures.indexOf(i), 1)
      } else taken.add(i)
    }
    Object.assign(first, around(mine))
  }

  // The name of an axis stands on its side, right beside the chart.
  for (const side of page.sides ?? []) {
    const f = figures.find((g) => overlapX(g, side) > -body * 1.6 && overlapY(g, side) > -body * 0.5)
    if (f) Object.assign(f, around([f, side]))
  }

  // Those that have grown into each other are one.
  const joined = clustered(figures, 1).map(({ box, of }) => ({ ...box, kind: 'figure', solid: of.some((f) => f.solid) }))
  for (const f of joined) {
    Object.assign(f, cut(grown(f, 1.5), whole))
    const words = pieces.filter((p) => taken.has(p) && shareIn(p, f) > 0.5)
    f.text = words.map((p) => p.text).join(' ')
  }
  return { figures: joined, taken }
}
