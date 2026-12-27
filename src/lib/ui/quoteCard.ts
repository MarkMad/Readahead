// Shareable quote cards: draws a book passage with its title, author, optional cover and subtle Readahead mark onto a
// crisp high-resolution canvas, ready to save, copy or hand to Android's share sheet.
export type QuoteThemeId = 'paper' | 'sepia' | 'crimson' | 'midnight' | 'forest' | 'slate' | 'book' | 'cover'
export type QuoteRatioId = 'square' | 'portrait' | 'story' | 'wide'

export interface QuoteCardData {
  text: string
  title: string
  author?: string
  coverUrl?: string | null
}

export interface QuoteCardOptions {
  theme: QuoteThemeId
  ratio: QuoteRatioId
}

export interface QuoteTheme {
  id: QuoteThemeId
  bg: [string, string]
  fg: string
  muted: string
  accent: string
  border: string
  dark: boolean
  /** Printed-page look: paper grain, aged edges, a ruled frame and a fleuron. */
  page?: boolean
}

export const QUOTE_THEMES: QuoteTheme[] = [
  {
    id: 'paper',
    bg: ['#faf6ee', '#efe7d8'],
    fg: '#1f1b16',
    muted: '#6c6257',
    accent: '#a4202a',
    border: 'rgba(31, 27, 22, 0.09)',
    dark: false,
  },
  {
    id: 'sepia',
    bg: ['#f0e3ca', '#e3cfa9'],
    fg: '#342518',
    muted: '#735d47',
    accent: '#9b4228',
    border: 'rgba(52, 37, 24, 0.11)',
    dark: false,
  },
  {
    id: 'crimson',
    bg: ['#961c26', '#540d14'],
    fg: '#fbf5ec',
    muted: 'rgba(251, 245, 236, 0.72)',
    accent: '#f2cc88',
    border: 'rgba(255, 242, 234, 0.14)',
    dark: true,
  },
  {
    id: 'midnight',
    bg: ['#181b26', '#0d0f17'],
    fg: '#f3efe6',
    muted: '#9d978c',
    accent: '#dfb870',
    border: 'rgba(255, 255, 255, 0.09)',
    dark: true,
  },
  {
    id: 'forest',
    bg: ['#15251f', '#0b1612'],
    fg: '#ebf2ec',
    muted: '#8da69a',
    accent: '#8bc79f',
    border: 'rgba(255, 255, 255, 0.09)',
    dark: true,
  },
  {
    id: 'slate',
    bg: ['#1d283b', '#0f1726'],
    fg: '#f1f5f9',
    muted: '#94a3b8',
    accent: '#7cc4fa',
    border: 'rgba(255, 255, 255, 0.09)',
    dark: true,
  },
  {
    id: 'book',
    bg: ['#f3ead6', '#e6d9bb'],
    fg: '#2b2118',
    muted: '#76654f',
    accent: '#8a3324',
    border: 'rgba(60, 40, 20, 0.34)',
    dark: false,
    page: true,
  },
  {
    id: 'cover',
    bg: ['#181b26', '#0d0f17'],
    fg: '#f7f5f0',
    muted: 'rgba(247, 245, 240, 0.74)',
    accent: '#f0ce89',
    border: 'rgba(255, 255, 255, 0.16)',
    dark: true,
  },
]

export const QUOTE_RATIOS: { id: QuoteRatioId; width: number; height: number }[] = [
  { id: 'story', width: 1080, height: 1920 },
  { id: 'portrait', width: 1080, height: 1350 },
  { id: 'square', width: 1080, height: 1080 },
  { id: 'wide', width: 1200, height: 675 },
]

/** Where the choices are kept: a kind of card has its own. */
const PREFS_KEY = 'readahead:quoteCard'

const DEFAULT_OPTIONS: QuoteCardOptions = {
  theme: 'paper',
  ratio: 'story',
}

