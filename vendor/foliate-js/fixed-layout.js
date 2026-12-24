const parseViewport = str => str
    ?.split(/[,;\s]/) // NOTE: technically, only the comma is valid
    ?.filter(x => x)
    ?.map(x => x.split('=').map(x => x.trim()))

const getViewport = (doc, viewport) => {
    // use `viewBox` for SVG
    if (doc.documentElement.localName === 'svg') {
        const [, , width, height] = doc.documentElement
            .getAttribute('viewBox')?.split(/\s/) ?? []
        return { width, height }
    }

    // get `viewport` `meta` element
    const meta = parseViewport(doc.querySelector('meta[name="viewport"]')
        ?.getAttribute('content'))
    if (meta) return Object.fromEntries(meta)

    // fallback to book's viewport
    if (typeof viewport === 'string') return parseViewport(viewport)
    if (viewport?.width && viewport.height) return viewport

    // if no viewport (possibly with image directly in spine), get image size
    const img = doc.querySelector('img')
    if (img) return { width: img.naturalWidth, height: img.naturalHeight }

    // just show *something*, i guess...
    console.warn(new Error('Missing viewport properties'))
    return { width: 1000, height: 2000 }
}

// Readahead patch: the scrolling layout (a PDF as in a browser: all pages in one column, drawn as they come near).
const GAP = 12 // between rows of pages, px, unless set otherwise (see setLayout)
const FIT_MAX = 1000 // the widest a page gets when it fits the window
const FIT_PAD = 16 // room left at the sides when it does

