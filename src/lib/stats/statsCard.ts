// The reading statistics as a picture to save or share, with the same backgrounds, sizes and Readahead mark as a quote
// card (ui/quoteCard.ts). It is drawn at a point of its own animation, 0 to 1: the numbers count up and the squares fill
// in, for the preview and for a video.
import { SANS, SERIF, clampLines, creditWidth, drawBackdrop, drawCredit, type QuoteTheme } from '../ui/quoteCard'

export type CardKind = 'calendar' | 'clock' | 'books'
export const CARD_KINDS: CardKind[] = ['calendar', 'clock', 'books']

export interface CardFact {
  value: number
  show: (n: number) => string
  label: string
}
export interface StatsCard {
  title: string
  /** Under the title: what time it is of, or which book. */
  about: string
  /** At the bottom, beside the mark. */
  period: string
  /** The big number. */
  main: CardFact
  facts: CardFact[]
  chart:
    | { kind: 'calendar'; weeks: { level: number | null; month: string }[][] }
    | { kind: 'clock'; levels: number[][]; days: string[]; hours: string[] }
    | { kind: 'books'; books: { title: string; sum: string; levels: number[] }[] }
}

/** The colours the charts have on the page (stats.css). A theme with a strong colour of its own keeps to that. */
const HUES: Record<CardKind, string> = { calendar: '#0aac23', clock: '#9887ef', books: '#00a888' }
const hueFor = (theme: QuoteTheme, kind: CardKind) => (['paper', 'midnight', 'slate'].includes(theme.id) ? HUES[kind] : theme.accent)
const SHADES = [0, 0.36, 0.56, 0.78, 1]

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const ease = (n: number) => 1 - (1 - clamp(n)) ** 3
/** How far part `i` of `n` is, when the whole is at `at`: they follow one another. */
const turn = (at: number, i: number, n: number) => ease((at * 1.4 - (i / Math.max(1, n)) * 1) / 0.4)

/** The rows of weeks the squares are largest in: a year is one long row on a wide card, and several on a tall one. */
export function bands(weeks: number, w: number, h: number, label: number) {
  let best = { rows: 1, per: weeks, cell: 0 }
  for (let rows = 1; rows <= 6; rows++) {
    const per = Math.ceil(weeks / rows)
    // A gap is a fifth of a square; between the rows there is a month's name and some air.
    const cell = Math.min(w / (per * 1.2 - 0.2), (h - rows * label - (rows - 1) * label * 0.6) / rows / (7 * 1.2 - 0.2))
    if (cell > best.cell) best = { rows, per, cell }
  }
  return best
}