export function loadQuoteOptions(key = PREFS_KEY, usual = DEFAULT_OPTIONS): QuoteCardOptions {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<QuoteCardOptions>
    const theme = QUOTE_THEMES.some((t) => t.id === raw.theme) ? raw.theme! : usual.theme
    const ratio = QUOTE_RATIOS.some((r) => r.id === raw.ratio) ? raw.ratio! : usual.ratio
    return { theme, ratio }
  } catch {
    return { ...usual }
  }
}

export function saveQuoteOptions(opts: QuoteCardOptions, key = PREFS_KEY): void {
  try {
    localStorage.setItem(key, JSON.stringify(opts))
  } catch {
    // Storage full or unavailable.
  }
}

export const SERIF = "'Literata', Georgia, 'Times New Roman', serif"
export const SANS = "'Atkinson Hyperlegible', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"

/** Fetch a cover URL into a same-origin bitmap/image so drawing it never taints the canvas. */
export async function loadCoverImage(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return null
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    const objUrl = URL.createObjectURL(blob)
    try {
      const img = new Image()
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('Cover decode failed'))
        img.src = objUrl
      })
      return img.naturalWidth > 0 ? img : null
    } finally {
      URL.revokeObjectURL(objUrl)
    }
  } catch {
    return null
  }
}

/** Ensure bundled fonts used on the card are ready before measuring text. */
export async function readyCardFonts(): Promise<void> {
  try {
    await Promise.allSettled([
      document.fonts.load(`400 40px Literata`),
      document.fonts.load(`600 28px "Atkinson Hyperlegible"`),
      document.fonts.load(`400 24px "Atkinson Hyperlegible"`),
      document.fonts.ready,
    ])
  } catch {
    // System fallbacks are fine.
  }
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

interface WrappedParagraph {
  lines: string[]
}

/** Break a single token that exceeds `maxWidth` into character chunks. */
function breakLongWord(ctx: CanvasRenderingContext2D, word: string, maxWidth: number): string[] {
  const parts: string[] = []
  let cur = ''
  for (const ch of word) {
    const next = cur + ch
    if (cur && ctx.measureText(next).width > maxWidth) {
      parts.push(cur)
      cur = ch
    } else {
      cur = next
    }
  }
  if (cur) parts.push(cur)
  return parts
}

/** Wrap text preserving explicit paragraph breaks (and splitting single-line dialogue turns); `splitWord` is true if any word had to be broken mid-word. */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): { paragraphs: WrappedParagraph[]; splitWord: boolean } {
  let normalized = text.replace(/\r\n?/g, '\n')
  // If a source flattened paragraphs onto one line (e.g. a PDF text layer), move new dialogue turns onto their own line.
  if (!normalized.includes('\n')) {
    normalized = normalized
      .replace(/([.!?…»”"])[ \t\u00a0]+(?=[—–―][ \t\u00a0]+[\p{Lu}«"“„])/gu, '$1\n')
      .replace(/([.!?…][”"])[ \t\u00a0]+(?=[“"][\p{Lu}])/gu, '$1\n')
  }
  const rawParagraphs = normalized
    .split(/\n+/)
    .map((p) => p.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter(Boolean)

  const out: WrappedParagraph[] = []
  let splitWord = false
  for (const para of rawParagraphs) {
    const words = para.split(' ')
    const lines: string[] = []
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate
      } else if (!line) {
        splitWord = true
        const chunks = breakLongWord(ctx, word, maxWidth)
        lines.push(...chunks.slice(0, -1))
        line = chunks[chunks.length - 1] ?? ''
      } else {
        lines.push(line)
        if (ctx.measureText(word).width <= maxWidth) {
          line = word
        } else {
          splitWord = true
          const chunks = breakLongWord(ctx, word, maxWidth)
          lines.push(...chunks.slice(0, -1))
          line = chunks[chunks.length - 1] ?? ''
        }
      }
    }
    if (line) lines.push(line)
    if (lines.length) out.push({ lines })
  }
  return { paragraphs: out, splitWord }
}

