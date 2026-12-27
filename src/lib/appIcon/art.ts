// The icons to choose from (Settings → App icon), drawn from the logo. scripts/android-icon.mjs reads this file too, to
// make Android's launcher icons, so it imports nothing.

export const APP_ICONS = ['default', 'rounded', 'mono', 'minimal', 'red', 'custom'] as const
export type AppIconName = (typeof APP_ICONS)[number]

/** The ones drawn here: 'default' is the icon the app was installed with, and 'custom' the reader's own picture. */
export type DrawnIcon = Exclude<AppIconName, 'default' | 'custom'>

export interface Art {
  /** The tile's colour. */
  background: string
  /** What goes on it, inside its own <svg> with `viewBox`. */
  drawing: string
  viewBox: string
  /** How wide the drawing's canvas is, as a part of a tile with the drawing filling what it should of it. */
  canvas: number
}

/** How wide the logo is on its 512 canvas (the open pages, ink wobble included). */
const LOGO = 458 / 512

/** An SVG file's own drawing, without its <svg> element, title and comments. */
export const inner = (svg: string) =>
  svg
    .slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>'))
    .replace(/<title>[\s\S]*?<\/title>|<!--[\s\S]*?-->/g, '')

/** The logo without its grey: the pages behind are white. */
export const blackAndWhite = (svg: string) => svg.replace(/#5c5c5c/g, '#f5f3ee')

/** The same with a black outline around the white pages, which would be lost on a light page without the tile. */
export const outlined = (svg: string) =>
  blackAndWhite(svg).replace(
    '<feMerge>',
    '<feMorphology in="d" operator="dilate" radius="15" result="o"/><feFlood flood-color="#121212"/><feComposite in2="o" operator="in" result="edge"/><feMerge><feMergeNode in="edge"/>',
  )

/** `logo` is the logo's SVG file (icon-bw.svg), `minimal` the notification icon's (icon-notification.svg). */
export function art(name: DrawnIcon, logo: string, minimal: string): Art {
  const whole = { viewBox: '0 0 512 512', canvas: 0.7 / LOGO }
  switch (name) {
    case 'rounded':
      return { ...whole, background: '#ffffff', drawing: inner(logo) }
    case 'mono':
      // On the black tile the white pages frame the open book.
      return { ...whole, background: '#121212', drawing: blackAndWhite(inner(logo)) }
    case 'red':
      return { ...whole, background: '#a4202a', drawing: inner(logo) }
    case 'minimal':
      // Its dark square is the tile. It already has the margin it needs.
      return { background: '#1f1f22', drawing: inner(minimal).replace(/<rect\b[^>]*\/>/, ''), viewBox: '56 79 400 400', canvas: 1 }
  }
}

/** The icon on its rounded tile, `size` pixels square. */
export function tileSvg({ background, drawing, viewBox, canvas }: Art, size = 512) {
  const tile = 480
  const width = tile * canvas
  const at = (512 - width) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}"><rect x="16" y="16" width="${tile}" height="${tile}" rx="108" fill="${background}"/><svg x="${at}" y="${at}" width="${width}" height="${width}" viewBox="${viewBox}">${drawing}</svg></svg>`
}
