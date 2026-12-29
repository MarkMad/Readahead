// Readahead patch: the pdf.js worker, fonts and CMaps are served from /pdfjs (see
// vite.config.ts) instead of a path relative to this file, which a bundled build loses.
const pdfjsPath = path => new URL(`/pdfjs/${path}`, location.origin).toString()

// Readahead patch: pdf.js's "legacy" build (pdfjs-dist/legacy/build), which brings the newest functions along. The other
// one opens no PDF in a webview that is some months old, as on Windows 10 ("toHex is not a function").
import './vendor/pdfjs/pdf.mjs'
const pdfjsLib = globalThis.pdfjsLib
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsPath('pdf.worker.mjs')

const fetchText = async url => await (await fetch(url)).text()

// https://raw.githubusercontent.com/mozilla/pdf.js/refs/tags/v5.5.207/web/text_layer_builder.css
const textLayerBuilderCSS = await fetchText(pdfjsPath('text_layer_builder.css'))

// https://raw.githubusercontent.com/mozilla/pdf.js/refs/tags/v5.5.207/web/annotation_layer_builder.css
const annotationLayerBuilderCSS = await fetchText(pdfjsPath('annotation_layer_builder.css'))

// Readahead patch: zooming is instant. The text and annotation layers are sized
// in CSS from --scale-factor (pdf.js does that itself), and so is the canvas, so
// a new scale only has to set the variable: what is on screen stretches at once.
// The canvas is then redrawn sharp at the new scale once the zooming pauses, and
// a redraw that a newer zoom makes stale is cancelled. The text and annotation
// layers are built once per page instead of on every zoom.
const REDRAW_DELAY = 150
// (Most iPads say they are a Mac, but no other has a touch screen: see platform.ts.)
const PHONE = /Android|iPhone|iPad/i.test(navigator.userAgent)
    || /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1
const pageState = new WeakMap()

// Readahead patch: zoomed in, a page is drawn in two parts, as pdf.js's own viewer does. The whole page is drawn at
// most this big (as big as it is on screen when it fits), and over it the part on screen (with a margin) is drawn at
// full sharpness, again whenever scrolling pauses outside it. Drawing the whole page sharp made canvases of up to
// 16 million pixels: seconds of work for the GPU, during which the page could not even be scrolled.
const WHOLE_PIXELS = PHONE ? 2_621_440 : 4_194_304
const MARGIN = PHONE ? 0.15 : 0.25 // drawn beyond the screen on each side, as a share of the screen
const DETAIL_DELAY = 120 // quiet time after scrolling before the part on screen is drawn again

// Readahead patch: a cropped page (see fixed-layout.js) is only drawn where it is shown, its `area`: in shares of the
// page (`{ x, y, width, height }`, 0 to 1), or null for all of it.
const WHOLE = { x: 0, y: 0, width: 1, height: 1 }

/**
 * How the whole page, or its area, is drawn for `zoom`: at the zoom on this screen, or less where that would be too big.
 * `x`, `y`, `width`, `height`: the part of the viewport that is drawn, in pixels.
 */
const viewportFor = (page, zoom, area) => {
    const { x, y, width, height } = area ?? WHOLE
    const base = page.getViewport({ scale: 1 })
    const fit = Math.sqrt(WHOLE_PIXELS / (base.width * width * base.height * height))
    const viewport = page.getViewport({ scale: Math.min(zoom * devicePixelRatio, fit) })
    if (!area) return { viewport, x: 0, y: 0, width: viewport.width, height: viewport.height }
    const [left, top] = [Math.floor(viewport.width * x), Math.floor(viewport.height * y)]
    return {
        viewport, x: left, y: top,
        width: Math.max(1, Math.ceil(viewport.width * (x + width)) - left),
        height: Math.max(1, Math.ceil(viewport.height * (y + height)) - top),
    }
}
/** What pdf.js is to draw on `canvas`, made as big as `part` of the page. */
const drawing = (canvas, { viewport, x, y, width, height }) => {
    canvas.width = width
    canvas.height = height
    return { canvasContext: canvas.getContext('2d'), viewport, ...x || y ? { transform: [1, 0, 0, 1, -x, -y] } : {} }
}

