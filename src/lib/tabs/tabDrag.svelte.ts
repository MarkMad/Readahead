import { axisOf } from './tabLayout'
import { MOST_PANES, move, paneOf, split, type Tabs } from './tabList'
import { dropTab, layoutFor, places, tabs } from './tabs.svelte'

// A tab dragged with the mouse or a finger: to another place among its own, to the tabs of another book on screen, onto a
// book (it goes to that one's tabs), or to the side of one (it gets a place of its own there).

type Drop = { pane: number } & ({ at: number } | { side: 'before' | 'after' | 'into' })

export const tabDrag = $state({
  /** The book whose tab it is; '' when none is dragged. */
  id: '',
  x: 0,
  y: 0,
  drop: null as Drop | null,
  /** The tabs as they would be. */
  next: null as Tabs | null,
})

function dropped(t: Tabs, id: string, drop: Drop): Tabs {
  if ('side' in drop) return drop.side === 'into' ? move(t, id, drop.pane, Infinity) : split(t, id, drop.pane, drop.side === 'after')
  // Its own place is counted among those it moves past.
  const own = paneOf(t, id) === drop.pane ? t.panes[drop.pane]!.open.indexOf(id) : Infinity
  return move(t, id, drop.pane, drop.at > own ? drop.at - 1 : drop.at)
}

const inside = (r: DOMRect, x: number, y: number, more = 0) => x >= r.left && x <= r.right && y >= r.top - more && y <= r.bottom + more
/** How much of a book's width (or height, where the next one goes under it) is its side. */
const SIDE = 0.28

function under(t: Tabs, id: string, x: number, y: number): Drop | null {
  for (const strip of document.querySelectorAll<HTMLElement>('[data-tabs-of]')) {
    if (!inside(strip.getBoundingClientRect(), x, y, 6)) continue
    const pane = Number(strip.dataset.tabsOf)
    const open = t.panes[pane]?.open
    if (!open) return null
    const seen = [...strip.querySelectorAll<HTMLElement>('[data-tab]')]
    const next = seen.find((el) => {
      const r = el.getBoundingClientRect()
      return x < r.left + r.width / 2
    })
    return { pane, at: next ? open.indexOf(next.dataset.tab!) : open.indexOf(seen.at(-1)?.dataset.tab ?? '') + 1 }
  }
  for (const cell of document.querySelectorAll<HTMLElement>('[data-cell]')) {
    const r = cell.getBoundingClientRect()
    if (!inside(r, x, y)) continue
    const pane = Number(cell.dataset.cell)
    // A place without a book.
    if (pane >= t.panes.length) return { pane: t.panes.length - 1, side: 'after' }
    const from = paneOf(t, id)
    const alone = t.panes[from]?.open.length === 1
    const down = axisOf(layoutFor(alone || tabs.empty ? places() : places() + 1), pane) === 'y'
    const far = down ? (y - r.top) / r.height : (x - r.left) / r.width
    if ((t.panes.length < MOST_PANES || alone) && !(alone && from === pane)) {
      if (far < SIDE) return { pane, side: 'before' }
      if (far > 1 - SIDE) return { pane, side: 'after' }
    }
    return from === pane ? null : { pane, side: 'into' }
  }
  return null
}

export function dragTab(id: string, x: number, y: number) {
  const now = $state.snapshot(tabs.now)
  const drop = under(now, id, x, y)
  const next = drop && dropped(now, id, drop)
  // Where it is already.
  const same = !next || JSON.stringify(next.panes) === JSON.stringify(now.panes)
  Object.assign(tabDrag, { id, x, y, drop: same ? null : drop, next: same ? null : next })
}
export function endDrag(keep: boolean) {
  const next = $state.snapshot(tabDrag.next)
  Object.assign(tabDrag, { id: '', drop: null, next: null })
  if (keep && next) dropTab(next)
}
