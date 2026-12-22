import { onReading, reading } from './reading'

/**
 * Plugins colour and mark words in the book without touching its pages: they are given its text, say where a style goes,
 * and the browser paints it there (CSS custom highlights). The pages stay as they are, so a place in the book, a
 * highlight, a search or the page count comes out the same with a plugin on or off.
 */

export interface DecorationStyle {
  /** true, or how bold: 0.5 is half as much. */
  bold?: boolean | number
  color?: string
  background?: string
  underline?: boolean | 'solid' | 'dotted' | 'dashed' | 'wavy' | 'double'
  underlineColor?: string
  strike?: boolean
}

/** A piece of the book's text: a paragraph, a heading, a line of a list. */
export interface TextBlock {
  text: string
  /** The element it is: 'p', 'h2', 'li'. */
  tag: string
}

type Block = TextBlock & { nodes: { node: Text; at: number }[] }

export interface Decoration {
  /** Unique among all plugins. */
  key: string
  css: string[]
  /** Four numbers for each stretch: which piece, from, to, which of the styles. */
  find(blocks: TextBlock[]): Promise<unknown>
  failed(message: string): void
}

const INLINE = new Set(
  'a abbr b bdi bdo big cite del dfn em font i ins label mark q rb ruby s small span strike strong sub sup time tt u var wbr'.split(' '),
)
/** Not running text: a plugin sees one odd character in its place, so the words around it stay apart. */
const ATOM = new Set('audio button canvas code img input kbd math object picture rp rt samp select svg textarea video'.split(' '))
const SKIP = new Set('head iframe link meta noscript pre script style template title'.split(' '))
const GAP = '\uFFFC'

/** The text of a page, by paragraph, and where each part of it is. */
export function blocksOf(doc: Document): Block[] {
  const out: Block[] = []
  let open: Block | null = null
  const close = () => {
    if (open?.text.trim()) out.push(open)
    open = null
  }
  const walk = (parent: Element, tag: string) => {
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.nodeValue ?? ''
        if (!text) continue
        open ??= { text: '', tag, nodes: [] }
        open.nodes.push({ node: node as Text, at: open.text.length })
        open.text += text
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element
        const name = el.localName
        if (SKIP.has(name) || el.getAttribute('aria-hidden') === 'true') continue
        if (ATOM.has(name)) {
          if (open) open.text += GAP
        } else if (name === 'br') {
          if (open) open.text += '\n'
        } else if (INLINE.has(name)) walk(el, tag)
        else {
          close()
          walk(el, name)
          close()
        }
      }
    }
  }
  if (doc.body) walk(doc.body, 'body')
  close()
  return out
}

/** The place `offset` characters into a piece of text; `end`: as the end of a stretch, so it stays in the word before. */
function place(block: Block, offset: number, end: boolean): [Text, number] | null {
  let [low, high] = [0, block.nodes.length - 1]
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (end ? block.nodes[mid]!.at < offset : block.nodes[mid]!.at <= offset) low = mid
    else high = mid - 1
  }
  const { node, at } = block.nodes[low]!
  return [node, Math.min(offset - at, node.length)]
}

