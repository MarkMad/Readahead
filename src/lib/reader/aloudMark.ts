// The mark on the sentence being read aloud (the app's voice) or narrated (a recorded EPUB 3 book): one colour from the
// settings, written into the book's page as a style of its own. The page's highlights have no CSS animation, so the
// strength is a number the caller can change.

export const ALOUD_MARK = 'readahead-aloud'
export const ALOUD_COLOR = '#ffc400'
/** How much of the colour the mark has when it is at rest. */
export const ALOUD_STRENGTH = 0.38

const mix = (color: string, strength: number) => `color-mix(in srgb, ${color} ${(strength * 100).toFixed(1)}%, transparent)`

/** The rules of the mark: the voice's (a highlight over a range) and the recording's (a class on the sentence). */
export function aloudCss(color: string, strength = ALOUD_STRENGTH) {
  const bg = mix(color, strength)
  return (
    `::highlight(${ALOUD_MARK}) { background-color: ${bg}; }\n` +
    `.-epub-media-overlay-active, .-epub-media-overlay-active * { background-color: ${bg} !important; border-radius: 3px; }`
  )
}

/** Write the mark's style into a page of the book, or change it there. */
export function paintAloud(doc: Document | null | undefined, color: string, strength = ALOUD_STRENGTH) {
  if (!doc) return
  const css = aloudCss(color, strength)
  let style = doc.getElementById(ALOUD_MARK)
  if (!style) {
    style = doc.createElement('style')
    style.id = ALOUD_MARK
    doc.head?.append(style)
  }
  if (style.textContent !== css) style.textContent = css
}
