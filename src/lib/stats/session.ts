/** One sitting with a book: what all the statistics are worked out from (src-tauri/src/stats.rs keeps them). */
export interface Session {
  id: string
  bookId: string
  /** As it was called then: the book may be gone from the library since. */
  title: string
  author: string
  /** 'listen' when it was read aloud. */
  mode: 'read' | 'listen'
  /** In milliseconds, as from Date.now(). */
  startedAt: number
  endedAt: number
  /** Time spent reading, which is less than from start to end: pauses are left out. */
  seconds: number
  words: number
  pages: number
  /** Where in the book it began and ended, 0..1. */
  from: number
  to: number
  /** Minutes the reader's clock was ahead of UTC. */
  offset: number
}
