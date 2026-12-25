// The room as something to use: which book is in the hand, what is under the finger, and a picture of it all when there is
// something new to see.
import { STILL, add, around, aroundX, aroundY, aroundZ, between, clamp, ease, lerp, mix, modelAt, multiply, near, perspective, rotate, turned, undo, viewFrom } from './math.js'
import { CASE, ROOM, TALL, WIDE } from './plan.js'
import { MADE } from './shapes.js'
import { openAngle, sheetsMesh } from './book.js'
import { EACH } from './stage.js'
import { FACING, handTo, handsFor } from './grip.js'
import { STANDING, createWalker } from './walker.js'

const SECONDS = { take: 1.35, back: 0.85, open: 1.9 }
/** How a book is first held: a little to the side, so that its back shows too. */
const SPIN = 0.3
/** The part of a second between two pictures when only the fire moves. */
const CALM = 1 / 32

/** The things that have a key of their own. */
const REACHES = ['chair', 'lamp', 'fire', 'cat']

/**
 * `on`: what happens, for main.js. hover(what | null, at): a book's item or a thing's id. take(item), back(), open(item),
 * done(item) once the book is open, press(id, n) for a thing, near(id) when one
 * with a key is within reach, 'seat' while they sit, or null. need(items) with the books in sight, the nearest first, before
 * each picture that shows others. `state`: what is lit (effects.js), and `still`: nothing moves by itself.
 */
