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
const GAP = 12 // between pages, px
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
    // Readahead patch: whether the first page stands alone, as a book's cover, or pairs with the second (see setCover).
    #cover = true
    #slots = [] // scrolling layout, one per page: { element, frame, loading, width, height, top }
    #mounted = [0, -1] // the pages that are elements
    #spaceBefore = null
    #spaceAfter = null
    #total = 0
    #viewWidth = 0
    #scale = 0
    #fit = 1
    #near = -1 // the page being read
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
        }
        :host([scroll]) {
            flex-direction: column;
            justify-content: flex-start;
        }`)

        this.#observer.observe(this)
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
    #render(side = this.#side) {
        if (!side) return
        const left = this.#left ?? {}
        const right = this.#center ?? this.#right ?? {}
        const target = side === 'left' ? left : right
        const { width, height } = this.getBoundingClientRect()
        const portrait = this.spread !== 'both' && this.spread !== 'portrait'
            && height > width
        this.#portrait = portrait
        const blankWidth = left.width ?? right.width ?? 0
        const blankHeight = left.height ?? right.height ?? 0

        const scale = typeof this.#zoom === 'number' && !isNaN(this.#zoom)
            ? this.#zoom
            : (this.#zoom === 'fit-width'
                ? (portrait || this.#center
                    ? width / (target.width ?? blankWidth)
                    : width / ((left.width ?? blankWidth) + (right.width ?? blankWidth)))
                : (portrait || this.#center
                    ? Math.min(
                        width / (target.width ?? blankWidth),
                        height / (target.height ?? blankHeight))
                    : Math.min(
                        width / ((left.width ?? blankWidth) + (right.width ?? blankWidth)),
                        height / Math.max(
                            left.height ?? blankHeight,
                            right.height ?? blankHeight)))
            ) || 1

        const transform = frame => {
            let { element, iframe, width, height, blank, onZoom } = frame
            if (!iframe) return
            if (onZoom) onZoom({ doc: frame.iframe.contentDocument, scale })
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
            if (portrait && frame !== target) {
                element.style.display = 'none'
            }
        }
        if (this.#center) {
            transform(this.#center)
        } else {
            transform(left)
            transform(right)
        }
    }
    // Readahead patch: the pages on screen stay until the next ones are drawn, so a turn does not flash an empty page.
    // Returns false if another turn started meanwhile.
    async #showSpread({ left, right, center, side }) {
        const turn = ++this.#turn
        for (const element of [...this.#root.children])
            if ('next' in element.dataset) element.remove() // from a turn that never finished
        const old = [...this.#root.children]
        for (const element of old) element.dataset.leaving = ''
        this.#left = null
        this.#right = null
        this.#center = null
        if (center) {
            this.#center = await this.#createFrame(center)
            this.#side = 'center'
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
        for (const element of old) element.remove()
        for (const element of this.#root.children) {
            delete element.dataset.next
            Object.assign(element.style, { position: '', visibility: '' })
        }
        this.scrollTo(0, 0)
        return true
    }
    // Pages that draw themselves (PDF) are empty when loaded: wait for their first picture, but not forever. Only for
    // the pages that will be seen: a phone held upright shows one page of the spread, and the other must not hold it up.
    async #drawn(turn) {
        const frames = [this.#left, this.#center, this.#right]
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
            this.#render()
            this.#reportLocation('page')
            return true
        }
    }
    #goRight() {
        if (this.#center || this.#right?.blank) return
        if (this.#portrait && this.#right?.element?.style?.display === 'none') {
            this.#side = 'right'
            this.#render()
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
        const cover = this.#cover

        if (rendition?.spread === 'none')
            this.#spreads = book.sections.map(section => ({ center: section }))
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
     * Readahead patch: how the pages are laid out: 'pages' (side by side where there is room), 'single' (one at a time,
     * centred) or 'scroll' (all in one column, scrolled like a page in a browser). The page being read stays.
     */
    async setLayout(mode) {
        const { rendition } = this.book
        const scroll = mode === 'scroll'
        const none = mode !== 'pages'
        if (scroll === this.#scroll && (rendition.spread === 'none') === none) return
        const section = this.#index >= 0 ? this.book.sections[this.index] : null
        if (this.#scroll) this.#leaveScroll()
        this.#scroll = scroll
        this.toggleAttribute('scroll', scroll)
        rendition.spread = none ? 'none' : undefined
        this.spread = rendition.spread
        this.#layOut()
        this.#index = -1
        const at = section && this.getSpreadOf(section)
        if (at) await this.goToSpread(at.index, at.side, 'page')
    }
    /** Readahead patch: side by side, whether the first page is alone or beside the second. The page being read stays. */
    async setCover(alone) {
        if (alone === this.#cover) return
        // The first of the pages in view, so that at the start of a book it is page 1 that stays.
        const shown = this.#spreads?.[this.#index]
        const section = shown?.center ?? (this.rtl ? shown?.right ?? shown?.left : shown?.left ?? shown?.right) ?? null
        this.#cover = alone
        if (this.book.rendition.spread === 'none') return // one page at a time: there are no pairs
        this.#layOut()
        this.#index = -1
        const at = section && this.getSpreadOf(section)
        if (at) await this.goToSpread(at.index, at.side, 'page')
    }
    /** The scale at which a page fits the window's width in the scrolling layout (undefined in the others). */
    get fitScale() {
        return this.#scroll ? this.#fit : undefined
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
    #leaveScroll() {
        for (const slot of this.#slots) slot.dead = true
        this.#slots = []
        this.#near = -1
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
            element: null, frame: null, loading: false, dead: false, width: page.width, height: page.height, top: 0,
        }))
        this.#mounted = [0, -1]
        this.#near = -1
        this.#scale = 0
        this.#layoutScroll(false)
        this.#index = index
        this.scrollTo(0, this.#slots[index].top)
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
        this.#fit = Math.max(0.1, Math.min((this.#viewWidth || this.getBoundingClientRect().width) - 2 * FIT_PAD, FIT_MAX) / first.width)
        const scale = typeof this.#zoom === 'number' && !isNaN(this.#zoom) ? this.#zoom : this.#fit
        let anchor = null
        if (keep && this.#near >= 0 && this.#scale) {
            const slot = slots[this.#near]
            anchor = { slot, share: (this.scrollTop - slot.top) / (slot.height * this.#scale) }
        }
        this.#scale = scale
        let top = 0
        for (const slot of slots) {
            slot.top = top
            top += slot.height * scale + GAP
        }
        this.#total = top
        this.#fitMounted()
        if (anchor) this.scrollTop = anchor.slot.top + anchor.share * anchor.slot.height * scale
        // A zoom is followed by the caller's own scrolling, which puts the spot under the pointer back by measuring a page
        // that is on screen: the pages must stay as they are until then.
        if (zooming) requestAnimationFrame(() => this.#visible())
        else this.#visible()
    }
    /** The sizes of the pages that are elements, and of the room kept for those that are not. */
    #fitMounted() {
        const slots = this.#slots
        const [from, to] = this.#mounted
        const scale = this.#scale
        for (let i = from; i <= to; i++) {
            const slot = slots[i]
            Object.assign(slot.element.style, { width: `${slot.width * scale}px`, height: `${slot.height * scale}px` })
            if (slot.frame) this.#place(slot.frame, scale)
        }
        this.#spaceBefore.style.height = `${to < from ? 0 : slots[from].top}px`
        this.#spaceAfter.style.height = `${to < from ? this.#total : this.#total - slots[to].top - slots[to].height * scale - GAP}px`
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
                position: 'relative', flexShrink: '0', overflow: 'hidden', marginBottom: `${GAP}px`,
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
        const from = at(Math.max(0, top - height * 4))
        const to = at(top + height * 5)
        if (from !== this.#mounted[0] || to !== this.#mounted[1]) this.#mount(from, to)
        const nearFrom = at(Math.max(0, top - height / 2))
        const nearTo = at(top + height * 1.5)
        for (let i = nearFrom; i <= nearTo; i++) this.#loadPage(i)
        for (let i = from; i <= to; i++) {
            const slot = slots[i]
            if (slot.frame && (i < nearFrom - 3 || i > nearTo + 3)) {
                slot.frame.element.remove()
                slot.frame = null
            }
        }
        const near = at(top + height / 3)
        if (near !== this.#near) {
            this.#near = near
            this.#index = near
            this.#reportLocation('scroll')
        }
    }
    async #loadPage(i) {
        const slot = this.#slots[i]
        if (slot.frame || slot.loading || !slot.element) return
        slot.loading = true
        const element = slot.element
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
            slot.loading = false
        }
    }
    get index() {
        const spread = this.#spreads[this.#index]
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
            const { left, right, center } = spreads[index]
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
                this.#index = index
                this.scrollTo({ left: this.scrollLeft, top: this.#slots[index].top })
                this.#visible()
                await this.#pageDrawn(index)
            }
            if (this.#near !== index) this.#reportLocation(reason)
            return
        }
        if (index === this.#index) {
            this.#render(side)
            return
        }
        this.#index = index
        const spread = this.#spreads[index]
        if (spread.center) {
            const index = this.book.sections.indexOf(spread.center)
            const src = await spread.center?.load?.()
            if (!await this.#showSpread({ center: { index, src } })) return
        } else {
            const indexL = this.book.sections.indexOf(spread.left)
            const indexR = this.book.sections.indexOf(spread.right)
            const srcL = await spread.left?.load?.()
            const srcR = await spread.right?.load?.()
            const left = { index: indexL, src: srcL }
            const right = { index: indexR, src: srcR }
            if (!await this.#showSpread({ left, right, side })) return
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
        const { index, side } = this.getSpreadOf(section)
        await this.goToSpread(index, side)
    }
    async next() {
        const s = this.rtl ? this.#goLeft() : this.#goRight()
        if (!s) return this.goToSpread(this.#index + 1, this.rtl ? 'right' : 'left', 'page')
    }
    async prev() {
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
