import { relink, removeFile, type BookFile, type EditableBook } from './bookFiles'
import { serializeWithProlog } from './bookView'

// Joining two of an EPUB's chapters, and parting one, with the links to them: the book's contents, its notes and its
// other chapters go on leading to the same words.

function parse(text: string | null) {
  const doc = new DOMParser().parseFromString(text ?? '', 'application/xml')
  const body = doc.getElementsByTagName('body')[0]
  return doc.getElementsByTagName('parsererror')[0] || !body ? null : { doc, body }
}

const idsIn = (root: Element) => new Set([root, ...Array.from(root.querySelectorAll('[id]'))].map((e) => e.getAttribute('id') ?? '').filter(Boolean))
const folder = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

/** Put the text of `gone` at the end of `kept`, and take `gone` out of the book. False if either does not parse. */
export function mergeInto(book: EditableBook, kept: BookFile, gone: BookFile): boolean {
  const first = parse(kept.text)
  const second = parse(gone.text)
  if (!first || !second) return false

  // Ids both chapters have: the second one's get new names.
  const taken = idsIn(first.doc.documentElement)
  const theirs = idsIn(second.body)
  const free = (id: string) => {
    let name = id
    for (let n = 2; taken.has(name) || theirs.has(name); n++) name = `${id}-${n}`
    taken.add(name)
    return name
  }
  const renamed = new Map([...theirs].filter((id) => taken.has(id)).map((id) => [id, free(id)]))

  // Links to the whole of the second chapter go to its first element, which gets an id for it if it has none.
  const bodyId = second.body.getAttribute('id') ?? ''
  const topId = second.body.firstElementChild?.getAttribute('id')
  const name = (gone.path.split('/').pop() ?? '').replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_-]+/g, '-')
  const start = topId ? (renamed.get(topId) ?? topId) : free(/^[A-Za-z_]/.test(name) ? name : `c-${name}`)
  let startUsed = false

  const sameFolder = folder(kept.path) === folder(gone.path)
  relink(
    book,
    (from, { path, id }) => {
      if (path === gone.path) {
        if (id && id !== bodyId) return { path: kept.path, id: renamed.get(id) ?? id }
        startUsed = true
        return { path: kept.path, id: start }
      }
      if (from !== gone || (sameFolder && path !== kept.path)) return null
      return { path, id }
    },
    (f) => (f === gone ? kept.path : f.path),
  )

  const a = parse(kept.text)
  const b = parse(gone.text)
  if (!a || !b) return false
  for (const el of Array.from(b.body.querySelectorAll('[id]'))) {
    const id = renamed.get(el.getAttribute('id')!)
    if (id) el.setAttribute('id', id)
  }
  if (startUsed) b.body.firstElementChild?.setAttribute('id', start)

  // The styles only the second chapter had come along.
  const head = a.doc.getElementsByTagName('head')[0]
  const what = (el: Element) => (el.localName === 'link' ? el.getAttribute('href') : el.textContent)
  const has = new Set(Array.from(head?.children ?? []).map(what))
  for (const el of Array.from(b.doc.getElementsByTagName('head')[0]?.children ?? [])) {
    if (/^(link|style)$/.test(el.localName) && !has.has(what(el))) head?.append(a.doc.importNode(el, true), a.doc.createTextNode('\n'))
  }
  for (const child of Array.from(b.body.childNodes)) a.body.append(a.doc.importNode(child, true))
  kept.text = serializeWithProlog(a.doc, kept.text ?? '')
  removeFile(book, gone.path)
  return true
}

/** After the end of `first` became the chapter `second`: links to what moved go to its new file. */
export function relinkSplit(book: EditableBook, first: BookFile, second: BookFile) {
  const a = parse(first.text)
  const b = parse(second.text)
  if (!a || !b) return
  const stayed = idsIn(a.doc.documentElement)
  const moved = idsIn(b.body)
  relink(book, (from, { path, id }) => {
    if (!id) return null
    if (path === first.path && !stayed.has(id) && moved.has(id)) return { path: second.path, id }
    if (from === second && path === second.path && !moved.has(id) && stayed.has(id)) return { path: first.path, id }
    return null
  })
}
