// Importing books, one or thousands. It goes on while the library is not on screen (a book is open), so what it has
// done is kept here, for the library page to show when it is there.
import { t } from '../i18n'
import { importBook, readMetadata } from './library'
import { failure } from './pickFiles'
import { setBookFolder } from './folders'

export const importing = $state({
  left: 0,
  total: 0,
  /** Counts up when the library has something new to show. */
  changed: 0,
  /** What came of the last import, until the page has said it. */
  outcome: '',
})

/** With many books coming in, the whole library is not read again for each. */
const EVERY_MS = 1500
let last = 0
let timer: ReturnType<typeof setTimeout> | undefined
export function libraryChanged() {
  timer ??= setTimeout(showNow, Math.max(0, last + EVERY_MS - Date.now()))
}
function showNow() {
  clearTimeout(timer)
  timer = undefined
  last = Date.now()
  importing.changed++
}

let stops = 0
/** Stop after the book being added; those added stay. */
export const stopImporting = () => void stops++

/** Failures named in the message; more than these are counted. */
const NAMED = 3

export interface Job {
  path: string
  /** The library folder it goes in, asked only for a book that is new: one is made for it if need be. */
  place: () => string | null | Promise<string | null>
  /** It is in the library, now or already. */
  done?: () => void
}

export async function importAll(jobs: Job[]) {
  const stopsBefore = stops
  importing.left += jobs.length
  importing.total += jobs.length
  let todo = jobs.length
  let added = 0
  let existing = 0
  const failed: string[] = []
  for (const { path, place, done } of jobs) {
    if (stops !== stopsBefore) break
    try {
      const { book, isNew } = await importBook(path)
      if (isNew) {
        added++
        // Place the book in its chosen folder before reading metadata, so automatic rules see where the reader put it.
        try {
          const folder = await place()
          if (folder) await setBookFolder(book.id, folder)
        } catch (e) {
          console.error('The book stays outside its folder', e)
        }
        // The book is in the library now; its title, details, cover and automatic rules follow when it has been read.
        readMetadata(book).then(libraryChanged, console.error)
      } else existing++
      done?.()
    } catch (e) {
      console.error(e)
      failed.push(failure(path, e))
    }
    todo--
    importing.left--
    libraryChanged()
  }
  importing.left -= todo
  if (!importing.left) importing.total = 0
  const parts = []
  if (added) parts.push(t('home.added', { n: added }))
  if (existing) parts.push(t('home.already', { n: existing }))
  if (failed.length) {
    const more = failed.length - NAMED
    parts.push(t('home.failed', { list: failed.slice(0, NAMED).join(', ') + (more > 0 ? ` +${more}` : '') }))
  }
  if (todo) parts.push(t('folder.stopped', { n: todo }))
  showNow()
  importing.outcome = parts.join(' · ')
}
