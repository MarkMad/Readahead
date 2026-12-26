// A hand: its shape, its bones, and how it holds a book. A right hand, with its fingers up (+y), its palm to the reader (+z)
// and its thumb at the right (+x). The left one is its mirror image. In metres, from the wrist.
import { egg, limb, melt, sculpt } from './clay.js'
import { add, cross, fromAxes, lerp, rotate, undo, unit } from './math.js'

/** From the little finger's neighbour to the thumb: where it begins, which way it goes, its three parts and how thick they are. */
const FINGERS = [
  { root: [0.027, 0.092, 0], way: [0.07, 1, 0], parts: [0.04, 0.025, 0.02], thick: [0.0096, 0.0087, 0.008, 0.0068] },
  { root: [0.0085, 0.096, -0.001], way: [0.01, 1, 0], parts: [0.045, 0.029, 0.021], thick: [0.0098, 0.0089, 0.0081, 0.007] },
  { root: [-0.0105, 0.092, 0], way: [-0.05, 1, 0], parts: [0.041, 0.027, 0.021], thick: [0.0093, 0.0084, 0.0077, 0.0066] },
  { root: [-0.028, 0.082, 0.001], way: [-0.13, 1, 0], parts: [0.032, 0.02, 0.018], thick: [0.0083, 0.0075, 0.0068, 0.0058] },
  { root: [0.02, 0.018, 0.005], way: [0.74, 0.64, 0.2], parts: [0.045, 0.034, 0.026], thick: [0.0142, 0.0116, 0.0104, 0.0082] },
].map((f) => ({ ...f, way: unit(f.way) }))
const THUMB = 4
/** The palm, three for each finger, and the forearm sleeve. */
export const BONES = 17

/** Where the joints of a finger are, when its parts go these ways. */
function joints({ root, parts }, ways) {
  const all = [root]
  parts.forEach((long, i) => all.push(add(all[i], ways[i].map((v) => v * long))))
  return all
}
const RESTING = FINGERS.map((f) => joints(f, [f.way, f.way, f.way]))

function palm(p) {
  let d = limb(p, [-0.013, -0.045, 0], [0.013, -0.045, 0], 0.0175)
  d = melt(d, limb(p, [-0.012, -0.005, 0], [0.013, -0.005, 0], 0.0165), 0.03)
  for (const [x, f] of [[0.015, 0], [0.005, 1], [-0.006, 2], [-0.016, 3]]) d = melt(d, limb(p, [x, 0.005, 0], FINGERS[f].root, 0.0145, 0.0108), 0.012)
  // The heels of the hand, under the thumb and under the little finger.
  d = melt(d, egg(p, [0.021, 0.034, 0.008], [0.016, 0.03, 0.013]), 0.014)
  return melt(d, egg(p, [-0.023, 0.036, 0.006], [0.012, 0.032, 0.012]), 0.014)
}
const finger = (p, f) => {
  const [at, { thick }] = [RESTING[f], FINGERS[f]]
  return [0, 1, 2].reduce((d, i) => melt(d, limb(p, at[i], at[i + 1], thick[i], thick[i + 1]), 0.003), 1)
}