function measureParagraphs(paragraphs: WrappedParagraph[], fontSize: number): { height: number; lineHeight: number; paraGap: number } {
  const mult = fontSize >= 76 ? 1.26 : fontSize >= 56 ? 1.32 : fontSize >= 42 ? 1.38 : 1.42
  const lineHeight = fontSize * mult
  const isDialogue = paragraphs.length > 1 && paragraphs.some((p) => /^[—–―\-«"“„]/.test(p.lines[0] ?? ''))
  const paraGap = fontSize * (isDialogue ? 0.28 : 0.44)
  const lineCount = paragraphs.reduce((sum, p) => sum + p.lines.length, 0)
  const gaps = Math.max(0, paragraphs.length - 1) * paraGap
  return { height: lineCount * lineHeight + gaps, lineHeight, paraGap }
}

/** Fit text to `maxWidth × maxHeight` via binary search, returning the best size and wrapped lines (truncated with … if needed). */
function fitQuote(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxHeight: number,
  minSize: number,
  maxSize: number,
): { fontSize: number; lineHeight: number; paraGap: number; paragraphs: WrappedParagraph[]; height: number } {
  let lo = minSize
  let hi = maxSize
  let best = minSize
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2)
    ctx.font = `400 ${mid}px ${SERIF}`
    const { paragraphs, splitWord } = wrapText(ctx, text, maxWidth)
    const { height } = measureParagraphs(paragraphs, mid)
    if (!splitWord && height <= maxHeight) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }

  ctx.font = `400 ${best}px ${SERIF}`
  const { paragraphs } = wrapText(ctx, text, maxWidth)
  let metrics = measureParagraphs(paragraphs, best)

  // If even the smallest size overflows (very long highlight), trim cleanly with an ellipsis.
  if (metrics.height > maxHeight) {
    const trimmed: WrappedParagraph[] = []
    let used = 0
    for (let pi = 0; pi < paragraphs.length; pi++) {
      const gap = trimmed.length ? metrics.paraGap : 0
      const kept: string[] = []
      for (const line of paragraphs[pi]!.lines) {
        const nextH = used + (kept.length === 0 ? gap : 0) + metrics.lineHeight
        if (nextH > maxHeight) break
        used = nextH
        kept.push(line)
      }
      if (kept.length) trimmed.push({ lines: kept })
      if (kept.length < paragraphs[pi]!.lines.length) break
    }
    if (!trimmed.length) trimmed.push({ lines: ['…'] })
    const lastPara = trimmed[trimmed.length - 1]!
    let last = lastPara.lines[lastPara.lines.length - 1]!.replace(/[\s.,;:!?—–-]+$/, '')
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd()
    }
    lastPara.lines[lastPara.lines.length - 1] = `${last}…`
    metrics = measureParagraphs(trimmed, best)
    return { fontSize: best, ...metrics, paragraphs: trimmed }
  }

  return { fontSize: best, ...metrics, paragraphs }
}

/** Wrap a short label (title/author) to at most `maxLines` lines, adding an ellipsis if truncated. */
export function clampLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const wrapped = wrapText(ctx, clean, maxWidth).paragraphs.flatMap((p) => p.lines)
  if (wrapped.length <= maxLines) return wrapped
  const kept = wrapped.slice(0, maxLines)
  let last = kept[maxLines - 1]!.trimEnd()
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
    last = last.slice(0, -1).trimEnd()
  }
  kept[maxLines - 1] = `${last}…`
  return kept
}

// The Readahead notification icon (icon-notification.svg, viewBox 56 79 400 400) without its background square:
// the open book and its two eyes, drawn in one colour so it follows the card's text colour.
const LOGO_PAGES = [
  new Path2D('M134 148L256 194L378 148L394 308L256 366L118 308Z'),
  new Path2D('M96 190L82 342L256 410L430 342L416 190'),
]
const LOGO_SEAM = new Path2D('M256 308V366')
const LOGO_EYES = new Path2D(
  'M152 252C163 224 186 204 206 204C231 204 249 226 250 252C249 279 231 297 206 297C184 297 163 280 152 252Z' +
    'M205 211C213 218 216 234 215 252C215 270 212 285 205 292C197 285 194 270 194 252C194 234 197 218 205 211Z' +
    'M360 252C349 224 326 204 306 204C281 204 263 226 262 252C263 279 281 297 306 297C328 297 349 280 360 252Z' +
    'M307 211C299 218 296 234 297 252C297 270 300 285 307 292C315 285 318 270 318 252C318 234 315 218 307 211Z',
)