/** Whether the whole page is drawn smaller than it is shown, so the part on screen needs drawing sharp. */
const needsDetail = (page, zoom, area) => viewportFor(page, zoom, area).viewport.scale < zoom * devicePixelRatio * 0.95

// Readahead patch: turning a page is instant. Pages are kept as pictures once drawn (the last few, at the size they
// were drawn), and after a page is shown the ones after it (and the one before) are drawn in the background at the
// same zoom, one at a time and only while no page on screen is being drawn. A turn then only copies a picture.
const KEEP = PHONE ? 6 : 10 // as big as they come: of small ones, as in a grid of pages, as many as take the same room
const KEEP_AT_MOST = 60
const MAX_KEPT_PIXELS = WHOLE_PIXELS
const AHEAD = [1, 2, 3, -1]
const keyOf = (page, { viewport, x, y, width, height }) =>
    `${page.pageNumber}@${Math.floor(viewport.width)}x${Math.floor(viewport.height)}+${x},${y}+${Math.floor(width)}x${Math.floor(height)}`
const makePictures = pdf => {
    const kept = new Map() // key -> ImageBitmap, least recently used first
    let queue = []
    let zoom = 1
    let areas = null // of cropped pages: gives those of a page, by its place from 0
    let around = 0 // the page on screen
    let running = null // the page being drawn ahead: { task, number }
    let busy = 0 // pages on screen being drawn
    const keep = (key, bitmap) => {
        kept.get(key)?.close()
        kept.delete(key)
        kept.set(key, bitmap)
        let pixels = 0
        for (const b of kept.values()) pixels += b.width * b.height
        for (const [k, b] of kept) {
            if (kept.size <= KEEP || kept.size <= KEEP_AT_MOST && pixels <= KEEP * MAX_KEPT_PIXELS) break
            pixels -= b.width * b.height
            b.close()
            kept.delete(k)
        }
    }
    const next = async () => {
        if (busy || running || !queue.length) return
        const number = queue.shift()
        running = { task: null, number }
        try {
            const page = await pdf.getPage(number)
            // Of a page in two parts, the one that comes next: its first, or going back its last.
            const area = (await areas?.(number - 1))?.at(number < around ? -1 : 0)
            const part = viewportFor(page, zoom, area)
            const key = keyOf(page, part)
            if (busy) return void queue.unshift(number)
            if (kept.has(key) || part.width * part.height > MAX_KEPT_PIXELS) return
            const canvas = document.createElement('canvas')
            running.task = page.render(drawing(canvas, part))
            await running.task.promise
            keep(key, await createImageBitmap(canvas))
        } catch {
            // cancelled for a page on screen: draw it later
            if (busy) queue.unshift(number)
        } finally {
            running = null
            setTimeout(next, 0)
        }
    }
    return {
        /** A picture of this part of the page, if one is kept. */
        get(page, part) {
            const key = keyOf(page, part)
            const bitmap = kept.get(key)
            if (bitmap) {
                kept.delete(key)
                kept.set(key, bitmap)
            }
            return bitmap
        },
        keep(page, part, canvas) {
            if (part.width * part.height > MAX_KEPT_PIXELS) return
            createImageBitmap(canvas).then(bitmap => keep(keyOf(page, part), bitmap), () => {})
        },
        /** A page on screen is being drawn: the background waits. */
        pause() {
            busy++
            running?.task?.cancel()
        },
        resume() {
            busy--
            setTimeout(next, 0)
        },
        /** Page `number` is on screen at `zoom`: draw its neighbours, or with many pages on screen those `ahead` (from 0). */
        around(number, at, areasOf, ahead) {
            around = number
            areas = areasOf
            zoom = at
            queue = (ahead?.map(i => i + 1) ?? AHEAD.map(d => number + d)).filter(n => n >= 1 && n <= pdf.numPages)
            setTimeout(next, 0)
        },
        destroy() {
            queue = []
            running?.task?.cancel()
            for (const bitmap of kept.values()) bitmap.close()
            kept.clear()
        },
    }
}

