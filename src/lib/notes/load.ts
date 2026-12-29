// The renderer, with KaTeX and marked, is fetched the first time a note needs it: most never do.
type Renderer = typeof import('./render')

let renderer: Renderer | null = null
let loading: Promise<Renderer> | null = null

/** The renderer if it is here already, to draw with at once. */
export const loadedRenderer = () => renderer

export const loadRenderer = () =>
  (loading ??= import('./render').then(
    (m) => (renderer = m),
    (e) => {
      loading = null // to be tried again
      throw e
    },
  ))
