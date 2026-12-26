// The room itself, around the bookcases: which things are in it, where, and what can be pressed.
import { MADE, createShapes, inPieces } from './shapes.js'
import { CASE, FIRE, ROOM, TALL, WIDE, chance } from './plan.js'
import * as make from './furniture.js'

const WHITE = [1, 1, 1]
/** A window: how wide and high, and where its middle is. */
export const PANE = { w: 1.04, h: 1.36, y: 1.6 }
/** Pictures (art.js): a painting, the clock's face, and two drawings. */
export const PICTURE = { painting: 0, clock: 1, moth: 2, fern: 3 }

/** Where the things by the fire stand, from the middle of the fireplace. */
const CHAIR = { x: 0.52, z: 2.2 }
const TABLE = { x: -0.26, z: 2.12 }
const LAMP_AT = { x: 1.2, z: 2.2 }
const CAT = { x: -0.66, z: 1.42 }
const CLOCK = { x: 0.42, y: 1.31, z: 0.44, r: 0.095 }

export function furnish({ wall, plates, props }) {
  const s = createShapes()
  const { from, to, fire, windows } = wall
  const { high, deep } = ROOM

  // ---- The walls, the floor and the ceiling
  const surface = (a, b, c, d, n, uv, made) => s.quad(a, b, c, d, n, uv, WHITE, made)
  surface([from, 0, 0], [to, 0, 0], [to, high, 0], [from, high, 0], [0, 0, 1], [[from, 0], [to, 0], [to, high], [from, high]], MADE.wall)
  surface([to, 0, deep], [from, 0, deep], [from, high, deep], [to, high, deep], [0, 0, -1], [[to, 0], [from, 0], [from, high], [to, high]], MADE.wall)
  surface([from, 0, deep], [from, 0, 0], [from, high, 0], [from, high, deep], [1, 0, 0], [[deep, 0], [0, 0], [0, high], [deep, high]], MADE.wall)
  surface([to, 0, 0], [to, 0, deep], [to, high, deep], [to, high, 0], [-1, 0, 0], [[0, 0], [deep, 0], [deep, high], [0, high]], MADE.wall)
  surface([from, 0, deep], [to, 0, deep], [to, 0, 0], [from, 0, 0], [0, 1, 0], [[from, deep], [to, deep], [to, 0], [from, 0]], MADE.floor)
  surface([from, high, 0], [to, high, 0], [to, high, deep], [from, high, deep], [0, -1, 0], [[from, 0], [to, 0], [to, deep], [from, deep]], MADE.plaster)
  const beams = Math.max(3, Math.round((to - from) / 1.35))
  for (let i = 0; i <= beams; i++) {
    const x = from + ((to - from) * i) / beams
    s.box([Math.max(from, x - 0.075), high - 0.13, 0], [Math.min(to, x + 0.075), high, deep], MADE.wood, [0.8, 0.8, 0.8])
  }
  for (const [y0, y1, t] of [[0, 0.11, 0.018], [0.9, 0.945, 0.024]]) {
    s.box([from, y0, 0], [to, y1, t])
    s.box([from, y0, deep - t], [to, y1, deep])
    s.box([from, y0, 0], [from + t, y1, deep])
    s.box([to - t, y0, 0], [to, y1, deep])
  }

  // ---- The long wall
  wall.cases.forEach((x, n) => {
    make.bookcase(s, x, n)
    const kind = chance(`top${n}`, 3)
    s.at(x + (kind < 0.5 ? -0.34 : 0.3), TALL, 0.15, 0, () => (kind < 0.72 ? make.ivy(s, n + 40) : make.plant(s, n + 40, 1.7)))
    if (kind > 0.3) make.prop(s, { kind: kind > 0.75 ? 'globe' : 'basket', x: x + (kind < 0.5 ? 0.24 : -0.26), y: TALL, seed: n + 60 })
  })
  plates.forEach((p, i) => make.namePlate(s, p, i))
  props.forEach((p) => s.within(wall.cases[p.case] ?? -1000, () => make.prop(s, p)))
  make.fireplace(s, fire, high)
  make.onMantel(s, fire)
  make.clock(s, fire + CLOCK.x, CLOCK.y, CLOCK.z, CLOCK.r)
  make.framed(s, fire, 1.86, 0.37, 0.92, 0.6, PICTURE.painting)

  // ---- Windows. The glass is drawn by itself.
  const glass = []
  const panes = []
  /** `way`: 0 on the long wall, 1 on the one at the right, 2 on the one across. */
  const window = (x, z, way, seat) => {
    const angle = [0, -Math.PI / 2, Math.PI][way]
    s.at(x, PANE.y, z, angle, () => {
      make.windowFrame(s, PANE.w, PANE.h)
      make.curtains(s, PANE.w, PANE.h, CURTAINS)
    })
    if (seat) s.at(x, 0, z, angle, () => make.windowSeat(s, PANE.w + 0.34, Math.round(x * 10)))
    const [right, normal] = [[[1, 0, 0], [0, 0, 1]], [[0, 0, 1], [-1, 0, 0]], [[-1, 0, 0], [0, 0, -1]]][way]
    const at = (u, v) => [x + right[0] * u + normal[0] * 0.012, PANE.y + v, z + right[2] * u + normal[2] * 0.012]
    const [a, b] = [PANE.w / 2, PANE.h / 2]
    const seed = chance(`${x}${z}`) * 40
    for (const [u, v] of [[-a, -b], [a, -b], [a, b], [-a, -b], [a, b], [-a, b]]) glass.push(...at(u, v), ...normal, u, v, ...right, seed)
    panes.push({ x, y: PANE.y, z, normal })
  }
  for (const x of windows) window(x, 0, 0, true)
  const across = Math.max(2, Math.round((to - from) / 2.7))
  const step = (to - from) / across
  for (let i = 0; i < across; i++) window(from + step * (i + 0.5), deep, 2)

  // ---- What stands in the room
  const things = []
  const blobs = []
  const box = (x, y, z, w, h, d) => ({ from: [x - w / 2, y, z - d / 2], to: [x + w / 2, y + h, z + d / 2] })
  const thing = (id, ...boxes) => things.push({ id, boxes })

  const rug = { x: fire - 0.02, z: 2.05, w: 2.7, d: 1.95 }
  const [u, v] = [rug.w / 2, rug.d / 2]
  surface([rug.x - u, 0.007, rug.z + v], [rug.x + u, 0.007, rug.z + v], [rug.x + u, 0.007, rug.z - v], [rug.x - u, 0.007, rug.z - v], [0, 1, 0], [[-u, v], [u, v], [u, -v], [-u, -v]], MADE.rug)

  const chair = { x: fire + CHAIR.x, z: CHAIR.z }
  const facing = Math.atan2(fire - 0.1 - chair.x, 0.4 - chair.z)
  s.at(chair.x, 0, chair.z, facing, () => make.armchair(s))
  const back = [chair.x - Math.sin(facing) * 0.3, chair.z - Math.cos(facing) * 0.3]
  thing('chair', box(chair.x, 0, chair.z, 0.84, 0.66, 0.84), box(back[0], 0.6, back[1], 0.62, 0.45, 0.28))
  blobs.push([chair.x, chair.z, 0.46, 0.46])

  const table = { x: fire + TABLE.x, z: TABLE.z }
  s.at(table.x, 0, table.z, 0, () => make.sideTable(s))
  s.at(table.x + 0.13, 0.524, table.z - 0.11, 2.3, () => make.mug(s))
  thing('mug', box(table.x + 0.13, 0.52, table.z - 0.11, 0.12, 0.11, 0.12))
  blobs.push([table.x, table.z, 0.2, 0.2])

  const lamp = { x: fire + LAMP_AT.x, z: LAMP_AT.z }
  s.at(lamp.x, 0, lamp.z, 0, () => make.floorLamp(s))
  thing('lamp', box(lamp.x, make.LAMP.shade - 0.18, lamp.z, 0.46, 0.5, 0.46), box(lamp.x, 0, lamp.z, 0.1, 1.3, 0.1))
  blobs.push([lamp.x, lamp.z, 0.15, 0.15])

  thing('cat', box(fire + CAT.x, 0, CAT.z, 0.42, 0.2, 0.36))
  blobs.push([fire + CAT.x, CAT.z, 0.17, 0.14])
  s.at(fire - 0.68, 0.05, 0.68, 0, () => make.logBasket(s))
  blobs.push([fire - 0.68, 0.68, 0.14, 0.14])
  thing('fire', box(fire, 0, 0.28, 0.84, 0.72, 0.5))
  thing('clock', box(fire + CLOCK.x, 1.18, CLOCK.z, 0.24, 0.26, 0.12))
  thing('candles', box(fire - 0.68, 1.17, 0.4, 0.22, 0.24, 0.12), box(fire + 0.72, 1.17, 0.4, 0.1, 0.22, 0.12))

  // The wall with the door, and the corners.
  s.at(from, 0, 2.9, Math.PI / 2, () => make.door(s))
  s.at(from, 1.62, 1.35, Math.PI / 2, () => make.framed(s, 0, 0, 0, 0.42, 0.56, PICTURE.moth))
  s.at(to, 1.62, 1.7, -Math.PI / 2, () => make.framed(s, 0, 0, 0, 0.42, 0.56, PICTURE.fern))
  s.at(to, 1.62, 2.4, -Math.PI / 2, () => make.framed(s, 0, 0, 0, 0.42, 0.56, PICTURE.moth))
  for (const [x, z] of [[to - 0.45, deep - 0.5], [from + 0.42, deep - 0.45]]) {
    s.at(x, 0, z, x, () => make.palm(s))
    blobs.push([x, z, 0.17, 0.17])
  }
  panes.forEach((p, i) => {
    const w = p.normal[0] ? 0.2 : PANE.w
    const d = p.normal[0] ? PANE.w : 0.2
    things.push({ id: 'window', n: i, boxes: [box(p.x, PANE.y - PANE.h / 2, p.z, w, PANE.h, d)] })
  })

  // Small lights on a wire, along the bookcases.
  const lights = []
  for (const x of wall.cases) {
    const wire = []
    for (let i = 0; i <= 24; i++) {
      const t = i / 24
      wire.push([x + (t - 0.5) * WIDE, TALL - 0.035 - 0.055 * (1 - ((t * 2) % 1 === 0 && t % 1 ? 1 : (((t * 2) % 1) * 2 - 1) ** 2)), CASE.depth + 0.055])
    }
    s.bar(wire, 0.0015, [0.05, 0.08, 0.04], MADE.paint, 4)
    for (let i = 1; i < 24; i += 2) {
      const at = [wire[i][0], wire[i][1] - 0.012, wire[i][2]]
      s.cushion(at, [0.011, 0.018, 0.011], 0.005, MADE.bulb, [3, chance(`${x}${i}`), 0], { steps: 2 })
      lights.push(at)
    }
  }

  return {
    ...inPieces(s.done()),
    glass: new Float32Array(glass),
    panes,
    things,
    blobs,
    lights,
    cases: wall.cases,
    box: { from, to, high, deep },
    south: { first: from + step / 2, step },
    fire: [fire, 0.05, 0.22],
    lamp: [lamp.x, make.LAMP.light, lamp.z],
    chain: [lamp.x + make.LAMP.chain[0], make.LAMP.chain[1], lamp.z + make.LAMP.chain[2]],
    candles: [[-0.74, 0.16], [-0.62, 0.11], [0.72, 0.13]].map(([x, h]) => [fire + x, 1.193 + h, 0.4]),
    clock: [fire + CLOCK.x, CLOCK.y, CLOCK.z + 0.004, CLOCK.r],
    mug: [table.x + 0.13, 0.61, table.z - 0.11],
    cat: { at: [fire + CAT.x, 0.007, CAT.z], angle: -0.5 },
    table: { x: table.x - 0.05, y: 0.525, z: table.z + 0.03, angle: 0.35 },
    seat: { x: chair.x - Math.sin(facing) * 0.02, z: chair.z - Math.cos(facing) * 0.02, y: 1.12, yaw: Math.atan2(-Math.sin(facing), -Math.cos(facing)), out: [chair.x + Math.sin(facing) * 0.75, chair.z + Math.cos(facing) * 0.75] },
    /** Where one cannot walk: round things, and how near one gets to the walls. */
    solid: [[chair.x, chair.z, 0.62], [table.x, table.z, 0.4], [lamp.x, lamp.z, 0.3], [fire + CAT.x, CAT.z, 0.36], [to - 0.45, deep - 0.5, 0.45], [from + 0.42, deep - 0.45, 0.45]],
    free: { from: from + 0.35, to: to - 0.35, near: CASE.depth + 0.5, far: deep - 0.3, fire, half: FIRE / 2 },
  }
}
const CURTAINS = [0.3, 0.05, 0.045]

/** What moves, or is only sometimes there, drawn by itself: { name: corners }. */
export function parts() {
  const draw = (f) => {
    const s = createShapes()
    f(s)
    return s.done()
  }
  const hand = (long, wide) => (s) => s.quad([-wide, -long * 0.18, 0], [wide, -long * 0.18, 0], [wide * 0.4, long, 0], [-wide * 0.4, long, 0], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [0.02, 0.02, 0.02], MADE.paint)
  return { chain: draw(make.lampChain), hour: draw(hand(0.045, 0.0042)), minute: draw(hand(0.071, 0.003)), cat: draw(make.cat) }
}
