import { flushSync } from 'svelte'
import { settings } from '../settings/settings.svelte'
import { viewTransition } from '../ui/viewTransition'

/**
 * Go into a folder, or out of it. Going in, the tile's box opens out into the folder's shelf and each small cover in it
 * grows into that book's cover there; going out is the same backwards (a view transition, as the grid and list switch in
 * LibraryControls). `books` are the ids of the books on the tile, `go` changes the shelf. A folder shown as a chip has no
 * covers on it: the chip itself opens out.
 */
export function zoomFolder(id: string, books: string[], opening: boolean, go: () => void) {
  if (!settings.animations) return go()
  const tile = `[data-folder="${CSS.escape(id)}"]`
  const box = `${tile} .box, .folder${tile}`
  const named: HTMLElement[] = []
  const name = (selector: string, as: string) => {
    const el = document.querySelector<HTMLElement>(selector)
    if (!el) return
    el.style.viewTransitionName = as
    named.push(el)
  }
  const clear = () => named.splice(0).forEach((el) => (el.style.viewTransitionName = ''))
  /** Name what moves, as it is on the tile or in the folder, where a book may be on the tile of a folder inside. */
  const nameAll = (onTile: boolean) => {
    name(onTile ? box : '.books', 'folder-open')
    books.forEach((book, i) => {
      const b = CSS.escape(book)
      name(onTile ? `${tile} .mini[data-id="${b}"]` : `article[data-book="${b}"] .cover, .mini[data-id="${b}"]`, `folder-book-${i}`)
    })
  }

  nameAll(opening)
  const playing = viewTransition(() => {
    flushSync(go)
    clear()
    // The folder may have been left scrolled far down: back to where its tile is.
    if (!opening) document.querySelector(box)?.scrollIntoView({ block: 'nearest' })
    nameAll(!opening)
  })
  if (!playing) {
    clear()
    return go()
  }
  void playing.finally(clear)
}
