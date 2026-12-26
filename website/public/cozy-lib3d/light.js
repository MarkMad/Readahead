// The colours of the room: the hour, the weather, the wood and the walls. As light adds up, not as on screen.
import { linear } from './art.js'
import { mix, unit } from './math.js'

const WOODS = {
  walnut: [[58, 34, 21], [128, 84, 54]],
  oak: [[133, 94, 55], [201, 160, 108]],
  cherry: [[88, 38, 22], [160, 82, 50]],
  white: [[196, 191, 181], [236, 233, 226]],
  black: [[22, 21, 21], [58, 55, 53]],
}
const WALLS = { sage: [126, 142, 116], navy: [58, 78, 104], clay: [176, 112, 86], cream: [214, 200, 172], plum: [112, 76, 96] }
const SKIN = { light: [232, 184, 156], tan: [206, 150, 114], brown: [150, 98, 68], dark: [96, 62, 45] }
const WOOL = [118, 42, 40]

const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
/** A colour of the theme, as [red, green, blue]. */
function themed(name) {
  pen.fillStyle = '#808080'
  pen.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  pen.fillRect(0, 0, 1, 1)
  return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)]
}

/** `get`: a setting by its key. */
export function lookOf(get) {
  const hour = get('light')
  const evening = hour === 'evening' || (hour !== 'day' && document.documentElement.style.colorScheme === 'dark')
  const weather = get('weather')
  const [rain, snow] = [weather === 'rain' || weather === 'storm' ? 1 : 0, weather === 'snow' ? 1 : 0]
  const sunny = !evening && !rain && !snow
  const grey = (c, by) => c.map((v) => mix(v, (c[0] + c[1] + c[2]) / 3, by))
  const [woodDark, woodLight] = (WOODS[get('wood')] ?? WOODS.walnut).map(linear)
  return {
    evening, sunny, rain, snow, storm: weather === 'storm',
    woodDark, woodLight,
    wall: linear(WALLS[get('wall')] ?? WALLS.sage),
    accent: linear(themed('--accent')),
    hands: get('hands') !== 'none',
    skin: linear(SKIN[get('hands')] ?? SKIN.tan),
    wool: linear(WOOL),
    sunFrom: unit([-0.42, 0.33, 0.95]),
    sun: sunny ? [4.2, 3.2, 2.1] : [0, 0, 0],
    ...(evening
      ? {
          sky: [0.05, 0.047, 0.06], ground: [0.06, 0.04, 0.028], pane: snow ? [0.3, 0.36, 0.5] : [0.13, 0.18, 0.32],
          high: rain || snow ? [0.016, 0.02, 0.034] : [0.008, 0.014, 0.04], low: snow ? [0.09, 0.1, 0.13] : [0.04, 0.055, 0.09], land: snow ? [0.05, 0.06, 0.08] : [0.004, 0.007, 0.011],
        }
      : {
          sky: grey([0.3, 0.34, 0.4], sunny ? 0 : 0.5), ground: [0.24, 0.2, 0.16], pane: sunny ? [2.6, 2.5, 2.3] : [1.7, 1.85, 2.05],
          high: sunny ? [0.16, 0.36, 0.75] : [0.34, 0.39, 0.45], low: sunny ? [0.75, 0.83, 0.9] : [0.55, 0.6, 0.64], land: snow ? [0.5, 0.55, 0.6] : [0.045, 0.085, 0.045],
        }),
  }
}
