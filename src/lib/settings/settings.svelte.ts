import { t } from '../i18n'
import { APP_ICONS, type AppIconName } from '../appIcon/art'
/** Reader preferences, saved in localStorage and shared by the whole app. */

import { isMobile } from '../platform/platform'
import { ALOUD_COLOR } from '../reader/aloudMark'
import { FOOTER_ITEMS, FOOTER_LINES, type FooterItem, type FooterLine } from '../reader/footerItems'
import { AUTO_PACE } from '../reader/autoPace'
import { USUAL_ZONES, cleanZones, type TapZones } from '../reader/tapZones'

export type ThemeName =
  | 'system' | 'light' | 'dark' | 'sepia' | 'book' | 'paper' | 'mint' | 'solarized-light'
  | 'solarized-dark' | 'nord' | 'gruvbox' | 'dracula' | 'midnight' | 'black' | 'forest' | 'amber'
  | 'custom'
/** The three colors a custom theme is made of; the muted gray is mixed from them. */
export interface CustomColors { bg: string; fg: string; accent: string }
export type FontName =
  | 'book' | 'serif' | 'sans' | 'mono'
  | 'literata' | 'source-serif' | 'lora' | 'atkinson' | 'opendyslexic'
  /** One the reader added, by its family (ownFonts.svelte.ts). */
  | `own:${string}`
/** The tags over the books: on one line that scrolls sideways, on several, or behind a button. */
export const TAG_VIEWS = ['line', 'wrap', 'collapsed'] as const
export type TagView = (typeof TAG_VIEWS)[number]

export type LayoutName = 'scroll' | 'single' | 'double'
export type AlignName = 'book' | 'left' | 'justify'
export type HighlightStyleName = 'highlight' | 'underline' | 'squiggly'

/** A search engine or translator that the reader added: its address has %s where the words go (lookup.ts). */
export interface OwnEngine {
  id: string
  name: string
  url: string
}

