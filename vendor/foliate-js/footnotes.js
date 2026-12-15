const getTypes = el => new Set(el?.getAttributeNS?.('http://www.idpf.org/2007/ops', 'type')?.split(' '))
const getRoles = el => new Set(el?.getAttribute?.('role')?.split(' '))

const isSuper = el => {
    if (!el || el.nodeType !== 1) return false
    if (el.matches('sup')) return true
    const { verticalAlign } = getComputedStyle(el)
    return verticalAlign === 'super'
        || verticalAlign === 'top'
        || verticalAlign === 'text-top'
        || /^\d/.test(verticalAlign)
}

// Readahead patch: recognize common real-world footnote markers ([16], (16), *, †, inline prose numbers, note classes)
// in addition to epub:type="noteref" and <sup>, so books without strict EPUB3 markup still open footnotes cleanly.
const MARKER_RE = /^(?:\[[\d*†‡§a-zа-яёivxlcdm.,\s-]{1,8}\]|\([\d*†‡§]{1,4}\)|[*†‡§]+)$/iu
const NUMBER_RE = /^\d{1,4}$/
const NOTE_HINT_RE = /(?:^|[\s#/_.-])(?:note|notes|noteref|fn|ftn|endnote|footnote|snoska|comment|prim|n_\d+|c_\d+)/i
const BACKLINK_TEXT_RE = /^(?:↑|↩|←|\^|back|return|назад|вернуться)$/i

const isBacklink = a => {
    const types = getTypes(a)
    const roles = getRoles(a)
    if (types.has('backlink') || roles.has('doc-backlink')) return true
    const text = (a.textContent ?? '').replace(/[\s\u00a0\u2009\u202f]+/g, ' ').trim()
    return BACKLINK_TEXT_RE.test(text)
}

const inNav = a => !!a.closest('nav, [role="doc-toc"], [role="doc-pagelist"], [role="doc-landmarks"]')

const hasProseSibling = a => {
    const p = a.closest('p, dd, li, blockquote, td')
    if (!p) return false
    const total = (p.textContent ?? '').trim().length
    const own = (a.textContent ?? '').trim().length
    return total > own + 8
}

const refTypes = ['biblioref', 'glossref', 'noteref']
const refRoles = ['doc-biblioref', 'doc-glossref', 'doc-noteref']
const isFootnoteReference = a => {
    const types = getTypes(a)
    const roles = getRoles(a)
    const yes = refRoles.some(r => roles.has(r)) || refTypes.some(t => types.has(t))
    return {
        yes,
        maybe: () => {
            if (isBacklink(a) || inNav(a)) return false
            if (isSuper(a) || (a.children.length === 1 && isSuper(a.children[0]))
                || isSuper(a.parentElement) || isSuper(a.parentElement?.parentElement)) return true
            const text = (a.textContent ?? '').replace(/[\s\u00a0\u2009\u202f]+/g, ' ').trim()
            if (!text || text.length > 16) return false
            if (MARKER_RE.test(text)) return true
            const rawHref = a.getAttribute('href') ?? ''
            const hasHash = rawHref.includes('#')
            const hint = NOTE_HINT_RE.test(`${rawHref} ${a.className ?? ''} ${a.id ?? ''}`)
            if (NUMBER_RE.test(text) && hasHash && (hasProseSibling(a) || hint)) return true
            if (hasHash && hint && text.length <= 12) return true
            return false
        },
    }
}

const getReferencedType = el => {
    const types = getTypes(el)
    const roles = getRoles(el)
    return roles.has('doc-biblioentry') || types.has('biblioentry') ? 'biblioentry'
        : roles.has('definition') || types.has('glossdef') ? 'definition'
        : roles.has('doc-endnote') || types.has('endnote') || types.has('rearnote') ? 'endnote'
        : roles.has('doc-footnote') || types.has('footnote') ? 'footnote'
        : roles.has('note') || types.has('note') ? 'note' : null
}

const isInline = 'a, span, sup, sub, em, strong, i, b, small, big'
const blockChild = 'p, div, blockquote, ul, ol, li, dl, dd, table, section, aside, article, h1, h2, h3, h4, h5, h6'
const isHeading = el => !!el?.matches?.('h1, h2, h3, h4, h5, h6, header')
const isLabelOnly = el => {
    const text = (el?.textContent ?? '').replace(/[\s\u00a0\u2009\u202f]+/g, ' ').trim()
    if (!text) return true
    return text.length <= 18 && /^(?:\[?[\d*†‡§a-zа-яёivxlcdm]{1,6}\]?\.?\)?|(?:note|footnote|прим\.?|примечание|сноска)\s*[\d*]{1,4}\.?)$/iu.test(text)
}
const startsAnotherNote = el => {
    if (!el || el.nodeType !== 1) return true
    if (isHeading(el) || el.matches('hr, section, aside, article, nav')) return true
    if (el.id) return true
    if (el.querySelector('[id], a[name]')) return true
    const text = (el.textContent ?? '').trim()
    return /^(?:\[\d{1,4}\]|\d{1,4}[.)]\s)/.test(text)
}

