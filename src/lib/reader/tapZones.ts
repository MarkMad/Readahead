/** What a tap or a click on the page does, by where it is: the page is divided into three rows of three zones. */

export type TapAction =
  | 'none' | 'previous' | 'next' | 'controls' | 'contents' | 'search' | 'notes' | 'bookmark' | 'aloud' | 'auto' | 'theme' | 'fullscreen'

export const TAP_ACTIONS: TapAction[] = [
  'previous', 'next', 'controls', 'contents', 'search', 'notes', 'bookmark', 'aloud', 'auto', 'theme', 'fullscreen', 'none',
]

/** The nine zones, row by row. */
export type TapZones = TapAction[]

/** The zone in the middle always shows the controls, or there would be no way back to the settings on a phone. */
export const MIDDLE = 4

export type TapPreset = 'sides' | 'oneHand' | 'rows'
export const TAP_PRESETS: { id: TapPreset; zones: TapZones }[] = [
  { id: 'sides', zones: ['previous', 'controls', 'next', 'previous', 'controls', 'next', 'previous', 'controls', 'next'] },
  // The thumb of either hand reaches the next page; for the one before it has to go up.
  { id: 'oneHand', zones: ['previous', 'controls', 'previous', 'next', 'controls', 'next', 'next', 'next', 'next'] },
  { id: 'rows', zones: ['previous', 'previous', 'previous', 'controls', 'controls', 'controls', 'next', 'next', 'next'] },
]
export const USUAL_ZONES = TAP_PRESETS[0]!.zones

/** The preset the zones are, if they are one. */
export const presetOf = (zones: TapZones) => TAP_PRESETS.find((p) => p.zones.every((action, i) => action === zones[i]))?.id

/** Zones saved earlier, or the usual ones if there is something wrong with them. */
export function cleanZones(saved: unknown): TapZones {
  if (!Array.isArray(saved) || saved.length !== 9 || !saved.every((a) => TAP_ACTIONS.includes(a))) return [...USUAL_ZONES]
  return saved.map((action, i) => (i === MIDDLE ? 'controls' : action))
}

/** How wide the zones at the sides are, and how high those at the top and the bottom. */
const SIDE = 0.25
const EDGE = 1 / 3

/** The zone of a place on the page, given in shares of its width and height. A book read from right to left has them mirrored. */
export function zoneAt(x: number, y: number, rightToLeft = false): number {
  const column = x < SIDE ? 0 : x > 1 - SIDE ? 2 : 1
  const row = y < EDGE ? 0 : y > 1 - EDGE ? 2 : 1
  return row * 3 + (rightToLeft ? 2 - column : column)
}
