// Books and folders picked in the library to act on together (Ctrl or Shift + click, a box dragged around them, the tick
// on a cover, or the Select button). Their ids are in one list: no folder has a book's.
// `active`: picking was started with the Select button, so a tap picks a book even before any is picked.
export const selection = $state({ ids: [] as string[], anchor: null as string | null, active: false })

/** Books or folders are being picked: a tap on one picks it rather than opening it. */
export const picking = () => selection.active || selection.ids.length > 0

export function startSelecting() {
  selection.active = true
}

// A set: every book on the shelf asks when a book goes in or out, many times a second while a box is dragged.
const chosen = $derived(new Set(selection.ids))
export const isSelected = (id: string) => chosen.has(id)

export function clearSelection() {
  selection.ids = []
  selection.anchor = null
  selection.active = false
}

/**
 * Pick `id` in a shelf showing `order`: a range from the last one picked with Shift, otherwise in or out on its own,
 * as in a file manager or a photo app.
 */
export function pick(id: string, order: string[], range: boolean) {
  const from = selection.anchor ? order.indexOf(selection.anchor) : -1
  const to = order.indexOf(id)
  if (range && from >= 0 && to >= 0) {
    const [a, b] = from < to ? [from, to] : [to, from]
    selection.ids = [...new Set([...selection.ids, ...order.slice(a, b + 1)])]
    return
  }
  selection.ids = isSelected(id) ? selection.ids.filter((x) => x !== id) : [...selection.ids, id]
  selection.anchor = id
}
