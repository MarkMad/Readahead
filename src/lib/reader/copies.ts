// A book open in several tabs has a reader in each, and each holds the lists of its own. One that has saved a change tells
// the others, which read theirs again.

export type Notes = 'highlights' | 'bookmarks' | 'characters'
interface Copy {
  book: string
  changed: (kind: Notes) => void
}
const readers = new Set<Copy>()

/** A reader, for as long as it is there. `tell` is for what it has saved. */
export function joinCopies(me: Copy): { tell: (kind: Notes) => void; leave: () => void } {
  readers.add(me)
  return {
    tell: (kind) => {
      for (const other of readers) if (other !== me && other.book === me.book) other.changed(kind)
    },
    leave: () => void readers.delete(me),
  }
}