/** Draw the Readahead mark in `color`, filling the `size` square at x, y. */
function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 400, size / 400)
  ctx.translate(-56, -79)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 18
  for (const page of LOGO_PAGES) ctx.stroke(page)
  ctx.lineWidth = 12
  ctx.stroke(LOGO_SEAM)
  ctx.fill(LOGO_EYES, 'evenodd')
  ctx.restore()
}

const CREDIT = 'Readahead'
const creditFont = (isWide: boolean) => `600 ${isWide ? 20 : 22}px ${SANS}`
const creditLogo = (isWide: boolean) => (isWide ? 32 : 36)
const CREDIT_GAP = 9

/** How wide the Readahead mark with its name is. */
export function creditWidth(ctx: CanvasRenderingContext2D, isWide: boolean): number {
  ctx.font = creditFont(isWide)
  return creditLogo(isWide) + CREDIT_GAP + ctx.measureText(CREDIT).width
}

/** The Readahead mark with its name, ending at `right`, its middle at `midY`. */
export function drawCredit(ctx: CanvasRenderingContext2D, theme: QuoteTheme, right: number, midY: number, isWide: boolean) {
  const x = right - creditWidth(ctx, isWide)
  const size = creditLogo(isWide)
  ctx.save()
  ctx.globalAlpha = theme.dark ? 0.88 : 0.85
  drawLogo(ctx, x, midY - size / 2, size, theme.fg)
  ctx.font = creditFont(isWide)
  ctx.textBaseline = 'middle'
  ctx.fillStyle = theme.fg
  ctx.globalAlpha = theme.dark ? 0.65 : 0.62
  ctx.fillText(CREDIT, x + size + CREDIT_GAP, midY + 1)
  ctx.restore()
}

/** A small seeded random generator, so the paper grain is the same every time the card is drawn. */
function seededRandom(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Paper grain, a few fibres and aged, darker edges, drawn over the page colour. */
function drawPaper(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const rand = seededRandom(1847)
  ctx.save()
  // Speckle: tiny warm and dark flecks.
  const flecks = Math.round((W * H) / 420)
  for (let i = 0; i < flecks; i++) {
    const x = rand() * W
    const y = rand() * H
    const r = 0.6 + rand() * 1.5
    ctx.fillStyle = rand() < 0.7 ? `rgba(92, 64, 30, ${0.025 + rand() * 0.05})` : `rgba(255, 252, 240, ${0.05 + rand() * 0.1})`
    ctx.fillRect(x, y, r, r)
  }
  // Fibres: short, faint, curved strokes.
  ctx.lineWidth = 1
  ctx.lineCap = 'round'
  for (let i = 0; i < Math.round((W * H) / 9000); i++) {
    const x = rand() * W
    const y = rand() * H
    const len = 10 + rand() * 26
    const ang = rand() * Math.PI * 2
    ctx.strokeStyle = `rgba(110, 80, 40, ${0.04 + rand() * 0.05})`
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(x + Math.cos(ang) * len * 0.5 + rand() * 6, y + Math.sin(ang) * len * 0.5 + rand() * 6, x + Math.cos(ang) * len, y + Math.sin(ang) * len)
    ctx.stroke()
  }
  // Aged edges: the page darkens and yellows towards its borders.
  const edge = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.38, W / 2, H / 2, Math.hypot(W, H) * 0.56)
  edge.addColorStop(0, 'rgba(120, 80, 30, 0)')
  edge.addColorStop(1, 'rgba(120, 80, 30, 0.26)')
  ctx.fillStyle = edge
  ctx.fillRect(0, 0, W, H)
  ctx.restore()
}