export function renderStatsCard(canvas: HTMLCanvasElement, backdrop: HTMLCanvasElement, card: StatsCard, theme: QuoteTheme, at: number) {
  const [W, H] = [backdrop.width, backdrop.height]
  if (canvas.width !== W) canvas.width = W
  if (canvas.height !== H) canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const isWide = W > H
  const isStory = H > W * 1.5
  const hue = hueFor(theme, card.chart.kind)
  const quiet = theme.dark ? 0.1 : 0.08

  ctx.save()
  ctx.drawImage(backdrop, 0, 0)
  ctx.textBaseline = 'top'
  const padX = Math.round(W * (isWide ? 0.095 : 0.11))
  const inner = W - padX * 2
  const square = (x: number, y: number, w: number, h: number, level: number, part: number, r = Math.min(w, h) * 0.22) => {
    const side = (color: string, alpha: number, scale: number) => {
      ctx.globalAlpha = alpha
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.roundRect(x + (w * (1 - scale)) / 2, y + (h * (1 - scale)) / 2, w * scale, h * scale, r * scale)
      ctx.fill()
    }
    if (level === 0 || part < 1) side(theme.fg, quiet, 1)
    if (level > 0 && part > 0) side(hue, SHADES[level]! * part, 0.4 + 0.6 * part)
    ctx.globalAlpha = 1
  }
  const text = (s: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left') => {
    ctx.font = font
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(s, x, y)
    ctx.textAlign = 'left'
  }
  const one = (s: string, font: string, width: number) => ((ctx.font = font), (clampLines(ctx, s, width, 1)[0] ?? ''))

  // ---- The bottom: the period, and Readahead
  const bottom = H - Math.round(Math.min(W, H) * (isWide ? 0.11 : 0.103))
  const creditH = isWide ? 32 : 36
  const footY = bottom - creditH
  drawCredit(ctx, theme, padX + inner, footY + creditH / 2, isWide)
  const footFont = `400 ${isWide ? 20 : 23}px ${SANS}`
  const footW = inner - creditWidth(ctx, isWide) - 28
  ctx.textBaseline = 'middle'
  text(one(card.period, footFont, footW), padX, footY + creditH / 2 + 1, footFont, theme.muted)
  ctx.textBaseline = 'top'
  const line = footY - (isWide ? 22 : 30)
  ctx.fillStyle = theme.border
  ctx.fillRect(padX, line, inner, 1.5)

  // ---- The top: the title and the numbers
  let y = Math.round(H * (isStory ? 0.095 : isWide ? 0.1 : 0.09))
  const titleFont = `600 ${isWide ? 26 : 34}px ${SANS}`
  const count = (f: CardFact) => f.show(at >= 0.8 ? f.value : Math.round(f.value * ease(at / 0.8)))
  const factW = isWide ? 0 : inner / card.facts.length
  if (isWide) {
    // The big number at the left, the others at the right of it.
    text(one(card.title, titleFont, inner * 0.5), padX, y, titleFont, theme.fg)
    const col = 158
    card.facts.forEach((f, i) => {
      const x = padX + inner - col * (card.facts.length - i) + 12
      text(count(f), x, y + 38, `500 40px ${SERIF}`, theme.fg)
      ctx.font = `400 18px ${SANS}`
      clampLines(ctx, f.label, col - 14, 2).forEach((l, j) => text(l, x, y + 90 + j * 22, `400 18px ${SANS}`, theme.muted))
    })
    y += 36
    text(count(card.main), padX, y, `500 66px ${SERIF}`, theme.fg)
    y += 84
    const label = [card.main.label, card.about].filter(Boolean).join(' · ')
    text(one(label, `400 20px ${SANS}`, inner - col * card.facts.length - 20), padX, y, `400 20px ${SANS}`, theme.muted)
    y += 52
  } else {
    text(one(card.title, titleFont, inner), padX, y, titleFont, theme.fg)
    y += 52
    if (card.about) {
      const font = `400 26px ${SANS}`
      text(one(card.about, font, inner), padX, y, font, theme.muted)
      y += 40
    }
    // As large as fits: "1,204 hr 35 min" is long in some languages.
    let size = isStory ? 128 : 104
    const whole = card.main.show(card.main.value)
    for (ctx.font = `500 ${size}px ${SERIF}`; size > 40 && ctx.measureText(whole).width > inner; ctx.font = `500 ${size}px ${SERIF}`) size -= 4
    y += isStory ? 28 : 10
    text(count(card.main), padX - 2, y, `500 ${size}px ${SERIF}`, theme.fg)
    y += size * 1.16
    text(card.main.label, padX, y, `400 28px ${SANS}`, theme.muted)
    y += isStory ? 86 : 60
    let tall = 0
    card.facts.forEach((f, i) => {
      const x = padX + i * factW
      text(count(f), x, y, `500 ${isStory ? 54 : 46}px ${SERIF}`, theme.fg)
      ctx.font = `400 22px ${SANS}`
      const lines = clampLines(ctx, f.label, factW - 18, 2)
      lines.forEach((l, j) => text(l, x, y + (isStory ? 70 : 60) + j * 27, `400 22px ${SANS}`, theme.muted))
      tall = Math.max(tall, (isStory ? 70 : 60) + lines.length * 27)
    })
    y += tall + (isStory ? 64 : 34)
  }

  // ---- The chart, in what is left
  const room = line - (isWide ? 24 : 38) - y
  const small = isWide ? 16 : 22
  const smallFont = `400 ${small}px ${SANS}`
  const chart = card.chart
  if (chart.kind === 'calendar') {
    const label = small * 1.6
    const { rows, per, cell } = bands(chart.weeks.length, inner, room, label)
    const step = cell * 1.2
    const bandH = label + 7 * step - cell * 0.2
    const left = padX + (inner - (per * step - cell * 0.2)) / 2
    const top = y + Math.max(0, room - rows * bandH - (rows - 1) * label * 0.6) / 2
    chart.weeks.forEach((week, i) => {
      const x = left + (i % per) * step
      const bandY = top + Math.floor(i / per) * (bandH + label * 0.6)
      const part = turn(at, i, chart.weeks.length)
      const month = week.find((d) => d.month)?.month
      // Not over the edge of the row, nor over the next one's name.
      if (month && (i % per) * step + ctx.measureText(month).width <= per * step + small) text(month, x, bandY, smallFont, theme.muted)
      week.forEach((d, j) => d.level !== null && square(x, bandY + label + j * step, cell, cell, d.level, part))
    })
  } else if (chart.kind === 'clock') {
    // The hours go across on a wide or a square card, and down on a tall one.
    ctx.font = smallFont
    const down = room > inner * 0.9
    const side = Math.max(...(down ? chart.hours : chart.days).map((s) => ctx.measureText(s).width)) + 16
    const head = small * 1.7
    const [cols, rows] = down ? [7, 24] : [24, 7]
    const [sx, sy] = [(inner - side) / cols, (room - head) / rows]
    const stepY = Math.min(sy, sx * 1.4)
    const stepX = down ? sx : Math.min(sx, stepY * 1.4)
    const left = padX + (inner - side - stepX * cols) / 2 + side
    const top = y + (room - head - stepY * rows) / 2 + head
    const gap = Math.min(stepX, stepY) * 0.15
    ctx.textBaseline = 'middle'
    for (let r = 0; r < rows; r++) {
      const s = down ? (r % 6 ? '' : chart.hours[r / 6]!) : chart.days[r]!
      if (s) text(s, left - 16, top + (r + 0.5) * stepY - gap / 2, smallFont, theme.muted, 'right')
    }
    ctx.textBaseline = 'top'
    for (let c = 0; c < cols; c++) {
      const s = down ? chart.days[c]! : c % 6 ? '' : chart.hours[c / 6]!
      if (s) text(s, down ? left + (c + 0.5) * stepX - gap / 2 : left + c * stepX, top - head, smallFont, theme.muted, down ? 'center' : 'left')
    }
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const [day, hour] = down ? [c, r] : [r, c]
        square(left + c * stepX, top + r * stepY, stepX - gap, stepY - gap, chart.levels[day]![hour]!, turn(at, r + c, rows + cols))
      }
  } else {
    const titleSize = isWide ? 20 : 26
    const font = `600 ${titleSize}px ${SANS}`
    const sumFont = `400 ${titleSize - 3}px ${SANS}`
    const least = titleSize * 1.5 + (isWide ? 20 : 34) + (isWide ? 14 : 24)
    const n = Math.max(1, Math.min(chart.books.length, Math.floor((room + 14) / least), isWide ? 3 : 8))
    const step = Math.min(room / n, least * 1.5)
    const barH = Math.min(step - titleSize * 1.5 - (isWide ? 14 : 24), isWide ? 34 : 64)
    const top = y + (room - n * step) / 2
    chart.books.slice(0, n).forEach((b, i) => {
      const by = top + i * step
      ctx.font = sumFont
      const sumW = ctx.measureText(b.sum).width
      text(one(b.title, font, inner - sumW - 24), padX, by, font, theme.fg)
      text(b.sum, padX + inner, by + 2, sumFont, theme.muted, 'right')
      const w = inner / b.levels.length
      b.levels.forEach((level, j) => square(padX + j * w, by + titleSize * 1.5, w - 2, barH, level, turn(at, j + i * 6, b.levels.length + n * 6), 2))
    })
  }
  ctx.restore()
}

