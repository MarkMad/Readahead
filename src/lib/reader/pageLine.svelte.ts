import { locale } from '../i18n'
import type { PageInfo } from '../formats/foliate'
import { footerText, type FooterItem } from './footerItems'
import type { ReadingLeft } from './readingLeft.svelte'

/** What the lines above and under the page tell of. */
export interface LineAbout {
  page: PageInfo | null
  left: ReadingLeft
  chapter: string
  title: string
}

/** The words of a line above or under the page, for what the reader chose for its places (Settings → Pages). */
export function pageLine(places: () => readonly FooterItem[], about: () => LineAbout) {
  let clock = $state('')
  const showsClock = $derived(places().includes('clock'))
  $effect(() => {
    if (!showsClock) return
    const tick = () => (clock = new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }))
    tick()
    const timer = setInterval(tick, 10_000)
    return () => clearInterval(timer)
  })

  const words = $derived.by(() => {
    const { page, left, chapter, title } = about()
    const facts = {
      page,
      chapter,
      title,
      chapterPages: left.chapterPages,
      bookPages: left.bookPages,
      chapterMinutes: left.chapterMinutes,
      bookMinutes: left.bookMinutes,
      clock,
    }
    // While a voice reads, the reader's own reading time means nothing.
    return places().map((item) => (left.listening && (item === 'chapterTime' || item === 'bookTime') ? '' : footerText(item, facts)))
  })
  return {
    get words() {
      return words as [string, string, string]
    },
  }
}
