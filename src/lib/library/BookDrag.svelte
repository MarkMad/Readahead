<script lang="ts">
  import { t } from '../i18n'
  import { onMount } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import { bookDrag } from './bookDrag'
  import { wouldReorder } from './customOrder'
  import { letMenuGo } from '../ui/menuState.svelte'
  import { settings } from '../settings/settings.svelte'
  import type { Layout } from './libraryView'

  // Dragging a book in the library: onto a folder, onto another book, into the bin's corner, bottom right, or into the
  // corner that marks it read (or unread, if it is read), bottom left. A folder is dragged the same way: into another
  // folder, or into the bin. In custom sort, dragging to the edge of a sibling book or folder (or the gap between two)
  // reorders them instead. One of several picked books and folders takes them all along, in a pile.
  // What is dragged is told by its ids, a book's or a folder's.
  // With a mouse, press and move; with a finger, hold and then move (holding still opens the book's menu).
  // Not the browser's own drag and drop, which a phone lacks and which Tauri takes over for dropped files.
  let {
    together,
    onFolder,
    onBook,
    onRemove,
    isRead,
    onRead,
    fits,
    canReorder = false,
    mixed = false,
    layout = 'grid',
    onReorderBooks,
    onReorderFolders,
    onReorderShelf,
  }: {
    /** All that goes along with what is dragged, itself first. */
    together: (id: string) => string[]
    /** `folder` is null for the top level of the library. Also asked when nothing fits there, to say why. */
    onFolder: (ids: string[], folder: string | null) => void
    /** Only books go onto a book. */
    onBook: (books: string[], other: string) => void
    onRemove: (ids: string[]) => void
    /** Whether all of them are read. */
    isRead: (books: string[]) => boolean
    /** Mark them read, or unread when they all are. */
    onRead: (books: string[]) => void
    /** Whether any of them can go into the folder: folders only go so deep. */
    fits: (ids: string[], folder: string | null) => boolean
    /** Custom sort is active: dragging to an edge or gap reorders items. */
    canReorder?: boolean
    /** Folders are shown as tiles on the shelf, so books and folders can be reordered together. */
    mixed?: boolean
    layout?: Layout
    onReorderBooks?: (books: string[], target: string, edge: 'before' | 'after') => void
    onReorderFolders?: (folders: string[], target: string, edge: 'before' | 'after') => void
    onReorderShelf?: (ids: string[], target: string, edge: 'before' | 'after') => void
  } = $props()

  /** How long a finger rests on a book to pick it up. */
  const HOLD_MS = 350
  /** Movement that is still a click, a tap or a hold. */
  const SLOP = 8
  /** How the covers under the first lie in a pile. The rest are only counted. */
  const UNDER = ['rotate(8deg) translate(5%, -1%)', 'rotate(-6deg) translate(-5%, 1%)', 'rotate(15deg) translate(8%, 1%)']
  /** This many covers fly to the pile and back. */
  const FLYING = 24

  let dragging = $state(false)
  let overBin = $state(false)
  let overRead = $state(false)
  /** Whether the book being dragged is read: the corner then marks it unread. */
  let read = $state(false)
  /** Whether a folder is among what is dragged: it cannot be marked read. */
  let withFolder = $state(false)
  /** How many are dragged. */
  let count = $state(1)
  /** Where a dragged book or folder would land when reordering in custom sort. */
  let dropLine = $state<{ x: number; y: number; width: number; height: number } | null>(null)

  onMount(() => {
    /** The book or folder that is held. */
    let card: HTMLElement | null = null
    /** What is dragged, the held one first, and the cards of that. */
    let ids: string[] = []
    let cards: HTMLElement[] = []
    let ghost: HTMLElement | null = null
    let over: HTMLElement | null = null
    let reorder: { kind: 'book' | 'folder' | 'shelf'; target: string; edge: 'before' | 'after' } | null = null
    let reorderKind: 'book' | 'folder' | 'shelf' | null = null
    let scroller: HTMLElement | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let frame = 0
    let start = { x: 0, y: 0 }
    let last = { x: 0, y: 0 }
    /** Ends the way back of the thing let go last, if it is still on it. */
    let arrive: (() => void) | null = null

    const itemAt = (target: EventTarget | null) => {
      const el = target as Element | null
      return el?.closest?.('[aria-haspopup="menu"]') ? null : (el?.closest?.<HTMLElement>('article[data-book], [data-folder]') ?? null)
    }
    const idOf = (el: HTMLElement) => (el.dataset.book ?? el.dataset.folder)!
    /** Whether what is held can go where it is. */
    const hasRoom = (target: HTMLElement) =>
      !withFolder || target.dataset.dropFolder === undefined || fits(ids, target.dataset.dropFolder || null)
    /** What is held of a card: a folder's tile by its box of covers, a book by its cover, a folder's chip whole. */
    const isChip = (el: HTMLElement) => el.dataset.folder !== undefined && !el.hasAttribute('data-folder-tile')
    const heldPart = (el: HTMLElement) =>
      isChip(el) ? el : el.querySelector<HTMLElement>(el.dataset.folder !== undefined ? '.box' : '.cover')
    const inSight = (el: HTMLElement) => {
      const { top, bottom } = el.getBoundingClientRect()
      return bottom > 0 && top < innerHeight
    }
    const moved = () => Math.hypot(last.x - start.x, last.y - start.y) > SLOP

    function begin(target: HTMLElement, x: number, y: number) {
      arrive?.()
      card = target
      start = last = { x, y }
    }

    /** Remove drag/drop data attributes from cloned ghosts so queries never see them as real cards or folders. */
    function stripDragAttrs(el: HTMLElement) {
      el.removeAttribute('data-book')
      el.removeAttribute('data-folder')
      el.removeAttribute('data-drop-folder')
      el.removeAttribute('data-folder-tile')
      return el
    }

    function lift() {
      const chip = isChip(card!)
      const held = heldPart(card!)!
      const size = held.getBoundingClientRect()
      ids = together(idOf(card!))
      count = ids.length
      const shown = new Map(count > 1 ? [...document.querySelectorAll<HTMLElement>('article[data-book], [data-folder]')].map((el) => [idOf(el), el]) : [])
      cards = count > 1 ? ids.flatMap((id) => shown.get(id) ?? []) : [card!]
      if (count > 1) cards = [card!, ...cards.filter((el) => el !== card && inSight(el)), ...cards.filter((el) => el !== card && !inSight(el))]
      withFolder = cards.some((el) => el.dataset.folder !== undefined)
      const withBook = cards.some((el) => el.dataset.book !== undefined)
      reorderKind = !canReorder
        ? null
        : mixed
          ? 'shelf'
          : withBook && !withFolder
            ? 'book'
            : withFolder && !withBook
              ? 'folder'
              : null
      ghost = count > 1 ? pile() : stripDragAttrs(held.cloneNode(true) as HTMLElement)
      ghost.classList.add('drag-ghost')
      ghost.classList.toggle('chip', chip && count === 1)
      ghost.style.width = `${size.width * (chip ? 1 : 0.85)}px`
      ghost.style.height = `${size.height * (chip ? 1 : 0.85)}px`
      ghost.style.borderRadius = getComputedStyle(held).borderRadius
      document.body.append(ghost)
      for (const el of cards) el.classList.add('dragged')
      scroller = card!.parentElement
      while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
      read = !withFolder && isRead(ids)
      dragging = true
      letMenuGo()
      move()
      if (count > 1) gather(ghost)
      frame = requestAnimationFrame(scroll)
    }

    /** The picked books and folders on top of each other, the held one uppermost, with how many they are. */
    function pile() {
      const box = document.createElement('div')
      box.classList.add('pile')
      const covers = cards.slice(0, FLYING).filter((el, i) => i <= UNDER.length || inSight(el)).map((el, i) => {
        const cover = stripDragAttrs(heldPart(el)!.cloneNode(true) as HTMLElement)
        cover.classList.add('leaf')
        cover.classList.toggle('chip', isChip(el))
        if (i) cover.style.transform = UNDER[(i - 1) % UNDER.length]!
        // Under all the others there is nothing to see of it.
        if (i > UNDER.length) cover.style.opacity = '0'
        return cover
      })
      const number = document.createElement('span')
      number.className = 'count'
      number.textContent = String(ids.length)
      box.append(...covers.reverse(), number)
      return box
    }
    /** The covers of a pile, the uppermost first: in the order of `cards`. */
    const leavesOf = (pile: HTMLElement) => [...pile.querySelectorAll<HTMLElement>('.leaf')].reverse()

    /** Each cover comes to the pile from its own place, wherever the pile is taken meanwhile. */
    function gather(pile: HTMLElement) {
      if (!settings.animations) return
      const [w, h] = [pile.offsetWidth, pile.offsetHeight]
      const undo = new DOMMatrix(getComputedStyle(pile).transform).inverse()
      const easing = 'cubic-bezier(0.25, 0.8, 0.3, 1)'
      leavesOf(pile).forEach((leaf, i) => {
        const from = heldPart(cards[i]!)!.getBoundingClientRect()
        const place = new DOMMatrix().translate(from.left + from.width / 2 - w / 2, from.top + from.height / 2 - h / 2).scale(from.width / w)
        const timing = { duration: 300, delay: Math.min(i * 14, 110), easing, fill: 'backwards' as const }
        leaf.animate([{ transform: undo.multiply(place).toString() }, { transform: leaf.style.transform || 'none' }], timing)
        if (leaf.style.opacity) leaf.animate([{ opacity: 1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { ...timing, easing: 'linear' })
      })
      pile.querySelector(':scope > .count')!.animate([{ scale: '0' }, { scale: '1' }], { duration: 180, delay: 160, easing: 'cubic-bezier(0.3, 1.5, 0.45, 1)', fill: 'backwards' })
    }

    /** Insertion bar placed in the gap between `el` and its neighbour on `edge`, or just outside the first/last item. */
    function barFor(el: HTMLElement, edge: 'before' | 'after', vertical: boolean, siblings: HTMLElement[]) {
      const box = (vertical ? el : (heldPart(el) ?? el)).getBoundingClientRect()
      const idx = siblings.indexOf(el)
      const adj = siblings[edge === 'before' ? idx - 1 : idx + 1]
      const adjBox = adj ? (vertical ? adj : (heldPart(adj) ?? adj)).getBoundingClientRect() : null
      if (vertical) {
        const y = adjBox
          ? edge === 'before'
            ? (adjBox.bottom + box.top) / 2
            : (box.bottom + adjBox.top) / 2
          : edge === 'before'
            ? box.top - 2
            : box.bottom + 2
        return { x: box.left + 8, y: y - 2, width: Math.max(40, box.width - 16), height: 4 }
      }
      const sameRow = adjBox && Math.abs(adjBox.top - box.top) < Math.max(24, box.height * 0.5)
      const x = sameRow
        ? edge === 'before'
          ? (adjBox.right + box.left) / 2
          : (box.right + adjBox.left) / 2
        : edge === 'before'
          ? box.left - 8
          : box.right + 8
      return { x: x - 2, y: box.top + 4, width: 4, height: Math.max(20, box.height - 8) }
    }

    /** Check whether the pointer is on an edge of a sibling or in the gap beside one, for custom-order dragging. */
    function findReorder(hit: HTMLElement | null, hoveredCard: HTMLElement | null) {
      if (!reorderKind) return null
      if (hit?.hasAttribute('data-drop-bin') || hit?.hasAttribute('data-drop-read')) return null
      // Breadcrumbs are ancestor folders (they have data-drop-folder without data-folder): always move into them.
      if (hit?.dataset.dropFolder !== undefined && hit.dataset.folder === undefined) return null
      // In chips mode (not mixed), a book dragged over a folder chip always moves into that folder.
      if (reorderKind === 'book' && hit?.dataset.dropFolder !== undefined) return null

      const selector =
        reorderKind === 'shelf'
          ? 'article[data-book]:not(.drag-ghost):not(.leaf), [data-folder][data-folder-tile]:not(.drag-ghost):not(.leaf)'
          : reorderKind === 'book'
            ? 'article[data-book]:not(.drag-ghost):not(.leaf)'
            : '[data-folder]:not(.drag-ghost):not(.leaf)'
      const siblings = [...document.querySelectorAll<HTMLElement>(selector)]
      if (siblings.length < 2) return null
      // Folder chips sit in a horizontal wrap row even in list layout; tiles and books follow `layout`.
      const vertical =
        reorderKind === 'folder' ? layout === 'list' && siblings[0]!.hasAttribute('data-folder-tile') : layout === 'list'
      const siblingItems = siblings.map((el) => ({ id: idOf(el) }))

      const pickEdge = (el: HTMLElement, edge: 'before' | 'after') => {
        const target = idOf(el)
        if (!wouldReorder(siblingItems, ids, target, edge)) return null
        return { kind: reorderKind!, target, edge, bar: barFor(el, edge, vertical, siblings) }
      }

      const cardHit = hoveredCard && !cards.includes(hoveredCard) ? hoveredCard : null
      const matchesKind =
        cardHit &&
        (reorderKind === 'shelf'
          ? cardHit.dataset.book !== undefined || cardHit.hasAttribute('data-folder-tile')
          : reorderKind === 'book'
            ? cardHit.dataset.book !== undefined
            : cardHit.dataset.folder !== undefined)
      if (matchesKind) {
        const r = cardHit.getBoundingClientRect()
        const ratio = vertical ? (last.y - r.top) / r.height : (last.x - r.left) / r.width
        // When dropping onto the center isn't valid (folder over a book, or folder over a folder with no room),
        // the whole card acts as a 50/50 reorder target.
        const cannotNest =
          (withFolder && cardHit.dataset.book !== undefined) ||
          (cardHit.dataset.folder !== undefined && !hasRoom(cardHit))
        const zone = cannotNest ? 0.5 : isChip(cardHit) ? 0.32 : 0.28
        const edge = ratio < zone ? 'before' : ratio > 1 - zone ? 'after' : null
        return edge ? pickEdge(cardHit, edge) : null
      }

      // Pointer is in the gap between cards or chips: snap to the closest non-dragged sibling on the same line.
      if (hit || cardHit) return null
      let best: { el: HTMLElement; edge: 'before' | 'after'; dist: number } | null = null
      const maxGap = vertical ? 24 : 32
      for (const el of siblings) {
        if (cards.includes(el)) continue
        const r = el.getBoundingClientRect()
        if (vertical) {
          if (last.x < r.left - 12 || last.x > r.right + 12) continue
          const dist = last.y < r.top ? r.top - last.y : last.y > r.bottom ? last.y - r.bottom : 0
          if (dist <= maxGap && (!best || dist < best.dist)) {
            best = { el, edge: last.y < r.top + r.height / 2 ? 'before' : 'after', dist }
          }
        } else {
          if (last.y < r.top - 12 || last.y > r.bottom + 12) continue
          const dist = last.x < r.left ? r.left - last.x : last.x > r.right ? last.x - r.right : 0
          if (dist <= maxGap && (!best || dist < best.dist)) {
            best = { el, edge: last.x < r.left + r.width / 2 ? 'before' : 'after', dist }
          }
        }
      }
      return best ? pickEdge(best.el, best.edge) : null
    }

    function move() {
      if (!ghost) return
      const under = document.elementFromPoint(last.x, last.y)
      const places = `[data-drop-bin], [data-drop-read], [data-drop-folder]${withFolder ? '' : ', article[data-book]'}`
      let hit = under?.closest<HTMLElement>(places) ?? null
      if (hit && cards.includes(hit)) hit = null
      const hoveredCard = under?.closest<HTMLElement>('article[data-book], [data-folder]') ?? null
      const found = findReorder(hit, hoveredCard)
      if (found) {
        over?.classList.remove('drop-over')
        over = null
        reorder = { kind: found.kind, target: found.target, edge: found.edge }
        dropLine = found.bar
        overBin = false
        overRead = false
        ghost.style.transform = `translate(${last.x - ghost.offsetWidth / 2}px, ${last.y - ghost.offsetHeight / 2}px) rotate(-4deg) scale(0.85)`
        return
      }
      reorder = null
      dropLine = null
      if (hit !== over) {
        over?.classList.remove('drop-over')
        if (hit && hasRoom(hit)) hit.classList.add('drop-over')
        over = hit
      }
      overBin = !!hit?.hasAttribute('data-drop-bin')
      overRead = !!hit?.hasAttribute('data-drop-read')
      // Small over a folder or a corner, so that it does not hide what it is about to land in; smaller over a book too,
      // which turns into a folder for it.
      const scale = overBin || overRead || hit?.dataset.dropFolder !== undefined ? 0.4 : hit ? 0.6 : 1
      ghost.style.transform = `translate(${last.x - ghost.offsetWidth / 2}px, ${last.y - ghost.offsetHeight / 2}px) rotate(-7deg) scale(${scale})`
    }

    /**
     * The held book goes into the folder it was let go over: the free right half of a book turned folder (see
     * BookCard.svelte), the middle of a folder's tile, among the covers it shows (FolderBar.svelte), or the icon of a
     * folder chip, which then gives a little bump. `done` runs once it is in.
     */
    function land(ghost: HTMLElement, target: HTMLElement, done: () => void) {
      ghost.querySelector(':scope > .count')?.remove()
      const intoBook = !!target.dataset.book
      const tile = target.hasAttribute('data-folder-tile')
      const box = (
        intoBook ? target.querySelector('.cover') : tile ? target.querySelector('.box') : (target.querySelector('svg') ?? target)
      )?.getBoundingClientRect()
      if (!settings.animations || !box) {
        ghost.remove()
        return done()
      }
      // The book picture in the folder is 0.42 of the cover (scaled up with it by 1.06), its middle 23% right of centre.
      // A tile's covers are about 0.35 of it.
      const width = box.width * (intoBook ? 0.42 : tile ? 0.35 : 0.9)
      const x = box.left + box.width / 2 + (intoBook ? box.width * 0.23 : 0)
      const y = box.top + box.height / 2
      const scale = width / ghost.offsetWidth
      const to = `translate(${x - ghost.offsetWidth / 2}px, ${y - ghost.offsetHeight / 2}px) rotate(0deg) scale(${scale})`
      const flight = ghost.animate(
        [
          { transform: ghost.style.transform, opacity: 0.92 },
          { transform: to, opacity: 1, offset: 0.75 },
          { transform: to, opacity: 0 },
        ],
        { duration: 300, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)', fill: 'forwards' },
      )
      if (!intoBook && !tile) {
        target.animate([{ scale: '1' }, { scale: '1.08', offset: 0.75 }, { scale: '1' }], { duration: 360, easing: 'ease-out' })
      }
      flight.finished.catch(() => {}).finally(() => {
        ghost.remove()
        done()
      })
    }

    /** What was held goes back, each book of a pile to its own place. */
    function goBack(ghost: HTMLElement, from: HTMLElement[]) {
      const leaves = leavesOf(ghost)
      if (!leaves.length) return flyHome([[ghost, from[0]!]], from)
      flyHome(
        leaves.map((leaf, i) => {
          // It may still have been on its way to the pile.
          const now = getComputedStyle(leaf).transform
          for (const a of leaf.getAnimations()) a.cancel()
          leaf.classList.remove('leaf')
          leaf.classList.add('drag-ghost')
          Object.assign(leaf.style, {
            width: ghost.style.width, height: ghost.style.height, borderRadius: ghost.style.borderRadius, zIndex: String(200 - i), opacity: '',
            transform: `${ghost.style.transform} ${now === 'none' ? '' : now}`,
          })
          document.body.append(leaf)
          return [leaf, from[i]!]
        }),
        from,
      )
      ghost.remove()
    }

    /** The places stay pale until all are there. */
    function flyHome(flights: [ghost: HTMLElement, from: HTMLElement][], cards: HTMLElement[]) {
      const flying = flights.map(([ghost, from]) => flight(ghost, from)).filter((f) => !!f)
      if (!flying.length) return
      for (const el of cards) el.classList.add('dragged')
      const done = () => {
        if (arrive !== done) return
        arrive = null
        for (const el of cards) el.classList.remove('dragged')
        for (const { ghost } of flying) ghost.remove()
      }
      arrive = done
      Promise.allSettled(flying.map((f) => f.way.finished)).then(done)
    }

    function flight(ghost: HTMLElement, from: HTMLElement) {
      const box = from.isConnected ? heldPart(from)?.getBoundingClientRect() : undefined
      if (!settings.animations || !box?.width) return void ghost.remove()
      const now = ghost.getBoundingClientRect()
      const x = box.left + box.width / 2
      const y = box.top + box.height / 2
      const far = Math.hypot(x - now.left - now.width / 2, y - now.top - now.height / 2)
      const duration = Math.min(300, 180 + far * 0.2)
      ghost.style.setProperty('--back', `${duration}ms`)
      ghost.classList.add('back')
      const way = ghost.animate(
        [
          { transform: ghost.style.transform, opacity: 0.92 },
          {
            transform: `translate(${x - ghost.offsetWidth / 2}px, ${y - ghost.offsetHeight / 2}px) rotate(0deg) scale(${box.width / ghost.offsetWidth})`,
            opacity: 1,
          },
        ],
        { duration, easing: 'cubic-bezier(0.25, 0.8, 0.3, 1)', fill: 'forwards' },
      )
      return { ghost, way }
    }

    /** Scroll the library when the book is held near its top or bottom. */
    function scroll() {
      if (scroller) {
        const step = last.y < 100 ? -10 : last.y > innerHeight - 60 && !overBin && !overRead ? 10 : 0
        if (step) {
          scroller.scrollTop += step
          move()
        }
      }
      frame = requestAnimationFrame(scroll)
    }

    function end(drop: boolean) {
      clearTimeout(timer)
      const target = over
      const activeReorder = reorder
      const room = !!target && hasRoom(target)
      const was = dragging
      const held = ghost
      const from = cards
      const items = ids
      card?.classList.remove('held')
      for (const el of cards) el.classList.remove('dragged')
      cards = []
      ids = []
      cancelAnimationFrame(frame)
      card = ghost = over = reorder = reorderKind = null
      dragging = overBin = overRead = false
      dropLine = null
      bookDrag.held = false
      if (!was) return
      // The press that ends a drag is not a click on whatever is under it.
      const swallow = (e: Event) => {
        e.preventDefault()
        e.stopPropagation()
      }
      window.addEventListener('click', swallow, true)
      setTimeout(() => window.removeEventListener('click', swallow, true), 100)
      if (drop && activeReorder) {
        held?.remove()
        if (activeReorder.kind === 'shelf') onReorderShelf?.(items, activeReorder.target, activeReorder.edge)
        else if (activeReorder.kind === 'book') onReorderBooks?.(items, activeReorder.target, activeReorder.edge)
        else onReorderFolders?.(items, activeReorder.target, activeReorder.edge)
        return
      }
      const intoFolder = target?.dataset.dropFolder !== undefined || !!target?.dataset.book
      if (!drop || !target || !held || !intoFolder || !room) {
        target?.classList.remove('drop-over')
        // Into the bin it does not come back.
        if (held && !(drop && target?.hasAttribute('data-drop-bin'))) goBack(held, from)
        else held?.remove()
        if (!drop || !target) return
        if (!room) onFolder(items, target.dataset.dropFolder || null)
        else if (target.hasAttribute('data-drop-bin')) onRemove(items)
        else if (target.hasAttribute('data-drop-read')) onRead(items)
        return
      }
      // A book under it stays a folder until the held one is in; a folder's ring goes now.
      if (!target.dataset.book) target.classList.remove('drop-over')
      land(held, target, () => {
        target.classList.remove('drop-over')
        if (target.dataset.dropFolder !== undefined) onFolder(items, target.dataset.dropFolder || null)
        else onBook(items, target.dataset.book!)
      })
    }

    // Mouse and pen.
    const pointerDown = (e: PointerEvent) => {
      const target = e.pointerType !== 'touch' && e.button === 0 ? itemAt(e.target) : null
      if (target) begin(target, e.clientX, e.clientY)
    }
    const pointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !card) return
      // The button was let go where the window did not hear of it.
      if (!(e.buttons & 1)) return end(false)
      last = { x: e.clientX, y: e.clientY }
      if (dragging) move()
      else if (moved()) lift()
    }
    const pointerUp = (e: PointerEvent) => e.pointerType !== 'touch' && end(true)

    // Fingers.
    const touchStart = (e: TouchEvent) => {
      if (e.touches.length > 1) return end(false)
      const target = itemAt(e.target)
      if (!target) return
      begin(target, e.touches[0]!.clientX, e.touches[0]!.clientY)
      timer = setTimeout(() => {
        bookDrag.held = true
        card?.classList.add('held')
        navigator.vibrate?.(15)
      }, HOLD_MS)
    }
    const touchMove = (e: TouchEvent) => {
      if (!card) return
      last = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY }
      // Moving before the hold is up is scrolling.
      if (!bookDrag.held) {
        if (moved()) end(false)
        return
      }
      if (e.cancelable) e.preventDefault()
      if (dragging) move()
      else if (moved()) lift()
    }
    const touchEnd = () => end(true)
    const cancel = () => end(false)
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !dragging) return
      e.stopPropagation()
      end(false)
    }
    const noMenu = (e: Event) => {
      if (!dragging) return
      e.preventDefault()
      e.stopPropagation()
    }
    const noNativeDrag = (e: Event) => (e.target as Element).closest?.('article[data-book], [data-folder]') && e.preventDefault()

    const listeners: [string, (e: any) => void, AddEventListenerOptions?][] = [
      ['pointerdown', pointerDown],
      ['pointermove', pointerMove],
      ['pointerup', pointerUp],
      ['touchstart', touchStart, { passive: true }],
      ['touchmove', touchMove, { passive: false }],
      ['touchend', touchEnd],
      ['touchcancel', cancel],
      ['blur', cancel],
      ['keydown', key, { capture: true }],
      ['contextmenu', noMenu, { capture: true }],
      ['dragstart', noNativeDrag],
    ]
    for (const [type, listener, options] of listeners) window.addEventListener(type, listener, options)
    return () => {
      end(false)
      arrive?.()
      for (const [type, listener, options] of listeners) window.removeEventListener(type, listener, options)
    }
  })