/** The background, drawn once: its paper grain is too much to draw for every frame. */
export function makeBackdrop(theme: QuoteTheme, W: number, H: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (ctx) drawBackdrop(ctx, theme, W, H)
  return canvas
}

// ---- The animation

/** How long it plays, and how long a video stays on the whole card after it, in ms. */
export const PLAYS = 2400
const STAYS = 1800

/** Call `draw` with 0 to 1 over `PLAYS`. Returns how to stop it. */
export function play(draw: (at: number) => void): () => void {
  const start = performance.now()
  let frame = 0
  const next = () => {
    const at = clamp((performance.now() - start) / PLAYS)
    draw(at)
    if (at < 1) frame = requestAnimationFrame(next)
  }
  next()
  return () => cancelAnimationFrame(frame)
}

const VIDEO = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
const videoType = () => (typeof MediaRecorder === 'undefined' ? undefined : VIDEO.find((type) => MediaRecorder.isTypeSupported(type)))
export const canRecord = () => !!videoType() && 'captureStream' in HTMLCanvasElement.prototype

/** Play the card once, and give back a video of it. It takes as long as it plays. */
export async function record(canvas: HTMLCanvasElement, draw: (at: number) => void): Promise<Blob> {
  // A video has an even number of pixels each way, and the wide card has not.
  const film = document.createElement('canvas')
  film.width = canvas.width + (canvas.width % 2)
  film.height = canvas.height + (canvas.height % 2)
  const ctx = film.getContext('2d')!
  const shoot = (at: number) => (draw(at), ctx.drawImage(canvas, 0, 0, film.width, film.height))
  shoot(0)
  const stream = film.captureStream(30)
  const type = videoType()!
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 10_000_000 })
  const parts: Blob[] = []
  recorder.ondataavailable = (e) => void (e.data.size && parts.push(e.data))
  const done = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve()
    recorder.onerror = (e) => reject((e as unknown as { error?: Error }).error ?? new Error('MediaRecorder'))
  })
  recorder.start()
  const start = performance.now()
  // Not by animation frames, which stop when the window is covered. The last picture is drawn again and again while it
  // stays: only what is drawn is filmed.
  const timer = setInterval(() => {
    const ms = performance.now() - start
    shoot(clamp(ms / PLAYS))
    if (ms >= PLAYS + STAYS) {
      clearInterval(timer)
      if (recorder.state !== 'inactive') recorder.stop()
    }
  }, 1000 / 30)
  try {
    await done
  } finally {
    clearInterval(timer)
    stream.getTracks().forEach((track) => track.stop())
  }
  return new Blob(parts, { type: type.split(';')[0] })
}
