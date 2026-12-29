// Readahead: a page that turns like paper (`animation="curl"`), for both renderers. Not part of foliate-js.
//
// The page is folded along a line that crosses it. What is on one side of the line still lies flat; what was on the
// other side is lifted and shows its back, and the page below is seen where it was. The two pages are cut to those
// shapes with `clip-path` by whoever has them (see `clip`), and the back and the shadows are drawn on a canvas above.
//
// `t` is how far the page is turned: 0 lies flat, 1 is over. Going forward it runs from 0 to 1 and the page that turns
// is the one being left; going back it runs from 1 to 0, and it is the one that comes.

/** Where the parts of a page are, for a page of `w` by `h` turned as far as `t`: polygons, from its top left corner. */
export const foldPage = ({ w, h, spine = 0, tilt = 0, t }) => {
    // More slanted at first, as a page taken by its corner. A page held at a spine cannot slant so far that it leaves it.
    const angle = Math.min(Math.abs(tilt) * (1 - t), Math.acos(Math.sqrt(t)))
    const nx = Math.cos(angle)
    const ny = Math.sin(angle) * (tilt < 0 ? -1 : 1)
    // The fold is where x * nx + y * ny = c. At 0 it touches the corner that is lifted first.
    const c = w * nx + (tilt < 0 ? 0 : h * ny) - t * (w - spine) / nx
    const over = ([x, y]) => x * nx + y * ny - c
    const mirror = p => {
        const d = over(p)
        return [p[0] - 2 * d * nx, p[1] - 2 * d * ny]
    }
    const page = [[0, 0], [w, 0], [w, h], [0, h]]
    const flat = cut(page, p => -over(p))
    const lifted = cut(page, over)
    const back = lifted.map(mirror)
    const depth = lifted.reduce((max, p) => Math.max(max, over(p)), 0)
    // The free edge of the lifted part, and which way is away from it.
    const edge = lifted.filter(([x]) => x > w - 1e-6).map(mirror)
    const out = [1 - 2 * nx * nx, -2 * nx * ny]
    return { flat, lifted, back, edge, out, n: [nx, ny], c, depth }
}

/** The part of a convex polygon where `side` is not negative. */
const cut = (points, side) => {
    const result = []
    for (const [i, p] of points.entries()) {
        const q = points[(i + 1) % points.length]
        const a = side(p), b = side(q)
        if (a >= 0) result.push(p)
        if (a > 0 && b < 0 || a < 0 && b > 0) {
            const k = a / (a - b)
            result.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k])
        }
    }
    return result.length > 2 ? result : []
}

const smooth = (from, to, x) => {
    const k = Math.max(0, Math.min(1, (x - from) / (to - from)))
    return k * k * (3 - 2 * k)
}

const isDark = color => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.fillStyle = '#fff'
    context.fillStyle = color
    context.fillRect(0, 0, 1, 1)
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data
    return r * 0.3 + g * 0.6 + b * 0.1 < 110
}

/** How slanted a page is that is taken at this height (0 at the top, 1 at the bottom). */
export const tiltAt = y => (Math.max(0, Math.min(1, y)) - 0.5) * 0.7
export const TAP_TILT = 0.3

/** How far a page is turned by a finger that came down at `from` and has moved by `dx`, on a page `width` wide. */
export const turnedBy = ({ from, dx, width, toRight }) => {
    const room = Math.max(toRight ? from : width - from, width / 2)
    const part = Math.max(0, Math.min(1, (toRight ? -dx : dx) / room))
    return part
}

/** Whether a page let go goes on: `part` of the way it had to go, at `speed` px a millisecond in that direction. */
export const goesOn = (part, speed) => speed > 0.3 || part > 0.35 && speed > -0.3

