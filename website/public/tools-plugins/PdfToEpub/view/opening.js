// While a PDF is opened: its cover, and how far it is, with sparks where the bar grows. Reading a page can keep the
// plugin busy for a second, so everything that moves here is moved by the browser itself (transform and opacity only).

import { faceOf, showCover } from './covers.js'

/** The bar when the file is there and its pages are not looked at yet. */
const START = 0.16
/** Nobody waits here longer than this for a long PDF: the desk shows the rest. */
const LONGEST_MS = 2600
const COLORS = ['#ffd876', '#ffab3d', '#ff7a2f', 'var(--accent)']

const between = (a, b) => a + Math.random() * (b - a)

/** The way of a spark that leaves with this speed, in pixels a second: thrown up, and falling. */
function wayOf(vx, vy, ms) {
  const steps = 8
  return Array.from({ length: steps + 1 }, (_, i) => {
    const s = (ms / 1000) * (i / steps)
    const fall = 460 * s
    // It points where it flies, and gets shorter as it cools.
    const angle = Math.atan((vy + fall) / vx)
    return { transform: `translate(${(vx * s).toFixed(1)}px, ${(vy * s + (fall * s) / 2).toFixed(1)}px) rotate(${angle.toFixed(3)}rad) scaleX(${(1.3 - i / steps).toFixed(2)})`, opacity: i < 5 ? 1 : (steps - i) / 4 }
  })
}

export function openingOf(api, t, element, book) {
  const { el, app } = api
  const isStill = document.documentElement.classList.contains('no-motion')
  const face = faceOf(api, book)
  const grown = el('b')
  const sparks = el('i', { class: 'sparks' })
  const tip = el('i', { class: 'tip' }, sparks)
  const bar = el('div', { class: 'fuse', role: 'progressbar', 'aria-label': t.opening, 'aria-valuemin': '0', 'aria-valuemax': '100' }, el('i', { class: 'track' }, grown), tip)
  const line = el('p', { class: 'ra-quiet' }, t.opening)
  const box = el('div', { class: 'opening' }, face, el('h1', {}, book.title), bar, line)
  element.classList.add('opens')
  element.replaceChildren(box)
  showCover(api, face, book.id)

  function spark(vx, vy, ms, options) {
    const one = el('i', { style: `background: ${COLORS[Math.floor(Math.random() * COLORS.length)]}` })
    sparks.append(one)
    one.animate(wayOf(vx, vy, ms), { duration: ms, ...options })
  }
  /** Most fly back, over what is done already. */
  if (!isStill)
    for (let i = 0; i < (app.mobile ? 16 : 26); i++) {
      const ms = between(420, 950)
      spark(Math.random() < 0.75 ? -between(25, 150) : between(15, 90), -between(50, 210), ms, { delay: between(0, 900), iterations: Infinity })
    }

  let closed = false
  let end = () => {}
  function to(part) {
    grown.style.transform = `scaleX(${part})`
    tip.style.transform = `translateX(${part * 100}%)`
    bar.setAttribute('aria-valuenow', String(Math.round(part * 100)))
  }
  // How long the file takes nobody can tell: the bar goes slowly to where its pages begin.
  to(0)
  box.getBoundingClientRect()
  box.classList.add('slowly')
  to(START * 0.9)

  return {
    /** Nothing burns while the reader is asked for a password. */
    hold: (isHeld) => (sparks.hidden = isHeld),
    /** Goes with the pages as they are looked at, and is done when they all are, or it takes long. */
    follow: (session) =>
      new Promise((done) => {
        box.classList.remove('slowly')
        const timer = setTimeout(() => end(), LONGEST_MS)
        const stop = session.listen(() => draw())
        end = () => {
          clearTimeout(timer)
          stop()
          end = () => {}
          done()
        }
        function draw() {
          to(START + (1 - START) * session.looked)
          line.textContent = t.lookingAt(Math.max(1, Math.round(session.looked * session.pages.length)), session.pages.length)
          if (session.looked < 1) return
          clearTimeout(timer)
          stop()
          if (isStill || closed) return end()
          // It has arrived: one last shower, all around.
          box.classList.add('done')
          setTimeout(() => {
            for (let i = 0; i < (app.mobile ? 18 : 34); i++) {
              const angle = between(0, Math.PI * 2)
              const speed = between(70, 260)
              spark(Math.cos(angle) * speed || 1, Math.sin(angle) * speed - 60, between(380, 620), { fill: 'forwards' })
            }
          }, 160)
          setTimeout(() => end(), 620)
        }
        draw()
      }),
    close() {
      closed = true
      end()
    },
  }
}
