// The words of a block as elements that can be written in, and back.

import { tidy } from '../read/spans.js'

const TAGS = [['b', 'b'], ['i', 'i'], ['sup', 'sup'], ['sub', 'sub'], ['code', 'mono']]

/** `spans` as nodes. Where a link leads is kept in `links`, by its number in the list. */
export function toNodes(el, spans, links) {
  return spans.flatMap((s) => {
    if (s.page || !s.text) return []
    let nodes = s.text.split('\n').flatMap((part, i) => [...(i ? [el('br')] : []), ...(part ? [part] : [])])
    for (const [tag, name] of TAGS) if (s[name]) nodes = [el(tag, {}, nodes)]
    if (s.href) nodes = [el('span', { class: 'link', 'data-link': links.push(s.href) - 1 }, nodes)]
    return nodes
  })
}

const STYLES = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', SUP: 'sup', SUB: 'sub', CODE: 'mono' }

/** What is written in an element, as spans. */
export function fromNodes(node, links, style = {}) {
  const out = []
  for (const child of node.childNodes) {
    if (child.nodeType === 3) out.push({ ...style, text: child.data.replace(/\u00a0/g, ' ').replace(/[\r\n]+/g, ' ') })
    else if (child.nodeName === 'BR') out.push({ text: '\n' })
    else if (child.nodeType === 1) {
      const link = child.dataset.link
      const name = STYLES[child.nodeName]
      out.push(...fromNodes(child, links, { ...style, ...(name && { [name]: true }), ...(link !== undefined && { href: links[link] }) }))
    }
  }
  return out
}

/** The spans of an element being written in, without the line break the browser puts at the end of it. */
export function written(element, links) {
  const spans = fromNodes(element, links)
  while (spans.length && spans.at(-1).text === '\n') spans.pop()
  return tidy(spans)
}

/** The spans before the caret, and those after it. */
export function cutAtCaret(element, links) {
  const selection = getSelection()
  if (!selection.rangeCount || !element.contains(selection.focusNode)) return null
  const range = selection.getRangeAt(0)
  const part = (set) => {
    const r = document.createRange()
    r.selectNodeContents(element)
    set(r)
    return tidy(fromNodes(r.cloneContents(), links))
  }
  return [part((r) => r.setEnd(range.startContainer, range.startOffset)), part((r) => r.setStart(range.endContainer, range.endOffset))]
}

export function isCaretAtStart(element) {
  const selection = getSelection()
  if (!selection.isCollapsed || !element.contains(selection.focusNode)) return false
  const r = document.createRange()
  r.selectNodeContents(element)
  r.setEnd(selection.focusNode, selection.focusOffset)
  return !r.toString()
}