export class PageCurl {
    #canvas = document.createElement('canvas')
    #context = this.#canvas.getContext('2d')
    #frame = 0
    #stop = null
    #options
    #ratio = Math.min(2, globalThis.devicePixelRatio || 1)
    #dark
    t
    ended = false
    #ended
    /** Settles when it has ended. */
    over = new Promise(resolve => this.#ended = resolve)
    /**
     * `host`: the element the pages fill, which gets the canvas. `leaf`: where the paper is in it, `{ x, y, w, h }`.
     * `spine`: whether two pages lie side by side, so that only the outer one turns. `flip`: the book is read from right
     * to left, and its pages are lifted at the left. `tilt`: see `tiltAt`. `paper`: the colour of the back.
     * `clip({ top, under })`: cut the page that turns and the one below; each is a function that gives a `clip-path`
     * for an element that is at `x`, `y` in the host. `blank`: 'top' or 'under' while that page is not there yet.
     */
    constructor(options, t) {
        this.#options = options
        this.#dark = isDark(options.paper)
        this.blank = options.blank ?? null
        this.t = t
        const { host } = options
        Object.assign(this.#canvas.style, {
            position: 'absolute', inset: '0', width: '100%', height: '100%', zIndex: '3', pointerEvents: 'none',
        })
        this.#canvas.width = Math.round(host.clientWidth * this.#ratio)
        this.#canvas.height = Math.round(host.clientHeight * this.#ratio)
        this.#canvas.setAttribute('aria-hidden', 'true')
    }
    get canvas() {
        return this.#canvas
    }
    /** Turn the page this far, now. */
    set(t) {
        if (this.ended) return
        this.t = t
        const { leaf, spine, flip, tilt, clip } = this.#options
        const at = spine ? leaf.w / 2 : 0
        const shape = foldPage({ w: leaf.w, h: leaf.h, spine: at, tilt, t })
        // Over the other page of a spread, the back turns into that page as it comes down on it.
        const shown = spine ? 1 - smooth(0.7, 1, t) : 1
        const inside = spine ? within(shape.back, leaf.w, leaf.h) : []
        const path = polygons => (x, y) => `path(evenodd, "${polygons.filter(points => points.length).map(points =>
            `M${points.map(([px, py]) =>
                `${(leaf.x - x + (flip ? leaf.w - px : px)).toFixed(2)} ${(leaf.y - y + py).toFixed(2)}`).join('L')}Z`).join('')
            || 'M0 0Z'}")`
        clip({ top: path([shape.flat, inside]), under: path([shape.lifted, inside]) })
        this.#draw(shape, shown)
    }
    /** The same, at the next frame: as a finger moves. */
    follow(t) {
        this.t = t
        this.#frame ||= requestAnimationFrame(() => {
            this.#frame = 0
            this.set(this.t)
        })
    }
    /** Turn the page to `t` in `ms`. It is there at once if the turn is ended meanwhile. */
    to(t, ms, letGo) {
        const from = this.t
        const ease = letGo ? x => 1 - (1 - x) ** 2 : x => 0.5 - Math.cos(Math.PI * x) / 2
        return new Promise(resolve => {
            let start
            this.#stop = resolve
            const step = now => {
                if (this.ended) return resolve()
                start ??= now
                const part = document.hidden ? 1 : Math.min(1, (now - start) / ms)
                this.set(from + (t - from) * ease(part))
                if (part < 1) requestAnimationFrame(step)
                else resolve()
            }
            if (this.ended || document.hidden) resolve()
            else requestAnimationFrame(step)
        })
    }
    end() {
        if (this.ended) return
        this.ended = true
        cancelAnimationFrame(this.#frame)
        this.#canvas.remove()
        this.#options.end?.()
        this.#stop?.()
        this.#ended()
    }
    #draw({ flat, lifted, back, edge, out, n, c, depth }, shown) {
        const g = this.#context
        const { leaf, flip, paper } = this.#options
        const k = this.#ratio
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.clearRect(0, 0, this.#canvas.width, this.#canvas.height)
        g.setTransform(flip ? -k : k, 0, 0, k, (leaf.x + (flip ? leaf.w : 0)) * k, leaf.y * k)
        const fill = (points, style) => {
            if (points.length < 3) return
            g.beginPath()
            for (const [x, y] of points) g.lineTo(x, y)
            g.closePath()
            g.fillStyle = style
            g.fill()
        }
        const shade = (from, [x, y], length, stops) => {
            const gradient = g.createLinearGradient(from[0], from[1], from[0] + x * length, from[1] + y * length)
            for (const [at, color] of stops) gradient.addColorStop(at, color)
            return gradient
        }
        const black = a => `rgb(0 0 0 / ${a})`
        const white = a => `rgb(255 255 255 / ${a})`
        if (this.blank) fill(this.blank === 'top' ? flat : lifted, paper)
        if (depth < 0.5) return
        const dark = this.#dark
        const fold = [n[0] * c, n[1] * c]
        // What the lifted page throws on the one below, and past its free edge on its own flat part.
        const reach = Math.min(leaf.w * 0.22, depth * 0.7)
        g.save()
        g.globalAlpha = shown
        fill(lifted, shade(fold, n, reach, [[0, black(dark ? 0.6 : 0.32)], [0.4, black(dark ? 0.25 : 0.1)], [1, black(0)]]))
        // A single page goes away at its left edge, as into the binding.
        if (!this.#options.spine) {
            g.beginPath()
            g.rect(0, -leaf.h, leaf.w * 2, leaf.h * 3)
            g.clip()
        }
        if (edge.length === 2) {
            const far = Math.min(leaf.w * 0.06, depth * 0.35)
            const [a, b] = edge
            fill([a, b, [b[0] + out[0] * far, b[1] + out[1] * far], [a[0] + out[0] * far, a[1] + out[1] * far]],
                shade(a, out, far, [[0, black(dark ? 0.5 : 0.2)], [1, black(0)]]))
        }
        fill(back, paper)
        if (dark) fill(back, white(0.07))
        // Round where it bends: dark at the fold, then light, then falling off to the edge.
        fill(back, shade(fold, [-n[0], -n[1]], Math.min(depth, leaf.w * 0.6), dark
            ? [[0, black(0.4)], [0.1, black(0.08)], [0.28, white(0.06)], [0.6, white(0.01)], [1, black(0.1)]]
            : [[0, black(0.17)], [0.05, black(0.09)], [0.13, black(0.03)], [0.26, white(0.22)], [0.55, black(0)], [1, black(0.05)]]))
        g.restore()
    }
}

