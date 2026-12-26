// The reader's books: into which groups they go, and in which order they stand there.

const isRead = (b) => b.read ?? b.progress >= 0.99
const compare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
/** By the last name, as in a library. */
const nameOf = (author) => {
  const first = author.split(/\s*[;&]\s*/)[0].trim()
  return first.includes(',') ? first : `${first.split(/\s+/).at(-1)} ${first}`
}
const byAuthor = (a, b) =>
  !a.author - !b.author || compare(nameOf(a.author), nameOf(b.author)) || compare(a.series, b.series) || compare(a.seriesIndex, b.seriesIndex) || compare(a.title, b.title)
const ORDERS = {
  author: byAuthor,
  title: (a, b) => compare(a.title, b.title),
  recent: (a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0) || b.addedAt - a.addedAt,
  added: (a, b) => b.addedAt - a.addedAt,
}

/** 'Parent / Child', for a folder in another. */
function pathOf(folder, all) {
  const names = []
  for (let f = folder; f && names.length < 9; f = all.get(f.parent)) names.unshift(f.name)
  return names.join(' / ')
}

/** [{ name, books }], by folder, author, series, tag or status. `words`: how the rest is called (words.js). */
export function groupsOf(books, folders, by, order, words) {
  const known = new Map(folders.map((f) => [f.id, f]))
  if (by === 'folder' && !books.some((b) => known.has(b.folder))) by = 'status'
  const sorted = [...books].sort(ORDERS[order] ?? byAuthor)
  if (by === 'none') return [{ name: words.all, books: sorted }]
  if (by === 'status') {
    const [reading, waiting, done] = [[], [], []]
    for (const b of sorted) (isRead(b) ? done : b.progress > 0 ? reading : waiting).push(b)
    return [
      { name: words.reading, books: reading },
      { name: words.toRead, books: waiting },
      { name: words.finished, books: done },
    ].filter((g) => g.books.length)
  }
  const [name, rest] = {
    folder: [(b) => known.has(b.folder) && pathOf(known.get(b.folder), known), words.noFolder],
    author: [(b) => b.author, words.noAuthor],
    series: [(b) => b.series, words.noSeries],
    tag: [(b) => b.tags[0], words.noTag],
  }[by]
  const groups = new Map()
  for (const b of sorted) {
    const key = name(b) || ''
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(b)
  }
  const sorting = by === 'author' ? (a, b) => compare(nameOf(a), nameOf(b)) : compare
  if (by === 'series') for (const list of groups.values()) list.sort((a, b) => compare(a.seriesIndex, b.seriesIndex) || compare(a.title, b.title))
  return [...groups].sort(([a], [b]) => !a - !b || sorting(a, b)).map(([key, list]) => ({ name: key || rest, books: list }))
}

/** Which books show their cover first: the ones read last, then the newest. */
export function ranksOf(books) {
  const newest = [...books].sort(ORDERS.recent)
  return new Map(newest.map((b, i) => [b.id, i]))
}

export const matches = (book, words) => {
  const text = `${book.title} ${book.author} ${book.series} ${book.tags.join(' ')}`.toLocaleLowerCase()
  return words.toLocaleLowerCase().split(/\s+/).every((w) => text.includes(w))
}