export interface ReaderSettings {
  theme: ThemeName
  /** The light and the dark theme picked last, which `toggleTheme` switches between. */
  lightTheme: ThemeName
  darkTheme: ThemeName
  /** The colors of the "custom" theme; null until the reader first picks it. */
  customTheme: CustomColors | null
  /** The reader's own CSS, for the pages of the book. */
  bookCss: string
  /** The reader's own CSS, for the app itself. */
  appCss: string
  /** The icon of the window or of the app on the home screen (appIcon/appIcon.svelte.ts). */
  appIcon: AppIconName
  font: FontName
  /** Base text size in px. */
  fontSize: number
  layout: LayoutName
  /** Page margins, from MARGIN_MIN (almost none) to MARGIN_MAX (large). Named `margins` so values saved on the old 0-6 scale are ignored. */
  margins: number
  /** The reader moved the margin slider; until then a phone uses the minimum (see `load`). */
  marginsChosen: boolean
  // Text spacing. null means "Book": leave the book's own styling alone.
  /** Space between lines, as a multiple of the font size. */
  lineHeight: number | null
  /** Space after each paragraph, in em. */
  paragraphSpacing: number | null
  /** First-line indent of each paragraph, in em. */
  indent: number | null
  align: AlignName
  /** The shades of the five highlight colours, in order. A highlight stores which of the five it is, not its shade. */
  highlightColors: string[]
  /** The style the highlight toolbar starts with. */
  highlightStyle: HighlightStyleName
  /** Show the time and battery level while in full screen. */
  fullscreenInfo: boolean
  /** Android: hide the phone's own bars while a book is read. */
  phoneFullscreen: boolean
  /** What the line above the page shows at its left, middle and right. A phone has no middle. */
  headerLeft: FooterItem
  headerMiddle: FooterItem
  headerRight: FooterItem
  /** What the line under the page shows at its left, middle and right. A phone has no middle. */
  footerLeft: FooterItem
  footerMiddle: FooterItem
  footerRight: FooterItem
  /** The thin progress line along the bottom of the page. */
  footerLine: FooterLine
  /** Show the "Continue reading" card at the top of the library. */
  showContinue: boolean
  tagsView: TagView
  /** How wide the covers in the library's grid are at least, in pixels: a pinch changes it (library/pinchGrid.ts). */
  coverWidth: number
  /** Articles from a link get the tag "article" and one of their website (articles/). */
  tagArticles: boolean
  /** Keep reading statistics (stats/). */
  stats: boolean
  /** The statistics have a button in the library. */
  statsShown: boolean
  /** The parts of the statistics page that are not shown (stats/stats.svelte.ts, CARDS). */
  statsCardsHidden: string[]
  /** Books that are left out of the statistics, by id. */
  statsHiddenBooks: string[]
  /** The library's widgets (src/lib/plugins/widgets.ts): the order they were put in, the ones hidden, and the
   *  ones added of those that wait to be. */
  widgetOrder: string[]
  widgetsHidden: string[]
  widgetsAdded: string[]
  /** How many columns and rows each takes, once it was changed (widgets.ts, sizeOf). */
  widgetSizes: Record<string, [number, number]>
  /** Where each is, by column and row, for each number of columns they were put in order for (widgets.ts, spotsFor). */
  widgetSpots: Record<string, Record<string, [number, number]>>
  /** They close up towards the upper left corner by themselves (library/widgetPlaces.ts, settle). */
  widgetsPacked: boolean
  /** A computer: a book opens in a window of its own, and the library stays in its window. */
  bookWindows: boolean
  /** Books open in tabs, and can be side by side (lib/tabs). */
  tabs: boolean
  /** The animation when the page turns. */
  pageTurn: PageTurnName
  turnStyle: TurnStyleName
  /** Off: nothing in the app moves or fades (page turns included). */
  animations: boolean
  /** Phones: the volume buttons turn pages while reading. */
  volumeKeys: boolean
  /** What a tap or a click does in each of the nine zones of the page. */
  tapZones: TapZones
  /** How fast a book moves that moves by itself, in words a minute. See AUTO_PACE. */
  autoPace: number
  /** PDF pages with their colours turned over: light words on a dark page. */
  pdfInvert: boolean
  /** How a PDF's pages are laid out. See PDF_LAYOUTS. */
  pdfLayout: PdfLayoutName
  /** How many PDF pages are in view together: on the screen when turning, in a row when scrolling. */
  pdfAcross: number
  /** With two across: the first page sits alone, so that pages 2 and 3 face each other. */
  pdfCover: PdfCover
  /** Space between PDF pages side by side, between rows of them (pixels), and at the window's sides (percent). */
  pdfGap: number
  pdfRowGap: number
  pdfSides: number
  /** The white margins of PDF pages are cropped (formats/pdfCrop.ts). A PDF can have areas drawn by hand instead. */
  pdfTrim: boolean
  /** Keep the screen on while a book is open: for this long without a touch, key or page turn. See KEEP_AWAKE. */
  keepAwake: KeepAwakeName
  /** Reading aloud: how fast, 1 being the voice's own pace. See SPEECH_RATE. */
  speechRate: number
  /** Reading aloud: how high, 1 being the voice's own pitch. See SPEECH_PITCH. */
  speechPitch: number
  /** Reading aloud: the voice picked for each language ("ru", "en"), by its id. */
  speechVoices: Record<string, string>
  /** Android: whether the time on the lock screen, while a book is read aloud, is that of the chapter or of the book. */
  aloudTime: 'chapter' | 'book'
  /** The colour of the sentence being read aloud or narrated, as #rrggbb. */
  aloudColor: string
  /** Phones: chosen Android TTS engine package name ("" for the system default). */
  speechEngine: string
  /** How bright the screen is while a book is open, 0.05..1; null leaves it to the system. See BRIGHTNESS. */
  brightness: number | null
  /** The search engine tried first, by id (lookup.ts). */
  searchEngine: string
  /** The reader's own search engines. */
  searchOwn: OwnEngine[]
  /** Search shows what Wikipedia says first; off, it goes straight to the engine. */
  searchPreview: boolean
  /** "phone" (an app on it), or a web translator's id. */
  translator: string
  /** The phone app that translates, by its id; '' picks one, or asks. */
  translateApp: string
  /** The reader's own translators. */
  translateOwn: OwnEngine[]
  /** The language web translators translate into; '' is the device's. */
  translateTo: string
  /** Keeping track of a book's characters: their button over a selection and their tab. Of no use outside fiction. */
  characters: boolean
  /** Developer mode for plugins: the ones added by hand, which nobody has reviewed, run only while it is on. */
  pluginDeveloper: boolean
  /** Edited details and a chosen cover of an EPUB or FB2 written into the book's file too, for other apps: ask each
   *  time, always, or never (only in the library). */
  detailsToFile: DetailsToFile
  /** A computer: an imported book is read from where its file is, not copied into the library. */
  linkFiles: boolean
}

export type DetailsToFile = 'ask' | 'always' | 'never'
export const DETAILS_TO_FILE: DetailsToFile[] = ['ask', 'always', 'never']