/** Corners of [place, normal, two bones, the weight of the first, what it is (0 skin, 1 a nail, 2 wool), u, v]. */
export function handMesh() {
  const far = (p) => {
    let d = palm(p)
    let fingers = 1
    for (let f = 0; f < 5; f++) fingers = melt(fingers, finger(p, f), 0.0012)
    return melt(d, fingers, 0.009)
  }
  const out = []
  const known = new Map()
  for (const c of sculpt(far, [-0.062, -0.075, -0.03], [0.1, 0.202, 0.038], 0.0033)) {
    // Six triangles share a corner.
    if (known.has(c)) {
      out.push(...known.get(c))
      continue
    }
    const p = c.slice(0, 3)
    // The bone it is nearest to, and the one next to that on the same finger.
    const inPalm = palm(p)
    let best = { bone: 0, d: inPalm, f: -1, i: 0 }
    for (let f = 0; f < 5; f++)
      for (let i = 0; i < 3; i++) {
        const d = limb(p, RESTING[f][i], RESTING[f][i + 1], FINGERS[f].thick[i], FINGERS[f].thick[i + 1])
        if (d < best.d) best = { bone: 1 + f * 3 + i, d, f, i }
      }
    let [other, weight, nail] = [best.bone, 1, 0]
    if (best.f >= 0) {
      const { f, i } = best
      const along = FINGERS[f].way.reduce((sum, v, n) => sum + v * (p[n] - RESTING[f][i][n]), 0) / FINGERS[f].parts[i]
      const bend = f === THUMB && !i ? 0.7 : 0.3
      if (along < bend) [other, weight] = [i ? best.bone - 1 : 0, 0.5 + (0.5 * Math.max(along, -bend)) / bend]
      else if (along > 1 - 0.3 && i < 2) [other, weight] = [best.bone + 1, 0.5 + (0.5 * (1 - along)) / 0.3]
      const outside = f === THUMB ? 1 : -1
      if (i === 2 && along > 0.32 && along < 1.18 && c[5] * outside > 0.6) nail = 1
    }
    known.set(c, [...c, best.bone, other, Math.min(1, Math.max(0, weight)), nail, 0, 0])
    out.push(...known.get(c))
  }
  // The sleeve of a jumper: a folded cuff that bends at the wrist, then extends past the shoulder.
  const outline = [
    [0.024, -0.034], [0.031, -0.031], [0.0345, -0.037], [0.0352, -0.048], [0.0356, -0.06],
    [0.0358, -0.074], [0.0332, -0.086], [0.0358, -0.098], [0.04, -0.14], [0.045, -0.24],
    [0.05, -0.4], [0.055, -0.64], [0.06, -0.94], [0.064, -1.25],
  ]
  const steps = 40
  let run = 0
  for (let i = 0; i < outline.length - 1; i++) {
    const [[r0, y0], [r1, y1]] = [outline[i], outline[i + 1]]
    const long = Math.hypot(r1 - r0, y1 - y0)
    for (let k = 0; k < steps; k++) {
      const at = (r, y, n, v) => {
        const a = (n / steps) * Math.PI * 2
        const [s, c] = [Math.sin(a), Math.cos(a)]
        const normal = unit([(c * (y0 - y1)) / long, (r1 - r0) / long, (s * (y0 - y1)) / long / 0.8])
        const palmWeight = Math.min(1, Math.max(0, (y + 0.096) / 0.06))
        return [c * r * 1.08, y, s * r * 0.86, ...normal, 0, 16, palmWeight, 2, (n / steps) * 0.24, v]
      }
      const [a, b, c, d] = [at(r0, y0, k, run), at(r0, y0, k + 1, run), at(r1, y1, k + 1, run + long), at(r1, y1, k, run + long)]
      out.push(...a, ...b, ...c, ...a, ...c, ...d)
    }
    run += long
  }
  return { data: new Float32Array(out), size: 12 }
}

// ---- How it is held: for each finger, the ways its three parts go

const SLANT = 0.98
function handAxes(fingers, palmDir) {
  const y = unit(fingers)
  const x = unit(cross(y, palmDir))
  return fromAxes(x, y, cross(x, y))
}

/** Around the right edge of a book that shows its front, `thick` metres thick, with the edge at x = 0: wrist place and turn. */
export function holdPose(thick) {
  const extra = Math.max(0, thick - 0.02)
  return {
    place: [0.014 + extra * 1.1, -0.105 + extra * 0.25, -thick / 2 - 0.019 + extra * 0.34],
    turn: handAxes([-Math.cos(SLANT), Math.sin(SLANT), 0], [-0.12 - extra * 11.5, 0.05, 1]),
  }
}

const bent = (out, first, second, third) => [first, first + second, first + second + third].map((a) => unit([out * Math.cos(a), Math.cos(a), Math.sin(a)]))
const POSES = {
  /** Around the edge of a book: the fingers behind it, flexing slightly back as the palm rolls around thicker bindings. */
  hold: (extra) => [
    bent(0.1, 0.02 - extra * 4.5, 0.08 - extra * 2.5, 0.06),
    bent(0.02, 0.04 - extra * 4.5, 0.08 - extra * 2.5, 0.08),
    bent(-0.05, 0.05 - extra * 4.5, 0.1 - extra * 2.5, 0.1),
    bent(-0.14, 0.08 - extra * 4.5, 0.12 - extra * 2.5, 0.12),
    null,
  ],
  /** Reaching for something. */
  reach: [bent(0.08, 0.1, 0.12, 0.1), bent(0.02, 0.28, 0.3, 0.2), bent(-0.04, 0.42, 0.42, 0.3), bent(-0.12, 0.55, 0.5, 0.35), [unit([0.55, 0.75, 0.36]), unit([0.2, 0.9, 0.42]), unit([0.05, 0.95, 0.3])]],
}