const collectFollowing = (doc, first, includeFirst) => {
    const range = doc.createRange()
    let end = null
    if (includeFirst) {
        range.setStartBefore(first)
        end = first
    }
    let cur = first.nextElementSibling
    let count = 0
    while (cur && count < 6 && !startsAnotherNote(cur)) {
        if (!end) range.setStartBefore(cur)
        end = cur
        cur = cur.nextElementSibling
        count++
    }
    if (!end) return null
    range.setEndAfter(end)
    return range
}

const extractFootnote = (doc, anchor) => {
    let el = anchor(doc)
    if (!el) throw new Error('Failed to extract footnote')
    if (el.startContainer) return el
    const target = el
    // Do not climb out of a <span> that wraps block elements (common in LitRes/FB2-converted EPUBs).
    while (el.matches?.(isInline) && !el.querySelector?.(blockChild)) {
        const parent = el.parentElement
        if (!parent) break
        el = parent
    }
    if (el === doc.body) {
        const range = collectFollowing(doc, target, false)
        if (range) return range
        const sibling = target.nextElementSibling
        if (sibling && !sibling.matches(isInline)) return sibling
        throw new Error('Failed to extract footnote')
    }
    // Readahead patch: if the anchor is a heading (e.g. <h3 id="n16">16</h3>) or a number-only <p>,
    // gather the following paragraph(s) up to the next footnote boundary.
    if (isHeading(el) || (el.matches?.('p, div') && isLabelOnly(el))) {
        const range = collectFollowing(doc, el, true)
        if (range) return range
    }
    return el
}

export class FootnoteHandler extends EventTarget {
    detectFootnotes = true
    #showFragment(book, { index, anchor }, href) {
        const view = document.createElement('foliate-view')
        return new Promise((resolve, reject) => {
            view.addEventListener('load', e => {
                try {
                    const { doc } = e.detail
                    const el = anchor(doc)
                    const type = getReferencedType(el)
                    const hidden = el?.matches?.('aside') && type === 'footnote'
                    if (el) {
                        const range = el.startContainer ? el : doc.createRange()
                        if (!el.startContainer) {
                            if (el.matches('li, aside, span')) range.selectNodeContents(el)
                            else range.selectNode(el)
                        }
                        const frag = range.extractContents()
                        doc.body.replaceChildren()
                        doc.body.appendChild(frag)
                    }
                    const detail = { view, href, type, hidden, target: el }
                    this.dispatchEvent(new CustomEvent('render', { detail }))
                    resolve()
                } catch (e) {
                    reject(e)
                }
            })
            view.open(book)
                .then(() => this.dispatchEvent(new CustomEvent('before-render', { detail: { view } })))
                .then(() => view.goTo(index))
                .catch(reject)
        })
    }
    handle(book, e) {
        const { a, href } = e.detail
        const { yes, maybe } = isFootnoteReference(a)
        if (yes) {
            e.preventDefault()
            return Promise.resolve(book.resolveHref(href)).then(({ index, anchor }) => {
                // Readahead patch: even semantic noterefs often point to an inline <a id> or heading before <p>.
                const target = {
                    index,
                    anchor: doc => {
                        const raw = anchor(doc)
                        if (raw && !raw.startContainer && (raw.matches?.(isInline) || isHeading(raw) || (raw.matches?.('p, div') && isLabelOnly(raw)))) {
                            return extractFootnote(doc, () => raw)
                        }
                        return raw
                    },
                }
                return this.#showFragment(book, target, href)
            })
        }
        else if (this.detectFootnotes && maybe()) {
            e.preventDefault()
            return Promise.resolve(book.resolveHref(href)).then(({ index, anchor }) => {
                const target = { index, anchor: doc => extractFootnote(doc, anchor) }
                return this.#showFragment(book, target, href)
            })
        }
    }
}
