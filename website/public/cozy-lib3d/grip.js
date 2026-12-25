// Where the hands are: out of sight, on their way to a book on the shelf, or around the one they hold.
import { add, aroundY, between, ease, fromAxes, lerp, modelAt, rotate, turned, undo, unit, cross } from './math.js'
import { bonesOf, holdPose } from './hand.js'
import { openAngle } from './book.js'

/** A book in the hand shows its front, which is at its own right. */
export const FACING = aroundY(-Math.PI / 2)

/** The turn of a right hand whose fingers go one way and whose palm looks another. */
function handTurn(fingers, palm) {
  const y = unit(fingers)
  const x = unit(cross(y, palm))
  return fromAxes(x, y, cross(x, y))
}
const mirrored = (turn) => [turn[0], -turn[1], -turn[2], turn[3]]

const AWAY = { place: [0.3, -0.62, -0.22], turn: handTurn([-0.25, 0.6, -0.75], [-0.6, -0.4, -0.5]) }
const REACH = handTurn([-0.36, 0.62, -0.72], [-0.8, -0.1, 0.3])

/** Local forearm direction pointing continuously from the wrist back to the reader's shoulder off-screen. */
function armToShoulder(side, place, turn, eye, view) {
  const shoulder = add(eye, rotate(view, [side * 0.34, -0.58, 0.14]))
  const wrist = add(place, rotate(turn, [0, -0.048, 0]))
  const local = rotate(undo(turn), shoulder.map((v, i) => v - wrist[i]))
  return unit([local[0] * side, local[1], local[2]])
}

/**
 * The hands, for stage.js. `book`: { now, turn, size, taken, out } on its way (scene.js), `opening` from 0 to 1, and the
 * place and turn of the eye. `spin`: how far the book is turned in the hand.
 */
export function handsFor({ book, opening, spin, tilt = 0, eye, view }) {
  const { t: thick, h, d } = book.size
  const t = book.taken
  const front = turned(book.turn, undo(FACING))
  const inView = (place) => add(eye, rotate(view, place))
  // While the book is turned sideways or steeply upside-down, the hands let go smoothly until it faces the reader again.
  const flat = Math.abs(Math.cos(spin)) * Math.cos(tilt * 0.65)
  const holds = ease((flat - 0.42) / 0.3)
  const back = Math.cos(spin) < 0
  const frame = back ? turned(front, aroundY(Math.PI)) : front

  const hands = []
  const put = (side, place, turn, hold, lift, gripThick = thick) => {
    const arm = armToShoulder(side, place, turn, eye, view)
    hands.push({ bones: bonesOf(hold, gripThick, lift, arm), model: modelAt(place, turn), flip: side })
  }
  const away = (side) => ({ place: inView([AWAY.place[0] * side, AWAY.place[1], AWAY.place[2]]), turn: turned(view, side > 0 ? AWAY.turn : mirrored(AWAY.turn)) })
  const holding = (side, edge, coverTurn, gripThick = thick) => {
    const own = coverTurn ? turned(frame, aroundY(coverTurn)) : frame
    const pose = holdPose(gripThick)
    const [x, y, z] = pose.place
    return { place: add(add(book.now, rotate(frame, edge)), rotate(own, [x * side, y, z])), turn: turned(own, side > 0 ? pose.turn : mirrored(pose.turn)) }
  }

  // The right one goes to the book, draws it out by its back, and then takes it at its edge.
  const rest = away(1)
  const spine = add(book.now, rotate(book.turn, [0.006, h * 0.2, d / 2 + 0.01]))
  const reach = { place: add(spine, rotate(view, [0.075, -0.115, 0.125])), turn: turned(view, REACH) }
  const hold = holding(1, [d / 2, -h * 0.06, 0])
  const [a, b] = [ease(t / 0.3), ease((t - 0.46) / 0.36)]
  const lifted = ease(opening / 0.1) * (1 - ease((opening - 0.42) / 0.16))
  const place = lerp(lerp(rest.place, reach.place, a), hold.place, b)
  const turn = between(between(rest.turn, reach.turn, a), hold.turn, b)
  const free = b * (1 - holds)
  if (t > 0) put(1, lerp(place, inView([0.22, -0.4, -0.3]), free), turn, b * (1 - free * 0.6), 0.0045 + lifted * 0.03 + free * 0.02)

  // The left one comes when the book is before the reader. It lets go when the cover opens, and holds that afterwards.
  const c = ease((t - 0.56) / 0.4)
  if (c <= 0) return hands
  const angle = openAngle(ease((opening - 0.04) / 0.5))
  const opened = opening > 0.3
  const edge = opened ? [-d / 2 + d * Math.cos(angle), -h * 0.06, thick / 2 + d * Math.sin(angle)] : [-d / 2, -h * 0.06, 0]
  const leftThick = opened ? 0.006 : thick
  const own = holding(-1, edge, opened ? angle - Math.PI : 0, leftThick)
  const gone = away(-1)
  const there = c * (opened ? ease((opening - 0.5) / 0.18) : 1 - ease(opening / 0.16)) * (opening ? 1 : holds)
  if (there > 0.01) put(-1, lerp(gone.place, own.place, there), between(gone.turn, own.turn, there), there, 0.0045, leftThick)
  return hands
}
/** One that only reaches out for something, `far` from 0 to 1. */
export function handTo(target, far, eye, view) {
  const rest = { place: add(eye, rotate(view, AWAY.place)), turn: turned(view, AWAY.turn) }
  const turn = turned(view, REACH)
  const place = add(target, rotate(view, [0.068, -0.12, 0.13]))
  const nowPlace = lerp(rest.place, place, ease(far))
  const nowTurn = between(rest.turn, turn, ease(far))
  return { bones: bonesOf(0, 0.02, 0, armToShoulder(1, nowPlace, nowTurn, eye, view)), model: modelAt(nowPlace, nowTurn), flip: 1 }
}
