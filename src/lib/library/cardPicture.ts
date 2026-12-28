import type { AppView } from './appWidgets.svelte'

/**
 * A widget of the library's page (WidgetCard.svelte) as a picture, for a phone's home screen, where no page can run. The
 * same things in the same order, laid out for the place the widget has there.
 */
export interface Card {
  /** Null: it has nothing to show, and `nothing` is said in its place. */
  view: AppView | null
  name: string
  nothing: string
  /** The lines of its icon, on a grid of 24 (Icon.svelte). */
  lines: string
  hue: string
  accent: string
  /** Of the book it is about. */
  cover: CanvasImageSource | null
}
export interface CardSize {
  width: number
  height: number
  scale: number
  dark: boolean
}

// The colors of the app's other home screen widgets (widget_colors.xml).
const LIGHT = { paper: '#f7f3ea', ink: '#1a1a1a', muted: '#6b6256' }
const DARK = { paper: '#2b2b30', ink: '#f1ede4', muted: '#a8a299' }
const FONT = 'system-ui, sans-serif'

type Context = CanvasRenderingContext2D

/** `text` in lines of up to `width`, `most` of them, the last with … if there is more. */
export function linesFor(text: string, width: number, most: number, wide: (s: string) => number): string[] {
  const cut = (s: string) => {
    let short = s
    while (short && wide(`${short}…`) > width) short = short.slice(0, -1)
    return `${short.trimEnd()}…`
  }
  const lines: string[] = []
  let line = ''
  const words = text.split(/\s+/).filter(Boolean)
  for (const [i, word] of words.entries()) {
    const next = line ? `${line} ${word}` : word
    if (!line || wide(next) <= width) {
      line = next
      continue
    }
    if (lines.length === most - 1) return [...lines, cut([line, ...words.slice(i)].join(' '))]
    lines.push(wide(line) > width ? cut(line) : line)
    line = word
  }
  if (line && most > 0) lines.push(wide(line) > width ? cut(line) : line)
  return lines
}

function box(c: Context, color: string, x: number, y: number, w: number, h: number, r: number, part = 1) {
  c.globalAlpha = part
  c.fillStyle = color
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
  c.globalAlpha = 1
}

