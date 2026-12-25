/** How fast a page goes by when it moves by itself (autoScroll.svelte.ts), from the words on it and the words a minute wanted. */

export const AUTO_PACE = { min: 60, max: 900, step: 10, usual: 220 }

/** A page without words, such as a picture or a scan, is up for as long as this many take. */
const PICTURE_WORDS = 60
/** A page with hardly any, such as the name of a part, is up for this many seconds. */
const LEAST_SECONDS = 2.5
/** A window full of text goes by in no less, and no more, than this many seconds: some pages are nearly blank, some tables. */
const WINDOW_SECONDS = { least: 5, most: 600 }

/** How many seconds a page is read for. */
export const pageSeconds = (words: number, pace: number) => Math.max(LEAST_SECONDS, ((words || PICTURE_WORDS) / pace) * 60)

/** How many pixels a second text moves that is `height` high and has `words` in it, in a window of a height. */
export function scrollSpeed(words: number, height: number, window: number, pace: number): number {
  const even = height / pageSeconds(words, pace)
  return Math.min(window / WINDOW_SECONDS.least, Math.max(window / WINDOW_SECONDS.most, even))
}

/** The next pace up (1) or down (-1): the faster it is, the longer the steps. */
export function stepPace(pace: number, by: 1 | -1): number {
  const from = by < 0 ? pace - 1 : pace
  const step = from < 200 ? 10 : from < 400 ? 20 : 50
  const next = by > 0 ? Math.floor(pace / step) * step + step : Math.ceil(pace / step) * step - step
  return Math.min(AUTO_PACE.max, Math.max(AUTO_PACE.min, next))
}