export function createScene(canvas, on, { mobile, motion, state, effects }) {
  const walker = createWalker({ motion })
  const { now: cam } = walker
  let stage = null
  let items = []
  let byId = new Map()
  let room = null
  let look = null
  let list = new Float32Array(EACH * 64)
  let count = 0
  let shown = 0
  /** The part of the picture the book in the hand goes in, as parts of its width and height. */
  let area = { x: 0.5, y: 0.5, w: 1, h: 1 }
  let hover = null
  let hoverThing = null
  let held = null
  let last = null
  /** A book thrown into the fireplace: { item, from, fromTurn, to, toTurn, t, hit, arc }. */
  let burning = null
  /** Where the reader stood before the room took them to a book. */
  let before = null
  /** The reader looks around with a book in the hand: the room is not put in the dark for it then. */
  let looking = false
  /** Sit down as soon as the book is in the hand. */
  let seatNext = false
  /** Things currently within reach, nearest first, and the serialized key of the action menu. */
  let nearby = []
  let menuKey = ''
  const spin = { yaw: SPIN, tilt: 0.05, yawTo: SPIN, tiltTo: 0.05 }
  let dim = 0
  let opening = 0
  let searching = false
  let running = 0
  let previous = 0
  let drawn = 0
  let time = 0
  let stirred = true
  let sharp = 1
  /** A hand on its way to the lamp: { at, t, then }. */
  let reaching = null
  let swing = 0
  let purring = 0
  const slow = []

  const wide = () => canvas.clientWidth || 1
  const high = () => canvas.clientHeight || 1
  const aspect = () => wide() / high()

  // ---- Where a book is

  const homeTurn = (p) => (p.table ? turned(aroundY(p.angle), turned(aroundX(-Math.PI / 2), FACING)) : p.front ? turned(aroundX(-p.back), FACING) : aroundZ(p.lean))

  /** In the hand: before the eye, in the middle of the free part of the picture. */
  function inHand(item) {
    const { h, d } = item.size
    const open = ease(opening * 1.25)
    const across = Math.max(h / (2 * cam.view * 0.6 * area.h), d / (2 * cam.view * aspect() * 0.56 * area.w))
    const close = h / (2 * cam.view * 1.3)
    const far = mix(across, Math.min(across, close), ease((opening - 0.45) / 0.55))
    const at = (part, size) => (part * 2 - 1) * cam.view * size * far
    const place = [at(mix(area.x, 0.5, open), aspect()), -at(mix(area.y, 0.5, open), 1), -far]
    const view = walker.turn()
    const turn = turned(aroundX(mix(spin.tilt, 0, open)), turned(aroundY(mix(spin.yaw, 0, open)), FACING))
    return { place: add(walker.place(), rotate(view, place)), turn: turned(view, turn) }
  }

  /** Move a book on. Whether it is still on its way. */
  function step(item, dt) {
    const out = item === hover || item === held ? 1 : 0
    const was = item.out
    item.out = motion() ? mix(item.out, out, near(13, dt)) : out
    if (Math.abs(item.out - out) < 0.004) item.out = out
    let busy = item.out !== out || was !== item.out
    // It is taken only once the reader is near enough to reach it.
    if (item.taken !== item.goal && !(item.goal && !item.taken && walker.guided)) {
      const pace = motion() ? dt / (item.goal ? SECONDS.take : SECONDS.back) : 1
      item.taken = item.goal ? Math.min(1, item.taken + pace) : Math.max(0, item.taken - pace)
    }
    if (item.taken !== item.goal) busy = true
    const p = item.place
    const home = [p.x, p.y, p.z]
    if (item.at.some((v, i) => Math.abs(v - home[i]) > 0.0004)) {
      item.at = motion() && item.placed ? lerp(item.at, home, near(5, dt)) : home
      busy = true
    } else item.at = home
    item.placed = true
    // Out of the row it is lifted a little, without touching its neighbours.
    const slid = add(item.at, p.table ? [0, 0.012 * item.out, 0] : p.front ? [0, 0.006 * item.out, 0.03 * item.out] : [0, 0, 0.042 * item.out])
    const upright = homeTurn(p)
    if (!item.taken) {
      item.now = slid
      item.turn = upright
      return busy
    }
    const hand = inHand(item)
    const t = item.taken
    const clear = add(slid, p.table ? [0, 0.12, 0] : [0, 0, p.front ? 0.12 : item.size.d + 0.05])
    const [a, b] = [ease((t - 0.26) / 0.36), ease((t - 0.42) / 0.58)]
    item.now = lerp(lerp(slid, clear, a), hand.place, b)
    item.turn = between(upright, hand.turn, ease((t - 0.46) / 0.54))
    return true
  }

  // ---- A picture

  function frame(clock) {
    running = 0
    if (!stage || !room) return
    // With only the fire to see, half as many pictures will do.
    if (!stirred && (clock - drawn) / 1000 < CALM - 0.004) return void (running = requestAnimationFrame(frame))
    const dt = Math.min(0.1, (clock - previous) / 1000 || 0.016)
    if (stirred && clock - previous < 250) measure(clock - previous)
    previous = drawn = clock
    const still = !motion() || state.still
    if (!still) time += dt
    const moves = stirred
    stirred = false
    let busy = walker.step(dt)

    for (const [from, to] of [['yaw', 'yawTo'], ['tilt', 'tiltTo']]) {
      const off = spin[to] - spin[from]
      if (!off) continue
      spin[from] = Math.abs(off) < 0.002 ? spin[to] : spin[from] + off * near(11, dt)
      busy = true
    }
    const dimTo = held ? (looking ? 0.12 : 0.55) : 0
    if (dim !== dimTo) {
      dim = motion() && Math.abs(dim - dimTo) > 0.01 ? mix(dim, dimTo, near(5, dt)) : dimTo
      busy = true
    }
    if (seatNext && held?.taken === 1 && !held.opens) sit()
    if (held?.opens && held.taken === 1) {
      opening = Math.min(1, opening + (motion() ? dt / SECONDS.open : 1))
      busy = true
      if (opening > 0.7 && !held.told) {
        held.told = true
        on.done(held)
      }
    }
    if (last && !held && last.taken < 0.4 && before) {
      // Back to where the reader was, unless they walked on with the book.
      walker.to(before.pose, { at: 3.6, sit: before.sitting })
      before = null
    }
    if (reaching) {
      reaching.t += dt / 0.62
      if (reaching.t > 0.5 && reaching.then) {
        reaching.then()
        reaching.then = null
        swing = 1
      }
      if (reaching.t >= 1) reaching = null
      busy = true
    }
    if (swing) {
      swing = Math.max(0, swing - dt * 0.45)
      busy = true
    }
    purring = Math.max(0, purring - dt)
    if (burning) {
      const FLY = 0.72
      const ASH = 2.65
      burning.t += motion() ? dt : FLY + ASH
      if (burning.t < FLY) {
        const p = ease(burning.t / FLY)
        const q = 1 - p
        // Quadratic Bezier swooping cleanly below the stone lintel right into the open firebox mouth.
        burning.item.now = [0, 1, 2].map((i) => q * q * burning.from[i] + 2 * q * p * burning.mid[i] + p * p * burning.to[i])
        const tumble = turned(aroundY((1 - p) * 4.4), aroundX((1 - p) * 5.2))
        burning.item.turn = between(turned(burning.fromTurn, tumble), burning.toTurn, ease(p * 1.15))
        burning.item.open = Math.sin(p * Math.PI) * 0.55
        burning.item.burn = 0
      } else {
        if (!burning.hit) {
          burning.hit = true
          on.ignite?.(burning.to)
        }
        const b = clamp((burning.t - FLY) / ASH, 0, 1)
        burning.item.now = [burning.to[0], burning.to[1] - b * 0.025, burning.to[2]]
        burning.item.turn = burning.toTurn
        burning.item.open = 0.28 + b * 0.42
        burning.item.burn = ease(b)
        effects.ember(burning.to, dt)
        if (b >= 1) burning = null
      }
      busy = true
    }
    if (effects.step(dt, state, look, still)) busy = true

    const eye = walker.place()
    let moved = false
    if (busy || moves || held || last || burning) moved = placeBooks(dt, eye)
    if (moved) busy = true
    if (last && !last.taken && !last.goal) last = null

    const view = walker.turn()
    tellActions(eye, view)
    const camera = multiply(perspective(cam.view, aspect(), 0.05, 60), viewFrom(eye, view))
    let sheets = null
    if (held && opening > 0) {
      const turns = [0.24, 0.32, 0.4, 0.5].map((start) => ease((opening - start) / 0.4))
      sheets = { data: sheetsMesh(held.size, turns, MADE.paper), model: modelAt(held.now, held.turn) }
    }
    const inHands = held ?? last
    const hands = !look.hands ? [] : inHands?.taken > 0 && !inHands.returns ? handsFor({ book: inHands, opening, spin: spin.yaw, tilt: spin.tilt, eye, view }) : reaching ? [handTo(reaching.at, 1 - Math.abs(reaching.t * 2 - 1), eye, view)] : []
    stage.draw({
      list: moves || busy ? list : null, count, shown, moved, camera, eye, look, time, dim, sheets, hands,
      mood: effects.mood(room, look, time),
      things: parts(),
      shining: effects.shining(room, look, time, eye),
    })
    if (hover) on.hover(hover, onScreen(add(hover.now, [0, hover.place.table ? 0.03 : hover.size.h / 2 + 0.012, 0])))
    if (busy) stirred = true
    if (busy || !still) wake()
  }

  /** Contextual actions available right now, for the console-style action bar. */
  function tellActions(eye, view) {
    const ahead = rotate(view, [0, 0, -1])
    const flatAhead = Math.hypot(ahead[0], ahead[2]) || 1
    const found = []
    for (const { id, boxes } of room.things) {
      if (!REACHES.includes(id)) continue
      const [x, , z] = middleOf(boxes[0])
      const [dx, dz] = [x - eye[0], z - eye[2]]
      const far = Math.hypot(dx, dz)
      const aim = far > 0.001 ? (dx * ahead[0] + dz * ahead[2]) / (far * flatAhead) : 1
      if (far < 2.25 && aim > 0.52) found.push({ id, far })
    }
    found.sort((a, b) => a.far - b.far)
    nearby = found.map((f) => f.id)

    let actions
    if (burning || held?.opens) actions = []
    else if (held) actions = ['read', 'burn', walker.sitting ? 'seat' : 'chair', 'back']
    else if (walker.sitting) actions = ['seat', 'fire', 'lamp']
    else actions = [...(hover ? ['take'] : []), ...nearby.slice(0, 3)]

    const key = `${actions.join(',')}|${walker.sitting ? 1 : 0}|${state.fire ? 1 : 0}|${held?.book.id ?? ''}`
    if (key !== menuKey) {
      menuKey = key
      on.actions?.(actions, walker.sitting)
    }
  }
  function placeBooks(dt, eye) {
    let moved = !!burning
    const seen = []
    for (const item of items) {
      if (item === burning?.item) continue
      const close = Math.abs(item.place.x - eye[0]) < 13
      if ((close || item.taken || !item.placed) && step(item, dt)) moved = true
      if (close || item.taken) seen.push(item)
    }
    if (burning) seen.push(burning.item)
    for (const item of seen) item.far = Math.hypot(item.now[0] - eye[0], item.now[2] - eye[2])
    // First those in the picture, the nearest first; the others only cast shadows.
    const [right, up, ahead] = [[1, 0, 0], [0, 1, 0], [0, 0, -1]].map((v) => rotate(walker.turn(), v))
    const [w, h] = [cam.view * aspect(), cam.view]
    const [edgeW, edgeH] = [w, h].map((v) => 0.22 * Math.hypot(1, v))
    shown = 0
    for (const item of seen) {
      const off = item.now.map((v, i) => v - eye[i])
      const [x, y, z] = [right, up, ahead].map((way) => off[0] * way[0] + off[1] * way[1] + off[2] * way[2])
      item.shown = item === burning?.item || (z > -0.22 && Math.abs(x) < z * w + edgeW && Math.abs(y) < z * h + edgeH)
      if (item.shown) shown++
    }
    seen.sort((a, b) => b.shown - a.shown || a.far - b.far)
    on.need(seen)
    if (list.length < seen.length * EACH) list = new Float32Array(Math.ceil(seen.length * 1.4) * EACH)
    seen.forEach((item, i) => {
      const isBurn = item === burning?.item
      const dark = !isBurn && searching && !item.found ? 0.9 : 0
      if (item.dark !== dark) {
        item.dark = Math.abs(item.dark - dark) < 0.02 || !motion() ? dark : mix(item.dark, dark, near(9, dt))
        moved = true
      }
      const own = item.taken > 0 && !isBurn
      const at = i * EACH
      list.set(item.now, at)
      list[at + 3] = isBurn ? openAngle(item.open ?? 0) : item === held ? openAngle(ease((opening - 0.04) / 0.5)) : 0
      list.set(item.turn, at + 4)
      list[at + 8] = item.size.t
      list[at + 9] = item.size.h
      list[at + 10] = item.size.d
      list[at + 11] = isBurn ? -(item.burn ?? 0) : own ? 0 : item.out * 0.07 + (searching && item.found ? 0.05 : 0)
      list.set(item.colour, at + 12)
      list[at + 15] = own || isBurn ? 0 : item.dark
      list[at + 16] = item.spine
      list[at + 17] = (own || isBurn) && item.close ? -2 : item.cover
      list[at + 18] = item.ribbon ? 1 : 0
      list[at + 19] = isBurn ? 0 : ease(item.taken * 1.4)
      list[at + 20] = isBurn ? -1000 : (item.place.middle ?? -1000)
    })
    count = seen.length
    return moved
  }

  /** The parts of the room that move by themselves. */
  function parts() {
    const [x, y, z, r] = room.clock
    const now = new Date()
    const minutes = now.getMinutes() + now.getSeconds() / 60
    const hand = (part, off) => modelAt([x, y, z + off], aroundZ(-part * 2 * Math.PI))
    const breath = 1 + 0.022 * Math.sin(time * (purring ? 3.2 : 1.5)) + (purring ? 0.004 * Math.sin(time * 70) : 0)
    const cat = modelAt(room.cat.at, aroundY(room.cat.angle))
    for (const i of [4, 5, 6]) cat[i] *= breath
    return [
      { name: 'hour', model: hand((now.getHours() % 12) / 12 + minutes / 720, r * 0.03) },
      { name: 'minute', model: hand(minutes / 60, r * 0.05) },
      { name: 'cat', model: cat },
      { name: 'chain', model: modelAt(room.chain, around([1, 0, 0], Math.sin(time * 9) * 0.35 * swing * swing)) },
    ]
  }
  const wake = () => {
    if (!running && stage) running = requestAnimationFrame(frame)
  }
  const stir = () => {
    stirred = true
    wake()
  }

  /** On a slow device the picture is drawn with fewer dots, rather than fewer times. */
  function measure(ms) {
    slow.push(ms)
    if (slow.length < 30) return
    const usual = slow.sort((a, b) => a - b)[15]
    slow.length = 0
    if (usual > 26 && sharp > 0.5) {
      sharp *= 0.82
      resize()
    }
  }
  function resize() {
    if (!stage) return
    const most = mobile ? 1.3e6 : 3.6e6
    const [w, h] = [wide(), high()]
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(most / (w * h))) * sharp
    stage.resize(Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)))
    walker.setAspect(aspect())
    stir()
  }

  /** Where a place in the room is in the picture, in pixels. */
  function onScreen(place) {
    const [x, y, z] = rotate(undo(walker.turn()), add(place, walker.place().map((v) => -v)))
    return { x: (x / (-z * cam.view * aspect()) / 2 + 0.5) * wide(), y: (0.5 - y / (-z * cam.view) / 2) * high() }
  }

  // ---- What is under a finger

  const wayOf = (x, y) => rotate(walker.turn(), [((x / wide()) * 2 - 1) * cam.view * aspect(), (1 - (y / high()) * 2) * cam.view, -1])
  /** How far along a line a box is, or Infinity. */
  function hits(o, d, from, to) {
    let [enter, leave] = [0, Infinity]
    for (let i = 0; i < 3; i++) {
      const [a, b] = [(from[i] - o[i]) / d[i], (to[i] - o[i]) / d[i]]
      enter = Math.max(enter, Math.min(a, b))
      leave = Math.min(leave, Math.max(a, b))
    }
    return enter <= leave ? enter : Infinity
  }
  /** { item } for a book, { thing }, { shelf: x } for a bookcase, or { floor: [x, z] }. */
  function under(x, y) {
    if (!room) return {}
    const [from, way] = [walker.place(), wayOf(x, y)]
    let [best, nearest] = [{}, Infinity]
    const meet = (what, far) => {
      if (far < nearest) [best, nearest] = [what, far]
    }
    for (const item of items) {
      if (item === burning?.item || !item.now || (!item.taken && Math.abs(item.at[0] - from[0]) > 13)) continue
      const back = undo(item.turn)
      const half = [item.size.t / 2 + 0.0006, item.size.h / 2, item.size.d / 2]
      meet({ item }, hits(rotate(back, add(from, item.now.map((v) => -v))), rotate(back, way), half.map((v) => -v), half))
    }
    for (const thing of room.things) for (const box of thing.boxes) meet({ thing }, hits(from, way, box.from, box.to))
    if (way[1] < 0) {
      const far = -from[1] / way[1]
      const [fx, fz] = [from[0] + way[0] * far, from[2] + way[2] * far]
      if (fx > room.box.from && fx < room.box.to && fz > 0 && fz < ROOM.deep) meet({ floor: [fx, fz] }, far)
    }
    for (const c of room.cases) {
      const far = hits(from, way, [c - WIDE / 2, 0, 0], [c + WIDE / 2, TALL, CASE.depth])
      // The books in it stand a little behind its front.
      if (far < nearest && !(best.item && nearest < far + 1)) [best, nearest] = [{ shelf: c }, far]
    }
    return best
  }

  // ---- What the reader does

  function setHover(item, thing = null) {
    if (item === hover && thing === hoverThing) return
    const other = item !== hover
    hover = item
    hoverThing = thing
    on.hover(item ?? thing, item || !thing ? null : onScreen(middleOf(thing.boxes[0])))
    if (other) stir()
  }
  const middleOf = ({ from, to }) => [(from[0] + to[0]) / 2, to[1] + 0.03, (from[2] + to[2]) / 2]

  /** Where to stand to reach a book. */
  function reachOf(item) {
    const { x, y, z, table } = item.place
    if (table) return walker.sitting ? null : { x: x - 0.12, z: z + 0.62, y: 1.28, yaw: 0, pitch: -0.75 }
    const eye = clamp(y + 0.24, 0.82, 1.62)
    return { x: x - 0.06, z: CASE.depth + 0.8, y: eye, yaw: 0, pitch: Math.atan2(y - eye, 0.8) * 0.7 }
  }
  function take(item) {
    if (held === item) return
    const coming = before
    putBack()
    before = coming ?? { pose: { ...walker.goal }, sitting: walker.sitting }
    const pose = reachOf(item)
    if (pose) walker.to(pose, { at: 5.4 })
    held = item
    looking = false
    seatNext = before.sitting
    item.goal = 1
    item.opens = item.told = item.returns = false
    opening = 0
    Object.assign(spin, { yaw: SPIN, tilt: 0.05, yawTo: SPIN, tiltTo: 0.05 })
    setHover(null)
    on.take(item)
    stir()
  }
  function putBack() {
    if (!held) return
    held.goal = 0
    held.opens = false
    seatNext = false
    // From across the room it finds its way without a hand.
    held.returns = Math.hypot(held.place.x - cam.x, held.place.z - cam.z) > 2.1
    opening = 0
    last = held
    held = null
    on.back()
    stir()
  }
  function open() {
    if (!held || held.opens) return
    held.opens = true
    on.open(held)
    stir()
  }
  /** Throw the held book into the fireplace and burn it to ashes. */
  function burn(item = held) {
    if (!item || !room) return
    const from = [...(item.now ?? [item.place.x, item.place.y, item.place.z])]
    const fromTurn = [...(item.turn ?? STILL)]
    if (held === item) held = null
    if (last === item) last = null
    if (hover === item) setHover(null)
    before = null
    seatNext = false
    opening = 0
    item.goal = 0
    item.taken = 0
    item.burn = 0
    item.open = 0
    const [fx, fy, fz] = room.fire
    const to = [fx + (Math.random() - 0.5) * 0.1, fy + 0.28, fz + 0.16]
    const mid = [(from[0] + fx) * 0.5, Math.min(0.62, Math.max(0.46, from[1] * 0.45)), Math.max(1.05, from[2] * 0.55 + 0.45)]
    const toTurn = turned(aroundY(0.14 + (Math.random() - 0.5) * 0.3), turned(aroundX(-0.52), FACING))
    burning = { item, from, fromTurn, mid, to, toTurn, t: 0, hit: false }
    // Frame the fireplace smoothly so the throw and burning are clearly in sight.
    const camFar = Math.hypot(fx - cam.x, fz - cam.z)
    const wantYaw = Math.atan2(cam.x - fx, cam.z - fz)
    const yawDiff = Math.abs((((wantYaw - cam.yaw) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI)
    if (!walker.sitting && (camFar > 3.0 || camFar < 1.65 || yawDiff > 0.65)) {
      const gx = clamp(cam.x, fx - 0.95, fx + 0.65)
      const gz = clamp(cam.z, 1.95, 2.55)
      walker.to({ x: gx, y: STANDING, z: gz, yaw: Math.atan2(gx - fx, gz - fz), pitch: -0.42 }, { at: 5.2 })
    } else {
      walker.to({ yaw: wantYaw, pitch: clamp(Math.atan2(fy + 0.34 - cam.y, Math.max(0.7, camFar)), -0.78, 0.15) }, { sit: walker.sitting, at: 5.4 })
    }
    on.burnStart?.(item)
    stir()
  }
  /** Do something to a thing: with a hand, if it is within reach. */
  function touch(at, then) {
    const off = Math.hypot(...at.map((v, i) => v - walker.place()[i]))
    if (off > 1.9 || held || !look.hands || !motion()) return then()
    reaching = { at, t: 0, then }
    stir()
  }
  /** The reader goes somewhere, or looks around: with a book in the hand it comes along, and they stay there. */
  function along() {
    if (!held) return
    looking = true
    before = null
    seatNext = false
  }
  const sit = () => {
    // The book is not in the hand yet: first that.
    if (held && held.taken < 1) return void (seatNext = true)
    along()
    before = null
    walker.to({ ...room.seat, pitch: -0.12 }, { sit: true, at: 3.4 })
    stir()
  }
  function goBefore(x) {
    along()
    walker.to(walker.before(x), { at: 4 })
    stir()
  }

  /** On the book in the hand, or right beside it: a drag from there turns the book, and from elsewhere the reader. */
  function nearHeld({ x, y }) {
    // As large as its cover, however the book is turned just now.
    const { h, d } = held.size
    const middle = onScreen(held.now)
    const dots = high() / (2 * cam.view * Math.hypot(...held.now.map((v, i) => v - walker.place()[i])))
    return Math.abs(x - middle.x) < (d / 2) * dots + 16 && Math.abs(y - middle.y) < (h / 2) * dots + 16
  }

  const fingers = new Map()
  let drag = null
  const placeOf = (e) => {
    const box = canvas.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  const listen = (name, f, options) => canvas.addEventListener(name, f, options)
  listen('pointerdown', (e) => {
    if (e.button) return
    const p = placeOf(e)
    fingers.set(e.pointerId, p)
    canvas.setPointerCapture(e.pointerId)
    drag = { from: p, last: p, far: fingers.size > 1, on: under(p.x, p.y), turns: held && nearHeld(p) }
    if (e.pointerType !== 'mouse' && !held && drag.on.item) setHover(drag.on.item)
  })
  listen('pointermove', (e) => {
    const p = placeOf(e)
    if (!drag || !fingers.has(e.pointerId)) {
      if (e.pointerType !== 'mouse') return
      const { item, thing, shelf } = under(p.x, p.y)
      setHover(item === held ? null : item ?? null, item ? null : thing)
      canvas.style.cursor = item || thing || (shelf != null && !held) ? 'pointer' : 'grab'
      return
    }
    const was = fingers.get(e.pointerId)
    fingers.set(e.pointerId, p)
    if (!drag.far) {
      if (Math.hypot(p.x - drag.from.x, p.y - drag.from.y) < (e.pointerType === 'mouse' ? 5 : 10)) return
      drag.far = true
      setHover(null)
    }
    const [dx, dy] = [(p.x - was.x) / fingers.size, (p.y - was.y) / fingers.size]
    if (held && drag.turns) {
      spin.yawTo += dx * 0.011
      spin.tiltTo = clamp(spin.tiltTo + dy * 0.008, -1.1, 1.1)
    } else if (fingers.size > 1) {
      const other = [...fingers].find(([id]) => id !== e.pointerId)[1]
      const long = (a) => Math.hypot(a.x - other.x, a.y - other.y) || 1
      walker.nearer((long(p) / long(was) - 1) * 2.4, wayOf((p.x + other.x) / 2, (p.y + other.y) / 2))
      const metres = (2 * cam.view * Math.max(0.8, cam.z - CASE.depth)) / high()
      walker.side(dx * metres, dy * metres)
    } else {
      canvas.style.cursor = 'grabbing'
      walker.look(dx, dy, high())
      along()
    }
    stir()
  })
  const lift = (e) => {
    if (!fingers.delete(e.pointerId) || fingers.size) return
    const { far, on: hit } = drag
    drag = null
    canvas.style.cursor = ''
    if (e.type === 'pointercancel' || far) return setHover(null)
    if (held && hit.item === held) return open()
    // Beside things and the floor, a press puts the book back.
    if (held && !hit.item && !hit.thing && !hit.floor) return putBack()
    setHover(null)
    if (hit.item) take(hit.item)
    else if (hit.thing) on.press(hit.thing.id, hit.thing.n)
    else if (hit.shelf != null) goBefore(hit.shelf)
    else if (hit.floor) {
      along()
      walker.to({ x: hit.floor[0], z: hit.floor[1], y: STANDING }, { at: 3.2 })
      stir()
    }
  }
  listen('pointerup', lift)
  listen('pointercancel', lift)
  listen('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !drag) setHover(null)
  })
  listen('wheel', (e) => {
    e.preventDefault()
    if (held) return
    const p = placeOf(e)
    walker.nearer(clamp(-e.deltaY * (e.deltaMode ? 18 : 1), -160, 160) * (e.ctrlKey ? 0.012 : 0.0036), wayOf(p.x, p.y))
    setHover(null)
    stir()
  }, { passive: false })

  /** The next book that way: along the shelf, or on the one above or below. */
  function beside(from, dx, dy) {
    let [best, nearest] = [null, Infinity]
    for (const item of items) {
      if (item === from || item.place.table || (searching && !item.found)) continue
      const [x, y] = [item.place.x - from.place.x, item.place.row - from.place.row]
      if (dx ? x * dx <= 0 || y : y !== dy) continue
      if (Math.abs(x) < nearest) [best, nearest] = [item, Math.abs(x)]
    }
    return best
  }
  /** Go to where a book can be seen well. */
  function show(item) {
    if (item.place.table) return
    if (cam.z - CASE.depth > 2.4 || Math.abs(item.place.x - walker.goal.x) > WIDE * 0.6 || Math.abs(walker.goal.yaw) > 0.5) goBefore(item.place.middle)
  }
  const WALK = { KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right', KeyQ: 'turnLeft', KeyE: 'turnRight', ShiftLeft: 'run' }
  listen('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return
    if (WALK[e.code]) {
      along()
      walker.keys.add(WALK[e.code])
      stir()
      return
    }
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (way && held) {
      spin.yawTo += way[0] * 0.5
      spin.tiltTo = clamp(spin.tiltTo + way[1] * 0.3, -1.1, 1.1)
      stir()
    } else if (way) {
      const first = [...items].filter((i) => !i.place.table && (!searching || i.found)).sort((a, b) => Math.abs(a.place.x - cam.x) + a.place.row - Math.abs(b.place.x - cam.x) - b.place.row)[0]
      const next = hover && !hover.place.table ? beside(hover, ...way) : first
      if (next) {
        setHover(next)
        show(next)
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (held) open()
      else if (hover) take(hover)
    } else return
    e.preventDefault()
  })
  listen('keyup', (e) => walker.keys.delete(WALK[e.code]))
  listen('blur', () => {
    walker.keys.clear()
    setHover(null)
  })

  return {
    walker,
    /** Draw with this from now on: a new one after the graphics card had to let go of the last. */
    use(next) {
      stage = next
      resize()
    },
    resize,
    stir,
    /** Every book, with its place (plan.js), in this room (room.js). Those that were here already go to their new one. */
    setBooks(next, furnished) {
      items = next
      room = furnished
      byId = new Map(items.map((i) => [i.book.id, i]))
      walker.setRoom(room)
      if (hover && byId.get(hover.book.id) !== hover) setHover(null)
      if (held && byId.get(held.book.id) !== held) putBack()
      stir()
    },
    setLook(next) {
      look = next
      stir()
    },
    setArea(next) {
      area = next
      stir()
    },
    setSearch(any) {
      searching = any
      stir()
    },
    /** The first look: at the whole room, or on a narrow screen at the bookcase with `item`. */
    stand() {
      along()
      walker.stand()
      stir()
    },
    start(item) {
      along()
      if (aspect() < 0.85) walker.to(walker.before(item?.place.middle ?? room.cases[0]), { jump: true })
      else {
        const { fire, far } = room.free
        walker.to({ x: fire - 0.75, y: STANDING, z: far, yaw: -0.1, pitch: -0.08 }, { jump: true })
        if (motion()) walker.to({ x: fire - 0.6, z: far - 0.45, yaw: -0.09 }, { at: 1.1 })
      }
      stir()
    },
    /** The book that was read goes back to its place. */
    returned(item) {
      const pose = reachOf(item)
      if (pose) walker.to(pose, { jump: true })
      before = null
      item.taken = 1
      item.goal = 0
      item.returns = false
      last = item
      Object.assign(spin, { yaw: 0, tilt: 0, yawTo: 0, tiltTo: 0 })
      dim = 0.5
        stir()
    },
    /** To the bookcase beside this one: -1 or 1. */
    beside(way) {
      const { cases } = room
      const at = cases.reduce((best, x, i) => (Math.abs(x - walker.goal.x) < Math.abs(cases[best] - walker.goal.x) ? i : best), 0)
      goBefore(cases[clamp(at + (Math.abs(cases[at] - walker.goal.x) > 0.4 && Math.sign(cases[at] - walker.goal.x) === way ? 0 : way), 0, cases.length - 1)])
    },
    show,
    goBefore,
    sit,
    touch,
    pet() {
      purring = 5
      stir()
    },
    take,
    putBack,
    open,
    burn,
    get hover() {
      return hover
    },
    get near() {
      return nearby[0] ?? (walker.sitting ? 'seat' : null)
    },
    get nearby() {
      return nearby
    },
    get held() {
      return held
    },
    get room() {
      return room
    },
    stop() {
      cancelAnimationFrame(running)
      running = 0
      stage = null
    },
  }
}

export const newItem = (book) => ({ book, place: null, at: [0, 0, 0], now: null, turn: STILL, out: 0, taken: 0, goal: 0, dark: 0, found: true, spine: -1, cover: -1, placed: false })
