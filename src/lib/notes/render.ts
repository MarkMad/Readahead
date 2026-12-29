// A note's Markdown and math as elements. Loaded only when a note needs it (load.ts).
//
// A note can arrive from another device or a plugin, and the page it is shown in can call the app's backend, so nothing
// in it may run. Three things see to that: its HTML is shown as text rather than read, DOMPurify takes out anything
// Markdown did not make, and KaTeX runs without the commands that make links or load files (`trust: false`).
import DOMPurify from 'dompurify'
import katex from 'katex'
import { Marked } from 'marked'
import 'katex/dist/katex.min.css'
import './note.css'
import { BLOCK_MATH, DISPLAY_MATH, INLINE_MATH } from './syntax'

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export const safeAddress = (url: string) => /^(?:https?|mailto):/i.test(url)

/** The formulas of the note being rendered: each leaves a numbered place in the HTML, filled once that is clean. */
let formulas: { tex: string; display: boolean }[] = []
const place = (tag: 'span' | 'div', tex: string, display: boolean) =>
  `<${tag} data-math="${formulas.push({ tex, display }) - 1}"></${tag}>`

const marked = new Marked({
  gfm: true,
  // A new line is a new line, as in the plain notes written so far.
  breaks: true,
  extensions: [
    {
      name: 'blockMath',
      level: 'block',
      start: (src) => src.match(/^ {0,3}\$\$/m)?.index,
      tokenizer(src) {
        const m = BLOCK_MATH.exec(src)
        if (m) return { type: 'blockMath', raw: m[0], text: m[1]!.trim() }
      },
      renderer: (token) => place('div', token.text as string, true),
    },
    {
      name: 'inlineMath',
      level: 'inline',
      // Not a `\$`, which is a dollar sign.
      start: (src) => src.match(/(?<!\\)\$/)?.index,
      tokenizer(src) {
        const display = DISPLAY_MATH.exec(src)
        const m = display ?? INLINE_MATH.exec(src)
        if (m) return { type: 'inlineMath', raw: m[0], text: m[1]!, display: !!display }
      },
      renderer: (token) => place('span', token.text as string, token.display as boolean),
    },
  ],
  renderer: {
    html: ({ text, block }) => (block ? `<p>${escape(text.trim())}</p>` : escape(text)),
    link({ href, tokens }) {
      const words = this.parser.parseInline(tokens)
      return safeAddress(href) ? `<a href="${escape(href)}">${words}</a>` : words
    },
    // A picture from the web would tell its server each time the note is read: a link to it instead.
    image: ({ href, text }) => (safeAddress(href) ? `<a href="${escape(href)}">${escape(text || href)}</a>` : escape(text)),
  },
})

const TAGS = [
  'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'em', 'strong', 'del', 'code', 'pre', 'blockquote', 'ul', 'ol',
  'li', 'input', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span', 'div', '#text',
]

/** A formula as elements. One that cannot be read is shown as written, in red. */
export function renderMath(tex: string, display: boolean): HTMLElement {
  const el = document.createElement('span')
  el.className = display ? 'math display' : 'math'
  try {
    katex.render(tex, el, {
      displayMode: display, throwOnError: false, trust: false, strict: 'ignore', maxSize: 20, maxExpand: 300,
      errorColor: 'var(--accent, #c0392b)',
    })
  } catch {
    el.textContent = tex
  }
  return el
}

/** `links`: false where the note is itself inside a button, which pressing anywhere must press. */
export function renderNote(text: string, links = true): DocumentFragment {
  formulas = []
  const html = marked.parse(text, { async: false })
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: ['href', 'data-math', 'type', 'checked', 'disabled', 'align', 'start'],
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  })!
  for (const el of clean.querySelectorAll('[data-math]')) {
    const f = formulas[Number(el.getAttribute('data-math'))]
    if (f) el.replaceWith(renderMath(f.tex, f.display))
    else el.remove()
  }
  for (const a of clean.querySelectorAll('a')) {
    if (links && safeAddress(a.getAttribute('href') ?? '')) continue
    const span = document.createElement('span')
    span.className = 'link'
    span.append(...a.childNodes)
    a.replaceWith(span)
  }
  formulas = []
  return clean
}