// Readahead patch: with many pages on screen, their words are put in place one page after another, and not at all on those
// turned away from by then. All at once, they held up the next turn.
let words = Promise.resolve()
const inTurn = (doc, job) => words = words.then(async () => {
    await new Promise(resolve => setTimeout(resolve, 0))
    if (doc.defaultView) await job()
}).catch(e => console.warn(e))

const render = (page, doc, zoom, pictures, area, areas, ahead) => {
    const root = doc.documentElement
    let state = pageState.get(doc)
    if (!state) pageState.set(doc, state = {
        area, areas, // which stay the same for as long as the page is open
        timer: 0, task: null, token: 0, layers: null, zoom: 0,
        detail: null, detailTask: null, scroller: null, scrollTimer: 0,
    })
    state.ahead = ahead
    if (!state.scroller) watchScrolling(page, doc, state, pictures)
    const first = !doc.querySelector('#canvas canvas')
    // Laid out again (a turn to the other page of a spread, a window that did not change size): nothing to redraw.
    if (zoom === state.zoom && (!first || state.task)) return void state.look?.()
    state.zoom = zoom
    root.style.transform = `scale(${1 / devicePixelRatio})`
    root.style.transformOrigin = 'top left'
    root.style.setProperty('--scale-factor', zoom * devicePixelRatio)
    root.style.setProperty('--dpr', devicePixelRatio)
    // While zooming, the text and links are left out: laying them out again on every frame is what slowed it down.
    if (!first) root.classList.add('zooming')

    clearTimeout(state.timer)
    clearTimeout(state.scrollTimer)
    state.task?.cancel()
    state.detailTask?.cancel()
    const token = ++state.token
    return new Promise(resolve => {
        state.timer = setTimeout(() => draw(page, doc, zoom, state, token, pictures).finally(resolve),
            first ? 0 : REDRAW_DELAY)
    })
}

/** When the screen goes off or the window is out of sight: at once, if it is so already. */
let hiding = null
const screenOff = () => document.hidden ? Promise.resolve('off') : hiding ??= new Promise(resolve =>
    document.addEventListener('visibilitychange', () => {
        hiding = null
        resolve('off')
    }, { once: true }))

const draw = async (page, doc, zoom, state, token, pictures) => {
    const first = !doc.querySelector('#canvas canvas')
    const sharp = needsDetail(page, zoom, state.area)
    // A zoom: the part on screen first, as that is what is looked at. A page just opened: the whole page first, as it is
    // still out of sight (and where it will be on screen is not known yet).
    if (!first && sharp) {
        await drawDetail(page, doc, zoom, state, token, pictures)
        if (token !== state.token) return
    }
    // The layers size themselves from --scale-factor in CSS, so later zooms need no rebuild.
    const layers = () => state.layers ??= renderLayers(page, doc, page.getViewport({ scale: zoom * devicePixelRatio })).then(() => {
        state.textReady = true
        doc.documentElement.dataset.words = 'ready' // Readahead patch: they come a few at a time (see ReadAloud.svelte)
    })
    const drawn = drawWhole(page, doc, zoom, state, token, pictures)
    // Readahead patch: with the screen off nothing is drawn, as pdf.js waits for a frame each time. The book may be read
    // aloud then, so its words do not wait for the picture.
    if (first && await Promise.race([drawn, screenOff()]) === 'off') {
        await layers()
        doc.dispatchEvent(new Event('readahead:text'))
    }
    if (!await drawn) return
    doc.documentElement.classList.remove('zooming')
    pictures?.around(page.pageNumber, zoom, state.areas, state.ahead)
    if (!sharp) {
        doc.querySelector('#canvas .detail')?.remove()
        state.detail = null
    }
    if (state.ahead) await inTurn(doc, layers)
    else await layers()
    // Readahead patch: for the highlights drawn over the text (see fixed-layout.js).
    if (state.textReady) doc.dispatchEvent(new Event('readahead:text'))
    if (first && sharp && token === state.token) await drawDetail(page, doc, zoom, state, token, pictures)
}

