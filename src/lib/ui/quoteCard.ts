// Shareable quote cards: draws a book passage with its title, author, optional cover and subtle Readahead mark onto a
// crisp high-resolution canvas, ready to save, copy or hand to Android's share sheet.
import logoUrl from '../../assets/logo.png'

export type QuoteThemeId = 'paper' | 'sepia' | 'crimson' | 'midnight' | 'forest' | 'slate' | 'cover'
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

const PREFS_KEY = 'readahead:quoteCard'

const DEFAULT_OPTIONS: QuoteCardOptions = {
  theme: 'paper',
  ratio: 'story',
}

export function loadQuoteOptions(): QuoteCardOptions {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<QuoteCardOptions>
    const theme = QUOTE_THEMES.some((t) => t.id === raw.theme) ? raw.theme! : DEFAULT_OPTIONS.theme
    const ratio = QUOTE_RATIOS.some((r) => r.id === raw.ratio) ? raw.ratio! : DEFAULT_OPTIONS.ratio
    return { theme, ratio }
  } catch {
    return { ...DEFAULT_OPTIONS }
  }
}

export function saveQuoteOptions(opts: QuoteCardOptions): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(opts))
  } catch {
    // Storage full or unavailable.
  }
}

const SERIF = "'Literata', Georgia, 'Times New Roman', serif"
const SANS = "'Atkinson Hyperlegible', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"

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

let logoPromise: Promise<HTMLImageElement | null> | null = null

/** Load the bundled Readahead logo once for drawing on quote cards. */
export function loadLogoImage(): Promise<HTMLImageElement | null> {
  if (!logoPromise) {
    logoPromise = new Promise((resolve) => {
      const img = new Image()
      img.onload = () => resolve(img.naturalWidth > 0 ? img : null)
      img.onerror = () => resolve(null)
      img.src = logoUrl
    })
  }
  return logoPromise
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
function clampLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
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

/** Draw a crisp tiny open-book glyph matching Readahead's icon. */
function drawBookMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.save()
  ctx.translate(x, y)
  const s = size / 24
  ctx.scale(s, s)
  ctx.strokeStyle = color
  ctx.lineWidth = 1.9
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // Left & right pages of an open book
  ctx.beginPath()
  ctx.moveTo(12, 6.5)
  ctx.bezierCurveTo(9.5, 4.8, 6.2, 4.5, 3.5, 5.5)
  ctx.lineTo(3.5, 18.5)
  ctx.bezierCurveTo(6.2, 17.5, 9.5, 17.8, 12, 19.5)
  ctx.bezierCurveTo(14.5, 17.8, 17.8, 17.5, 20.5, 18.5)
  ctx.lineTo(20.5, 5.5)
  ctx.bezierCurveTo(17.8, 4.5, 14.5, 4.8, 12, 6.5)
  ctx.moveTo(12, 6.5)
  ctx.lineTo(12, 19.5)
  ctx.stroke()
  ctx.restore()
}

/** Draw the quote card onto `canvas` at the ratio's native resolution. */
export function renderQuoteCard(
  canvas: HTMLCanvasElement,
  data: QuoteCardData,
  opts: QuoteCardOptions,
  cover: HTMLImageElement | null,
  logo: HTMLImageElement | null = null,
): void {
  const ratio = QUOTE_RATIOS.find((r) => r.id === opts.ratio) ?? QUOTE_RATIOS[0]!
  const useCoverBackdrop = opts.theme === 'cover' && !!cover
  const theme = QUOTE_THEMES.find((t) => t.id === (useCoverBackdrop ? 'cover' : opts.theme === 'cover' ? 'midnight' : opts.theme)) ?? QUOTE_THEMES[0]!

  const W = ratio.width
  const H = ratio.height
  if (canvas.width !== W) canvas.width = W
  if (canvas.height !== H) canvas.height = H

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.save()
  ctx.textBaseline = 'top'

  // 1. Background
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
  }

  const isWide = ratio.id === 'wide'
  const isStory = ratio.id === 'story'

  // Outer frame inset & inner content padding
  const frameInset = Math.round(Math.min(W, H) * (isWide ? 0.055 : 0.048))
  const frameRadius = Math.round(Math.min(W, H) * 0.032)

  // Subtle card surface / hairline frame
  ctx.save()
  roundedRect(ctx, frameInset, frameInset, W - frameInset * 2, H - frameInset * 2, frameRadius)
  if (useCoverBackdrop) {
    ctx.fillStyle = 'rgba(14, 16, 22, 0.42)'
    ctx.fill()
  }
  ctx.strokeStyle = theme.border
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.restore()

  const padX = Math.round(W * (isWide ? 0.095 : 0.11))
  const padTop = Math.round(H * (isStory ? 0.105 : isWide ? 0.105 : 0.095))
  const padBottom = frameInset + Math.round(Math.min(W, H) * (isWide ? 0.055 : 0.055))
  const contentW = W - padX * 2

  // 2. Measure footer (cover thumbnail + title + author, with Readahead badge on the same row)
  const hasThumb = !!cover
  const thumbH = isWide ? 76 : 92
  const thumbW = cover ? Math.round(thumbH * Math.min(0.85, Math.max(0.55, cover.naturalWidth / cover.naturalHeight))) : 62
  const thumbGap = hasThumb ? 24 : 0

  const creditLabel = 'Readahead'
  const creditFontSize = isWide ? 20 : 22
  const creditLogoSize = isWide ? 32 : 36
  const creditGap = 9
  ctx.font = `600 ${creditFontSize}px ${SANS}`
  const creditW = creditLogoSize + creditGap + ctx.measureText(creditLabel).width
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

  // 6. Subtle bottom hairline divider with accent bar
  ctx.save()
  ctx.fillStyle = theme.border
  ctx.fillRect(padX, dividerY, contentW, 1.5)
  ctx.fillStyle = theme.accent
  ctx.globalAlpha = 0.85
  roundedRect(ctx, padX, dividerY - 0.75, 56, 3, 1.5)
  ctx.fill()
  ctx.restore()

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
  const midY = metaY + metaBlockH / 2
  const cx = padX + contentW - creditW
  ctx.save()
  ctx.globalAlpha = theme.dark ? 0.88 : 0.85
  if (logo) {
    ctx.drawImage(logo, cx, midY - creditLogoSize / 2, creditLogoSize, creditLogoSize)
  } else {
    drawBookMark(ctx, cx, midY - creditLogoSize / 2, creditLogoSize, theme.fg)
  }
  ctx.font = `600 ${creditFontSize}px ${SANS}`
  ctx.textBaseline = 'middle'
  ctx.fillStyle = theme.fg
  ctx.globalAlpha = theme.dark ? 0.65 : 0.62
  ctx.fillText(creditLabel, cx + creditLogoSize + creditGap, midY + 1)
  ctx.restore()

  ctx.restore()
}

/** Export the rendered canvas as a PNG Blob. */
export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not render image'))), 'image/png')
  })
}
