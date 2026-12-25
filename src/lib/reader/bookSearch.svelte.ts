import { tick } from 'svelte'
import { t } from '../i18n'
import { isMobile } from '../platform/platform'
import { Overlayer } from '../../../vendor/foliate-js/overlayer.js'
import type { FoliateView } from '../formats/foliate'
import type { SearchGroup } from './SearchBar.svelte'
import { frameRect, sleep } from './domGeom'

/** Tint colour for search matches in the page overlay. */
export const MATCH_COLOR = '#ffb020'

const faintMark = (rects: DOMRect[], options: { color: string }) => {
  const mark = (Overlayer.highlight as (r: DOMRect[], o: { color: string }) => SVGElement)(rects, options)
  mark.style.opacity = '0.16'
  return mark
}

export function createBookSearch(opts: {
  getView: () => FoliateView | null
  redrawHighlight: (cfi: string) => void
  onOpen: () => void
}) {
  let open = $state(false)
  let listOpen = $state(false)
  let query = $state('')
  let searching = $state(false)
  let matchCase = $state(false)
  let wholeWords = $state(false)
  let results = $state<SearchGroup[]>([])
  /** The match gone to, counted through all the results; -1 before the first. */
  let at = $state(-1)
  let token = 0
  let marked: string | null = null
  const matches = $derived(results.flatMap((g) => g.items))

  const drawMark = (cfi: string) => opts.getView()?.addAnnotation({ value: cfi, current: true } as never)

  function markMatch(cfi: string | null) {
    const old = marked
    marked = cfi
    if (old && old !== cfi) {
      opts.getView()?.deleteAnnotation({ value: old }).then(() => opts.redrawHighlight(old))
    }
    if (cfi) drawMark(cfi)
  }

  /** `aim`: the match already gone to, counted once it is found. */
  async function run(q: string, aim: string | null = null) {
    const v = opts.getView()
    const currentToken = ++token
    results = []
    at = -1
    markMatch(aim)
    v?.clearSearch()
    if (!v || q.length < 2) {
      searching = false
      return
    }
    searching = true
    try {
      const searchOpts = {
        query: q,
        matchCase,
        matchWholeWords: wholeWords,
        draw: faintMark,
        drawOptions: { color: MATCH_COLOR },
      }
      for await (const r of v.search(searchOpts as { query: string })) {
        if (currentToken !== token) return // a newer search took over
        const item = r as { label?: string; subitems?: SearchGroup['items'] }
        if (!item.subitems) continue
        let label = item.label ?? ''
        // A PDF's matches go by page: it may have no chapters at all.
        if (v.isFixedLayout) {
          const to = v.resolveNavigation(item.subitems[0]!.cfi) as { index: number }
          label = `${t('reader.page', { n: to.index + 1 })}${label ? ` · ${label}` : ''}`
        }
        results = [...results, { label, items: item.subitems }]
        if (aim && at < 0) at = matches.findIndex((m) => m.cfi === aim)
      }
    } catch (err) {
      console.warn('Search failed', err)
    }
    if (currentToken === token) searching = false
  }

  function submit(q: string) {
    listOpen = true
    // The same words again only bring the list back.
    if (q === query && matches.length) return
    query = q
    void run(q)
  }

  /** The book was opened at this match (from the library's search): the others are found around it. */
  function goOnFrom(q: string, cfi: string) {
    opts.onOpen()
    open = true
    query = q
    void run(q, cfi)
    void showOnPage(cfi)
  }

  /** Turning an option on or off searches again for the same words. */
  function setOptions(o: { matchCase: boolean; wholeWords: boolean }) {
    matchCase = o.matchCase
    wholeWords = o.wholeWords
    if (query) void run(query)
  }

  /** A zoomed-in PDF page does not move by itself: bring the match into view. */
  async function showOnPage(cfi: string) {
    const v = opts.getView()
    if (!v?.isFixedLayout) return
    const { index, anchor } = v.resolveNavigation(cfi) as unknown as { index: number; anchor: (doc: Document) => Range }
    // The page's text arrives a moment after its picture.
    for (let i = 0; i < 20; i++) {
      const doc = v.renderer.getContents?.().find((c) => c.index === index)?.doc
      if (doc?.querySelector('.textLayer span')) {
        let found: Range
        try {
          found = anchor(doc)
        } catch {
          await sleep(100) // only part of the text is there yet
          continue
        }
        // A page in two areas is open twice: the one with the match on show.
        const range = v.renderer.inSight?.(found) ?? found
        const frame = frameRect(range.startContainer.ownerDocument!)
        if (!frame) return
        const r = range.getBoundingClientRect()
        const box = v.renderer.getBoundingClientRect()
        const x = frame.left + r.left + r.width / 2
        const y = frame.top + r.top + r.height / 2
        if (x < box.left || x > box.right || y < box.top || y > box.bottom)
          v.renderer.scrollBy({ left: x - box.left - box.width / 2, top: y - box.top - box.height / 2 })
        return
      }
      await sleep(100)
    }
  }

  async function goToMatch(i: number) {
    const v = opts.getView()
    const match = matches[i]
    if (!v || !match) return
    const first = at < 0
    at = i
    if (isMobile) listOpen = false // the list covers the page
    // Only the first jump goes into the history, so Back returns to where you were reading, not match by match.
    if (first) await v.goTo(match.cfi)
    else await v.renderer.goTo(v.resolveNavigation(match.cfi) as { index: number })
    markMatch(match.cfi)
    await showOnPage(match.cfi)
  }

  function stepMatch(by: 1 | -1) {
    const n = matches.length
    if (n) void goToMatch(at < 0 ? (by > 0 ? 0 : n - 1) : (at + by + n) % n)
  }

  function openSearch() {
    opts.onOpen()
    open = true
    tick().then(() => document.querySelector<HTMLInputElement>('[role="search"] input')?.focus())
  }

  function close() {
    token++
    open = false
    listOpen = false
    searching = false
    query = ''
    at = -1
    results = []
    markMatch(null)
    opts.getView()?.clearSearch()
  }

  function redrawCurrent() {
    if (marked) drawMark(marked)?.catch(console.error)
  }

  function destroy() {
    token++
  }

  return {
    get open() {
      return open
    },
    get listOpen() {
      return listOpen
    },
    set listOpen(v: boolean) {
      listOpen = v
    },
    get query() {
      return query
    },
    get searching() {
      return searching
    },
    get matchCase() {
      return matchCase
    },
    get wholeWords() {
      return wholeWords
    },
    get results() {
      return results
    },
    get at() {
      return at
    },
    submit,
    goOnFrom,
    setOptions,
    goToMatch,
    stepMatch,
    openSearch,
    close,
    redrawCurrent,
    destroy,
  }
}
