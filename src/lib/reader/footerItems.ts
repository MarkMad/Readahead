import { t } from '../i18n'
import type { PageInfo } from '../formats/foliate'
import { formatPage, formatPercent } from './pageinfo'

/** What each place in the lines above and under the page can show. */
export type FooterItem =
  | 'none' | 'chapter' | 'title' | 'chapterPages' | 'chapterTime' | 'bookPages' | 'bookTime' | 'page' | 'percent' | 'pagePercent' | 'clock'

export const FOOTER_ITEMS: FooterItem[] = [
  'none', 'chapter', 'title', 'chapterPages', 'chapterTime', 'bookPages', 'bookTime', 'page', 'percent', 'pagePercent', 'clock',
]

/** Whether a line has nothing to show, whatever the page: it takes no room then. */
export const emptyLine = (...places: FooterItem[]) => places.every((item) => item === 'none')

/** The thin progress line at the very bottom: how far through the chapter, or the book. */
export type FooterLine = 'off' | 'chapter' | 'book'
export const FOOTER_LINES: FooterLine[] = ['off', 'chapter', 'book']

/** What there is to show; null is not known (a page outside any chapter, a comic's reading time). */
export interface FooterFacts {
  page: PageInfo | null
  chapter: string
  title: string
  chapterPages: number | null
  bookPages: number | null
  chapterMinutes: number | null
  bookMinutes: number | null
  clock: string
}

/** "12 min", "5 h 40 min": to five minutes past an hour, as the estimate is no better than that. */
export function formatMinutes(minutes: number): string {
  if (minutes < 1) return t('foot.underMin')
  const whole = minutes < 60 ? Math.round(minutes) : Math.round(minutes / 5) * 5
  if (whole < 60) return t('foot.min', { n: whole })
  const [h, m] = [Math.floor(whole / 60), whole % 60]
  return m ? t('foot.hoursMin', { h, m }) : t('foot.hours', { h })
}

/** What is around a figure in a line: a character no book's or chapter's name has. */
export const FIGURE = '\u0001'
/** The figure in a line: FooterText.svelte sets it a little stronger than the words. */
export const figure = (text: string) => `${FIGURE}${text}${FIGURE}`

/** A name on one line, however it is broken in the book's file. */
const oneLine = (name: string) => name.replace(/\s+/g, ' ').trim()

const pages = (n: number, key: 'foot.chapterPages' | 'foot.bookPages') => t(key, { n }).replace(String(n), figure(String(n)))

/** The words for `item`, or '' when there is nothing to say. */
export function footerText(item: FooterItem, f: FooterFacts): string {
  const page = formatPage(f.page).replace(/^\d+/, figure)
  const percent = formatPercent(f.page)
  switch (item) {
    case 'none':
      return ''
    case 'chapter':
      return oneLine(f.chapter)
    case 'title':
      return oneLine(f.title)
    case 'chapterPages':
      return f.chapterPages === null ? '' : f.chapterPages ? pages(f.chapterPages, 'foot.chapterPages') : t('foot.lastInChapter')
    case 'bookPages':
      return f.bookPages === null ? '' : f.bookPages ? pages(f.bookPages, 'foot.bookPages') : t('foot.lastInBook')
    case 'chapterTime':
      return f.chapterMinutes === null ? '' : t('foot.chapterTime', { time: figure(formatMinutes(f.chapterMinutes)) })
    case 'bookTime':
      return f.bookMinutes === null ? '' : t('foot.bookTime', { time: figure(formatMinutes(f.bookMinutes)) })
    case 'page':
      return page
    case 'percent':
      return percent && figure(percent)
    case 'pagePercent':
      return page && `${page}  ·  ${percent}`
    case 'clock':
      return f.clock && figure(f.clock)
  }
}
