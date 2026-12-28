import { untrack } from 'svelte'
import { lang, t } from '../i18n'
import { drawHomeWidgets, drawWith, homeWidgetsHere, offerHomeWidgets } from '../plugins/homeWidgets'
import { pluginsHere } from '../plugins/plugins'
import { drawAtHome, openAtHome, plugins, runWidget } from '../plugins/plugins.svelte'
import { widgetKey } from '../plugins/widgets'
import { settings } from '../settings/settings.svelte'
import { hasIcon, linesOf } from '../ui/Icon.svelte'
import { allWidgets, loadWidgets, viewOf, type Ways } from './appWidgets.svelte'
import { drawCard, type CardSize } from './cardPicture'
import { coverUrl, listBooks, type Book } from './library'

// The widget of a phone's home screen that shows one of the reader's choice (PluginWidget.kt): any of those at the top of
// the library, which the app draws, or one that a plugin draws itself (plugins/homeWidgets.ts).

/** Before the key of one from the library's page. A plugin may have one of each kind with the same id. */
const CARD = 'card:'
const cardOf = (key: string) => (key.startsWith(CARD) ? allWidgets().find((w) => w.key === key.slice(CARD.length)) : undefined)

async function coverOf(book: Book | undefined): Promise<HTMLImageElement | null> {
  const url = book && coverUrl(book)
  if (!url) return null
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = url
  return img.decode().then(() => img, () => null)
}

async function drawCardAt(key: string, size: CardSize): Promise<ImageBitmap | null> {
  const [books] = await Promise.all([listBooks(), loadWidgets([key.slice(CARD.length)])])
  const widget = cardOf(key)
  if (!widget) return null
  const view = viewOf(widget, books)
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(size.width * size.scale)
  canvas.height = Math.round(size.height * size.scale)
  const context = canvas.getContext('2d')!
  context.scale(size.scale, size.scale)
  await drawCard(context, {
    view,
    name: widget.name,
    nothing: t('arrange.nothing'),
    lines: linesOf(view && hasIcon(view.icon) ? view.icon : widget.icon),
    hue: widget.app?.hue ?? accent,
    accent,
    cover: await coverOf(books.find((b) => b.id === view?.book)),
  }, size)
  return createImageBitmap(canvas)
}

let ways: Ways | null = null
/** Pressed on the home screen before the plugins were there. */
let pressed = ''
const isSettled = () => !pluginsHere || (plugins.loaded && !Object.values(plugins.status).includes('starting'))

/** One was pressed on the home screen, which opened the app: do what a click on it does in the library. */
export async function openFromHome(key: string) {
  pressed = isSettled() ? '' : key
  if (pressed) return
  if (!key.startsWith(CARD)) return openAtHome(key)
  const [books] = await Promise.all([listBooks(), loadWidgets([key.slice(CARD.length)])])
  const widget = cardOf(key)
  const view = widget && viewOf(widget, books)
  if (!view || !ways) return
  if (view.open === null) {
    const book = books.find((b) => b.id === view.book)
    if (book) ways.open(book)
  } else if (widget.app) widget.app.run(view.open, books, ways)
  else runWidget(widget.added!, view.open)
}

/** Keep the home screen's widgets up to date, until the function given back is called. */
export function runHomeScreen(go: Ways): () => void {
  ways = go
  if (!homeWidgetsHere) return () => {}
  drawWith((key, size) => (key.startsWith(CARD) ? drawCardAt(key, size) : drawAtHome(key, size)))
  const off = $effect.root(() => {
    // While a plugin starts, the list is not whole: a widget of its would say that it is gone.
    $effect(() => {
      if (!isSettled()) return
      offerHomeWidgets([
        ...allWidgets().map((w) => ({ key: CARD + w.key, name: w.name, from: w.note })),
        ...plugins.homeWidgets.map((w) => ({ key: widgetKey(w), name: w.name, from: w.from })),
      ])
      untrack(() => {
        drawHomeWidgets()
        if (pressed) void openFromHome(pressed)
      })
    })
    $effect(() => {
      void [JSON.stringify(plugins.views), settings.theme, settings.customTheme?.accent, lang]
      untrack(() => drawHomeWidgets())
    })
  })
  // One was placed or resized; or the reader comes from the home screen, or goes there.
  const draw = () => drawHomeWidgets()
  addEventListener('readahead-widgets', draw)
  document.addEventListener('visibilitychange', draw)
  return () => {
    off()
    removeEventListener('readahead-widgets', draw)
    document.removeEventListener('visibilitychange', draw)
  }
}