const within = (points, w, h) => [
    ([x]) => x, ([x]) => w - x, ([, y]) => y, ([, y]) => h - y,
].reduce((rest, side) => cut(rest, side), points)

// ---- One element that shows either page (a chapter in columns): the one being left is a picture the browser takes.

const PAGE = 'readahead-page'
const LEAF = 'readahead-leaf'
let styled = false
const addStyles = () => {
    if (styled) return
    styled = true
    const sheet = new CSSStyleSheet()
    // The pictures stay until `skipTransition`, for as long as something in them is animated, if only held still.
    sheet.replaceSync(`
        @keyframes readahead-hold { from { outline-color: transparent } to { outline-color: transparent } }
        ::view-transition-group(${PAGE}) { animation: readahead-hold 600s linear paused; }
        ::view-transition-group(${LEAF}) { animation: none; }
        ::view-transition-image-pair(${PAGE}), ::view-transition-image-pair(${LEAF}) { animation: none; isolation: auto; }
        ::view-transition-old(${PAGE}), ::view-transition-new(${PAGE}),
        ::view-transition-old(${LEAF}), ::view-transition-new(${LEAF}) {
            animation: none; mix-blend-mode: normal; opacity: 1;
        }
        ::view-transition-old(${PAGE}) { clip-path: var(--readahead-old); }
        ::view-transition-new(${PAGE}) { clip-path: var(--readahead-new); }
    `)
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}

export const canPicture = () => 'startViewTransition' in document && !document.hidden

/**
 * Begin a turn of `view`, whose next page `swap` puts in place of the one it shows. Gives the curl once there is a
 * picture of the page being left, or null if the browser took none; `swap` has been run either way.
 */
export const curlInPlace = async (view, { forward, swap, ...options }) => {
    addStyles()
    const host = view.parentElement
    // Of the host alone, where the browser can: then what the app shows above the page stays above it.
    const scoped = 'startViewTransition' in host
    const scope = scoped ? host : document
    const { style } = scoped ? host : document.documentElement
    const root = document.documentElement.style
    let transition
    const end = () => {
        transition?.skipTransition()
        view.style.viewTransitionName = ''
        if (!scoped) root.viewTransitionName = ''
        style.removeProperty('--readahead-old')
        style.removeProperty('--readahead-new')
    }
    const curl = new PageCurl({
        ...options, host, end,
        clip: ({ top, under }) => {
            style.setProperty('--readahead-old', (forward ? top : under)(0, 0))
            style.setProperty('--readahead-new', (forward ? under : top)(0, 0))
        },
    }, forward ? 0 : 1)
    view.style.viewTransitionName = PAGE
    curl.canvas.style.viewTransitionName = LEAF
    if (!scoped) root.viewTransitionName = 'none'
    curl.set(curl.t)
    let swapped = false
    const once = () => {
        if (swapped) return
        swapped = true
        host.append(curl.canvas)
        swap()
    }
    try {
        transition = scope.startViewTransition(once)
        transition.finished.catch(() => {}).then(() => curl.end())
        await transition.ready
        return curl
    } catch {
        once()
        curl.end()
        return null
    }
}
