/**
 * How fast text goes by, in letters a second: the reader's own pace, and each voice's. Each starts from a usual one and is
 * learned from how long passages have taken, the latest counting most, and is remembered on this device.
 */

const KEY = 'readahead.pace'
type Saved = Record<string, [letters: number, seconds: number]>

function saved(): Saved {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved | null) ?? {}
  } catch {
    return {}
  }
}

interface PaceOptions {
  /** What it is remembered under; without one it is forgotten when the book closes. */
  key?: string
  /** Letters a second to start from. */
  usual: number
  /** How many seconds of evidence the usual pace is worth. */
  trust: number
  /** About how many of the latest seconds count. */
  span: number
}

export class Pace {
  #letters: number
  #seconds: number
  #options: PaceOptions
  perSecond = $state(0)

  constructor(options: PaceOptions) {
    this.#options = options
    const [letters, seconds] = (options.key && saved()[options.key]) || []
    const known = Number(letters) > 0 && Number(seconds) > 0
    this.#seconds = known ? seconds! : options.trust
    this.#letters = known ? letters! : options.usual * options.trust
    this.perSecond = this.#letters / this.#seconds
  }

  /** A passage of `letters` took `seconds`. */
  learn(letters: number, seconds: number) {
    if (!(letters > 0 && seconds > 0)) return
    const keep = Math.exp(-seconds / this.#options.span)
    this.#letters = this.#letters * keep + letters
    this.#seconds = this.#seconds * keep + seconds
    this.perSecond = this.#letters / this.#seconds
    const { key } = this.#options
    if (key) localStorage.setItem(KEY, JSON.stringify({ ...saved(), [key]: [Math.round(this.#letters), Math.round(this.#seconds * 10) / 10] }))
  }
}

/** The reader's own pace, about 230 English words a minute until it is known. */
export const readingPace = new Pace({ key: 'reading', usual: 21, trust: 120, span: 1800 })

/** What a voice says in a second at its own speed (1×), until it has been heard. */
const VOICE = { usual: 15, trust: 4, span: 120 }
const voices = new Map<string, Pace>()

/** The pace of a synthetic voice, at 1×. */
export function voicePace(id: string): Pace {
  let pace = voices.get(id)
  if (!pace) voices.set(id, (pace = new Pace({ ...VOICE, key: `voice:${id}` })))
  return pace
}

/** The pace of a book's recorded narrator, at 1×: another book has another narrator, so it is not remembered. */
export const narratorPace = () => new Pace(VOICE)