/** The thumb's parts, arching cleanly around the book's outer edge onto its front cover without clipping. */
function thumbAround(thick, lift) {
  const f = FINGERS[THUMB]
  const { place: wrist, turn: holdTurn } = holdPose(thick)
  const inv = undo(holdTurn)
  const toHand = (bp) => rotate(inv, bp.map((v, i) => v - wrist[i]))
  const toBook = (hp) => add(wrist, rotate(holdTurn, hp))
  const extra = Math.max(0, thick - 0.02)
  const reachIn = Math.max(0.013, 0.022 - extra * 0.2)
  const target = toHand([-reachIn + lift * 0.25, -0.012 - extra * 0.12, thick / 2 + 0.012 + lift])
  const knee1 = toHand([0.021 + extra * 0.22, -0.05, Math.min(thick / 2 + 0.008, -thick / 2 + 0.038 + extra * 0.72)])
  const knee2 = toHand([0.015 + extra * 0.1, -0.024, thick / 2 + 0.016 + lift * 0.5])
  const at = [f.root, knee1, knee2, target]
  const long = (a, b, l) => add(a, unit(b.map((v, i) => v - a[i])).map((v) => v * l))
  const clear = (hp, r, preferZ) => {
    const bp = toBook(hp)
    const pad = r + 0.003
    if (bp[0] < pad && bp[2] < thick / 2 + pad) {
      const penX = pad - bp[0]
      const penZ = thick / 2 + pad - bp[2]
      if (preferZ ? penZ < penX * 1.4 : penX <= penZ) bp[0] = pad
      else bp[2] = thick / 2 + pad
      return toHand(bp)
    }
    return hp
  }
  for (let i = 0; i < 16; i++) {
    at[3] = target
    at[2] = clear(long(at[3], at[2], f.parts[2]), f.thick[2], true)
    at[1] = clear(long(at[2], at[1], f.parts[1]), f.thick[1], false)
    at[1] = clear(long(at[0], at[1], f.parts[0]), f.thick[1], false)
    at[2] = clear(long(at[1], at[2], f.parts[1]), f.thick[2], true)
    at[3] = long(at[2], at[3], f.parts[2])
  }
  return [0, 1, 2].map((i) => unit(at[i + 1].map((v, n) => v - at[i][n])))
}

/**
 * The bones, as matrices for the shader. `hold`: from 0, reaching, to 1, holding. `thick`: how thick what it holds is,
 * `lift`: how far the thumb is off it, and `armWay`: direction of the forearm toward the shoulder in local hand space.
 */
export function bonesOf(hold, thick, lift, armWay = [0, -1, 0]) {
  const out = new Float32Array(BONES * 16)
  out.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const extra = Math.max(0, thick - 0.02)
  const holdFingers = POSES.hold(extra)
  const thumb = thumbAround(thick, lift)
  FINGERS.forEach((f, n) => {
    const held = holdFingers[n] ?? thumb
    const ways = held.map((way, i) => unit(lerp(POSES.reach[n][i], way, hold)))
    const at = joints(f, ways)
    ways.forEach((way, i) => {
      const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((axis) => swung(f.way, way, axis))
      const from = RESTING[n][i]
      const moved = at[i].map((v, c) => v - (x[c] * from[0] + y[c] * from[1] + z[c] * from[2]))
      out.set([...x, 0, ...y, 0, ...z, 0, ...moved, 1], (1 + n * 3 + i) * 16)
    })
  })
  // Bone 16: forearm pivoting smoothly at the wrist cuff toward the reader's shoulder.
  const pivot = [0, -0.048, 0]
  const way = unit(armWay)
  const [ax, ay, az] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((axis) => swung([0, -1, 0], way, axis))
  const moved = pivot.map((v, c) => v - (ax[c] * pivot[0] + ay[c] * pivot[1] + az[c] * pivot[2]))
  out.set([...ax, 0, ...ay, 0, ...az, 0, ...moved, 1], 16 * 16)
  return out
}
/** `v`, after the shortest turn that brings `a` to `b`. */
function swung(a, b, v) {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  if (dot < -0.999) return rotate([0, 0, 1, 0], v)
  const axis = cross(a, b)
  return rotate(unit([...axis, Math.max(1 + dot, 1e-5)]), v)
}