/** Draws the whole page, or all of its area; false if a newer zoom made it stale. */
const drawWhole = async (page, doc, zoom, state, token, pictures) => {
    const part = viewportFor(page, zoom, state.area)
    const { scale } = part.viewport

    // the canvas must be in the `PDFDocument`'s `ownerDocument`
    // (`globalThis.document` by default); that's where the fonts are loaded
    const canvas = document.createElement('canvas')
    canvas.className = 'whole'
    const what = drawing(canvas, part)
    // Its size on the page follows the zoom, whatever scale it was drawn at.
    const onPage = pixels => `calc(var(--scale-factor) * ${pixels / scale}px)`
    Object.assign(canvas.style, {
        display: 'block',
        width: onPage(part.width),
        height: onPage(part.height),
        ...state.area ? { position: 'relative', left: onPage(part.x), top: onPage(part.y) } : {},
    })
    const picture = pictures?.get(page, part)
    if (picture) canvas.getContext('2d').drawImage(picture, 0, 0)
    else {
        const task = page.render(what)
        state.task = task
        pictures?.pause()
        try {
            await task.promise
        } catch {
            return false // cancelled by a newer zoom
        } finally {
            pictures?.resume()
        }
        pictures?.keep(page, part, canvas)
    }
    if (token !== state.token) return false
    state.task = null
    const old = doc.querySelector('#canvas .whole')
    if (old) old.replaceWith(doc.adoptNode(canvas))
    else doc.querySelector('#canvas').prepend(doc.adoptNode(canvas))
    return true
}

/** The part of the page on screen, in the page's own units; null if none of it is. */
const onScreen = (doc, state, zoom) => {
    const frame = doc.defaultView?.frameElement
    if (!frame || !state.scroller) return null
    const f = frame.getBoundingClientRect()
    const s = state.scroller.getBoundingClientRect()
    const a = state.area ?? WHOLE
    const x0 = Math.max(f.width * a.x, s.left - f.left)
    const y0 = Math.max(f.height * a.y, s.top - f.top)
    const x1 = Math.min(f.width * (a.x + a.width), s.right - f.left)
    const y1 = Math.min(f.height * (a.y + a.height), s.bottom - f.top)
    if (x1 <= x0 || y1 <= y0) return null
    return { x0: x0 / zoom, y0: y0 / zoom, x1: x1 / zoom, y1: y1 / zoom, mx: s.width / zoom * MARGIN, my: s.height / zoom * MARGIN }
}

/** Draws the part of the page on screen, and a margin around it, at full sharpness over the whole page. */
const drawDetail = async (page, doc, zoom, state, token, pictures) => {
    // A page turned to is drawn out of sight; wait until it is shown, to know which part of it is on screen.
    const box = doc.defaultView?.frameElement?.parentElement
    for (let i = 0; i < 200 && box && 'next' in box.dataset && token === state.token; i++)
        await new Promise(resolve => setTimeout(resolve, 16))
    const seen = token === state.token && onScreen(doc, state, zoom)
    if (!seen) return
    const d = state.detail
    if (d && d.zoom === zoom && d.x0 <= seen.x0 && d.y0 <= seen.y0 && d.x1 >= seen.x1 && d.y1 >= seen.y1) return

    const base = page.getViewport({ scale: 1 })
    const a = state.area ?? WHOLE
    const k = zoom * devicePixelRatio // device pixels per unit of the page
    const x = Math.floor(Math.max(base.width * a.x, seen.x0 - seen.mx) * k)
    const y = Math.floor(Math.max(base.height * a.y, seen.y0 - seen.my) * k)
    const width = Math.ceil(Math.min(base.width * (a.x + a.width), seen.x1 + seen.mx) * k) - x
    const height = Math.ceil(Math.min(base.height * (a.y + a.height), seen.y1 + seen.my) * k) - y
    const canvas = document.createElement('canvas')
    canvas.className = 'detail'
    canvas.width = width
    canvas.height = height
    Object.assign(canvas.style, {
        position: 'absolute',
        left: `calc(var(--scale-factor) * ${x / k}px)`,
        top: `calc(var(--scale-factor) * ${y / k}px)`,
        width: `calc(var(--scale-factor) * ${width / k}px)`,
        height: `calc(var(--scale-factor) * ${height / k}px)`,
    })
    state.detailTask?.cancel()
    const task = page.render({
        canvasContext: canvas.getContext('2d'),
        viewport: page.getViewport({ scale: k }),
        transform: [1, 0, 0, 1, -x, -y],
    })
    state.detailTask = task
    pictures?.pause()
    try {
        await task.promise
    } catch {
        return // cancelled: zoomed or scrolled on
    } finally {
        pictures?.resume()
    }
    if (token !== state.token || state.detailTask !== task) return
    state.detailTask = null
    state.detail = { zoom, x0: x / k, y0: y / k, x1: (x + width) / k, y1: (y + height) / k }
    const old = doc.querySelector('#canvas .detail')
    if (old) old.replaceWith(doc.adoptNode(canvas))
    else doc.querySelector('#canvas').append(doc.adoptNode(canvas))
}

