import type { Snippet } from 'svelte'

/** What the book in use puts in the window's top bar. */
export interface BarParts {
  leading: Snippet
  actions: Snippet
  /** In place of the tabs (the search, where it needs the whole bar). */
  middle?: Snippet
  onleave: () => void
}

let parts = $state.raw<BarParts | null>(null)
let up = $state(false)

/** The top bar over the books (tabs/TabView.svelte). It stays where it is as one book takes over from another, and only its
 *  buttons change: a bar for each book flickered at every change of tab. */
export const readerBar = {
  get parts() {
    return parts
  },
  set parts(to) {
    parts = to
  },
  /** It is in sight. */
  get up() {
    return up
  },
  set up(to) {
    up = to
  },
}
