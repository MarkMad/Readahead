import { titleHue } from '../library/library'

// An article's cover: the picture the page shows for itself (or its title on a color), with the website's logo in the
// corner, so that it can be told on the shelf where it is from.

const [W, H] = [800, 1200]

/** Load a picture to draw. Null for one the browser cannot read. */
export async function drawable(bytes: Uint8Array, mime: string): Promise<HTMLImageElement | null> {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Where a page's own logos are, the best first. */
export function logosOf(doc: Document, url: string): string[] {
  const found: { at: string; size: number }[] = []
  for (const link of doc.querySelectorAll('link[rel][href]')) {
    const rel = link.getAttribute('rel')!.toLowerCase()
    // The one made for a phone's home screen is whole and in color; a mask is a bare shape.
    if (!/(^|\s)(icon|apple-touch-icon(-precomposed)?)(\s|$)/.test(rel) || rel.includes('mask')) continue
    const apple = rel.includes('apple')
    const size = Math.min(512, parseInt(link.getAttribute('sizes') ?? '') || (apple ? 180 : 32))
    try {
      found.push({ at: new URL(link.getAttribute('href')!, url).href, size: size + (apple ? 1000 : 0) })
    } catch {
      /* Not an address. */
    }
  }
  const own = new URL('/favicon.ico', url).href
  return [...new Set([...found.sort((a, b) => b.size - a.size).map((f) => f.at), own])].filter((at) => /^https?:/.test(at)).slice(0, 4)
}

/** Break a title into lines that fit. */
function linesOf(g: CanvasRenderingContext2D, text: string, width: number, most: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word
    if (line && g.measureText(longer).width > width) {
      lines.push(line)
      line = word
    } else line = longer
  }
  lines.push(line)
  return lines.length > most ? [...lines.slice(0, most - 1), `${lines[most - 1]}…`] : lines
}

/** Whether nothing of an icon would show on white: it is empty, or white itself. */
export function isBlank(img: HTMLImageElement): boolean {
  const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
  const g = canvas.getContext('2d', { willReadFrequently: true })
  if (!g) return false
  g.fillStyle = '#fff'
  g.fillRect(0, 0, 32, 32)
  g.drawImage(img, 0, 0, 32, 32)
  let seen = 0
  try {
    const { data } = g.getImageData(0, 0, 32, 32)
    for (let i = 0; i < data.length; i += 4) if (Math.min(data[i]!, data[i + 1]!, data[i + 2]!) < 215) seen++
  } catch {
    // The browser does not let it be read back.
    return false
  }
  return seen < 10
}

/** Whether an icon is painted up to its corners. */
function isSolid(img: HTMLImageElement): boolean {
  const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
  const g = canvas.getContext('2d', { willReadFrequently: true })
  if (!g || img.naturalWidth !== img.naturalHeight) return false
  g.drawImage(img, 0, 0, 32, 32)
  return [[1, 1], [30, 1], [1, 30], [30, 30]].every(([x, y]) => g.getImageData(x!, y!, 1, 1).data[3]! > 240)
}

export async function drawCover(picture: HTMLImageElement | null, logo: HTMLImageElement | null, title: string, site: string): Promise<Uint8Array | null> {
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H })
  const g = canvas.getContext('2d')
  if (!g) return null
  g.imageSmoothingQuality = 'high'
  if (picture) {
    const [w, h] = [picture.naturalWidth || W, picture.naturalHeight || H]
    const by = Math.max(W / w, H / h)
    // Behind a picture with see-through parts.
    g.fillStyle = '#fff'
    g.fillRect(0, 0, W, H)
    g.drawImage(picture, (W - w * by) / 2, (H - h * by) / 2, w * by, h * by)
  } else {
    const hue = titleHue(title)
    const back = g.createLinearGradient(0, 0, W * 0.4, H)
    back.addColorStop(0, `hsl(${hue} 42% 40%)`)
    back.addColorStop(1, `hsl(${hue} 46% 27%)`)
    g.fillStyle = back
    g.fillRect(0, 0, W, H)
    g.fillStyle = '#fff'
    g.textAlign = 'center'
    g.font = '600 76px Georgia, "Noto Serif", serif'
    const lines = linesOf(g, title, W - 140, 9)
    lines.forEach((l, i) => g.fillText(l, W / 2, 480 + (i - (lines.length - 1) / 2) * 96, W - 100))
  }

  // Large enough to be known on a small shelf.
  const size = 260
  const edge = 40
  // An icon with a background of its own fills the corner; a bare shape gets some room around it.
  const room = logo && isSolid(logo) ? 0 : 30
  const [x, y] = [W - size - edge, H - size - edge]
  g.save()
  g.shadowColor = 'rgb(0 0 0 / 0.35)'
  g.shadowBlur = 28
  g.shadowOffsetY = 6
  g.fillStyle = '#fff'
  g.beginPath()
  g.roundRect(x, y, size, size, 56)
  g.fill()
  g.restore()
  if (logo) {
    const [w, h] = [logo.naturalWidth || 100, logo.naturalHeight || 100]
    const by = (size - room * 2) / Math.max(w, h)
    // A small one stays sharp in its squares rather than smeared.
    g.imageSmoothingEnabled = by < 4
    g.beginPath()
    g.roundRect(x + room, y + room, size - room * 2, size - room * 2, room ? 24 : 56)
    g.clip()
    g.drawImage(logo, x + (size - w * by) / 2, y + (size - h * by) / 2, w * by, h * by)
  } else {
    g.fillStyle = '#222'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = '700 150px system-ui, sans-serif'
    g.fillText([...site][0]?.toUpperCase() ?? '', x + size / 2, y + size / 2 + 8)
  }
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88))
  return blob && new Uint8Array(await blob.arrayBuffer())
}
