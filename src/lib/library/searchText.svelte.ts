import { textOf } from './bookText'
import { COMIC_FORMATS, type Book } from './library'
import { excerpt, spans, type Span } from './searchWords'

export interface Occurrence extends Span {
  /** The chapter, or the page of a PDF. */
  index: number
  pre: string
  match: string
  post: string
  /** 0..1 through the book. */
  progress: number
  page: number | null
}
export interface InText {
  /** How many there are; `places` has the first of them. */
  count: number
  places: Occurrence[]
}

/** More than anyone goes through in a list: the book's own search has them all. */
const MOST = 500

/** Looks for words in the text of one book after another. What is found shows as it comes. */
export function createTextSearch() {
  let found = $state.raw(new Map<string, InText>())
  let running = $state(false)
  let done = $state(0)
  let all = $state(0)
  /** Books that could not be read, and those with only pictures in them (scans, comics). */
  let failed = $state(0)
  let wordless = $state(0)
  let turn = 0

  async function run(books: Book[], words: string) {
    const mine = ++turn
    let next = new Map<string, InText>()
    let fresh = true
    running = true
    done = failed = wordless = 0
    all = books.length
    for (const book of books) {
      try {
        const text = COMIC_FORMATS.includes(book.format) ? { paged: true, parts: [] } : await textOf(book, () => mine === turn)
        if (mine !== turn || !text) return
        if (!text.parts.length) wordless++
        const hit: InText = { count: 0, places: [] }
        for (const part of text.parts) {
          for (const span of spans(part.text, words)) {
            if (++hit.count > MOST) continue
            const progress = part.from + ((part.to - part.from) * span.at) / part.text.length
            hit.places.push({ ...span, ...excerpt(part.text, span), index: part.index, progress, page: text.paged ? part.index + 1 : null })
          }
        }
        if (hit.count) next = new Map(next).set(book.id, hit)
      } catch (err) {
        if (mine !== turn) return
        console.warn(`Could not search in ${book.title}`, err)
        failed++
      }
      done++
      // What was found for the last words stays until there is an answer for these.
      if (fresh || found.size !== next.size) found = next
      fresh = false
    }
    running = false
  }

  return {
    get found() {
      return found
    },
    get running() {
      return running
    },
    get done() {
      return done
    },
    get all() {
      return all
    },
    get failed() {
      return failed
    },
    get wordless() {
      return wordless
    },
    run,
    /** It is about to look in this many books. */
    wait(books: number) {
      running = true
      done = 0
      all = books
    },
    stop() {
      turn++
      running = false
    },
  }
}