const number = (v: unknown, least: number, most: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(most, Math.max(least, v)) : null

/** The colours a plugin can use: the theme's by name, or its own as #rrggbb (#rrggbbaa: see-through). */
function color(v: unknown): string | null {
  if (v == null) return null
  const named: Record<string, string> = {
    fg: 'var(--ra-fg)',
    accent: 'var(--ra-accent)',
    muted: 'color-mix(in srgb, var(--ra-fg) 55%, var(--ra-bg))',
    'accent-soft': 'color-mix(in srgb, var(--ra-accent) 22%, transparent)',
  }
  if (typeof v === 'string' && Object.hasOwn(named, v)) return named[v]!
  if (typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) return v
  throw new Error(`${JSON.stringify(v)} is not a colour: use #rrggbb, or one of ${Object.keys(named).join(', ')}`)
}

const LINES = ['solid', 'dotted', 'dashed', 'wavy', 'double']

/** A style as CSS. A plugin's words never get into it: only what is known here does. */
export function decorationCss(s: DecorationStyle): string {
  const css: string[] = []
  const bold = s.bold === true ? 1 : number(s.bold, 0, 3)
  // A painted-over style cannot change the font, which would move the text; the letters are drawn thicker instead.
  if (bold) css.push(`text-shadow: ${(0.03 * bold).toFixed(3)}em 0 0 currentColor, ${(-0.015 * bold).toFixed(3)}em 0 0 currentColor`)
  if (s.color != null) css.push(`color: ${color(s.color)}`)
  if (s.background != null) css.push(`background-color: ${color(s.background)}`)
  const lines = [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ')
  if (lines) css.push(`text-decoration: ${lines} ${LINES.includes(s.underline as string) ? s.underline : 'solid'} ${color(s.underlineColor) ?? 'currentColor'}`)
  return css.join('; ')
}

// ---- Painting

const all = new Map<string, Decoration & { names: string[]; turn: number }>()
const pages = new Map<Document, { blocks: Block[] | null; watch: MutationObserver }>()
let made = 0

/** As many paragraphs as are given to a plugin at once: a long chapter is marked a part at a time. */
const PART = 150
const MOST = 200_000

type PageWindow = Window & typeof globalThis

function drawStyles(doc: Document) {
  const id = 'readahead-decorations'
  const style = doc.getElementById(id) ?? doc.head?.appendChild(Object.assign(doc.createElement('style'), { id }))
  if (style)
    style.textContent = [...all.values()].flatMap((d) => d.css.map((css, i) => `::highlight(${d.names[i]}) { ${css} }`)).join('\n')
}

const highlightsOf = (doc: Document) => (doc.defaultView as PageWindow | null)?.CSS?.highlights

function clear(doc: Document, names: string[]) {
  for (const name of names) highlightsOf(doc)?.delete(name)
}

async function paint(d: Decoration & { names: string[]; turn: number }, doc: Document) {
  const page = pages.get(doc)
  const win = doc.defaultView as PageWindow | null
  if (!page || !win?.CSS?.highlights) return
  const blocks = (page.blocks ??= blocksOf(doc))
  const turn = d.turn
  const lit = d.css.map(() => new win.Highlight())
  let count = 0
  try {
    for (let from = 0; from < blocks.length; from += PART) {
      const part = blocks.slice(from, from + PART)
      const found = await d.find(part.map(({ text, tag }) => ({ text, tag })))
      // Meanwhile it was asked again, taken off, or the page left.
      if (all.get(d.key) !== d || d.turn !== turn || pages.get(doc) !== page || page.blocks !== blocks) return
      if (!Array.isArray(found)) throw new Error('find must return a list of [start, end]')
      for (let i = 0; i + 3 < found.length && count < MOST; i += 4) {
        const [which, start, end, style] = found.slice(i, i + 4) as unknown[]
        const block = part[which as number]
        if (![start, end].every(Number.isInteger) || !block || !lit[style as number] || (start as number) < 0 || (end as number) > block.text.length)
          throw new Error(`find gave ${JSON.stringify([start, end])}, which is not in the text`)
        if ((start as number) >= (end as number)) continue
        const a = place(block, start as number, false)!
        const b = place(block, end as number, true)!
        lit[style as number]!.add(new win.StaticRange({ startContainer: a[0], startOffset: a[1], endContainer: b[0], endOffset: b[1] }))
        count++
      }
      // The first part is on screen as soon as it is known.
      d.names.forEach((name, i) => win.CSS.highlights.set(name, lit[i]!))
    }
    if (!blocks.length) clear(doc, d.names)
  } catch (e) {
    clear(doc, d.names)
    d.failed(e instanceof Error ? e.message : String(e))
  }
}

export function addDecoration(d: Decoration) {
  const mine = { ...d, names: d.css.map(() => `readahead-${++made}`), turn: 0 }
  all.set(d.key, mine)
  for (const doc of pages.keys()) {
    drawStyles(doc)
    void paint(mine, doc)
  }
}

/** With `plugin`, every decoration of the plugin with that id. */
export function removeDecoration(key: string, plugin = false) {
  if (plugin) return void [...all.keys()].filter((k) => k.startsWith(`${key}/`)).forEach((k) => removeDecoration(k))
  const d = all.get(key)
  if (!d) return
  all.delete(key)
  for (const doc of pages.keys()) {
    clear(doc, d.names)
    drawStyles(doc)
  }
}

/** Ask the plugin again where the style goes. */
export function refreshDecoration(key: string) {
  const d = all.get(key)
  if (!d) return
  d.turn++
  for (const doc of pages.keys()) void paint(d, doc)
}

/** A chapter is on screen: mark it. */
export function decoratePage(doc: Document) {
  if (reading()?.fixedLayout) return
  const shown = reading()?.docs() ?? []
  for (const [old, page] of pages)
    if (!shown.includes(old)) {
      page.watch.disconnect()
      pages.delete(old)
    }
  if (pages.has(doc) || !doc.body) return
  // The reader itself moves paragraphs about (page footnotes, reader/footnoteSpace.ts): find the text again.
  let soon: ReturnType<typeof setTimeout> | undefined
  const watch = new MutationObserver(() => {
    clearTimeout(soon)
    soon = setTimeout(() => {
      const page = pages.get(doc)
      if (!page) return
      page.blocks = null
      for (const d of all.values()) void paint(d, doc)
    }, 60)
  })
  watch.observe(doc.body, { childList: true, characterData: true, subtree: true })
  pages.set(doc, { blocks: null, watch })
  if (!all.size) return
  drawStyles(doc)
  for (const d of all.values()) void paint(d, doc)
}

onReading((book) => {
  if (book) return book.docs().forEach(decoratePage)
  for (const page of pages.values()) page.watch.disconnect()
  pages.clear()
})