async function drawIcon(c: Context, lines: string, color: string, x: number, y: number, size: number, scale: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size * scale}" height="${size * scale}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${lines}</svg>`
  const img = new Image()
  img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
  await img.decode()
  c.drawImage(img, x, y, size, size)
}

export async function drawCard(c: Context, card: Card, { width, height, scale, dark }: CardSize) {
  const { paper, ink, muted } = dark ? DARK : LIGHT
  const { view, hue, accent, cover } = card
  c.fillStyle = paper
  c.fillRect(0, 0, width, height)
  c.textBaseline = 'top'

  /** Larger widgets have larger words. */
  const u = Math.min(1.4, Math.max(0.85, Math.min(width / 170, height / 110)))
  const pad = Math.min(16, height * 0.13, width * 0.1)
  const isTall = height > 135
  const small = width < 130
  const chart = view && (view.bars.length ? 'bars' : view.weeks ? 'weeks' : view.stats.length ? 'stats' : null)
  let [left, top, right, bottom] = [pad, pad, width - pad, height - pad]

  // One place wide: only the cover, if it has one.
  if (cover && width < 100) {
    const h = Math.min(bottom - top, (right - left) * 1.5)
    return drawCover(c, cover, (width - h / 1.5) / 2, (height - h) / 2, h / 1.5, h)
  }

  // ---- What is before the words: the cover, or the icon.
  if (cover) {
    const h = Math.min(bottom - top, (right - left) * 0.36 * 1.5)
    drawCover(c, cover, left, isTall && chart ? top : (height - h) / 2, h / 1.5, h)
    left += h / 1.5 + 12 * u
  } else {
    const size = Math.min(38 * u, bottom - top)
    // Beside the words where there is room for both, otherwise over them.
    const over = small || (isTall && width < 230)
    if (!over || (isTall && height > 100)) {
      const y = over || isTall ? top : (height - size) / 2
      box(c, hue, left, y, size, size, size * 0.3, 0.16)
      await drawIcon(c, card.lines, hue, left + size * 0.23, y + size * 0.23, size * 0.54, scale)
      if (over) top += size + 8 * u
      else left += size + 12 * u
    }
  }

  // ---- The chart takes the foot of a tall one, and the right of a wide one.
  const wordsHigh = 62 * u
  if (view && chart && isTall && bottom - top > wordsHigh + 44) {
    const chartTop = Math.max(top + wordsHigh, bottom - height * 0.5)
    drawChart(cover ? left : pad, chartTop, right, bottom)
    bottom = chartTop - 8
  } else if (view && chart && !isTall && width > 250) {
    const from = right - Math.min(170, width * 0.42)
    drawChart(from, top, right, bottom)
    right = from - 14
  }

  // ---- The words, from the top of a tall one and in the middle of a low one.
  const room = right - left
  const font = (size: number, weight = 400) => `${weight} ${size}px ${FONT}`
  const parts: { lines: string[]; font: string; color: string; step: number; gap: number }[] = []
  let free = bottom - top - (view?.progress != null ? 14 * u : 0)
  const say = (text: string, size: number, color: string, most: number, weight = 400, gap = 3 * u) => {
    const step = size * 1.28
    c.font = font(size, weight)
    const fit = Math.min(most, Math.floor((free - gap) / step))
    if (!text || fit < 1) return
    const lines = linesFor(text, room, fit, (s) => c.measureText(s).width)
    free -= lines.length * step + gap
    parts.push({ lines, font: c.font, color, step, gap })
  }
  const big = !chart && !cover && isTall ? 1.35 : 1
  say(view?.label || card.name, 11.5 * u, muted, 1, 400, 0)
  if (!view) say(card.nothing, 13 * u, ink, 3)
  else {
    say(view.title, 16 * u * big, ink, isTall ? 3 : bottom - top > 70 * u ? 2 : 1, 600)
    say(view.text, (view.title ? 12 : 14) * u, view.title ? muted : ink, 12)
  }
  const high = bottom - top - free
  let y = isTall && !cover ? top : top + Math.max(0, (bottom - top - high) / 2)
  for (const part of parts) {
    y += part.gap
    c.font = part.font
    c.fillStyle = part.color
    for (const line of part.lines) {
      c.fillText(line, left, y)
      y += part.step
    }
  }
  if (view?.progress != null) {
    const done = Math.min(1, Math.max(0, view.progress))
    const percent = `${Math.round(done * 100)}%`
    c.font = font(11 * u)
    const long = room - c.measureText(percent).width - 8
    y += 6 * u
    box(c, ink, left, y, long, 4 * u, 2 * u, 0.14)
    if (done > 0) box(c, accent, left, y, Math.max(4 * u, long * done), 4 * u, 2 * u)
    c.fillStyle = muted
    c.fillText(percent, left + long + 8, y - 4 * u)
  }

  function drawChart(x0: number, y0: number, x1: number, y1: number) {
    const [w, h] = [x1 - x0, y1 - y0]
    if (chart === 'bars') {
      const { bars } = view!
      const named = bars.length <= 12 && h > 44 && w / bars.length > 16
      const foot = named ? y1 - 15 * u : y1
      const most = Math.max(1, ...bars.map((b) => b.value))
      const step = w / bars.length
      const wide = Math.min(step * 0.66, 40)
      c.font = `${10 * u}px ${FONT}`
      /** Not all of the days' names fit: their first letters, then. */
      const isShort = bars.some((b) => c.measureText(b.label).width > step - 3)
      bars.forEach((b, i) => {
        const tall = Math.max(4, (b.value / most) * (foot - y0))
        const x = x0 + step * i + (step - wide) / 2
        box(c, b.value ? hue : ink, x, foot - tall, wide, tall, Math.min(5, wide / 2), b.value ? 1 : 0.16)
        if (!named) return
        c.font = `${10 * u}px ${FONT}`
        c.fillStyle = muted
        const label = isShort ? [...b.label][0] ?? '' : b.label
        c.fillText(label, x0 + step * i + (step - c.measureText(label).width) / 2, y1 - 11 * u)
      })
    } else if (chart === 'weeks') {
      const step = Math.min(h / 7, 16)
      const cell = step - 2
      const last = view!.weeks!.slice(-Math.floor((w + 2) / step))
      last.forEach((week, i) =>
        week.forEach((level, d) => {
          if (level !== null) box(c, level ? hue : ink, x1 - (last.length - i) * step + 2, y0 + (h - step * 7) / 2 + d * step, cell, cell, 2, [0.12, 0.36, 0.55, 0.78, 1][level])
        }),
      )
    } else {
      const step = w / view!.stats.length
      view!.stats.forEach((s, i) => {
        const put = (text: string, size: number, color: string, at: number, weight: number) => {
          c.font = `${weight} ${size}px ${FONT}`
          c.fillStyle = color
          const [line = ''] = linesFor(text, step - 4, 1, (t) => c.measureText(t).width)
          c.fillText(line, x0 + step * i + (step - c.measureText(line).width) / 2, at)
        }
        const middle = (y0 + y1) / 2
        put(s.value, 19 * u, ink, middle - 20 * u, 600)
        put(s.label, 11 * u, muted, middle + 4 * u, 400)
      })
    }
  }
}

/** As large as its place: what does not fit of it is cut off at the sides. */
function drawCover(c: Context, cover: CanvasImageSource, x: number, y: number, w: number, h: number) {
  const { naturalWidth: iw, naturalHeight: ih } = cover as HTMLImageElement
  const by = Math.max(w / iw, h / ih)
  c.save()
  c.beginPath()
  c.roundRect(x, y, w, h, 7)
  c.clip()
  c.imageSmoothingQuality = 'high'
  c.drawImage(cover, x + (w - iw * by) / 2, y + (h - ih * by) / 2, iw * by, ih * by)
  c.restore()
}
