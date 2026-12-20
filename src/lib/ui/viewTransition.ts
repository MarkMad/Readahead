type TransitionDocument = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } }

/**
 * Run `update` as a view transition, or return null where there are none (then run it yourself). While one plays the
 * page is a picture of itself, so a quick second click lands on the page and not on the button pressed: as a double
 * click it would select the nearest text, the library's search. Text cannot be selected until it is over.
 */
export function viewTransition(update: () => void): Promise<void> | null {
  const doc = document as TransitionDocument
  if (!doc.startViewTransition) return null
  const root = doc.documentElement
  root.style.userSelect = root.style.webkitUserSelect = 'none'
  return doc
    .startViewTransition(update)
    .finished.catch(() => {})
    .finally(() => (root.style.userSelect = root.style.webkitUserSelect = ''))
}
