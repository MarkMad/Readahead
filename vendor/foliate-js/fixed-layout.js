import { PageCurl, goesOn, tiltAt, turnedBy, TAP_TILT } from './page-curl.js'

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

// Readahead patch: the same words of the same page, open in another document (see `inSight`); null if they are not there yet.
const inDocument = (range, doc) => {
    const same = node => {
        const path = []
        for (let n = node; n.parentNode; n = n.parentNode) path.unshift([...n.parentNode.childNodes].indexOf(n))
        return path.reduce((n, i) => n?.childNodes[i], doc)
    }
    try {
        const copy = doc.createRange()
        copy.setStart(same(range.startContainer), range.startOffset)
        copy.setEnd(same(range.endContainer), range.endOffset)
        return copy
    } catch {
        return null
    }
}

export class FixedLayout extends HTMLElement {
    static observedAttributes = ['zoom']
    #root = this.attachShadow({ mode: 'closed' })
    #observer = new ResizeObserver(entries => {
        this.#viewWidth = entries.at(-1).contentRect.width
        if (this.#scroll) this.#layoutScroll(true)
        else {
            this.#render()
            if (this.#grid && this.hasAttribute('grid')) this.#arrange() // as many beside each other as suits it now
        }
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
    #dropped = new WeakMap() // of a frame still loading: what to call if it is taken away
    #scroll = false
    // Readahead patch: how the pages are arranged (see setLayout). `across`: the pages in a row when scrolling, or on
    // the screen when turning (more than two make a grid, see #gridColumns). `cover`: with more than one, the first page is
    // alone. `gap`, `rowGap`: px between pages and between rows. `sides`: percent of the width left at each side.
    // `crop`: which part of each page is shown (src/lib/formats/pdfCrop.ts, PageCrop), or null for all of it.
    #options = { across: 1, cover: true, gap: 0, rowGap: GAP, sides: 0, crop: null }
    // Readahead patch: what is laid out: `{ section, index, part }`, in the order it is read. A page each, or where pages
    // are cropped to two areas, two for one page: `part` 0 and 1. `blank`: an empty place, so that the two share a row.
    #units = []
    #shown = 0 // the scale the pages were last given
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
    async #createFrame({ index, src: srcOption, into, part = 0, area = null }) {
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
            // A frame taken away before it has loaded never does: whoever waits for it goes on without it (see #showSpread).
            this.#dropped.set(element, () => resolve({ blank: true, element, iframe }))
            iframe.addEventListener('load', () => {
                this.#dropped.delete(element)
                const doc = iframe.contentDocument
                this.dispatchEvent(new CustomEvent('load', { detail: { doc, index } }))
                this.#listenSwipe(doc)
                // Readahead patch: a page with a text layer (PDF) takes highlights. It says when the text is in
                // place, and again after each zoom, when what is drawn over it has to be measured anew.
                element.sectionIndex = index
                element.areaIndex = part
                doc.addEventListener('readahead:text', () => {
                    this.#tellPlace(index, part)
                    if (element.overlayer) return element.overlayer.redraw()
                    const attach = overlayer => {
                        doc.body.append(overlayer.element)
                        element.overlayer = overlayer
                    }
                    this.dispatchEvent(new CustomEvent('create-overlayer', { detail: { doc, index, attach } }))
                })
                const viewport = getViewport(doc, this.defaultViewport)
                const [pageWidth, pageHeight] = [parseFloat(viewport.width), parseFloat(viewport.height)]
                resolve({
                    element, iframe, onZoom, area, pageWidth, pageHeight,
                    // of what is shown of it
                    width: pageWidth * (area?.width ?? 1),
                    height: pageHeight * (area?.height ?? 1),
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
        const columns = this.#scroll ? across : grid ? this.#gridColumns() : 0
        // The pages are there in the order they are read, which in some books goes from the right.
        if (grid) this.#grid.forEach(({ element }, i) =>
            element.style.order = this.rtl ? i - i % columns + columns - 1 - i % columns : i)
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
    /** The page in its box. Cropped, it keeps its size and is moved, so that all that is measured on it stays right. */
    #place({ iframe, pageWidth, pageHeight, area, onZoom }, scale) {
        if (onZoom) onZoom({ doc: iframe.contentDocument, scale, area, areas: this.#options.crop?.of, ahead: this.#gridAhead() })
        const k = onZoom ? scale : 1
        Object.assign(iframe.style, {
            width: `${pageWidth * k}px`,
            height: `${pageHeight * k}px`,
            transform: onZoom ? 'none' : `scale(${scale})`,
            transformOrigin: 'top left',
            display: 'block',
            ...area ? { position: 'relative', left: `${-area.x * pageWidth * k}px`, top: `${-area.y * pageHeight * k}px` } : {},
        })
    }
    #sizeFrame(frame, scale, blankWidth, blankHeight) {
        const { element, iframe, width, height, blank, area } = frame
        if (!iframe) return
        if (!blank && !frame.waits) this.#place(frame, scale)
        Object.assign(element.style, {
            width: `${(width ?? blankWidth) * scale}px`,
            height: `${(height ?? blankHeight) * scale}px`,
            // Not `hidden`, which the browser would still scroll to show words that are cropped away.
            overflow: area ? 'clip' : 'hidden',
            display: 'block',
            flexShrink: '0',
            marginBlock: 'auto',
        })
    }
    /** The biggest page of a grid. */
    #gridPage() {
        const usual = this.#usual
        return {
            widest: usual?.width ?? Math.max(1, ...this.#grid.map(frame => frame.width || 0)),
            tallest: usual?.height ?? Math.max(1, ...this.#grid.map(frame => frame.height || 0)),
        }
    }
    #gridFit(columns, { widest, tallest }) {
        const rows = this.#grid.length / columns
        const room = this.#room(columns, rows)
        return Math.min(room.width / (columns * widest), room.height / (rows * tallest))
    }
    /** How many pages to put beside each other for them to be as big as they can: two rows in a wide window, more in a tall one. */
    #gridColumns() {
        const count = this.#grid.length
        const page = this.#gridPage()
        let best = count / 2
        for (let columns = 1; columns <= count; columns++)
            if (count % columns === 0 && this.#gridFit(columns, page) > this.#gridFit(best, page) * 1.01) best = columns
        return best
    }
    /** With a grid on screen: the pages of the next one, and of the one before, to be drawn before they are turned to. */
    #gridAhead() {
        if (!this.#grid) return null
        return [1, -1].flatMap(by => this.#spreads[this.#index + by]?.pages ?? []).filter(unit => !unit.blank).map(unit => unit.index)
    }
    #renderGrid() {
        const frames = this.#grid
        const page = this.#gridPage()
        const { widest, tallest } = page
        const columns = this.#gridColumns()
        const room = this.#room(columns, frames.length / columns)
        this.#fit = this.#gridFit(columns, page) || 1
        const scale = typeof this.#zoom === 'number' && !isNaN(this.#zoom) ? this.#zoom
            // Two rows as wide as the window may go on below it; more than two are there to be seen all at once.
            : this.#zoom === 'fit-width' && frames.length / columns <= 2 ? room.width / (columns * widest) : this.#fit
        this.#shown = scale
        for (const frame of frames) this.#sizeFrame(frame, scale * this.#shrunk(frame, true), widest, tallest)
    }
    /** Cropped: the size of most of the pages, or of their two areas. */
    get #usual() {
        const { crop } = this.#options
        if (!crop) return null
        const page = this.book.defaultPage ?? { width: 612, height: 792 }
        // One from the middle: the first may be a cover, which is shown whole.
        const areas = crop.guess(Math.floor(this.book.sections.length / 2))
        return {
            width: page.width * Math.max(...areas.map(area => area.width)),
            height: page.height * Math.max(...areas.map(area => area.height)),
        }
    }
    /** Among cropped pages, one with more on show than most is made smaller, or it would not fit its place. */
    #shrunk({ width, height }, both) {
        const usual = this.#usual
        if (!usual || !width) return 1
        return Math.min(1, usual.width / width, both ? usual.height / height : 1)
    }
    #render(side = this.#side) {
        if (!side) return
        if (this.#grid) return this.#renderGrid()
        const left = this.#left ?? {}
        const right = this.#center ?? this.#right ?? {}
        const target = side === 'left' ? left : right
        const { width, height } = this.getBoundingClientRect()
        // Two areas of a page that are shown one at a time take turns as two pages do on a phone held upright.
        const portrait = !!this.#spreads[this.#index]?.turns || this.spread !== 'both' && this.spread !== 'portrait'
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
        this.#shown = scale

        const transform = frame => {
            if (!frame.iframe) return
            const hidden = frame.element.style.display === 'none'
            this.#sizeFrame(frame, scale, blankWidth, blankHeight)
            if (portrait && frame !== target) {
                frame.element.style.display = 'none'
            }
            // Out of sight there was nothing to measure its highlights by.
            else if (hidden) frame.element.overlayer?.redraw()
        }
        if (this.#center) {
            transform(this.#center)
        } else {
            transform(left)
            transform(right)
        }
    }
    // Readahead patch: a page turn is a slide, a cross-fade (`animation="fade"`) or a curl (`animation="curl"`), while
    // `animated` is set.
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
        this.#curl?.end()
        this.#curl = null
        for (const element of [...this.#root.children]) {
            for (const run of element.getAnimations()) run.cancel()
            if (element.dataset.gone !== undefined) this.#putAway(element)
        }
        this.style.overflow = ''
    }
    // Readahead patch: the curl (see page-curl.js). Set by the reader: the colour of the paper.
    paperOf = null
    #curl = null
    get #curls() {
        return this.getAttribute('animation') === 'curl' && this.#turnMs > 0
    }
    /** Curl the pages `top` over the pages `under`; `blank` says which of them are not there yet. */
    #makeCurl({ top, under, forward, tilt, blank }) {
        const host = this.getRootNode().host.parentElement
        const outer = host.getBoundingClientRect()
        const places = new Map([...top, ...under].map(element => {
            const { left, top: up, width, height } = element.getBoundingClientRect()
            return [element, { x: left - outer.left, y: up - outer.top, w: width, h: height }]
        }))
        // The paper is where the pages are: a spread, and a single page after it, both have their room in it.
        const boxes = [...places.values()].filter(({ w }) => w)
        const x = Math.min(...boxes.map(box => box.x))
        const y = Math.min(...boxes.map(box => box.y))
        const w = Math.max(...boxes.map(box => box.x + box.w)) - x
        const h = Math.max(...boxes.map(box => box.y + box.h)) - y
        const cut = (elements, path) => {
            for (const element of elements) {
                const place = places.get(element)
                element.style.clipPath = path(place.x, place.y)
            }
        }
        for (const element of top) element.style.zIndex = '2'
        const curl = new PageCurl({
            host, tilt, blank,
            leaf: { x, y, w, h },
            flip: this.rtl,
            spine: Math.max(top.length, under.length) > 1,
            paper: this.paperOf?.() ?? '#fff',
            clip: paths => {
                cut(top, paths.top)
                cut(under, paths.under)
            },
            end: () => {
                for (const element of places.keys()) element.style.clipPath = element.style.zIndex = ''
            },
        }, forward ? 0 : 1)
        host.append(curl.canvas)
        return curl
    }
    #curlOver(leaving, entering, fromRight, ms) {
        const forward = fromRight !== this.rtl
        const swiped = this.#swiped
        this.#swiped = null
        const { t = forward ? 0 : 1, tilt = TAP_TILT } = swiped ?? {}
        swiped?.end()
        this.style.overflow = 'hidden'
        for (const element of entering) element.style.transform = ''
        const curl = this.#curl = this.#makeCurl({
            top: forward ? leaving : entering, under: forward ? entering : leaving, forward, tilt,
        })
        curl.set(t)
        const part = forward ? 1 - t : t
        curl.to(forward ? 1 : 0, ms * 1.6 * (swiped ? Math.max(0.3, part) * 0.8 : 1), !!swiped).then(() => curl.end())
        curl.over.then(() => {
            if (this.#curl === curl) this.#curl = null
            for (const element of leaving) if (element.dataset.gone !== undefined) this.#putAway(element)
            if (!this.#root.querySelector('[data-gone]')) this.style.overflow = ''
        })
    }
    #animate(leaving, entering, fromRight, ms) {
        if (this.#curls) return this.#curlOver(leaving, entering, fromRight, ms)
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
    #swiped = null // the curl under a finger, until the turn that follows takes over from it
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
        const { screenX: x, screenY: y, clientX, clientY } = event.touches[0]
        const frame = event.target.ownerDocument?.defaultView?.frameElement
        const inFrame = frame && frame.ownerDocument === this.ownerDocument ? frame : null
        const at = inFrame?.getBoundingClientRect() ?? { left: 0, top: 0, width: 1, height: 1 }
        // A frame may be drawn at another scale than its page is laid out in.
        const scale = inFrame ? at.width / (inFrame.clientWidth || at.width) : 1
        const box = this.getBoundingClientRect()
        const from = at.left + clientX * scale - box.left
        const tilt = tiltAt((at.top + clientY * scale - box.top) / box.height)
        this.#swipe = { x, y, from, tilt, start: event.timeStamp, last: event.timeStamp, dx: 0, speed: 0, on: false }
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
            if (this.#curls) this.#swipeCurl(swipe, dx < 0)
        }
        event.preventDefault()
        swipe.speed = (dx - swipe.dx) / Math.max(1, event.timeStamp - swipe.last)
        swipe.dx = dx
        swipe.last = event.timeStamp
        if (swipe.curls) {
            const part = this.#swipedPart(swipe)
            this.#swiped?.follow(swipe.forward ? part : 1 - part)
            return
        }
        for (const element of this.#root.children) element.style.transform = `translateX(${dx}px)`
    }
    /** What is on the right (or the left) of the pages on show: whether there is any, and if it is their other half. */
    #beside(toRight) {
        const forward = toRight !== this.rtl
        const other = toRight ? this.#right : this.#left
        const half = this.#portrait && !this.#center && !other?.blank && other?.element?.style.display === 'none'
        return { forward, there: half || (forward ? this.#index < this.#spreads.length - 1 : this.#index > 0) }
    }
    /** A finger takes the page: it curls, over or under blank paper until the next one is there. */
    #swipeCurl(swipe, toRight) {
        const { forward, there } = this.#beside(toRight)
        Object.assign(swipe, { curls: true, forward, toRight })
        this.#swiped?.end()
        this.#swiped = null
        const shown = [...this.#root.children].filter(element => element.getBoundingClientRect().width)
        if (!there || !shown.length) return
        this.#swiped = this.#makeCurl({
            top: forward ? shown : [], under: forward ? [] : shown,
            forward, tilt: swipe.tilt, blank: forward ? 'under' : 'top',
        })
        this.#swiped.tilt = swipe.tilt
    }
    #swipedPart({ from, dx, toRight }) {
        return turnedBy({ from, dx, width: this.clientWidth, toRight })
    }
    #swipeCurlEnd(swipe, cancelled) {
        const curl = this.#swiped
        const { forward, toRight, speed } = swipe
        if (!curl) return void (this.style.overflow = '')
        const part = this.#swipedPart(swipe)
        const back = () => curl.to(forward ? 0 : 1, 200, true).then(() => {
            curl.end()
            if (this.#swiped === curl) this.#swiped = null
            if (!this.#root.querySelector('[data-gone]')) this.style.overflow = ''
        })
        if (cancelled || !goesOn(part, toRight ? -speed : speed)) return back()
        curl.set(forward ? part : 1 - part)
        // The turn takes it over once the page is drawn; if there was none, the page falls back.
        Promise.resolve(forward ? this.next() : this.prev()).finally(() => {
            if (this.#swiped === curl) back()
        })
    }
    #swipeEnd(cancelled) {
        const swipe = this.#swipe
        this.#swipe = null
        if (!swipe?.on) return
        if (swipe.curls) return this.#swipeCurlEnd(swipe, cancelled)
        const { dx, speed } = swipe
        const toRight = dx < 0 // the finger went left: what is on the right comes on
        const { forward, there } = this.#beside(toRight)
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
    async #showSpread({ left, right, center, grid, side, fromRight, turns }) {
        const turn = ++this.#turn
        this.#settle()
        for (const element of [...this.#root.children])
            if ('next' in element.dataset) { // from a turn that never finished
                element.remove()
                this.#dropped.get(element)?.()
            }
        const old = [...this.#root.children]
        for (const element of old) element.dataset.leaving = ''
        const wasGrid = !!this.#grid
        this.#left = null
        this.#right = null
        this.#center = null
        this.#grid = null
        if (grid) {
            const frames = await Promise.all(grid.map(page => this.#createFrame(page)))
            if (turn !== this.#turn) return false
            this.#grid = frames
            this.#side = 'grid'
            this.#portrait = false
            if (!wasGrid) this.#refit()
            this.#render()
        } else if (center) {
            const frame = await this.#createFrame(center)
            if (turn !== this.#turn) return false
            this.#center = frame
            this.#side = 'center'
            if (wasGrid) this.#refit()
            this.#render()
        } else {
            const first = await this.#createFrame(left)
            if (turn !== this.#turn) return false
            const second = await this.#createFrame(right)
            if (turn !== this.#turn) return false
            this.#left = first
            this.#right = second
            this.#side = this.#left.blank ? 'right'
                : this.#right.blank ? 'left' : side
            // The page's other area is drawn once this one is there.
            if (turns) (this.#side === 'left' ? this.#right : this.#left).waits = true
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
        if (turns) {
            this.#left.waits = this.#right.waits = false
            this.#render()
        }
        return true
    }
    // Pages that draw themselves (PDF) are empty when loaded: wait for their first picture, but not forever. Only for
    // the pages that will be seen: a phone held upright shows one page of the spread, and the other must not hold it up.
    async #drawn(turn) {
        const frames = [this.#left, this.#center, this.#right, ...this.#grid ?? []]
            .filter(frame => frame?.onZoom && frame.element.style.display !== 'none')
        const until = performance.now() + 2000
        while (turn === this.#turn && performance.now() < until && !document.hidden // nothing is drawn then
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
        const { across } = this.#options
        this.#layUnits()
        const units = this.#units
        const cover = this.#cover

        if (this.#scroll) this.#spreads = units.map(unit => ({ center: unit }))
        else if (this.#halved && across <= 2) {
            // Each page is a screen of its two areas: side by side, or taking turns where one page is shown at a time.
            const turns = rendition?.spread === 'none'
            this.#spreads = book.sections.map((_, index) => {
                const [first, second] = [0, 1].map(part => units[this.#firsts[index] + part])
                return second?.index !== index ? { center: first } : rtl ? { left: second, right: first, turns } : { left: first, right: second, turns }
            })
        }
        else if (rendition?.spread === 'none')
            this.#spreads = units.map(unit => ({ center: unit }))
        else if (across > 2) {
            // Readahead patch: a screen of a few rows. `pages` are its pages, `grid` its places, both in reading order.
            this.#spreads = cover && units.length ? [{ center: units[0] }] : []
            for (let i = this.#spreads.length; i < units.length; i += across) {
                const pages = units.slice(i, i + across)
                this.#spreads.push({ pages, grid: Array.from({ length: across }, (_, j) => pages[j] ?? null) })
            }
        }
        else this.#spreads = units.reduce((arr, section, i) => {
            const last = arr[arr.length - 1]
            const { pageSpread } = section.section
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
    #layUnits() {
        const { across, crop } = this.#options
        const { sections } = this.book
        this.#units = []
        this.#firsts = []
        this.#halved = !!crop && sections.some((_, index) => crop.parts(index) > 1)
        // Two areas of a page stay in one row, where the rows are even.
        const row = this.#scroll ? across : across > 2 ? across / 2 : 0
        const paired = this.#halved && row > 0 && row % 2 === 0
        for (const [index, section] of sections.entries()) {
            const parts = crop?.parts(index) ?? 1
            if (paired && parts > 1 && this.#units.length && (this.#units.length + this.#lead) % 2)
                this.#units.push({ section: sections[index - 1], index: index - 1, part: 0, blank: true })
            this.#firsts.push(this.#units.length)
            for (let part = 0; part < parts; part++) this.#units.push({ section, index, part })
        }
    }
    #halved = false // whether pages are cropped to two areas
    #firsts = [] // where among the units each page begins
    /** Whether the first page is alone. Of pages in two areas each, when it is not in two itself. */
    get #cover() {
        const { cover, crop } = this.#options
        return this.#halved ? crop.parts(0) === 1 : cover
    }
    #unitOf(index, part = 0) {
        const unit = this.#units[this.#firsts[index] + part]
        return unit?.index === index && !unit.blank ? unit : this.#units[this.#firsts[index]]
    }
    /** The areas of a page, and null for one that is not cropped. */
    async #areasOf(index) {
        try {
            return await this.#options.crop?.of(index) ?? null
        } catch (e) {
            console.warn('The page is not cropped', e)
            return null
        }
    }
    /** What a page needs to be shown: `unit` is it, or its area. */
    async #load(unit) {
        if (!unit || unit.blank) return {}
        const { section, index, part } = unit
        const [src, areas] = await Promise.all([section.load?.(), this.#areasOf(index)])
        return { index, src, part, area: areas?.[part] ?? null }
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
            || (scroll || !none) && (changed('across') || changed('cover')) || next.crop?.key !== this.#options.crop?.key
        if (!rebuild) {
            const spaced = changed('gap') || changed('rowGap') || changed('sides')
            this.#options = next
            if (!spaced || this.#index < 0) return
            this.#arrange()
            if (this.#scroll) this.#layoutScroll(true)
            else this.#render()
            return
        }
        const reading = this.#reading()
        if (this.#scroll) this.#leaveScroll()
        this.#options = next
        this.#scroll = scroll
        this.toggleAttribute('scroll', scroll)
        rendition.spread = none ? 'none' : undefined
        this.spread = rendition.spread
        this.#layOut()
        this.#index = -1
        this.#grid = null
        const unit = reading && this.#unitOf(reading.index, reading.part)
        this.#focus = unit
        const at = unit && this.getSpreadOf(unit)
        if (at) await this.goToSpread(at.index, at.side, 'page')
    }
    /** The page (or area) being read: the first of those in view, or the one shown where only one is. */
    #reading() {
        if (this.#index < 0) return null
        const spread = this.#spreads[this.#index]
        if (this.#scroll || this.#portrait || spread?.grid) return this.#unit() ?? null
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
    /** The scale the pages are shown at in the scrolling layout, and where they are cropped (undefined elsewhere). */
    get scale() {
        return (this.#scroll ? this.#scale : this.#options.crop && this.#index >= 0 && this.#shown) || undefined
    }
    #sizeOfFirstPage() {
        return this.#usual ?? this.#slots[0] ?? this.book.defaultPage ?? { width: 612, height: 792 }
    }
    /** Empty places before the first page, so that it is alone in its row and pages 2 and 3 share the next. */
    get #lead() {
        return this.#cover ? this.#options.across - 1 : 0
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
        const { crop } = this.#options
        // Only the pages near the window are elements; the rest are the room the two spacers keep.
        const spacer = () => {
            const element = document.createElement('div')
            element.style.flexShrink = '0'
            this.#root.append(element)
            return element
        }
        this.#spaceBefore = spacer()
        this.#spaceAfter = spacer()
        this.#slots = this.#units.map(({ index, part }) => {
            const area = crop?.guess(index)[part]
            const slot = {
                element: null, frame: null, loading: null, dead: false, top: 0,
                width: page.width * (area?.width ?? 1), height: page.height * (area?.height ?? 1),
            }
            return Object.assign(slot, { k: this.#shrunk(slot) }) // the slot's own scale, times that of all
        })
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
        while (slot && !slot.dead && performance.now() < until && !document.hidden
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
        // Cropped, a page may take all of a narrow window, but in a wide one its words do not grow without end.
        const cropped = !!this.#options.crop
        const room = (width * share - 2 * (cropped ? 4 : FIT_PAD) - (across - 1) * gap) / across
        const most = cropped ? Math.max(first.width, (this.book.defaultPage?.width ?? 612) * 0.7) : first.width
        this.#fit = Math.max(0.05, Math.min(room / first.width, FIT_MAX * share / most))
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
            const height = Math.max(...row.map(slot => slot.height * slot.k))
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
                width: `${slot.width * slot.k * scale}px`, height: `${slot.height * slot.k * scale}px`, marginBottom: `${rowGap}px`,
                gridRow: `${this.#rowOf(i) - firstRow + 2}`,
                // A cover of two across is where a right-hand page is; of more, in the middle.
                gridColumn: !i && this.#lead > 1 ? '1 / -1' : `${this.rtl ? across - column : column + 1}`,
            })
            if (slot.frame) this.#place(slot.frame, scale * slot.k)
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
                position: 'relative', flexShrink: '0', overflow: this.#options.crop ? 'clip' : 'hidden',
                background: this.#units[i].blank ? 'none' : 'color-mix(in srgb, currentColor 8%, transparent)',
            })
            let next = this.#spaceAfter
            for (let j = i + 1; j <= to; j++) if (slots[j].element) { next = slots[j].element; break }
            this.#root.insertBefore(element, next)
            slot.element = element
        }
        this.#mounted = [from, to]
        this.#fitMounted()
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
        if (slot.frame || !element || slot.loading === element || this.#units[i].blank) return
        slot.loading = element
        try {
            const frame = await this.#createFrame({ ...await this.#load(this.#units[i]), into: element })
            if (slot.dead || slot.element !== element) return frame.element.remove()
            slot.frame = frame
            // A page of another size than the first: make room for it, staying where we are.
            const changed = Math.abs(frame.width - slot.width) > 0.5 || Math.abs(frame.height - slot.height) > 0.5
            if (frame.width && frame.height && changed) {
                slot.width = frame.width
                slot.height = frame.height
                slot.k = this.#shrunk(slot)
                this.#layoutScroll(true)
            } else this.#place(frame, this.#scale * slot.k)
        } finally {
            if (slot.loading === element) slot.loading = null
        }
    }
    /** The page being read, or the area of it. */
    #unit() {
        const spread = this.#spreads[this.#index]
        if (spread?.grid) return spread.pages.includes(this.#focus) ? this.#focus : spread.pages[0]
        // Both areas of one page, side by side: from its top.
        if (!this.#portrait && spread?.left && spread.left.index === spread.right?.index) return this.rtl ? spread.right : spread.left
        return spread?.center ?? (this.#side === 'left'
            ? spread?.left ?? spread?.right : spread?.right ?? spread?.left)
    }
    get index() {
        return this.#unit()?.index ?? -1
    }
    // Readahead patch: a page's second area is a place of its own, to come back to: `place`, its first words. They may
    // not be there yet when the page is turned; then the place is told when they are.
    #told = null
    #reportLocation(reason) {
        const unit = this.#unit()
        const place = unit?.part ? this.#wordsOf(unit) : null
        this.#told = place && unit
        this.dispatchEvent(new CustomEvent('relocate', { detail:
            { reason, range: null, place, index: this.index, fraction: 0, size: 1 } }))
    }
    #tellPlace(index, part) {
        const unit = this.#index >= 0 && part ? this.#unit() : null
        if (!unit || unit.index !== index || unit.part !== part || this.#told === unit) return
        this.#reportLocation('page')
        this.#told = unit // even if there are no words on it (a scan)
    }
    /** The first words of a page's area, on the page as it is open. */
    #wordsOf({ index, part }) {
        const areas = this.#options.crop?.guess(index)
        const element = this.#pages().find(page => page.sectionIndex === index && page.areaIndex === part)
        const doc = element?.querySelector('iframe').contentDocument
        return doc && areas?.length > 1 ? this.book.words?.first(doc, areas, part) ?? null : null
    }
    /** The words that reading begins at when that is not the top of the page: its second area is on show. */
    get firstWords() {
        const unit = this.#index >= 0 ? this.#unit() : null
        return unit?.part ? this.#wordsOf(unit) : null
    }
    /** The boxes of the pages that are open. */
    #pages() {
        return this.#scroll ? this.#slots.filter(slot => slot.frame).map(slot => slot.frame.element)
            : Array.from(this.#root.children).filter(element => !('leaving' in element.dataset) && element.sectionIndex >= 0)
    }
    /** Which of its page's areas some words are in, 0 where it is not in two. */
    #partOf(index, range) {
        const areas = this.#options.crop?.guess(index)
        const node = range?.startContainer ?? range
        const place = areas?.length > 1 && node?.nodeType ? this.book.words?.placeOf(node) : null
        return place ? this.book.words.areaAt(areas, place) : 0
    }
    /** Of a page that is open twice, once for each of its areas: these words where they are on show. */
    inSight(range) {
        const from = range.startContainer.ownerDocument
        const pages = this.#pages()
        const here = pages.find(page => page.querySelector('iframe').contentDocument === from)
        if (!this.#halved || !here) return range
        const part = this.#partOf(here.sectionIndex, range)
        const there = pages.find(page => page.sectionIndex === here.sectionIndex && page.areaIndex === part)
        return here === there || !there ? range : inDocument(range, there.querySelector('iframe').contentDocument) ?? range
    }
    /** Bring words of a page that is open into view. */
    async showWords(range) {
        const from = range.startContainer.ownerDocument
        const index = this.#pages().find(page => page.querySelector('iframe').contentDocument === from)?.sectionIndex
        if (index === undefined) return
        const unit = this.#unitOf(index, this.#partOf(index, range))
        const { index: at, side } = this.getSpreadOf(unit)
        const there = this.#unit()
        if (at !== this.#index || this.#portrait && there !== unit) await this.goToSpread(at, side, 'page')
        const shown = this.inSight(range)
        const frame = shown.startContainer.ownerDocument.defaultView?.frameElement
        const words = shown.getBoundingClientRect()
        if (!frame || !words.height) return
        const [page, box] = [frame.getBoundingClientRect(), this.getBoundingClientRect()]
        const [left, top] = [page.left + words.left - box.left, page.top + words.top - box.top]
        this.scrollBy({
            left: left < 0 || left + Math.min(words.width, box.width / 2) > box.width ? left - box.width * 0.1 : 0,
            top: top < 0 || top + words.height > box.height ? top - box.height / 4 : 0,
        })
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
            const other = this.#portrait && (side === 'left' || side === 'right') && side !== this.#side
                && !this.#left?.blank && !this.#right?.blank
            if (other) {
                this.#settle()
                this.#side = side
            }
            this.#render(side)
            if (other) this.scrollTo(0, 0)
            if (this.#grid || other) this.#reportLocation(reason)
            return
        }
        const fromRight = reason === 'page' && this.#index >= 0 ? (index > this.#index) !== this.rtl : undefined
        this.#index = index
        const spread = this.#spreads[index]
        if (spread.grid) {
            const grid = await Promise.all(spread.grid.map(unit => this.#load(unit)))
            if (index !== this.#index) return // turned on meanwhile
            if (!await this.#showSpread({ grid, fromRight })) return
        } else if (spread.center) {
            const center = await this.#load(spread.center)
            if (index !== this.#index) return
            if (!await this.#showSpread({ center, fromRight })) return
        } else {
            const left = await this.#load(spread.left)
            const right = await this.#load(spread.right)
            if (index !== this.#index) return
            if (!await this.#showSpread({ left, right, side, fromRight, turns: spread.turns })) return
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
        const unit = this.#unitOf(resolved.index, await this.#partAt(resolved))
        this.#focus = unit
        const { index, side } = this.getSpreadOf(unit)
        await this.goToSpread(index, side)
    }
    /** Which of a page's two areas an address is in. The words are looked up in the page's text, as it may not be open. */
    async #partAt({ index, anchor }) {
        const crop = this.#options.crop
        if (typeof anchor !== 'function' || !(crop?.parts(index) > 1)) return 0
        try {
            return this.#partOf(index, anchor(await this.book.sections[index].createDocument()))
        } catch {
            return 0
        }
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