/** How fast reading aloud may go, and the speeds offered with one tap. */
export const SPEECH_RATE = { min: 0.5, max: 4, step: 0.05 }
export const SPEECH_RATE_PRESETS = [0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4]
export const SPEECH_PITCH = { min: 0.5, max: 1.5, step: 0.05 }
export const BRIGHTNESS = { min: 0.05, max: 1, step: 0.01 }

export const FONT_SIZE_MIN = 12
export const FONT_SIZE_MAX = 36
export const HIGHLIGHT_PALETTES: { name: string; colors: string[] }[] = [
  { name: t('pal.classic'), colors: ['#f2c230', '#4fb866', '#4a95ee', '#ec5f95', '#9a78e8'] },
  { name: t('pal.pastel'), colors: ['#f5d97a', '#9fd8a8', '#9cc5f5', '#f5a8c4', '#c3aff2'] },
  { name: t('pal.vivid'), colors: ['#ffd400', '#00c853', '#0091ff', '#ff2d75', '#9c3dff'] },
  { name: t('pal.earth'), colors: ['#d9a441', '#8a9a5b', '#5f8a8b', '#c1666b', '#8d6a9f'] },
  { name: t('pal.ocean'), colors: ['#7fd1c1', '#3fb0ac', '#4a95ee', '#5b6ee1', '#8f7ee7'] },
  { name: t('pal.sunset'), colors: ['#ffc94d', '#ff9457', '#f2646b', '#d9569c', '#8e6cd0'] },
]

export const DEFAULT_FONT_SIZE = 18
/** Ranges of the text spacing sliders; `start` is where the thumb sits while the value is "Book". */
export const LINE_HEIGHT = { min: 1, max: 2.5, step: 0.05, start: 1.5 }
export const PARAGRAPH_SPACING = { min: 0, max: 2.5, step: 0.1, start: 0.8 }
export const INDENT = { min: 0, max: 4, step: 0.25, start: 1.5 }

/** What a page turn does when it is not 'off'. */
export type TurnStyleName = 'slide' | 'fade' | 'curl'
export const TURN_STYLES: TurnStyleName[] = ['slide', 'fade', 'curl']

/** How a page turn looks: the time the slide takes (0: the page just changes). */
export type PageTurnName = 'off' | 'fast' | 'normal' | 'slow'

export const PAGE_TURNS: { id: PageTurnName; label: string; ms: number }[] = [
  { id: 'off', label: t('turn.off'), ms: 0 },
  { id: 'fast', label: t('turn.fast'), ms: 150 },
  { id: 'normal', label: t('turn.normal'), ms: 300 },
  { id: 'slow', label: t('turn.slow'), ms: 500 },
]

/** PDF pages side by side: whether the first is on its own, as a cover. 'auto': as the PDF itself suggests (formats/pdfCover.ts). */
export type PdfCover = 'auto' | 'alone' | 'paired'
export const PDF_COVERS: { id: PdfCover; label: string }[] = [
  { id: 'auto', label: t('set.pdfCover.auto') },
  { id: 'alone', label: t('set.pdfCover.alone') },
  { id: 'paired', label: t('set.pdfCover.paired') },
]

/** PDF pages: side by side where the window is wide, one page at a time (centred), or all in one scrolling column. */
export type PdfLayoutName = 'pages' | 'single' | 'scroll'

export const PDF_LAYOUTS: { id: PdfLayoutName; label: string }[] = [
  { id: 'pages', label: t('pdf.sideBySide') },
  { id: 'single', label: t('pdf.onePage') },
  { id: 'scroll', label: t('pdf.scroll') },
]

/** The numbers of pages offered: turning (a screen of them), and scrolling (a row of them). */
export const PDF_ACROSS = [1, 2, 4, 6, 8]
/** The pages in view together as the view has them: one of the counts offered. */
export function pdfAcrossOf(s: Pick<ReaderSettings, 'pdfLayout' | 'pdfAcross'>): number {
  if (s.pdfLayout === 'single') return 1
  return PDF_ACROSS.filter((n) => n <= s.pdfAcross).at(-1) ?? 1
}
export const PDF_GAP = { min: 0, max: 48, step: 4 }
export const PDF_SIDES = { min: 0, max: 20, step: 2 }

/** How long the screen stays on while reading: the system's own timeout, some minutes without touching, or always. */
export type KeepAwakeName = 'system' | '5' | '10' | '30' | 'always'