</script>

{#if dragging}
  {#if dropLine}
    <div
      class="drop-line"
      style:left="{dropLine.x}px"
      style:top="{dropLine.y}px"
      style:width="{dropLine.width}px"
      style:height="{dropLine.height}px"
    ></div>
  {/if}
  {#if !withFolder}
    <div class="read" class:over={overRead} data-drop-read aria-label={t(read ? 'book.markUnread' : 'book.markRead')}>
      <Icon name={read ? 'undo' : 'check'} size={28} />
    </div>
  {/if}
  <div class="bin" class:over={overBin} data-drop-bin aria-label={t(count > 1 ? 'pick.remove' : withFolder ? 'lib.deleteFolder' : 'drag.bin')}><Icon name="trash" size={28} /></div>
{/if}

<style>
  /* A quarter circle filling the bottom right corner, in a pale red. */
  .bin {
    position: fixed; z-index: 150; right: 0; bottom: 0; display: grid; place-items: end;
    width: 124px; height: calc(124px + env(safe-area-inset-bottom)); border-top-left-radius: 100%;
    padding: 0 28px calc(28px + env(safe-area-inset-bottom)) 0;
    background: color-mix(in srgb, var(--danger) 16%, var(--bg)); color: color-mix(in srgb, var(--danger) 80%, var(--fg));
    transform-origin: bottom right; transition: transform 140ms ease, background-color 140ms ease;
  }
  .bin.over { transform: scale(1.2); background: color-mix(in srgb, var(--danger) 34%, var(--bg)); }
  .bin :global(svg) { pointer-events: none; }

  /* The same in the bottom left corner, in a pale green. */
  .read {
    position: fixed; z-index: 150; left: 0; bottom: 0; display: grid; place-items: end start;
    width: 124px; height: calc(124px + env(safe-area-inset-bottom)); border-top-right-radius: 100%;
    padding: 0 0 calc(28px + env(safe-area-inset-bottom)) 28px;
    background: color-mix(in srgb, #30a46c 16%, var(--bg)); color: color-mix(in srgb, #30a46c 80%, var(--fg));
    transform-origin: bottom left; transition: transform 140ms ease, background-color 140ms ease;
  }
  .read.over { transform: scale(1.2); background: color-mix(in srgb, #30a46c 34%, var(--bg)); }
  .read :global(svg) { pointer-events: none; }

  :global(:is(article[data-book], [data-folder])) { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  :global(:is(article[data-book], [data-folder]).held) { opacity: 0.8; }
  :global(:is(article[data-book], [data-folder]).dragged) { opacity: 0.35; }
  :global(.drag-ghost) {
    position: fixed !important; left: 0; top: 0; z-index: 200; margin: 0; transition: none !important; opacity: 0.92;
    box-shadow: 0 14px 34px rgb(0 0 0 / 0.35) !important;
  }
  /* On its way back it comes down to the page. */
  :global(.drag-ghost.back) { box-shadow: none !important; transition: box-shadow var(--back) ease !important; }
  /* A chip's own colour lets the page through. */
  :global(:is(.drag-ghost, .leaf).chip) { background: color-mix(in srgb, var(--fg) 12%, var(--bg)) !important; }
  /* Several: each cover has the shadow, not the pile. */
  :global(.drag-ghost.pile) { box-shadow: none !important; opacity: 1; }
  :global(.drag-ghost > .leaf) {
    position: absolute !important; inset: 0; width: 100% !important; height: 100% !important; margin: 0; border-radius: inherit !important;
    transition: none !important; box-shadow: 0 1px 3px rgb(0 0 0 / 0.3), 0 8px 22px rgb(0 0 0 / 0.3) !important;
  }
  :global(.drag-ghost > .count) {
    position: absolute; top: -12px; right: -12px; box-sizing: border-box; min-width: 30px; height: 30px; padding: 0 8px; border-radius: 15px;
    background: var(--accent); color: #fff; font-size: 0.9rem; font-weight: 650; line-height: 30px; text-align: center; font-variant-numeric: tabular-nums;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.35);
  }
  :global(.drag-ghost), :global(.drag-ghost *) { pointer-events: none !important; }
  /* A book under the held one turns into a folder instead (BookCard.svelte). */
  :global([data-drop-folder].drop-over) { outline: 3px solid var(--accent); outline-offset: 2px; }
  /* Where a dragged book or folder lands when reordering in custom sort. */
  .drop-line {
    position: fixed; z-index: 160; border-radius: 999px; pointer-events: none;
    background: var(--accent); box-shadow: 0 0 10px color-mix(in srgb, var(--accent) 55%, transparent);
  }
</style>
