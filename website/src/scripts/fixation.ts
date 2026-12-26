// Exact word-start bolding algorithm from Readahead's FixationReader plugin (plugins/FixationReader/main.js).
const WORD = /\p{L}[\p{L}\p{M}'’-]*/gu
const MARK = /\p{M}/u

export const fixationLength = (word: string, share = 40) =>
  word.length <= 3 ? 1 : Math.ceil((word.length * share) / 100)

/** Render a plain text paragraph into a DOM fragment with optional FixationReader word-start bolding. */
export function renderFixation(text: string, enabled: boolean, share = 40, fadeRest = false): DocumentFragment {
  const frag = document.createDocumentFragment()
  if (!enabled) {
    frag.append(text)
    return frag
  }
  let cursor = 0
  for (const match of text.matchAll(WORD)) {
    const word = match[0]
    const index = match.index ?? 0
    if (index > cursor) frag.append(text.slice(cursor, index))
    let end = fixationLength(word, share)
    while (MARK.test(word[end] ?? '')) end++

    const startEl = document.createElement('strong')
    startEl.className = 'fx-start'
    startEl.textContent = word.slice(0, end)
    frag.append(startEl)

    if (end < word.length) {
      const restEl = document.createElement('span')
      restEl.className = fadeRest ? 'fx-rest fx-muted' : 'fx-rest'
      restEl.textContent = word.slice(end)
      frag.append(restEl)
    }
    cursor = index + word.length
  }
  if (cursor < text.length) frag.append(text.slice(cursor))
  return frag
}