/** `minutes`: 0 leaves the screen to the system, -1 never lets it turn off. */
export const KEEP_AWAKE: { id: KeepAwakeName; label: string; minutes: number }[] = [
  { id: 'system', label: t('awake.default'), minutes: 0 },
  { id: '5', label: t('awake.minutes', { n: 5 }), minutes: 5 },
  { id: '10', label: t('awake.minutes', { n: 10 }), minutes: 10 },
  { id: '30', label: t('awake.minutes', { n: 30 }), minutes: 30 },
  { id: 'always', label: t('awake.always'), minutes: -1 },
]

export const ALIGNS: { id: AlignName; label: string }[] = [
  { id: 'book', label: t('align.book') },
  { id: 'left', label: t('align.left') },
  { id: 'justify', label: t('align.justify') },
]

export const MARGIN_MIN = 0
export const MARGIN_MAX = 10
/** foliate's own defaults (7%, 48px, 720px) sit at this step. */
export const MARGIN_DEFAULT = 6

/**
 * What a margin step means for foliate's paginator:
 * - gap: side padding as a share of the window (also the space between two columns)
 * - margin: top and bottom padding
 * - maxInlineSize: widest a column of text may get. On a wide window this is
 *   what makes the margins grow, so step 0 lifts the cap (text runs edge to
 *   edge) and the top steps narrow the column.
 * Step 0 keeps a 1% gap so two columns never touch.
 */
export function marginValues(step: number) {
  const s = Number.isFinite(step)
    ? Math.min(MARGIN_MAX, Math.max(MARGIN_MIN, Math.round(step)))
    : MARGIN_DEFAULT
  const gap = s <= MARGIN_DEFAULT ? 1 + s : 7 + (s - MARGIN_DEFAULT) * 2.5
  const margin = s <= MARGIN_DEFAULT ? 4 + s * (44 / 6) : 48 + (s - MARGIN_DEFAULT) * 10
  const maxInlineSize = s <= MARGIN_DEFAULT ? 2400 - s * 280 : 720 - (s - MARGIN_DEFAULT) * 60
  return { gap: `${gap}%`, margin: `${Math.round(margin)}px`, maxInlineSize: `${maxInlineSize}px` }
}

/** What a theme sets: the page, the text, secondary text and the accent (links, selection, active controls). */
export interface Palette { bg: string; fg: string; muted: string; accent: string; dark: boolean }

const palette = (bg: string, fg: string, muted: string, accent: string, dark: boolean): Palette => ({ bg, fg, muted, accent, dark })
const LIGHT = palette('#fbfaf7', '#1d1d1b', '#77756e', '#a4202a', false)
const DARK = palette('#121212', '#e6e4dd', '#8d8b84', '#d8434f', true)

/** `palette` is null for "system" (it follows the OS, see style.css) and "custom" (made from `customTheme`). */
export const THEMES: { id: ThemeName; label: string; palette: Palette | null }[] = [
  { id: 'system', label: t('theme.system'), palette: null },
  { id: 'light', label: t('theme.light'), palette: LIGHT },
  { id: 'dark', label: t('theme.dark'), palette: DARK },
  { id: 'sepia', label: t('theme.sepia'), palette: palette('#f4ecd8', '#433422', '#8a7a63', '#9c2a1f', false) },
  { id: 'book', label: t('theme.book'), palette: palette('#f1e7d0', '#2b2118', '#7a6a53', '#8a3324', false) },
  { id: 'paper', label: t('theme.paper'), palette: palette('#ffffff', '#202124', '#6b6f76', '#1a73e8', false) },
  { id: 'mint', label: t('theme.mint'), palette: palette('#e6efe6', '#1f2d22', '#5e7a63', '#2e7d4f', false) },
  { id: 'solarized-light', label: 'Solarized', palette: palette('#fdf6e3', '#586e75', '#93a1a1', '#268bd2', false) },
  { id: 'solarized-dark', label: t('theme.solarDark'), palette: palette('#002b36', '#93a1a1', '#657b83', '#2aa198', true) },
  { id: 'nord', label: 'Nord', palette: palette('#2e3440', '#d8dee9', '#8a93a6', '#88c0d0', true) },
  { id: 'gruvbox', label: 'Gruvbox', palette: palette('#282828', '#ebdbb2', '#a89984', '#fabd2f', true) },
  { id: 'dracula', label: 'Dracula', palette: palette('#282a36', '#f8f8f2', '#9aa0c0', '#bd93f9', true) },
  { id: 'midnight', label: t('theme.midnight'), palette: palette('#0f172a', '#e2e8f0', '#8393ab', '#60a5fa', true) },
  { id: 'forest', label: t('theme.forest'), palette: palette('#14201a', '#d9e6d6', '#84a08a', '#8fd18f', true) },
  { id: 'amber', label: t('theme.amber'), palette: palette('#1a1208', '#ffb454', '#b07d3a', '#ffcc66', true) },
  { id: 'black', label: t('theme.black'), palette: palette('#000000', '#d4d4d4', '#7d7d7d', '#ff6b6b', true) },
  { id: 'custom', label: t('theme.custom'), palette: null },
]