/** Once scrolling pauses, draws sharp the part of a zoomed-in page that came on screen. */
const watchScrolling = (page, doc, state, pictures) => {
    // The frame's box sits in the shadow root of foliate-fxl, the element that scrolls.
    const scroller = doc.defaultView?.frameElement?.parentElement?.getRootNode()?.host
    if (!scroller) return
    state.scroller = scroller
    const look = delay => {
        clearTimeout(state.scrollTimer)
        state.scrollTimer = setTimeout(() => {
            if (state.task || !needsDetail(page, state.zoom, state.area) || !doc.querySelector('#canvas .whole')) return
            drawDetail(page, doc, state.zoom, state, state.token, pictures)
        }, delay)
    }
    const onScroll = () => {
        if (!doc.defaultView) return scroller.removeEventListener('scroll', onScroll) // the page was turned
        look(DETAIL_DELAY)
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    // A page that comes into sight without a scroll: the other one of two that take turns on the screen.
    state.look = () => look(0)
}

const renderLayers = async (page, doc, viewport) => {
    const container = doc.querySelector('.textLayer')
    const textLayer = new pdfjsLib.TextLayer({
        textContentSource: await page.streamTextContent(),
        container, viewport,
    })
    await textLayer.render()
    // Readahead patch: it sizes itself to the page only for pdf.js's own viewports, and DjVu has another.
    const { pageWidth, pageHeight } = viewport.rawDims
    container.style.width ||= `calc(var(--total-scale-factor) * ${pageWidth}px)`
    container.style.height ||= `calc(var(--total-scale-factor) * ${pageHeight}px)`

    // hide "offscreen" canvases appended to docuemnt when rendering text layer
    // https://github.com/mozilla/pdf.js/blob/642b9a5ae67ef642b9a8808fd9efd447e8c350e2/web/pdf_viewer.css#L51-L58
    for (const canvas of document.querySelectorAll('.hiddenCanvasElement'))
        Object.assign(canvas.style, {
            position: 'absolute',
            top: '0',
            left: '0',
            width: '0',
            height: '0',
            display: 'none',
        })

    // fix text selection
    // https://github.com/mozilla/pdf.js/blob/642b9a5ae67ef642b9a8808fd9efd447e8c350e2/web/text_layer_builder.js#L105-L107
    const endOfContent = document.createElement('div')
    endOfContent.className = 'endOfContent'
    container.append(endOfContent)
    // TODO: this only works in Firefox; see https://github.com/mozilla/pdf.js/pull/17923
    container.onpointerdown = () => container.classList.add('selecting')
    container.onpointerup = () => container.classList.remove('selecting')

    const annotations = await page.getAnnotations()
    if (!annotations.length) return
    const div = doc.querySelector('.annotationLayer')
    const linkService = {
        goToDestination: () => {},
        getDestinationHash: dest => JSON.stringify(dest),
        addLinkAttributes: (link, url) => link.href = url,
    }
    await new pdfjsLib.AnnotationLayer({ page, viewport, div, linkService })
        .render({ annotations })
}

// Readahead patch: where the words of a page are on it, as pdf.js writes it on their elements: in shares of its size.
const wordsIn = doc => doc.querySelectorAll('.textLayer span[style*="left"]')
const placeOf = node => {
    const word = (node.nodeType === 1 ? node : node.parentElement)?.closest('.textLayer span[style*="left"]')
    if (!word?.style.left.endsWith('%')) return null
    return { x: parseFloat(word.style.left) / 100, y: parseFloat(word.style.top) / 100 }
}
/** How far a place is from an area. (A little into the word, which may begin on the area's very edge.) */
const farFrom = (a, { x, y }) =>
    Math.hypot(Math.max(a.x - x - 0.005, 0, x + 0.005 - a.x - a.width), Math.max(a.y - y - 0.005, 0, y + 0.005 - a.y - a.height))
/** Which of the page's areas has this place, or is the nearest to it. */
const areaAt = (areas, place) =>
    areas.reduce((best, area, i) => farFrom(area, place) < farFrom(areas[best], place) ? i : best, 0)
/** The first words of a page in one of its areas, by the order they are in the file. */
const firstWords = (doc, areas, part) => {
    for (const word of wordsIn(doc)) {
        const place = word.textContent.trim() && placeOf(word)
        if (!place || farFrom(areas[part], place) > 0) continue
        const range = doc.createRange()
        range.selectNodeContents(word.firstChild) // its letters, as in a selection
        return range
    }
    return null
}

// Readahead patch: a page's text for the search, laid out in the same elements as the page on screen (renderPage), so
// that the address of a match found here points at the same words there.
const textDocument = async page => {
    const doc = document.implementation.createHTMLDocument('')
    doc.body.innerHTML = '<div id="canvas"></div><div class="textLayer"></div><div class="annotationLayer"></div>'
    const container = doc.querySelector('.textLayer')
    await new pdfjsLib.TextLayer({
        textContentSource: await page.streamTextContent(),
        container, viewport: page.getViewport({ scale: 1 }),
    }).render()
    // A space where a line ends, so words on two lines are not run together. (Text between elements, so it moves no
    // element's address.)
    for (const br of container.querySelectorAll('br')) br.after(' ')
    return doc
}

const renderPage = async (page, getImageBlob, pictures) => {
    const viewport = page.getViewport({ scale: 1 })
    if (getImageBlob) {
        // Readahead patch: the cover is a small JPEG whatever the page's size (it was a PNG of the page at 100%).
        const small = page.getViewport({ scale: Math.min(600 / viewport.width, 900 / viewport.height) })
        const canvas = document.createElement('canvas')
        canvas.height = small.height
        canvas.width = small.width
        const canvasContext = canvas.getContext('2d')
        await page.render({ canvasContext, viewport: small }).promise
        return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    }
    const src = URL.createObjectURL(new Blob([`
        <!DOCTYPE html>
        <html lang="en">
        <meta charset="utf-8">
        <meta name="viewport" content="width=${viewport.width}, height=${viewport.height}">
        <style>
        html, body {
            margin: 0;
            padding: 0;
        }
        /* Readahead patch: the reader zooms pages itself; the browser only pans, so it never waits on a listener. */
        html {
            touch-action: pan-x pan-y;
        }
        .zooming .textLayer, .zooming .annotationLayer, .zooming body > svg {
            display: none;
        }
        /* Readahead patch: highlights are drawn from what is measured on screen, so undo the page's scaling. */
        body > svg {
            transform: scale(var(--dpr, 1));
            transform-origin: top left;
            overflow: visible;
        }
        /* Readahead patch: dark pages (a setting). Only the picture of the page is turned over, so highlights keep their
           colours; the half turn of the hues keeps reds red and blues blue. */
        html.readahead-invert canvas {
            filter: invert(0.93) hue-rotate(180deg);
        }
        #canvas {
            position: relative;
        }
        /*
        https://github.com/mozilla/pdf.js/commit/bd05b255fabfc313b194bfe9a17ccded4d90fb5a
        */
        :root {
          --user-unit: 1;
          --total-scale-factor: calc(var(--scale-factor) * var(--user-unit));
          --scale-round-x: 1px;
          --scale-round-y: 1px;
        }
        ${textLayerBuilderCSS}
        ${annotationLayerBuilderCSS}
        </style>
        <div id="canvas"></div>
        <div class="textLayer"></div>
        <div class="annotationLayer"></div>
    `], { type: 'text/html' }))
    const onZoom = ({ doc, scale, area, areas, ahead }) => render(page, doc, scale, pictures, area, areas, ahead)
    return { src, onZoom }
}

const makeTOCItem = item => ({
    label: item.title,
    href: JSON.stringify(item.dest),
    subitems: item.items.length ? item.items.map(makeTOCItem) : null,
})

export const makePDF = async file => {
    const transport = new pdfjsLib.PDFDataRangeTransport(file.size, [])
    transport.requestDataRange = (begin, end) => {
        file.slice(begin, end).arrayBuffer().then(chunk => {
            transport.onDataRange(begin, chunk)
        })
    }
    const pdf = await pdfjsLib.getDocument({
        range: transport,
        cMapUrl: pdfjsPath('cmaps/'),
        standardFontDataUrl: pdfjsPath('standard_fonts/'),
        // Readahead patch: the decoders for pictures as scans have them. Without them a page that is a JPEG 2000 picture
        // stays white, with only its hidden text there. They are pdfjs-dist's own, of the same version as pdf.mjs.
        wasmUrl: pdfjsPath('wasm/'),
        isEvalSupported: false,
    }).promise
    return makeBookOf(pdf)
}

/** Readahead patch: the book of a pdf.js document, or of what looks like one (DjVu: see src/lib/formats/djvu.ts). */
export const makeBookOf = async pdf => {
    // Readahead patch: `pdf`, for what the app wants to know of the file itself (src/lib/formats/pdfCover.ts).
    const book = { rendition: { layout: 'pre-paginated' }, pdf, words: { placeOf, areaAt, first: firstWords } }

    const { metadata, info } = await pdf.getMetadata() ?? {}
    // TODO: for better results, parse `metadata.getRaw()`
    book.metadata = {
        title: metadata?.get('dc:title') ?? info?.Title,
        author: metadata?.get('dc:creator') ?? info?.Author,
        contributor: metadata?.get('dc:contributor'),
        description: metadata?.get('dc:description') ?? info?.Subject,
        language: metadata?.get('dc:language'),
        publisher: metadata?.get('dc:publisher'),
        subject: metadata?.get('dc:subject'),
        identifier: metadata?.get('dc:identifier'),
        source: metadata?.get('dc:source'),
        rights: metadata?.get('dc:rights'),
    }

    const outline = await pdf.getOutline()
    book.toc = outline?.map(makeTOCItem)

    // Readahead patch: how big a page is until it has been loaded, for the room the pages take in the scrolling layout.
    const first = (await pdf.getPage(1)).getViewport({ scale: 1 })
    book.defaultPage = { width: first.width, height: first.height }

    const cache = new Map()
    const pictures = makePictures(pdf)
    book.sections = Array.from({ length: pdf.numPages }).map((_, i) => ({
        id: i,
        load: async () => {
            const cached = cache.get(i)
            if (cached) return cached
            const url = await renderPage(await pdf.getPage(i + 1), false, pictures)
            cache.set(i, url)
            return url
        },
        createDocument: async () => textDocument(await pdf.getPage(i + 1)),
        size: 1000,
    }))
    book.isExternal = uri => /^\w+:/i.test(uri)
    book.resolveHref = async href => {
        const parsed = JSON.parse(href)
        const dest = typeof parsed === 'string'
            ? await pdf.getDestination(parsed) : parsed
        // Readahead patch: an entry of the contents may lead nowhere.
        if (!dest) return null
        const index = await pdf.getPageIndex(dest[0])
        return { index }
    }
    book.splitTOCHref = async href => {
        const parsed = JSON.parse(href)
        const dest = typeof parsed === 'string'
            ? await pdf.getDestination(parsed) : parsed
        if (!dest) return [-1, null]
        const index = await pdf.getPageIndex(dest[0])
        return [index, null]
    }
    book.getTOCFragment = doc => doc.documentElement
    book.getCover = async () => renderPage(await pdf.getPage(1), true)
    book.destroy = () => {
        pictures.destroy()
        pdf.destroy()
    }
    return book
}
