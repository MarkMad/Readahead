import { isDark, type ReaderSettings } from '../settings/settings.svelte'
import { fontFaceCSS } from '../settings/fonts'
import { fontOf } from '../settings/ownFonts.svelte'

type TextSettings = Partial<Pick<ReaderSettings, 'lineHeight' | 'paragraphSpacing' | 'indent' | 'align' | 'bookCss'>>

/**
 * CSS injected into the book's iframes so pages use the app's colors and the
 * reader's font settings.
 *
 * Colors are read from the app's CSS variables (src/style.css) so the book
 * always matches the current theme. Books often hard-code a white page and
 * black text, so the overrides are !important. Images and SVGs keep their
 * own colors.
 */
export function bookCSS(
  s: Pick<ReaderSettings, 'font' | 'fontSize'> & TextSettings,
  /** `note`: styling for the footnote panel's own view. `sheet`: the Book theme draws the paper itself (Reader.svelte, .host.sheet), so the page is see-through. `plugins`: CSS that plugins add (plugins/calls.ts, pageCss). */
  opts: { note?: boolean; sheet?: boolean; plugins?: string } = {},
): string {
  const root = getComputedStyle(document.documentElement)
  const bg = root.getPropertyValue('--bg').trim()
  const fg = root.getPropertyValue('--fg').trim()
  const accent = root.getPropertyValue('--accent').trim()
  // The Book theme's paper grain (src/style.css), laid over the page colour (foliate copies the body's background to its own page layer, so the body needs it too); empty for every other theme.
  const grain = root.getPropertyValue('--paper-grain').trim()
  const font = fontOf(s.font)
  const stack = font?.stack
  // A bundled font, or one the reader added, is defined inside the page itself, since a book's pages are documents of their own.
  const faces = font?.bundled ? fontFaceCSS([font.bundled]) : (font?.css ?? '')

  // EPUBs keep footnote text in <aside> elements that the reader is expected
  // to hide from the page; the footnote panel shows them instead. (@namespace
  // has to come first in a stylesheet.)
  // Text spacing. A null setting means "Book": leave the book's own styling alone.
  // The footnote panel keeps the book's spacing so notes stay compact.
  const text = opts.note
    ? ''
    : [
        s.lineHeight != null && `body, body *:not(img):not(svg) { line-height: ${s.lineHeight} !important; }`,
        s.paragraphSpacing != null &&
          `body p { margin-top: 0 !important; margin-bottom: ${s.paragraphSpacing}em !important; }`,
        s.indent != null && `body p { text-indent: ${s.indent}em !important; }`,
        s.align && s.align !== 'book' &&
          `body p, body li, body blockquote, body dd { text-align: ${s.align} !important; }`,
      ]
        .filter(Boolean)
        .join(' ')

  const hideNotes = opts.note
    ? ''
    : `@namespace epub "http://www.idpf.org/2007/ops";
    aside[epub|type~="endnote"], aside[epub|type~="footnote"],
    aside[epub|type~="note"], aside[epub|type~="rearnote"] {
      display: none !important;
    }`

  return `${faces}
    ${hideNotes}
    html {
      color-scheme: ${isDark(bg) ? 'dark' : 'light'};
      font-size: ${s.fontSize}px !important;
      /* For the page footnotes set in the page (footnoteSpace.ts), so they change colour with the theme. */
      --ra-fg: ${fg}; --ra-bg: ${bg}; --ra-accent: ${accent};
    }
    html, body {
      background: ${opts.sheet ? 'transparent' : bg} !important;
      color: ${fg} !important;
    }
    ${grain && !opts.sheet ? `html, body { background-image: ${grain} !important; }` : ''}
    body { font-size: 1rem !important; }
    ${text}
    ${
      stack
        ? `/* Keep code in its own font; everything else uses the chosen one. */
    body, body *:not(pre):not(code):not(kbd):not(samp):not(tt) {
      font-family: ${stack} !important;
    }`
        : ''
    }
    /* Text elements inherit the page color instead of the book's hard-coded one. */
    body *:not(img):not(svg):not(svg *):not(video) {
      color: inherit !important;
      background-color: transparent !important;
      border-color: color-mix(in srgb, ${fg} 25%, transparent) !important;
    }
    a, a * {
      color: ${accent} !important;
    }
    ::selection {
      background: color-mix(in srgb, ${accent} 35%, transparent);
    }
    ${opts.plugins ?? ''}
    /* The reader's own CSS comes last, so it wins over everything above (add !important to beat the theme). */
    ${opts.note ? '' : (s.bookCss ?? '')}
  `
}

/** Calls `apply` again whenever the OS switches between light and dark. */
export function onThemeChange(apply: () => void): () => void {
  const mq = matchMedia('(prefers-color-scheme: dark)')
  mq.addEventListener('change', apply)
  return () => mq.removeEventListener('change', apply)
}