/** A printer's flower between two short rules, centred at cx. */
function drawFleuron(ctx: CanvasRenderingContext2D, cx: number, y: number, width: number, color: string) {
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 1.5
  const gap = 26
  ctx.beginPath()
  ctx.moveTo(cx - width / 2, y)
  ctx.lineTo(cx - gap, y)
  ctx.moveTo(cx + gap, y)
  ctx.lineTo(cx + width / 2, y)
  ctx.stroke()
  // Diamond with a dot on each side.
  ctx.beginPath()
  ctx.moveTo(cx, y - 8)
  ctx.lineTo(cx + 8, y)
  ctx.lineTo(cx, y + 8)
  ctx.lineTo(cx - 8, y)
  ctx.closePath()
  ctx.fill()
  for (const dx of [-17, 17]) {
    ctx.beginPath()
    ctx.arc(cx + dx, y, 2.2, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** The card's background and its frame. Returns how far in the frame is. */
export function drawBackdrop(ctx: CanvasRenderingContext2D, theme: QuoteTheme, W: number, H: number, cover: HTMLImageElement | null = null): number {
  const isWide = W > H
  const useCoverBackdrop = theme.id === 'cover'
  if (useCoverBackdrop && cover) {
    // Zoomed, softly blurred cover filling the whole frame
    const scale = Math.max(W / cover.naturalWidth, H / cover.naturalHeight) * 1.15
    const dw = cover.naturalWidth * scale
    const dh = cover.naturalHeight * scale
    ctx.save()
    ctx.filter = 'blur(38px) saturate(1.15)'
    ctx.drawImage(cover, (W - dw) / 2, (H - dh) / 2, dw, dh)
    ctx.restore()

    // Rich editorial scrim so typography stays effortlessly legible over any cover
    const scrim = ctx.createLinearGradient(0, 0, 0, H)
    scrim.addColorStop(0, 'rgba(10, 12, 18, 0.56)')
    scrim.addColorStop(0.5, 'rgba(10, 12, 18, 0.68)')
    scrim.addColorStop(1, 'rgba(8, 10, 15, 0.82)')
    ctx.fillStyle = scrim
    ctx.fillRect(0, 0, W, H)
  } else {
    const grad = ctx.createLinearGradient(0, 0, W * 0.25, H)
    grad.addColorStop(0, theme.bg[0])
    grad.addColorStop(1, theme.bg[1])
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, W, H)

    // Subtle warm/cool radial glow for depth
    const glow = ctx.createRadialGradient(W * 0.2, H * 0.16, 0, W * 0.2, H * 0.16, Math.max(W, H) * 0.75)
    glow.addColorStop(0, theme.dark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(255, 255, 255, 0.45)')
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, W, H)

    if (theme.page) drawPaper(ctx, W, H)
  }

  const frameInset = Math.round(Math.min(W, H) * (isWide ? 0.055 : 0.048))
  const frameRadius = Math.round(Math.min(W, H) * 0.032)

  // Subtle card surface / hairline frame (a printed page gets a square double rule instead)
  ctx.save()
  if (theme.page && !useCoverBackdrop) {
    ctx.strokeStyle = theme.border
    ctx.lineWidth = 3
    ctx.strokeRect(frameInset, frameInset, W - frameInset * 2, H - frameInset * 2)
    ctx.lineWidth = 1.25
    const inner = frameInset + 12
    ctx.strokeRect(inner, inner, W - inner * 2, H - inner * 2)
  } else {
    roundedRect(ctx, frameInset, frameInset, W - frameInset * 2, H - frameInset * 2, frameRadius)
    if (useCoverBackdrop) {
      ctx.fillStyle = 'rgba(14, 16, 22, 0.42)'
      ctx.fill()
    }
    ctx.strokeStyle = theme.border
    ctx.lineWidth = 2
    ctx.stroke()
  }
  ctx.restore()
  return frameInset
}

/** Draw the quote card onto `canvas` at the ratio's native resolution. */
export function renderQuoteCard(
  canvas: HTMLCanvasElement,
  data: QuoteCardData,
  opts: QuoteCardOptions,
  cover: HTMLImageElement | null,
): void {
  const ratio = QUOTE_RATIOS.find((r) => r.id === opts.ratio) ?? QUOTE_RATIOS[0]!
  const theme = QUOTE_THEMES.find((t) => t.id === (opts.theme === 'cover' && !cover ? 'midnight' : opts.theme)) ?? QUOTE_THEMES[0]!

  const W = ratio.width
  const H = ratio.height
  if (canvas.width !== W) canvas.width = W
  if (canvas.height !== H) canvas.height = H

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.save()
  ctx.textBaseline = 'top'

  const isWide = ratio.id === 'wide'
  const isStory = ratio.id === 'story'
  const frameInset = drawBackdrop(ctx, theme, W, H, cover)

  const padX = Math.round(W * (isWide ? 0.095 : 0.11))
  const padTop = Math.round(H * (isStory ? 0.105 : isWide ? 0.105 : 0.095))
  const padBottom = frameInset + Math.round(Math.min(W, H) * (isWide ? 0.055 : 0.055))
  const contentW = W - padX * 2

  // 2. Measure footer (cover thumbnail + title + author, with Readahead badge on the same row)
  const hasThumb = !!cover
  const thumbH = isWide ? 76 : 92
  const thumbW = cover ? Math.round(thumbH * Math.min(0.85, Math.max(0.55, cover.naturalWidth / cover.naturalHeight))) : 62
  const thumbGap = hasThumb ? 24 : 0

  const creditLogoSize = isWide ? 32 : 36
  const creditW = creditWidth(ctx, isWide)
  const creditMargin = 28
  const metaW = Math.max(160, contentW - (hasThumb ? thumbW + thumbGap : 0) - creditW - creditMargin)

  const titleSize = isWide ? 24 : 28
  const authorSize = isWide ? 20 : 23
  ctx.font = `600 ${titleSize}px ${SANS}`
  const titleLines = clampLines(ctx, data.title, metaW, 2)
  ctx.font = `400 ${authorSize}px ${SANS}`
  const authorLines = data.author ? clampLines(ctx, data.author, metaW, 1) : []

  const titleLineH = titleSize * 1.28
  const authorLineH = authorSize * 1.3
  const metaTextH = titleLines.length * titleLineH + (authorLines.length ? 6 + authorLines.length * authorLineH : 0)
  const metaBlockH = Math.max(hasThumb ? thumbH : 0, metaTextH, creditLogoSize)

  // Pin the attribution footer to the bottom of the card, with a subtle divider above it
  const dividerGapTop = isWide ? 28 : 40
  const dividerGapBottom = isWide ? 22 : 30
  const metaY = H - padBottom - metaBlockH
  const dividerY = metaY - dividerGapBottom - 2

  // Available vertical zone for the opening mark + quote, above the pinned bottom bar
  const quoteZoneTop = padTop
  const quoteZoneBottom = dividerY - dividerGapTop
  const quoteZoneH = Math.max(120, quoteZoneBottom - quoteZoneTop)

  // 3. Auto-expand quote font size to fill the quote zone cleanly without mid-word breaks
  const maxFont = isWide ? 72 : isStory ? 116 : ratio.id === 'portrait' ? 96 : 88
  const minFont = isWide ? 23 : 26
  const estMarkAdvance = isWide ? 56 : 74
  const maxQuoteH = Math.max(96, quoteZoneH - estMarkAdvance)
  const fitted = fitQuote(ctx, data.text, contentW, maxQuoteH, minFont, maxFont)

  const markSize = Math.round(Math.min(isWide ? 116 : 152, Math.max(isWide ? 82 : 104, fitted.fontSize * 1.85)))
  const markAdvance = Math.min(estMarkAdvance, Math.round(markSize * 0.5))

  // Vertically center the opening mark + quote inside the space above the pinned footer
  const quoteBlockH = markAdvance + fitted.height
  const startY = quoteZoneTop + Math.max(0, Math.round((quoteZoneH - quoteBlockH) / 2))

  // 4. Draw opening quotation mark
  ctx.save()
  ctx.font = `700 ${markSize}px ${SERIF}`
  ctx.fillStyle = theme.accent
  ctx.globalAlpha = theme.dark ? 0.85 : 0.72
  ctx.fillText('“', padX - Math.round(markSize * 0.06), startY - Math.round(markSize * 0.16))
  ctx.restore()

  // 5. Draw quote text
  ctx.fillStyle = theme.fg
  ctx.font = `400 ${fitted.fontSize}px ${SERIF}`
  let y = startY + markAdvance
  for (let pi = 0; pi < fitted.paragraphs.length; pi++) {
    for (const line of fitted.paragraphs[pi]!.lines) {
      ctx.fillText(line, padX, y)
      y += fitted.lineHeight
    }
    if (pi < fitted.paragraphs.length - 1) y += fitted.paraGap
  }

  // 6. Subtle bottom hairline divider with accent bar (a fleuron on a printed page)
  if (theme.page) {
    drawFleuron(ctx, W / 2, dividerY, Math.min(contentW, 360), theme.accent)
  } else {
    ctx.save()
    ctx.fillStyle = theme.border
    ctx.fillRect(padX, dividerY, contentW, 1.5)
    ctx.fillStyle = theme.accent
    ctx.globalAlpha = 0.85
    roundedRect(ctx, padX, dividerY - 0.75, 56, 3, 1.5)
    ctx.fill()
    ctx.restore()
  }

  // 7. Attribution block pinned to the bottom (optional mini cover + title + author)
  if (hasThumb && cover) {
    const ty = metaY + Math.round((metaBlockH - thumbH) / 2)
    ctx.save()
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)'
    ctx.shadowBlur = 16
    ctx.shadowOffsetY = 5
    roundedRect(ctx, padX, ty, thumbW, thumbH, 8)
    ctx.fillStyle = theme.dark ? '#111' : '#fff'
    ctx.fill()
    ctx.restore()

    ctx.save()
    roundedRect(ctx, padX, ty, thumbW, thumbH, 8)
    ctx.clip()
    // Object-fit: cover
    const cs = Math.max(thumbW / cover.naturalWidth, thumbH / cover.naturalHeight)
    const cw = cover.naturalWidth * cs
    const ch = cover.naturalHeight * cs
    ctx.drawImage(cover, padX + (thumbW - cw) / 2, ty + (thumbH - ch) / 2, cw, ch)
    ctx.restore()

    // Crisp hairline around cover
    ctx.save()
    roundedRect(ctx, padX, ty, thumbW, thumbH, 8)
    ctx.strokeStyle = theme.dark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.1)'
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.restore()
  }

  const textX = padX + (hasThumb ? thumbW + thumbGap : 0)
  let ty = metaY + Math.round((metaBlockH - metaTextH) / 2)
  ctx.fillStyle = theme.fg
  ctx.font = `600 ${titleSize}px ${SANS}`
  for (const line of titleLines) {
    ctx.fillText(line, textX, ty)
    ty += titleLineH
  }
  if (authorLines.length) {
    ty += 6
    ctx.fillStyle = theme.muted
    ctx.font = `400 ${authorSize}px ${SANS}`
    for (const line of authorLines) {
      ctx.fillText(line, textX, ty)
      ty += authorLineH
    }
  }

  // 8. Readahead icon & wordmark aligned on the same row as the cover and title
  drawCredit(ctx, theme, padX + contentW, metaY + metaBlockH / 2, isWide)

  ctx.restore()
}

/** Export the rendered canvas as a PNG Blob. */
export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not render image'))), 'image/png')
  })
}
