import { t } from '../i18n'
import type { FoliateView } from '../formats/foliate'
import { frameRect } from './domGeom'
import { findFootnotesIn, findVisibleFootnotes, type FootnoteDocCache, type PageFootnote } from './pageFootnotes'
import {
  NOTES_ATTR,
  clearAll,
  clearFrom,
  columnArea,
  columnMade,
  hasInjected,
  layoutKey,
  pageGeometry,
  setColumn,
  type NotesText,
  type PageGeometry,
} from './footnoteSpace'

const sameNotes = (a: PageFootnote[], b: PageFootnote[]) => a.length === b.length && a.every((n, i) => n.key === b[i]?.key)

/**
 * Arranges per-page footnotes: injected into the bottom of paginated columns (like a printed book)
 * when supported, or collected for the floating `PageFootnotesOverlay` in scrolled / RTL / vertical layouts.
 */
export function createFootnoteLayout(opts: {
  getView: () => FoliateView | null
  getHost: () => HTMLDivElement | undefined
  getStage: () => HTMLDivElement | undefined
  isPopupOpen: () => boolean
}) {
  let pageNotes = $state<PageFootnote[]>([])
  let collapsed = $state(false)
  let notesInPage = $state(false)
  let arrangeToken = 0
  const footnoteDocs: FootnoteDocCache = new Map()
  const spacerLayout = new WeakMap<Document, string>()

  const notesText: NotesText = {
    get label() {
      return t('reader.footnote')
    },
    get goTo() {
      return t('reader.goToNote')
    },
    open: (href) => opts.getView()?.goTo(href), // recorded in history, so Back returns here
  }

  /** Sets the columns of page `g` for their notes, in order, since setting one moves text into the next. */
  async function setPage(v: FoliateView, g: PageGeometry, stale: () => boolean): Promise<PageFootnote[] | null> {
    const shown: PageFootnote[] = []
    for (const col of g.columns) {
      const find = () => findFootnotesIn(v, columnArea(g, col), footnoteDocs)
      let found = await find()
      if (stale()) return null
      if (!columnMade(g, col, found)) {
        if (clearFrom(g.doc, col.left)) {
          found = await find()
          if (stale()) return null
        }
        found = setColumn(g, col, found, notesText)
      }
      shown.push(...found)
    }
    return shown
  }

  function showNotes(found: PageFootnote[]) {
    if (sameNotes(found, pageNotes)) return
    pageNotes = found
    collapsed = false
  }

  async function arrangePage() {
    const v = opts.getView()
    const host = opts.getHost()
    if (!v || !host || v.isFixedLayout) {
      pageNotes = []
      return
    }
    const token = ++arrangeToken
    const stale = () => token !== arrangeToken || opts.getView() !== v
    const doc = v.renderer.getContents?.()[0]?.doc
    if (doc) await doc.fonts?.ready
    if (stale()) return
    const g = doc && !v.renderer.scrolled ? pageGeometry(doc, host) : null
    if (!doc || !g) {
      notesInPage = false
      if (doc && hasInjected(doc)) {
        const frame = frameRect(doc)
        const area = host.getBoundingClientRect()
        const start = frame && doc.caretRangeFromPoint?.(area.left - frame.left + 8, area.top - frame.top + 8)
        clearAll(doc)
        spacerLayout.delete(doc)
        if (start) {
          await v.renderer.scrollToAnchor?.(start)
          return
        }
      }
      const found = await findVisibleFootnotes(v, host, footnoteDocs)
      if (!stale()) showNotes(found)
      return
    }
    const key = layoutKey(g)
    if (spacerLayout.get(doc) !== key) {
      spacerLayout.set(doc, key)
      if (hasInjected(doc)) {
        const start = doc.caretRangeFromPoint?.(g.columns[0]!.left + 2, 2)
        clearAll(doc)
        if (start) {
          await v.renderer.scrollToAnchor?.(start)
          return
        }
      }
    }
    const shown = await setPage(v, g, stale)
    if (!shown) return
    notesInPage = true
    showNotes(shown)
    const next = pageGeometry(doc, host, 1)
    if (next) await setPage(v, next, stale)
  }

  /** Where the page's notes are on screen (app coordinates), to keep the bottom bar off them. */
  function notesBand(): { top: number; bottom: number } | null {
    if (!pageNotes.length || opts.isPopupOpen()) return null
    const stage = opts.getStage()
    if (!notesInPage) return stage?.querySelector('.page-notes')?.getBoundingClientRect() ?? null
    const doc = opts.getView()?.renderer.getContents?.()[0]?.doc
    const host = opts.getHost()
    const frame = doc ? frameRect(doc) : null
    if (!doc || !frame || !host) return null
    const area = host.getBoundingClientRect()
    let top = Infinity
    let bottom = -Infinity
    for (const box of doc.querySelectorAll(`[${NOTES_ATTR}]`)) {
      const r = box.getBoundingClientRect()
      const left = frame.left + r.left
      if (!r.height || left + r.width < area.left || left > area.right) continue
      top = Math.min(top, frame.top + r.top)
      bottom = Math.max(bottom, frame.top + r.bottom)
    }
    return top < bottom ? { top, bottom } : null
  }

  function destroy() {
    arrangeToken++
    pageNotes = []
    collapsed = false
    footnoteDocs.clear()
  }

  return {
    get pageNotes() {
      return pageNotes
    },
    get collapsed() {
      return collapsed
    },
    set collapsed(v: boolean) {
      collapsed = v
    },
    get notesInPage() {
      return notesInPage
    },
    arrangePage,
    notesBand,
    destroy,
  }
}