const HEX = /^#[0-9a-f]{6}$/i
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

/** True if a #rrggbb color is dark (perceived brightness below half). */
export function isDark(hex: string): boolean {
  if (!HEX.test(hex)) return false
  const [r, g, b] = channels(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5
}

/** `t` of the way from color `a` to color `b`. */
function mix(a: string, b: string, t: number): string {
  const [p, q] = [channels(a), channels(b)]
  return '#' + p.map((x, i) => Math.round(x + (q[i]! - x) * t).toString(16).padStart(2, '0')).join('')
}

/** The custom theme's palette (light's colors until the reader has made one). */
export function customPalette(c: CustomColors | null): Palette {
  const { bg, fg, accent } = c ?? LIGHT
  return palette(bg, fg, mix(bg, fg, 0.55), accent, isDark(bg))
}

/** The colors a theme gives the app; null for "system", which style.css handles. */
export function paletteOf(s: Pick<ReaderSettings, 'theme' | 'customTheme'>): Palette | null {
  if (s.theme === 'custom') return customPalette(s.customTheme)
  return THEMES.find((t) => t.id === s.theme)?.palette ?? null
}

/** The palette in use right now, "system" resolved to light or dark. */
export function currentPalette(): Palette {
  return paletteOf(settings) ?? (matchMedia('(prefers-color-scheme: dark)').matches ? DARK : LIGHT)
}

/**
 * `stack` is null for "Book default": the book's own font is left alone.
 * `bundled` names the font files shipped with the app (see fonts.ts) that the stack starts with.
 */
export const FONTS: { id: FontName; label: string; stack: string | null; bundled?: string }[] = [
  { id: 'book', label: t('font.book'), stack: null },
  { id: 'literata', label: 'Literata', stack: "'Literata', Georgia, serif", bundled: 'Literata' },
  { id: 'source-serif', label: 'Source Serif', stack: "'Source Serif 4', Georgia, serif", bundled: 'Source Serif 4' },
  { id: 'lora', label: 'Lora', stack: "'Lora', Georgia, serif", bundled: 'Lora' },
  {
    id: 'atkinson',
    label: 'Atkinson Hyperlegible',
    stack: "'Atkinson Hyperlegible', system-ui, sans-serif",
    bundled: 'Atkinson Hyperlegible',
  },
  { id: 'opendyslexic', label: 'OpenDyslexic', stack: "'OpenDyslexic', system-ui, sans-serif", bundled: 'OpenDyslexic' },
  {
    id: 'serif',
    label: t('font.serif'),
    stack: "Georgia, 'Iowan Old Style', 'Palatino Linotype', Palatino, 'Times New Roman', serif",
  },
  {
    id: 'sans',
    label: t('font.sans'),
    stack: "system-ui, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  },
  { id: 'mono', label: t('font.mono'), stack: "'Cascadia Mono', Consolas, Menlo, 'DejaVu Sans Mono', monospace" },
]

export const LAYOUTS: { id: LayoutName; label: string }[] = [
  { id: 'scroll', label: t('layout.scroll') },
  // A phone has no room for two columns, so there is only one kind of page there.
  ...(isMobile
    ? [{ id: 'single' as const, label: t('layout.pages') }]
    : [{ id: 'single' as const, label: t('layout.one') }, { id: 'double' as const, label: t('layout.two') }]),
]

const KEY = 'readahead.settings'
const MAX_CSS = 50_000

const defaults: ReaderSettings = { highlightColors: [...HIGHLIGHT_PALETTES[0].colors], theme: 'system', lightTheme: 'light', darkTheme: 'dark', customTheme: null, bookCss: '', appCss: '', appIcon: 'default', font: 'book', fontSize: DEFAULT_FONT_SIZE, layout: isMobile ? 'single' : 'double',
  margins: isMobile ? MARGIN_MIN : MARGIN_DEFAULT,
  marginsChosen: false,
  lineHeight: null,
  paragraphSpacing: null,
  indent: null,
  align: 'book',
  highlightStyle: 'highlight',
  fullscreenInfo: true,
  phoneFullscreen: true,
  headerLeft: 'chapter',
  headerMiddle: 'none',
  headerRight: 'none',
  footerLeft: 'chapterPages',
  footerMiddle: 'none',
  footerRight: 'pagePercent',
  footerLine: 'off',
  showContinue: true,
  tagsView: 'line',
  coverWidth: 112,
  stats: true,
  statsShown: true,
  tagArticles: true,
  statsCardsHidden: [],
  statsHiddenBooks: [],
  widgetOrder: [],
  widgetsHidden: [],
  widgetsAdded: [],
  widgetSizes: {},
  widgetSpots: {},
  widgetsPacked: false,
  bookWindows: false,
  tabs: false,
  pageTurn: 'normal',
  turnStyle: 'slide',
  volumeKeys: false,
  tapZones: [...USUAL_ZONES],
  autoPace: AUTO_PACE.usual,
  pdfInvert: false,
  pdfLayout: 'pages',
  pdfAcross: 2,
  pdfCover: 'auto',
  pdfGap: 8,
  pdfRowGap: 12,
  pdfSides: 0,
  pdfTrim: false,
  keepAwake: 'system',
  speechRate: 1,
  speechPitch: 1,
  speechVoices: {},
  aloudTime: 'chapter',
  aloudColor: ALOUD_COLOR,
  speechEngine: '',
  brightness: null,
  searchEngine: 'google',
  searchOwn: [],
  searchPreview: true,
  translator: isMobile ? 'phone' : 'google',
  translateApp: '',
  translateOwn: [],
  translateTo: '',
  characters: true,
  pluginDeveloper: false,
  detailsToFile: 'ask',
  linkFiles: false,
  // A system set to reduce motion starts with them off.
  animations: !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
}

/** The settings a PDF can have of its own (pdfSettings.svelte.ts). */
export type PdfSettings = Pick<ReaderSettings, 'pdfInvert' | 'pdfLayout' | 'pdfAcross' | 'pdfCover' | 'pdfGap' | 'pdfRowGap' | 'pdfSides' | 'pdfTrim'>

/** Those of `saved`, and the usual one for each that is missing or no longer exists. */
export function cleanPdf(saved: Partial<PdfSettings>): PdfSettings {
  const { pdfInvert, pdfLayout, pdfAcross, pdfCover, pdfGap, pdfRowGap, pdfSides, pdfTrim } = defaults
  const s = { pdfInvert, pdfLayout, pdfAcross, pdfCover, pdfGap, pdfRowGap, pdfSides, pdfTrim }
  if (typeof saved.pdfInvert === 'boolean') s.pdfInvert = saved.pdfInvert
  if (typeof saved.pdfTrim === 'boolean') s.pdfTrim = saved.pdfTrim
  if (PDF_LAYOUTS.some((l) => l.id === saved.pdfLayout)) s.pdfLayout = saved.pdfLayout!
  if (PDF_ACROSS.includes(saved.pdfAcross!)) s.pdfAcross = saved.pdfAcross!
  else if (s.pdfLayout !== 'pages') s.pdfAcross = 1
  if (PDF_COVERS.some((c) => c.id === saved.pdfCover)) s.pdfCover = saved.pdfCover!
  for (const key of ['pdfGap', 'pdfRowGap', 'pdfSides'] as const) if (typeof saved[key] === 'number') s[key] = saved[key]!
  return s
}

/** The ones that can be read, without those left empty. */
function cleanOwn(saved: unknown): OwnEngine[] {
  if (!Array.isArray(saved)) return []
  return (saved as Partial<OwnEngine>[])
    .filter((e) => e && typeof e.id === 'string' && typeof e.name === 'string' && typeof e.url === 'string' && (e.name || e.url))
    .map((e) => ({ id: e.id!, name: e.name!.slice(0, 40), url: e.url!.slice(0, 500) }))
}

function load(): ReaderSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ReaderSettings>
    const s = { ...defaults }
    if (THEMES.some((t) => t.id === saved.theme)) s.theme = saved.theme!
    const c = saved.customTheme
    if (c && HEX.test(c.bg) && HEX.test(c.fg) && HEX.test(c.accent)) s.customTheme = { bg: c.bg, fg: c.fg, accent: c.accent }
    for (const kind of ['lightTheme', 'darkTheme'] as const) if (THEMES.some((t) => t.id === saved[kind])) s[kind] = saved[kind]!
    rememberTheme(s)
    if (typeof saved.bookCss === 'string') s.bookCss = saved.bookCss.slice(0, MAX_CSS)
    if (typeof saved.appCss === 'string') s.appCss = saved.appCss.slice(0, MAX_CSS)
    if (APP_ICONS.includes(saved.appIcon!)) s.appIcon = saved.appIcon!
    if (FONTS.some((f) => f.id === saved.font) || (typeof saved.font === 'string' && /^own:.{1,60}$/u.test(saved.font))) s.font = saved.font!
    if (LAYOUTS.some((l) => l.id === saved.layout)) s.layout = saved.layout!
    if (typeof saved.fontSize === 'number') s.fontSize = clampSize(saved.fontSize)
    // Margins saved before the reader ever chose one are just the old default: a phone starts from the minimum.
    if (typeof saved.margins === 'number' && (saved.marginsChosen || !isMobile)) s.margins = clampMargin(saved.margins)
    s.marginsChosen = saved.marginsChosen === true
    if (ALIGNS.some((a) => a.id === saved.align)) s.align = saved.align!
    const shades = saved.highlightColors
    if (Array.isArray(shades) && shades.length === 5 && shades.every((c) => /^#[0-9a-f]{6}$/i.test(c))) s.highlightColors = shades
    if (saved.highlightStyle === 'highlight' || saved.highlightStyle === 'underline' || saved.highlightStyle === 'squiggly') s.highlightStyle = saved.highlightStyle
    if (typeof saved.fullscreenInfo === 'boolean') s.fullscreenInfo = saved.fullscreenInfo
    if (typeof saved.phoneFullscreen === 'boolean') s.phoneFullscreen = saved.phoneFullscreen
    for (const place of ['headerLeft', 'headerMiddle', 'headerRight', 'footerLeft', 'footerMiddle', 'footerRight'] as const) if (FOOTER_ITEMS.includes(saved[place]!)) s[place] = saved[place]!
    if (FOOTER_LINES.includes(saved.footerLine!)) s.footerLine = saved.footerLine!
    if (typeof saved.showContinue === 'boolean') s.showContinue = saved.showContinue
    if (TAG_VIEWS.includes(saved.tagsView!)) s.tagsView = saved.tagsView!
    if (typeof saved.coverWidth === 'number' && saved.coverWidth >= 64 && saved.coverWidth <= 260) s.coverWidth = saved.coverWidth
    for (const on of ['stats', 'statsShown', 'tagArticles', 'widgetsPacked'] as const) if (typeof saved[on] === 'boolean') s[on] = saved[on]!
    for (const list of ['widgetOrder', 'widgetsHidden', 'widgetsAdded', 'statsCardsHidden', 'statsHiddenBooks'] as const) if (Array.isArray(saved[list])) s[list] = saved[list].filter((k) => typeof k === 'string')
    const pairs = (all: Record<string, [number, number]> | null | undefined, least: number) =>
      Object.fromEntries(Object.entries(all ?? {}).filter(([, x]) => Array.isArray(x) && x.length === 2 && x.every((n) => Number.isInteger(n) && n >= least && n < 100)))
    if (saved.widgetSizes && typeof saved.widgetSizes === 'object') s.widgetSizes = pairs(saved.widgetSizes, 1)
    if (saved.widgetSpots && typeof saved.widgetSpots === 'object')
      s.widgetSpots = Object.fromEntries(Object.entries(saved.widgetSpots).filter(([columns]) => Number(columns) > 0).map(([columns, at]) => [columns, pairs(at, 0)]))
    if (typeof saved.bookWindows === 'boolean') s.bookWindows = saved.bookWindows
    if (typeof saved.tabs === 'boolean') s.tabs = saved.tabs
    if (typeof saved.animations === 'boolean') s.animations = saved.animations
    if (typeof saved.volumeKeys === 'boolean') s.volumeKeys = saved.volumeKeys
    s.tapZones = cleanZones(saved.tapZones)
    s.autoPace = Math.round(clampOrNull(saved.autoPace, AUTO_PACE) ?? AUTO_PACE.usual)
    Object.assign(s, cleanPdf(saved))
    if (KEEP_AWAKE.some((k) => k.id === saved.keepAwake)) s.keepAwake = saved.keepAwake!
    if (PAGE_TURNS.some((p) => p.id === saved.pageTurn)) s.pageTurn = saved.pageTurn!
    if (TURN_STYLES.includes(saved.turnStyle!)) s.turnStyle = saved.turnStyle!
    s.speechRate = clampOrNull(saved.speechRate, SPEECH_RATE) ?? 1
    s.speechPitch = clampOrNull(saved.speechPitch, SPEECH_PITCH) ?? 1
    if (saved.aloudTime === 'book') s.aloudTime = 'book'
    s.brightness = clampOrNull(saved.brightness, BRIGHTNESS)
    const picked = saved.speechVoices
    if (picked && typeof picked === 'object')
      s.speechVoices = Object.fromEntries(Object.entries(picked).filter(([k, v]) => typeof k === 'string' && typeof v === 'string'))
    if (typeof saved.aloudColor === 'string' && /^#[0-9a-f]{6}$/i.test(saved.aloudColor)) s.aloudColor = saved.aloudColor
    if (typeof saved.speechEngine === 'string') s.speechEngine = saved.speechEngine.slice(0, 200)
    for (const key of ['searchEngine', 'translator', 'translateApp', 'translateTo'] as const)
      if (typeof saved[key] === 'string') s[key] = saved[key].slice(0, 500)
    // There was one of each before, without a name.
    const { searchCustom, translateCustom } = saved as { searchCustom?: unknown; translateCustom?: unknown }
    s.searchOwn = cleanOwn(saved.searchOwn ?? [{ id: 'custom', name: '', url: searchCustom }])
    s.translateOwn = cleanOwn(saved.translateOwn ?? [{ id: 'custom', name: '', url: translateCustom }])
    if (typeof saved.searchPreview === 'boolean') s.searchPreview = saved.searchPreview
    if (typeof saved.characters === 'boolean') s.characters = saved.characters
    s.pluginDeveloper = saved.pluginDeveloper === true
    if (DETAILS_TO_FILE.includes(saved.detailsToFile!)) s.detailsToFile = saved.detailsToFile!
    s.linkFiles = saved.linkFiles === true
    s.lineHeight = clampOrNull(saved.lineHeight, LINE_HEIGHT)
    s.paragraphSpacing = clampOrNull(saved.paragraphSpacing, PARAGRAPH_SPACING)
    s.indent = clampOrNull(saved.indent, INDENT)
    return s
  } catch {
    return { ...defaults }
  }
}

/** Keep the theme in use as the light or the dark one, by how it looks ("system" is neither). */
function rememberTheme(s: ReaderSettings) {
  const p = paletteOf(s)
  if (!p) return
  const [mine, other] = p.dark ? (['darkTheme', 'lightTheme'] as const) : (['lightTheme', 'darkTheme'] as const)
  s[mine] = s.theme
  // A custom theme that was recoloured from light to dark, or back, leaves its old place.
  if (s[other] === s.theme) s[other] = p.dark ? 'light' : 'dark'
}

/** Switch between the light and the dark theme picked last. */
export function toggleTheme() {
  updateSettings({ theme: currentPalette().dark ? settings.lightTheme : settings.darkTheme })
}

const clampSize = (n: number) => Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(n)))
const clampOrNull = (n: unknown, r: { min: number; max: number }) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(r.max, Math.max(r.min, n)) : null
const clampMargin = (n: number) => Math.min(MARGIN_MAX, Math.max(MARGIN_MIN, Math.round(n)))

export const settings = $state<ReaderSettings>(load())

const VARS = ['bg', 'fg', 'muted', 'accent'] as const
const userStyle = document.head.appendChild(document.createElement('style'))
userStyle.id = 'readahead-app-css'

/** Put the theme's colors and the reader's own app CSS on the page. */
export function applyTheme() {
  const root = document.documentElement
  root.dataset.theme = settings.theme
  root.classList.toggle('no-motion', !settings.animations)
  const p = paletteOf(settings)
  for (const v of VARS) p ? root.style.setProperty(`--${v}`, p[v]) : root.style.removeProperty(`--${v}`)
  p ? root.style.setProperty('color-scheme', p.dark ? 'dark' : 'light') : root.style.removeProperty('color-scheme')
  userStyle.textContent = settings.appCss
}

export function updateSettings(patch: Partial<ReaderSettings>) {
  if (patch.fontSize !== undefined) patch.fontSize = clampSize(patch.fontSize)
  if (patch.bookCss !== undefined) patch.bookCss = patch.bookCss.slice(0, MAX_CSS)
  if (patch.appCss !== undefined) patch.appCss = patch.appCss.slice(0, MAX_CSS)
  if (patch.margins !== undefined) {
    patch.margins = clampMargin(patch.margins)
    patch.marginsChosen = true
  }
  Object.assign(settings, patch)
  if (patch.theme !== undefined || patch.customTheme !== undefined) rememberTheme(settings)
  localStorage.setItem(KEY, JSON.stringify($state.snapshot(settings)))
  applyTheme()
}

// Apply the saved theme as soon as the app loads, before the first paint.
applyTheme()

// The library's window and books' own windows share these settings: a change in one shows in the others.
addEventListener('storage', (e) => {
  if (e.key !== KEY) return
  Object.assign(settings, load())
  applyTheme()
})
