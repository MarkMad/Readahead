/** Which context/popover menu is open, and where. Only one is open at a time. */
export const bookMenu = $state({ id: '', x: 0, y: 0, fromButton: false, above: 0, up: false, gently: false })

export const closeBookMenu = () => (bookMenu.id = '')

/** Close it slowly: what it belongs to is being picked up, and the eye is on both. */
export function letMenuGo() {
  bookMenu.gently = true
  closeBookMenu()
}

/** From a button, `x` is its right end, `above` is where its top is, and `up` says to open above it (it is in the lower half of the screen). */
function openAt(id: string, x: number, y: number, fromButton = false, above = y, up = false) {
  bookMenu.fromButton = fromButton
  bookMenu.above = above
  bookMenu.up = up
  bookMenu.gently = false
  bookMenu.id = id
  bookMenu.x = x
  bookMenu.y = y
}

/** Open from a right click (or long press), at the pointer. */
export function openMenuAtPointer(id: string, e: MouseEvent) {
  e.preventDefault()
  openAt(id, e.clientX, e.clientY)
}

/** Open or close from a "more" button, under it. */
export function toggleMenuAtButton(id: string, e: MouseEvent) {
  e.stopPropagation()
  if (bookMenu.id === id) return closeBookMenu()
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  openAt(id, r.right, r.bottom + 4, true, r.top - 4, (r.top + r.bottom) / 2 > innerHeight / 2)
}

/** A menu item's click handler: close the menu, then run the action. */
export const menuAction = (f: () => void) => () => {
  closeBookMenu()
  f()
}