export class FixedLayout extends HTMLElement {
    static observedAttributes = ['zoom']
    #root = this.attachShadow({ mode: 'closed' })
    #observer = new ResizeObserver(entries => {
        this.#viewWidth = entries.at(-1).contentRect.width
        if (this.#scroll) this.#layoutScroll(true)
        else this.#render()
    })
    #spreads
    #index = -1
    defaultViewport
    spread
    #portrait = false
    #left
    #right
    #center
    #side
    #zoom
    #turn = 0
    #scroll = false
    // Readahead patch: how the pages are arranged (see setLayout). `across`: the pages in a row when scrolling, or on
    // the screen when turning (more than two make a grid of two rows). `cover`: with more than one, the first page is
    // alone. `gap`, `rowGap`: px between pages and between rows. `sides`: percent of the width left at each side.
    #options = { across: 1, cover: true, gap: 0, rowGap: GAP, sides: 0 }
    #arranged = false // whether options were given: the books that give none are sized as they always were
    #grid = null // the frames of a screen of more than two pages
    #focus = null // the section asked for, among the pages of such a screen
    // Scrolling layout, one per page: { element, frame, loading, width, height, top }. `loading`: the element that a frame
    // is loading into. If that is let go first, its frame never loads, and the page has to load again in its next one.
    #slots = []
    #mounted = [0, -1] // the pages that are elements
    #spaceBefore = null
    #spaceAfter = null
    #total = 0
    #viewWidth = 0
    #scale = 0
    #fit = 1
    #near = -1 // the page being read
    #asked = null // the page gone to, and how far down the window was then: the one being read until it is scrolled on
    #frameRequest = 0
    constructor() {
        super()
        this.addEventListener('scroll', () => {
            if (!this.#scroll || this.#frameRequest) return
            this.#frameRequest = requestAnimationFrame(() => {
                this.#frameRequest = 0
                this.#visible()
            })
        }, { passive: true })

        const sheet = new CSSStyleSheet()
        this.#root.adoptedStyleSheets = [sheet]
        // Readahead patch: `safe` centring. A zoomed page wider or taller than the view is put at the start instead of
        // the middle, or what overflows on the left or top would be cut off where scrolling cannot reach it.
        sheet.replaceSync(`:host {
            width: 100%;
            height: 100%;
            display: flex;
            justify-content: safe center;
            align-items: safe center;
            overflow: auto;
            position: relative; /* for the pages a turn is taking away (see #lift) */
        }
        :host([scroll]), :host([grid]) {
            display: grid;
        }
        :host([scroll]) {
            align-content: start;
            align-items: start;
            justify-items: center;
        }
        :host([grid]) {
            align-content: safe center;
            align-items: center;
            justify-items: center;
        }`)

        this.#observer.observe(this)
        this.#listenSwipe(this) // the room around the pages; each page's frame is listened to as it loads
    }
    attributeChangedCallback(name, _, value) {
        switch (name) {
            case 'zoom':
                this.#zoom = value !== 'fit-width' && value !== 'fit-page'
                    ? parseFloat(value) : value
                if (this.#scroll) this.#layoutScroll(false, true)
                else this.#render()
                break
        }
    }
    async #createFrame({ index, src: srcOption, into }) {
        const srcOptionIsString = typeof srcOption === 'string'
        const src = srcOptionIsString ? srcOption : srcOption?.src
        const onZoom = srcOptionIsString ? null : srcOption?.onZoom
        const element = document.createElement('div')
        element.setAttribute('dir', 'ltr')
        // Readahead patch: out of sight until the whole spread is ready (see #showSpread). Not in the scrolling layout,
        // where a page is put in its place at once (`into`).
        if (!into) {
            element.dataset.next = ''
            Object.assign(element.style, { position: 'fixed', visibility: 'hidden' })
        }
        const iframe = document.createElement('iframe')
        element.append(iframe)
        Object.assign(iframe.style, {
            border: '0',
            display: 'none',
            overflow: 'hidden',
        })
        // `allow-scripts` is needed for events because of WebKit bug
        // https://bugs.webkit.org/show_bug.cgi?id=218086
        iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts')
        iframe.setAttribute('scrolling', 'no')
        iframe.setAttribute('part', 'filter')
        ;(into ?? this.#root).append(element)
        if (!src) return { blank: true, element, iframe }
        return new Promise(resolve => {
            iframe.addEventListener('load', () => {
                const doc = iframe.contentDocument
                this.dispatchEvent(new CustomEvent('load', { detail: { doc, index } }))
                this.#listenSwipe(doc)
                // Readahead patch: a page with a text layer (PDF) takes highlights. It says when the text is in
                // place, and again after each zoom, when what is drawn over it has to be measured anew.
                element.sectionIndex = index
                doc.addEventListener('readahead:text', () => {
                    if (element.overlayer) return element.overlayer.redraw()
                    const attach = overlayer => {
                        doc.body.append(overlayer.element)
                        element.overlayer = overlayer
                    }
                    this.dispatchEvent(new CustomEvent('create-overlayer', { detail: { doc, index, attach } }))
                })
                const { width, height } = getViewport(doc, this.defaultViewport)
                resolve({
                    element, iframe,
                    width: parseFloat(width),
                    height: parseFloat(height),
                    onZoom,
                })
            }, { once: true })
            iframe.src = src
        })
    }
    /** Readahead patch: how the screen's own box holds the pages on it. Set when they come into view. */
    #arrange() {
        const { across, gap, rowGap } = this.#options
        const grid = !this.#scroll && !!this.#grid
        this.toggleAttribute('grid', grid)
        const columns = this.#scroll ? across : grid ? across / 2 : 0
        this.style.gridTemplateColumns = columns ? `repeat(${columns}, max-content)` : ''
        this.style.columnGap = `${gap}px`
        this.style.rowGap = grid ? `${rowGap}px` : '0px'
    }
    /** The box the pages have to fit: the window less the space at its sides and between the pages. */
    #room(columns, rows) {
        const { width, height } = this.getBoundingClientRect()
        const { gap, rowGap, sides } = this.#options
        return {
            width: Math.max(1, width * (1 - sides / 50) - (columns - 1) * gap),
            height: Math.max(1, height - (rows - 1) * rowGap),
        }
    }
    #sizeFrame(frame, scale, blankWidth, blankHeight) {
        const { element, iframe, width, height, blank, onZoom } = frame
        if (!iframe) return
        if (onZoom) onZoom({ doc: iframe.contentDocument, scale })
        const iframeScale = onZoom ? scale : 1
        Object.assign(iframe.style, {
            width: `${width * iframeScale}px`,
            height: `${height * iframeScale}px`,
            transform: onZoom ? 'none' : `scale(${scale})`,
            transformOrigin: 'top left',
            display: blank ? 'none' : 'block',
        })
        Object.assign(element.style, {
            width: `${(width ?? blankWidth) * scale}px`,
            height: `${(height ?? blankHeight) * scale}px`,
            overflow: 'hidden',
            display: 'block',
            flexShrink: '0',
            marginBlock: 'auto',
        })
    }
    #renderGrid() {
        const frames = this.#grid
        const columns = frames.length / 2
        const widest = Math.max(1, ...frames.map(frame => frame.width || 0))
        const tallest = Math.max(1, ...frames.map(frame => frame.height || 0))
        const room = this.#room(columns, 2)
        this.#fit = Math.min(room.width / (columns * widest), room.height / (2 * tallest)) || 1
        const scale = typeof this.#zoom === 'number' && !isNaN(this.#zoom) ? this.#zoom
            : this.#zoom === 'fit-width' ? room.width / (columns * widest) : this.#fit
        for (const frame of frames) this.#sizeFrame(frame, scale, widest, tallest)
    }
    #render(side = this.#side) {
        if (!side) return
        if (this.#grid) return this.#renderGrid()
        const left = this.#left ?? {}
        const right = this.#center ?? this.#right ?? {}
        const target = side === 'left' ? left : right
        const { width, height } = this.getBoundingClientRect()
        const portrait = this.spread !== 'both' && this.spread !== 'portrait'
            && height > width
        this.#portrait = portrait
        const blankWidth = left.width ?? right.width ?? 0
        const blankHeight = left.height ?? right.height ?? 0

        const room = this.#room(portrait || this.#center ? 1 : 2, 1)
        const across = portrait || this.#center
            ? room.width / (target.width ?? blankWidth)
            : room.width / ((left.width ?? blankWidth) + (right.width ?? blankWidth))
        const down = portrait || this.#center
            ? height / (target.height ?? blankHeight)
            : height / Math.max(left.height ?? blankHeight, right.height ?? blankHeight)
        this.#fit = Math.min(across, down) || 1
        const scale = typeof this.#zoom === 'number' && !isNaN(this.#zoom)
            ? this.#zoom
            : (this.#zoom === 'fit-width' ? across : this.#fit) || 1

        const transform = frame => {
            if (!frame.iframe) return
            this.#sizeFrame(frame, scale, blankWidth, blankHeight)
            if (portrait && frame !== target) {
                frame.element.style.display = 'none'
            }
        }
        if (this.#center) {
            transform(this.#center)
        } else {
            transform(left)
            transform(right)
        }
    }
    // Readahead patch: a page turn is a slide, or a cross-fade (`animation="fade"`), while `animated` is set.
    get #turnMs() {
        return this.hasAttribute('animated') && !document.hidden
            ? Number(this.getAttribute('animation-duration')) || 300 : 0
    }
    /** Take these pages out of the layout, staying where they are on screen, so that they can be animated away. */
    #lift(elements) {
        const host = this.getBoundingClientRect()
        const places = elements.map(element => [element, element.getBoundingClientRect()])
        this.scrollTo(0, 0)
        return places.filter(([element, rect]) => {
            if (!rect.width) return false
            element.dataset.gone = ''
            Object.assign(element.style, {
                position: 'absolute', margin: '0', zIndex: '1', transform: '',
                left: `${rect.left - host.left}px`, top: `${rect.top - host.top}px`,
            })
            return true
        }).map(([element]) => element)
    }
    /** A page that has left: removed, or only hidden when it is the other half of the spread on show (`away`). */
    #putAway(element) {
        delete element.dataset.gone
        if (element.dataset.away === undefined) return element.remove()
        delete element.dataset.away
        Object.assign(element.style, { display: 'none', position: '', margin: '', marginBlock: 'auto', zIndex: '', left: '', top: '' })
    }
    /** End a turn's animation at once. */
    #settle() {
        for (const element of [...this.#root.children]) {
            for (const run of element.getAnimations()) run.cancel()
            if (element.dataset.gone !== undefined) this.#putAway(element)
        }
        this.style.overflow = ''
    }
    #animate(leaving, entering, fromRight, ms) {
        const fade = this.getAttribute('animation') === 'fade'
        const x = fromRight ? this.clientWidth : -this.clientWidth
        const slide = (from, to) => [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }]
        const timing = { duration: ms, easing: 'ease-out' }
        this.style.overflow = 'hidden'
        const runs = leaving.map(element => element.animate(
            fade ? [{ opacity: 1 }, { opacity: 0 }] : slide(0, -x), { ...timing, fill: 'forwards' }))
        if (!fade) runs.push(...entering.map(element => element.animate(slide(x + this.#dragged, 0), timing)))
        for (const element of entering) element.style.transform = ''
        Promise.allSettled(runs.map(run => run.finished)).then(() => {
            for (const element of leaving) if (element.dataset.gone !== undefined) this.#putAway(element)
            for (const run of runs) run.cancel()
            if (!this.#root.querySelector('[data-gone]')) this.style.overflow = ''
        })
    }
    /** A phone held upright: the other page of the spread comes on. */
    #flip(from, fromRight) {
        const ms = this.#turnMs
        this.#settle()
        const leaving = ms && from?.element ? this.#lift([from.element]) : []
        this.#render()
        if (!leaving.length) return
        for (const element of leaving) {
            element.dataset.away = ''
            Object.assign(element.style, { display: 'block', margin: '0' })
        }
        const entering = [...this.#root.children].filter(element =>
            element.dataset.gone === undefined && element.style.display !== 'none')
        this.#animate(leaving, entering, fromRight, ms)
    }
    // Readahead patch: turning by swiping, the pages following the finger. Not while scrolling, zoomed in (the finger
    // moves the page then) or choosing text.
    #swipe = null
    #dragged = 0 // how far the pages were swiped, for the turn that follows to carry on from
    #listenSwipe(target) {
        target.addEventListener('touchstart', event => this.#swipeStart(event), { passive: true })
        target.addEventListener('touchmove', event => this.#swipeMove(event), { passive: false })
        target.addEventListener('touchend', () => this.#swipeEnd())
        target.addEventListener('touchcancel', () => this.#swipeEnd(true))
    }
    #swipeStart(event) {
        if (event.touches.length > 1) return this.#swipeEnd(true)
        this.#swipe = null
        if (this.#scroll || this.scrollWidth > this.clientWidth + 2 || (globalThis.visualViewport?.scale ?? 1) > 1
            || event.target.ownerDocument?.getSelection()?.isCollapsed === false) return
        const { screenX: x, screenY: y } = event.touches[0]
        this.#swipe = { x, y, start: event.timeStamp, last: event.timeStamp, dx: 0, speed: 0, on: false }
    }
    #swipeMove(event) {
        const swipe = this.#swipe
        if (!swipe) return
        if (event.touches.length > 1) return this.#swipeEnd(true)
        const dx = event.touches[0].screenX - swipe.x
        const dy = event.touches[0].screenY - swipe.y
        if (!swipe.on) {
            if (Math.hypot(dx, dy) < 10) return
            // A slow start is a long press (choosing text), a steep one a pull for a bookmark.
            if (Math.abs(dx) < Math.abs(dy) * 1.5 || event.timeStamp - swipe.start > 500) {
                this.#swipe = null
                return
            }
            swipe.on = true
            this.#settle()
            this.style.overflow = 'hidden'
        }
        event.preventDefault()
        swipe.speed = (dx - swipe.dx) / Math.max(1, event.timeStamp - swipe.last)
        swipe.dx = dx
        swipe.last = event.timeStamp
        for (const element of this.#root.children) element.style.transform = `translateX(${dx}px)`
    }
    #swipeEnd(cancelled) {
        const swipe = this.#swipe
        this.#swipe = null
        if (!swipe?.on) return
        const { dx, speed } = swipe
        const toRight = dx < 0 // the finger went left: what is on the right comes on
        const forward = toRight !== this.rtl
        const other = toRight ? this.#right : this.#left
        const half = this.#portrait && !this.#center && !other?.blank && other?.element?.style.display === 'none'
        const there = half || (forward ? this.#index < this.#spreads.length - 1 : this.#index > 0)
        const far = Math.abs(dx) > this.clientWidth * 0.2 || Math.abs(speed) > 0.3 && Math.sign(speed) === Math.sign(dx)
        if (cancelled || !there || !far) {
            for (const element of this.#root.children) {
                element.style.transform = ''
                element.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }],
                    { duration: 160, easing: 'ease-out' })
            }
            this.style.overflow = ''
            return
        }
        this.#dragged = dx
        Promise.resolve(forward ? this.next() : this.prev()).finally(() => {
            this.#dragged = 0
            for (const element of this.#root.children) element.style.transform = ''
            if (!this.#root.querySelector('[data-gone]')) this.style.overflow = ''
        })
    }
    /** From a cover that fills the window to a grid of small pages, or back, the zoom of the one does not suit the other. */
    #refit() {
        if (typeof this.#zoom !== 'number') return
        this.#zoom = 'fit-page'
        this.dispatchEvent(new CustomEvent('refit'))
    }
    // Readahead patch: the pages on screen stay until the next ones are drawn, so a turn does not flash an empty page.
    // Returns false if another turn started meanwhile.
    async #showSpread({ left, right, center, grid, side, fromRight }) {
        const turn = ++this.#turn
        this.#settle()
        for (const element of [...this.#root.children])
            if ('next' in element.dataset) element.remove() // from a turn that never finished
        const old = [...this.#root.children]
        for (const element of old) element.dataset.leaving = ''
        const wasGrid = !!this.#grid
        this.#left = null
        this.#right = null
        this.#center = null
        this.#grid = null
        if (grid) {
            const frames = []
            for (const page of grid) frames.push(await this.#createFrame(page))
            if (turn !== this.#turn) return false
            this.#grid = frames
            this.#side = 'grid'
            this.#portrait = false
            if (!wasGrid) this.#refit()
            this.#render()
        } else if (center) {
            this.#center = await this.#createFrame(center)
            this.#side = 'center'
            if (wasGrid) this.#refit()
            this.#render()
        } else {
            this.#left = await this.#createFrame(left)
            this.#right = await this.#createFrame(right)
            this.#side = this.#left.blank ? 'right'
                : this.#right.blank ? 'left' : side
            this.#render()
        }
        await this.#drawn(turn)
        if (turn !== this.#turn) return false
        // `fromRight` says this is a turn, and which side the new pages come from.
        const ms = fromRight === undefined ? 0 : this.#turnMs
        const leaving = ms ? this.#lift(old) : []
        for (const element of old) if (!leaving.includes(element)) element.remove()
        this.#arrange()
        const entering = [...this.#root.children].filter(element => element.dataset.gone === undefined)
        for (const element of entering) {
            delete element.dataset.next
            Object.assign(element.style, { position: '', visibility: '' })
        }
        this.scrollTo(0, 0)
        if (leaving.length) this.#animate(leaving, entering, fromRight, ms)
        return true
    }
    // Pages that draw themselves (PDF) are empty when loaded: wait for their first picture, but not forever. Only for
    // the pages that will be seen: a phone held upright shows one page of the spread, and the other must not hold it up.
    async #drawn(turn) {
        const frames = [this.#left, this.#center, this.#right, ...this.#grid ?? []]
            .filter(frame => frame?.onZoom && frame.element.style.display !== 'none')
        const until = performance.now() + 2000
        while (turn === this.#turn && performance.now() < until
            && !frames.every(frame => frame.iframe.contentDocument?.querySelector('#canvas canvas')))
            await new Promise(resolve => setTimeout(resolve, 10))
    }
    #goLeft() {
        if (this.#center || this.#left?.blank) return
        if (this.#portrait && this.#left?.element?.style?.display === 'none') {
            this.#side = 'left'
            this.#flip(this.#right, false)
            this.#reportLocation('page')
            return true
        }
    }
    #goRight() {
        if (this.#center || this.#right?.blank) return
        if (this.#portrait && this.#right?.element?.style?.display === 'none') {
            this.#side = 'right'
            this.#flip(this.#left, true)
            this.#reportLocation('page')
            return true
        }
    }
    open(book) {
        this.book = book
        const { rendition } = book
        this.spread = rendition?.spread
        this.defaultViewport = rendition?.viewport

        this.rtl = book.dir === 'rtl'
        this.#layOut()
    }
    // Readahead patch: the pairing of pages into spreads is its own step, so it can be redone (see setSingle).
    #layOut() {
        const { book } = this
        const { rendition } = book
        const rtl = this.rtl
        const ltr = !rtl
        const { across, cover } = this.#options

        if (rendition?.spread === 'none')
            this.#spreads = book.sections.map(section => ({ center: section }))
        else if (across > 2) {
            // Readahead patch: a screen of two rows. `pages` is in reading order, `grid` as they sit, row by row.
            const columns = across / 2
            this.#spreads = cover && book.sections.length ? [{ center: book.sections[0] }] : []
            for (let i = this.#spreads.length; i < book.sections.length; i += across) {
                const pages = book.sections.slice(i, i + across)
                const cells = Array.from({ length: across }, (_, j) => pages[j] ?? null)
                const rows = [cells.slice(0, columns), cells.slice(columns)]
                this.#spreads.push({ pages, grid: rows.flatMap(row => rtl ? row.reverse() : row) })
            }
        }
        else this.#spreads = book.sections.reduce((arr, section, i) => {
            const last = arr[arr.length - 1]
            const { pageSpread } = section
            const newSpread = () => {
                const spread = {}
                arr.push(spread)
                return spread
            }
            if (pageSpread === 'center') {
                const spread = last.left || last.right ? newSpread() : last
                spread.center = section
            }
            else if (pageSpread === 'left') {
                const spread = last.center || last.left || ltr && i ? newSpread() : last
                spread.left = section
            }
            else if (pageSpread === 'right') {
                const spread = last.center || last.right || rtl && i ? newSpread() : last
                spread.right = section
            }
            else if (ltr) {
                if (last.center || last.right) newSpread().left = section
                else if (last.left || !i && cover) last.right = section
                else last.left = section
            }
            else {
                if (last.center || last.left) newSpread().right = section
                else if (last.right || !i && cover) last.left = section
                else last.right = section
            }
            return arr
        }, [{}])
    }
    /**
     * Readahead patch: how the pages are laid out: 'pages' (side by side where there is room, or a grid of more than
     * two), 'single' (one at a time, centred) or 'scroll' (in rows, scrolled like a page in a browser). `options`: see
     * #options. The page being read stays.
     */
    async setLayout(mode, options) {
        const { rendition } = this.book
        const scroll = mode === 'scroll'
        const none = mode !== 'pages'
        const next = { ...this.#options, ...options }
        if (options) this.#arranged = true
        const changed = key => next[key] !== this.#options[key]
        const rebuild = scroll !== this.#scroll || (rendition.spread === 'none') !== none
            || (scroll || !none) && (changed('across') || changed('cover'))
        if (!rebuild) {
            const spaced = changed('gap') || changed('rowGap') || changed('sides')
            this.#options = next
            if (!spaced || this.#index < 0) return
            this.#arrange()
            if (this.#scroll) this.#layoutScroll(true)
            else this.#render()
            return
        }
        const section = this.#reading()
        if (this.#scroll) this.#leaveScroll()
        this.#options = next
        this.#scroll = scroll
        this.toggleAttribute('scroll', scroll)
        rendition.spread = none ? 'none' : undefined
        this.spread = rendition.spread
        this.#layOut()
        this.#index = -1
        this.#grid = null
        this.#focus = section
        const at = section && this.getSpreadOf(section)
        if (at) await this.goToSpread(at.index, at.side, 'page')
    }
    /** The page being read: the first of those in view, or the one shown where only one is. */
    #reading() {
        if (this.#index < 0) return null
        const spread = this.#spreads[this.#index]
        if (this.#scroll || this.#portrait || spread?.grid) return this.book.sections[this.index] ?? null
        return spread?.center ?? (this.rtl ? spread?.right ?? spread?.left : spread?.left ?? spread?.right) ?? null
    }
    /** The scale at which a page fits the window's width in the scrolling layout (undefined in the others). */
    get fitScale() {
        return this.#scroll || this.#arranged && this.#index >= 0 ? this.#fit : undefined
    }
    /** The scrolling layout: the least the pages may be zoomed out to, with a whole page and more in the window. */
    get minScale() {
        if (!this.#scroll) return undefined
        const whole = (this.clientHeight - 2 * GAP) / this.#sizeOfFirstPage().height
        return Math.max(0.1, Math.min(this.#fit, whole) * 0.6)
    }
    /** The scale the pages are shown at in the scrolling layout (undefined in the others). */
    get scale() {
        return this.#scroll && this.#scale ? this.#scale : undefined
    }
    #sizeOfFirstPage() {
        return this.#slots[0] ?? this.book.defaultPage ?? { width: 612, height: 792 }
    }
    /** Empty places before the first page, so that it is alone in its row and pages 2 and 3 share the next. */
    get #lead() {
        return this.#options.cover ? this.#options.across - 1 : 0
    }
    #rowOf(i) {
        return Math.floor((i + this.#lead) / this.#options.across)
    }
    #rowStart(i) {
        return Math.max(0, this.#rowOf(i) * this.#options.across - this.#lead)
    }
    #rowEnd(i) {
        return Math.min(this.#slots.length, (this.#rowOf(i) + 1) * this.#options.across - this.#lead) - 1
    }
    #leaveScroll() {
        for (const slot of this.#slots) slot.dead = true
        this.#slots = []
        this.#near = -1
        this.#asked = null
        this.#scale = 0
        this.#mounted = [0, -1]
        cancelAnimationFrame(this.#frameRequest)
        this.#frameRequest = 0
        for (const element of [...this.#root.children]) element.remove()
    }
    async #enterScroll(index) {
        this.#turn++
        this.#left = this.#right = this.#center = null
        for (const element of [...this.#root.children]) element.remove()
        const page = this.book.defaultPage ?? { width: 612, height: 792 }
        // Only the pages near the window are elements; the rest are the room the two spacers keep.
        const spacer = () => {
            const element = document.createElement('div')
            element.style.flexShrink = '0'
            this.#root.append(element)
            return element
        }
        this.#spaceBefore = spacer()
        this.#spaceAfter = spacer()
        this.#slots = this.book.sections.map(() => ({
            element: null, frame: null, loading: null, dead: false, width: page.width, height: page.height, top: 0,
        }))
        this.#mounted = [0, -1]
        this.#near = -1
        this.#scale = 0
        this.#arrange()
        this.#layoutScroll(false)
        this.#index = index
        this.#near = index
        this.scrollTo(0, this.#slots[index].top)
        this.#asked = { index, top: this.scrollTop }
        this.#visible()
        await this.#pageDrawn(index)
    }
    // The page being scrolled to is empty when loaded: wait for its first picture, but not forever.
    async #pageDrawn(index) {
        const slot = this.#slots[index]
        const until = performance.now() + 2000
        while (slot && !slot.dead && performance.now() < until
            && !slot.frame?.iframe.contentDocument?.querySelector('#canvas canvas'))
            await new Promise(resolve => setTimeout(resolve, 10))
    }
    /** Size the pages (and the pictures on them) for the window and the zoom. `keep`: stay at the same place on the page. */
    #layoutScroll(keep, zooming) {
        const slots = this.#slots
        if (!slots.length) return
        const first = this.#sizeOfFirstPage()
        const { across, gap, sides } = this.#options
        const width = this.#viewWidth || this.getBoundingClientRect().width
        const share = 1 - sides / 50
        const page = Math.min((width * share - 2 * FIT_PAD - (across - 1) * gap) / across, FIT_MAX * share)
        this.#fit = Math.max(0.05, page / first.width)
        const scale = typeof this.#zoom === 'number' && !isNaN(this.#zoom) ? this.#zoom : this.#fit
        const still = this.#stays()
        let anchor = null
        if (keep && this.#near >= 0 && this.#scale) {
            const slot = slots[this.#near]
            anchor = { slot, share: (this.scrollTop - slot.top) / (slot.rowHeight * this.#scale) }
        }
        this.#scale = scale
        let top = 0
        for (let i = 0; i < slots.length; i = this.#rowEnd(i) + 1) {
            const row = slots.slice(i, this.#rowEnd(i) + 1)
            const height = Math.max(...row.map(slot => slot.height))
            for (const slot of row) Object.assign(slot, { top, rowHeight: height })
            top += height * scale + this.#options.rowGap
        }
        this.#total = top
        this.#fitMounted()
        if (anchor) this.scrollTop = anchor.slot.top + anchor.share * anchor.slot.rowHeight * scale
        if (still) this.#asked.top = this.scrollTop
        // A zoom is followed by the caller's own scrolling, which puts the spot under the pointer back by measuring a page
        // that is on screen: the pages must stay as they are until then.
        if (zooming) requestAnimationFrame(() => this.#visible())
        else if (this.#near >= 0) this.#visible() // not before the window is at the page the book opens on
    }
    /** Whether the window is still where it was put to show the page asked for. */
    #stays() {
        return !!this.#asked && Math.abs(this.scrollTop - this.#asked.top) < 2
    }
    /** The sizes of the pages that are elements, and of the room kept for those that are not. */
    #fitMounted() {
        const slots = this.#slots
        const [from, to] = this.#mounted
        const scale = this.#scale
        const { across, rowGap } = this.#options
        const firstRow = to < from ? 0 : this.#rowOf(from)
        for (let i = from; i <= to; i++) {
            const slot = slots[i]
            const column = (i + this.#lead) % across
            Object.assign(slot.element.style, {
                width: `${slot.width * scale}px`, height: `${slot.height * scale}px`, marginBottom: `${rowGap}px`,
                gridRow: `${this.#rowOf(i) - firstRow + 2}`,
                // A cover of two across is where a right-hand page is; of more, in the middle.
                gridColumn: !i && this.#lead > 1 ? '1 / -1' : `${this.rtl ? across - column : column + 1}`,
            })
            if (slot.frame) this.#place(slot.frame, scale)
        }
        Object.assign(this.#spaceBefore.style, {
            gridRow: '1', gridColumn: '1 / -1', height: `${to < from ? 0 : slots[from].top}px`,
        })
        Object.assign(this.#spaceAfter.style, {
            gridRow: `${to < from ? 2 : this.#rowOf(to) - firstRow + 3}`, gridColumn: '1 / -1',
            height: `${to < from ? this.#total : Math.max(0, this.#total - slots[to].top - slots[to].rowHeight * scale - rowGap)}px`,
        })
    }
    /** Make the pages `from` to `to` the elements, and let go of the others. */
    #mount(from, to) {
        const slots = this.#slots
        const [a, b] = this.#mounted
        for (let i = a; i <= b; i++) {
            if (i >= from && i <= to) continue
            const slot = slots[i]
            slot.element?.remove()
            slot.element = null
            slot.frame = null
        }
        for (let i = from; i <= to; i++) {
            const slot = slots[i]
            if (slot.element) continue
            const element = document.createElement('div')
            Object.assign(element.style, {
                position: 'relative', flexShrink: '0', overflow: 'hidden',
                background: 'color-mix(in srgb, currentColor 8%, transparent)',
            })
            let next = this.#spaceAfter
            for (let j = i + 1; j <= to; j++) if (slots[j].element) { next = slots[j].element; break }
            this.#root.insertBefore(element, next)
            slot.element = element
        }
        this.#mounted = [from, to]
        this.#fitMounted()
    }
    #place({ iframe, width, height, onZoom }, scale) {
        if (onZoom) onZoom({ doc: iframe.contentDocument, scale })
        const k = onZoom ? scale : 1
        Object.assign(iframe.style, {
            width: `${width * k}px`,
            height: `${height * k}px`,
            transform: onZoom ? 'none' : `scale(${scale})`,
            transformOrigin: 'top left',
            display: 'block',
        })
    }
    /** The pages near the window are drawn, those far away let go, and the one being read is reported. */
    #visible() {
        const slots = this.#slots
        if (!slots.length) return
        const at = y => { // the last page that starts at or above y
            let lo = 0
            let hi = slots.length - 1
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1
                if (slots[mid].top <= y) lo = mid
                else hi = mid - 1
            }
            return lo
        }
        const top = this.scrollTop
        const height = this.clientHeight
        // Whole rows: `at` finds the last page of a row.
        const from = this.#rowStart(at(Math.max(0, top - height * 4)))
        const to = this.#rowEnd(at(top + height * 5))
        if (from !== this.#mounted[0] || to !== this.#mounted[1]) this.#mount(from, to)
        const nearFrom = this.#rowStart(at(Math.max(0, top - height / 2)))
        const nearTo = this.#rowEnd(at(top + height * 1.5))
        for (let i = nearFrom; i <= nearTo; i++) this.#loadPage(i)
        for (let i = from; i <= to; i++) {
            const slot = slots[i]
            if (slot.frame && (i < nearFrom - 3 || i > nearTo + 3)) {
                slot.frame.element.remove()
                slot.frame = null
            }
        }
        // A third down the window, or in short rows the first that is more in view than not.
        const reading = at(top + Math.min(height / 3, slots[at(top)].rowHeight * this.#scale / 2))
        // While its row is the one being read, the page asked for stays the one reported.
        const near = this.#stays() ? this.#asked.index
            : this.#near >= 0 && this.#rowOf(this.#near) === this.#rowOf(reading) ? this.#near : this.#rowStart(reading)
        if (near !== this.#near) {
            this.#near = near
            this.#index = near
            this.#reportLocation('scroll')
        }
    }
    async #loadPage(i) {
        const slot = this.#slots[i]
        const { element } = slot
        if (slot.frame || !element || slot.loading === element) return
        slot.loading = element
        try {
            const src = await this.book.sections[i].load?.()
            const frame = await this.#createFrame({ index: i, src, into: element })
            if (slot.dead || slot.element !== element) return frame.element.remove()
            slot.frame = frame
            // A page of another size than the first: make room for it, staying where we are.
            const changed = Math.abs(frame.width - slot.width) > 0.5 || Math.abs(frame.height - slot.height) > 0.5
            if (frame.width && frame.height && changed) {
                slot.width = frame.width
                slot.height = frame.height
                this.#layoutScroll(true)
            } else this.#place(frame, this.#scale)
        } finally {
            if (slot.loading === element) slot.loading = null
        }
    }
    get index() {
        const spread = this.#spreads[this.#index]
        if (spread?.grid) return this.book.sections.indexOf(spread.pages.includes(this.#focus) ? this.#focus : spread.pages[0])
        const section = spread?.center ?? (this.#side === 'left'
            ? spread.left ?? spread.right : spread.right ?? spread.left)
        return this.book.sections.indexOf(section)
    }
    #reportLocation(reason) {
        this.dispatchEvent(new CustomEvent('relocate', { detail:
            { reason, range: null, index: this.index, fraction: 0, size: 1 } }))
    }
    getSpreadOf(section) {
        const spreads = this.#spreads
        for (let index = 0; index < spreads.length; index++) {
            const { left, right, center, pages } = spreads[index]
            if (pages?.includes(section)) return { index, side: 'grid' }
            if (left === section) return { index, side: 'left' }
            if (right === section) return { index, side: 'right' }
            if (center === section) return { index, side: 'center' }
        }
    }
    async goToSpread(index, side, reason) {
        if (index < 0 || index > this.#spreads.length - 1) return
        if (this.#scroll) {
            if (!this.#slots.length) await this.#enterScroll(index)
            else {
                const known = this.#near
                this.#index = this.#near = index
                this.scrollTo({ left: this.scrollLeft, top: this.#slots[index].top })
                this.#asked = { index, top: this.scrollTop }
                this.#visible()
                await this.#pageDrawn(index)
                if (known !== index) this.#reportLocation(reason)
            }
            return
        }
        if (index === this.#index) {
            this.#render(side)
            if (this.#grid) this.#reportLocation(reason)
            return
        }
        const fromRight = reason === 'page' && this.#index >= 0 ? (index > this.#index) !== this.rtl : undefined
        this.#index = index
        const spread = this.#spreads[index]
        if (spread.grid) {
            const grid = []
            for (const section of spread.grid)
                grid.push(section ? { index: this.book.sections.indexOf(section), src: await section.load?.() } : {})
            if (!await this.#showSpread({ grid, fromRight })) return
        } else if (spread.center) {
            const index = this.book.sections.indexOf(spread.center)
            const src = await spread.center?.load?.()
            if (!await this.#showSpread({ center: { index, src }, fromRight })) return
        } else {
            const indexL = this.book.sections.indexOf(spread.left)
            const indexR = this.book.sections.indexOf(spread.right)
            const srcL = await spread.left?.load?.()
            const srcR = await spread.right?.load?.()
            const left = { index: indexL, src: srcL }
            const right = { index: indexR, src: srcR }
            if (!await this.#showSpread({ left, right, side, fromRight })) return
        }
        this.#reportLocation(reason)
    }
    async select(target) {
        await this.goTo(target)
        // TODO
    }
    async goTo(target) {
        const { book } = this
        const resolved = await target
        const section = book.sections[resolved.index]
        if (!section) return
        this.#focus = section
        const { index, side } = this.getSpreadOf(section)
        await this.goToSpread(index, side)
    }
    /** Scrolling: to the start of the row `by` rows from the one being read. */
    #goRow(by) {
        const row = this.#rowOf(Math.max(0, this.#index)) + by
        const first = row * this.#options.across - this.#lead
        if (row < 0 || first >= this.#spreads.length) return
        return this.goToSpread(Math.max(0, first), undefined, 'page')
    }
    async next() {
        if (this.#scroll) return this.#goRow(1)
        this.#focus = null
        const s = this.rtl ? this.#goLeft() : this.#goRight()
        if (!s) return this.goToSpread(this.#index + 1, this.rtl ? 'right' : 'left', 'page')
    }
    async prev() {
        if (this.#scroll) return this.#goRow(-1)
        this.#focus = null
        const s = this.rtl ? this.#goRight() : this.#goLeft()
        if (!s) return this.goToSpread(this.#index - 1, this.rtl ? 'left' : 'right', 'page')
    }
    getContents() {
        if (this.#scroll) return this.#slots.filter(slot => slot.frame).map(({ frame }) => ({
            doc: frame.iframe.contentDocument,
            index: frame.element.sectionIndex,
            overlayer: frame.element.overlayer,
        }))
        // Readahead patch: not the pages being replaced
        return Array.from(this.#root.children).filter(element => !('leaving' in element.dataset)).map(element => ({
            doc: element.querySelector('iframe').contentDocument,
            index: element.sectionIndex,
            overlayer: element.overlayer,
        }))
    }
    destroy() {
        this.#observer.unobserve(this)
    }
}

customElements.define('foliate-fxl', FixedLayout)
