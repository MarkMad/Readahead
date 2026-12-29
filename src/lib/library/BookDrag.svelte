<script lang="ts">
  import { t } from '../i18n'
  import { onMount } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import { bookDrag } from './bookDrag'
  import { letMenuGo } from '../ui/menuState.svelte'
  import { settings } from '../settings/settings.svelte'

  // Dragging a book in the library: onto a folder, onto another book, into the bin's corner, bottom right, or into the
  // corner that marks it read (or unread, if it is read), bottom left. A folder is dragged the same way: into another
  // folder, or into the bin. One of several picked books takes them all along, in a pile.
  // With a mouse, press and move; with a finger, hold and then move (holding still opens the book's menu).
  // Not the browser's own drag and drop, which a phone lacks and which Tauri takes over for dropped files.
  let {
    together,
    onFolder,
    onBook,
    onRemove,
    isRead,
    onRead,
    onFolderInto,
    folderFits,
    onRemoveFolder,
  }: {
    /** The books that go along with one that is dragged, itself first. */
    together: (book: string) => string[]
    /** `folder` is null for the top level of the library. */
    onFolder: (books: string[], folder: string | null) => void
    onBook: (books: string[], other: string) => void
    onRemove: (books: string[]) => void
    /** Whether all of them are read. */
    isRead: (books: string[]) => boolean
    /** Mark them read, or unread when they all are. */
    onRead: (books: string[]) => void
    /** `into` is null for the top level of the library. Also asked when it does not fit, to say why. */
    onFolderInto: (folder: string, into: string | null) => void
    /** Whether the folder can go there, with the folders in it. */
    folderFits: (folder: string, into: string | null) => boolean
    onRemoveFolder: (folder: string) => void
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
  /** Whether what is dragged is a folder: it cannot be marked read. */
  let isFolder = $state(false)
  /** How many books are dragged. */
  let count = $state(1)

  onMount(() => {
    /** The book or folder that is held. */
    let card: HTMLElement | null = null
    /** The books dragged, the held one first, and their cards. */
    let ids: string[] = []
    let cards: HTMLElement[] = []
    let ghost: HTMLElement | null = null
    let over: HTMLElement | null = null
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
    /** Whether the held thing can go where it is. */
    const fits = (target: HTMLElement) =>
      !isFolder || target.dataset.dropFolder === undefined || folderFits(card!.dataset.folder!, target.dataset.dropFolder || null)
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

    function lift() {
      isFolder = card!.dataset.folder !== undefined
      const chip = isChip(card!)
      const held = heldPart(card!)!
      const size = held.getBoundingClientRect()
      ids = isFolder ? [] : together(card!.dataset.book!)
      count = ids.length
      const shown = new Map(count > 1 ? [...document.querySelectorAll<HTMLElement>('article[data-book]')].map((el) => [el.dataset.book!, el]) : [])
      cards = count > 1 ? ids.flatMap((id) => shown.get(id) ?? []) : [card!]
      if (count > 1) cards = [card!, ...cards.filter((el) => el !== card && inSight(el)), ...cards.filter((el) => el !== card && !inSight(el))]
      ghost = count > 1 ? pile() : (held.cloneNode(true) as HTMLElement)
      ghost.classList.add('drag-ghost')
      ghost.classList.toggle('chip', chip)
      ghost.style.width = `${size.width * (chip ? 1 : 0.85)}px`
      ghost.style.height = `${size.height * (chip ? 1 : 0.85)}px`
      ghost.style.borderRadius = getComputedStyle(held).borderRadius
      document.body.append(ghost)
      for (const el of cards) el.classList.add('dragged')
      scroller = card!.parentElement
      while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
      read = !isFolder && isRead(ids)
      dragging = true
      letMenuGo()
      move()
      if (count > 1) gather(ghost)
      frame = requestAnimationFrame(scroll)
    }

    /** The picked books on top of each other, the held one uppermost, with how many they are. */
    function pile() {
      const box = document.createElement('div')
      box.classList.add('pile')
      const covers = cards.slice(0, FLYING).filter((el, i) => i <= UNDER.length || inSight(el)).map((el, i) => {
        const cover = heldPart(el)!.cloneNode(true) as HTMLElement
        cover.classList.add('leaf')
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
      pile.querySelector('.count')!.animate([{ scale: '0' }, { scale: '1' }], { duration: 180, delay: 160, easing: 'cubic-bezier(0.3, 1.5, 0.45, 1)', fill: 'backwards' })
    }

    function move() {
      if (!ghost) return
      const places = `[data-drop-bin], [data-drop-read], [data-drop-folder]${isFolder ? '' : ', article[data-book]'}`
      let hit = document.elementFromPoint(last.x, last.y)?.closest<HTMLElement>(places) ?? null
      if (hit && cards.includes(hit)) hit = null
      if (hit !== over) {
        over?.classList.remove('drop-over')
        if (hit && fits(hit)) hit.classList.add('drop-over')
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
      ghost.querySelector('.count')?.remove()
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
      const folder = card?.dataset.folder
      const target = over
      const room = !!target && !!card && fits(target)
      const was = dragging
      const held = ghost
      const from = cards
      const books = ids
      card?.classList.remove('held')
      for (const el of cards) el.classList.remove('dragged')
      cards = []
      ids = []
      cancelAnimationFrame(frame)
      card = ghost = over = null
      dragging = overBin = overRead = false
      bookDrag.held = false
      if (!was) return
      // The press that ends a drag is not a click on whatever is under it.
      const swallow = (e: Event) => {
        e.preventDefault()
        e.stopPropagation()
      }
      window.addEventListener('click', swallow, true)
      setTimeout(() => window.removeEventListener('click', swallow, true), 100)
      const intoFolder = target?.dataset.dropFolder !== undefined || !!target?.dataset.book
      if (!drop || !target || !held || !intoFolder || !room) {
        target?.classList.remove('drop-over')
        // Into the bin it does not come back.
        if (held && !(drop && target?.hasAttribute('data-drop-bin'))) goBack(held, from)
        else held?.remove()
        if (!drop || !target) return
        if (!room) onFolderInto(folder!, target.dataset.dropFolder || null)
        else if (target.hasAttribute('data-drop-bin')) folder ? onRemoveFolder(folder) : onRemove(books)
        else if (target.hasAttribute('data-drop-read')) onRead(books)
        return
      }
      // A book under it stays a folder until the held one is in; a folder's ring goes now.
      if (!target.dataset.book) target.classList.remove('drop-over')
      land(held, target, () => {
        target.classList.remove('drop-over')
        if (folder) onFolderInto(folder, target.dataset.dropFolder || null)
        else if (target.dataset.dropFolder !== undefined) onFolder(books, target.dataset.dropFolder || null)
        else onBook(books, target.dataset.book!)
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
  {#if !isFolder}
    <div class="read" class:over={overRead} data-drop-read aria-label={t(read ? 'book.markUnread' : 'book.markRead')}>
      <Icon name={read ? 'undo' : 'check'} size={28} />
    </div>
  {/if}
  <div class="bin" class:over={overBin} data-drop-bin aria-label={t(isFolder ? 'lib.deleteFolder' : count > 1 ? 'pick.remove' : 'drag.bin')}><Icon name="trash" size={28} /></div>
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
  :global(.drag-ghost.chip) { background: color-mix(in srgb, var(--fg) 12%, var(--bg)) !important; }
  /* Several books: each cover has the shadow, not the pile. */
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
</style>
