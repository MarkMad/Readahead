// The things in the room, each drawn around the place it stands at.
import { egg, limb, melt, sculpt } from './clay.js'
import { MADE } from './shapes.js'
import { CASE, PITCH, PLATE, TALL, chance } from './plan.js'

const { paint, wood, wall, paper, brick, cloth, metal, shade, bulb, ember, picture, knit, fur, wicker, stone, glazed, soot, plate } = MADE
const BRASS = [0.62, 0.42, 0.16]
const IRON = [0.05, 0.05, 0.055]
const CLAY = [[0.52, 0.2, 0.11], [0.75, 0.7, 0.6], [0.05, 0.13, 0.15], [0.62, 0.34, 0.1]]
const GREEN = [[0.03, 0.12, 0.035], [0.055, 0.17, 0.05], [0.02, 0.09, 0.05]]
const ball = (radius, middle) => Array.from({ length: 13 }, (_, i) => (i / 12) * Math.PI).map((a) => [Math.max(0.0001, Math.sin(a) * radius), middle - Math.cos(a) * radius])

export function bookcase(s, middle, n) {
  const { inner, side, depth, rows, board, base, crown } = CASE
  const [left, right, under] = [middle - inner / 2, middle + inner / 2, TALL - crown]
  s.within(middle, () => {
    s.box([left - side, 0, 0], [left, under, depth + 0.004])
    s.box([right, 0, 0], [right + side, under, depth + 0.004])
    // The back is boards side by side.
    for (let i = 0; i < 5; i++) {
      const tint = 0.8 + 0.1 * chance(`${n}${i}`, 9)
      s.box([left + (inner * i) / 5, base, 0], [left + (inner * (i + 1)) / 5 - 0.002, under, 0.008], wood, [tint, tint, tint])
    }
    for (let r = 0; r <= rows; r++) s.box([left, base + r * PITCH, 0.008], [right, base + r * PITCH + board, depth])
    s.box([left, 0, 0.02], [right, base, depth - 0.03], wood, [0.85, 0.85, 0.85])
  })
  s.box([left - side - 0.012, under, 0], [right + side + 0.012, under + 0.022, depth + 0.025])
  s.box([left - side - 0.022, under + 0.022, 0], [right + side + 0.022, TALL, depth + 0.042])
  // A small brass light over it.
  const y = TALL + 0.02
  s.bar([[middle, y - 0.02, 0.2], [middle, y + 0.09, 0.22], [middle, y + 0.13, 0.3], [middle, y + 0.12, 0.38]], 0.006, BRASS)
  s.bar([[middle - 0.16, y + 0.115, 0.385], [middle + 0.16, y + 0.115, 0.385]], 0.017, BRASS, metal, 12)
  s.box([middle - 0.15, y + 0.094, 0.377], [middle + 0.15, y + 0.099, 0.393], bulb, [2, 0, 0])
}

/** The plate with a group's name, on the edge of the shelf under it. */
export function namePlate(s, { x, y, middle }, i) {
  const [w, h, z] = [PLATE[0] / 2, PLATE[1] / 2, CASE.depth + 0.0012]
  s.within(middle, () => s.quad([x - w, y - h, z], [x + w, y - h, z], [x + w, y + h, z], [x - w, y + h, z], [0, 0, 1], [[0, 1], [1, 1], [1, 0], [0, 0]], [i, 0, 0], plate))
}

export function fireplace(s, x, high) {
  const [half, deep] = [0.86, 0.42]
  const [mouth, tall] = [0.42, 0.72]
  s.at(x, 0, 0, 0, () => {
    s.box([-half, 0, 0], [-mouth, 1.12, deep], brick)
    s.box([mouth, 0, 0], [half, 1.12, deep], brick)
    s.box([-mouth, tall, 0], [mouth, 1.12, deep], brick)
    s.box([-half + 0.05, 1.12, 0], [half - 0.05, high, deep - 0.05], wall)
    // Inside it.
    s.quad([-mouth, 0, 0.03], [mouth, 0, 0.03], [mouth, tall, 0.03], [-mouth, tall, 0.03], [0, 0, 1], [[-mouth, 0], [mouth, 0], [mouth, tall], [-mouth, tall]], [1, 1, 1], soot)
    // A lintel, and stones around the mouth.
    s.box([-mouth - 0.12, tall, deep], [mouth + 0.12, tall + 0.13, deep + 0.025], stone)
    for (const side of [-1, 1]) s.box([side > 0 ? mouth : -mouth - 0.1, 0.05, deep], [side > 0 ? mouth + 0.1 : -mouth, tall, deep + 0.02], stone)
    s.box([-half - 0.1, 0, 0.05], [half + 0.1, 0.05, 0.92], stone)
    s.box([-half - 0.1, 1.12, 0], [half + 0.1, 1.175, deep + 0.17])
    s.box([-half - 0.04, 1.075, 0], [half + 0.04, 1.12, deep + 0.1])
    // The grate, the logs and what is left of others.
    for (const side of [-0.24, 0.24]) {
      s.bar([[side, 0.05, 0.38], [side, 0.17, 0.4], [side, 0.21, 0.385]], 0.009, IRON)
      s.bar([[side, 0.105, 0.08], [side, 0.105, 0.4]], 0.008, IRON)
    }
    for (const [a, b, r] of [
      [[-0.31, 0.15, 0.16], [0.29, 0.155, 0.13], 0.047], [[-0.28, 0.15, 0.27], [0.31, 0.15, 0.3], 0.052],
      [[-0.22, 0.235, 0.2], [0.25, 0.24, 0.24], 0.043], [[-0.12, 0.3, 0.26], [0.2, 0.32, 0.15], 0.032],
    ]) {
      s.bar([a, a.map((v, i) => (v + b[i]) / 2 + (i === 1 ? 0.006 : 0)), b], [r, r * 1.06, r * 0.94], [1, 1, 1], ember, 12)
      for (const [p, way] of [[a, -1], [b, 1]]) s.bar([p, [p[0] + way * 0.002, p[1], p[2]]], [r, 0.001], [0.5, 0.33, 0.18], paint, 12)
    }
    for (let i = 0; i < 26; i++) {
      const at = [(chance(`c${i}`) - 0.5) * 0.62, 0.066, 0.1 + chance(`c${i}`, 1) * 0.24]
      s.cushion(at, [0.05, 0.03, 0.045].map((v, k) => v * (0.6 + chance(`c${i}`, k + 2) * 0.7)), 0.01, ember, [1.6, 1, 1], { steps: 2 })
    }
  })
}
/** On the mantel, from left to right. The clock's hands are drawn by themselves. */
export function onMantel(s, x) {
  const [y, z] = [1.175, 0.4]
  for (const [dx, h] of [[-0.74, 0.16], [-0.62, 0.11], [0.72, 0.13]]) {
    s.turned(x + dx, y, z, [[0.0001, 0], [0.036, 0], [0.038, 0.006], [0.02, 0.012], [0.02, 0.018], [0.0001, 0.018]], BRASS, metal)
    s.turned(x + dx, y + 0.018, z, [[0.016, 0], [0.016, h], [0.013, h + 0.003], [0.0001, h + 0.001]], [0.82, 0.76, 0.62], bulb, 14)
  }
  s.turned(x - 0.42, y, z + 0.01, [[0.0001, 0], [0.036, 0], [0.05, 0.04], [0.046, 0.09], [0.024, 0.13], [0.028, 0.155], [0.02, 0.155], [0.0001, 0.14]], CLAY[2])
  for (let i = 0; i < 9; i++) {
    const [a, l] = [i * 2.4, 0.16 + chance(`e${i}`) * 0.12]
    const top = [x - 0.42 + Math.cos(a) * 0.08, y + 0.15 + l, z + 0.01 + Math.sin(a) * 0.05]
    s.bar([[x - 0.42, y + 0.13, z + 0.01], [x - 0.42 + Math.cos(a) * 0.03, y + 0.15 + l * 0.6, z + 0.01 + Math.sin(a) * 0.02], top], 0.0016, [0.2, 0.13, 0.06], paint, 4)
    for (let k = 0; k < 5; k++) s.leaf([top[0] - Math.cos(a) * 0.012 * k, top[1] - k * 0.028, top[2]], a + k * 2.1, 0.04, 0.013, 0.7, 0.2, [0.11, 0.18, 0.13], 2)
  }
  // The clock.
  s.turned(x + 0.42, y, z, [[0.0001, 0], [0.075, 0], [0.075, 0.018], [0.03, 0.03], [0.0001, 0.03]], [1, 1, 1], wood)
}
/** Round, and seen from the front: the wooden ring of the clock and its face, picture 1. */
export function clock(s, x, y, z, r) {
  const steps = 40
  const at = (a, radius, dz) => [x + Math.cos(a) * radius, y + Math.sin(a) * radius, z + dz]
  const ring = [[r * 1.02, -0.05], [r * 1.18, -0.05], [r * 1.18, 0.006], [r * 1.1, 0.016], [r * 1.0, 0.006]]
  for (let k = 0; k < steps; k++) {
    const [a, b] = [k, k + 1].map((v) => (v / steps) * Math.PI * 2)
    s.quad(at(0, 0, 0), at(a, r * 1.02, 0), at(b, r * 1.02, 0), at(0, 0, 0), [0, 0, 1], [[0.5, 0.5], [0.5 + Math.cos(a) / 2, 0.5 - Math.sin(a) / 2], [0.5 + Math.cos(b) / 2, 0.5 - Math.sin(b) / 2], [0.5, 0.5]], [1, 0, 0], picture)
    for (let i = 0; i < ring.length - 1; i++) {
      const [[r0, z0], [r1, z1]] = [ring[i], ring[i + 1]]
      const long = Math.hypot(r1 - r0, z1 - z0)
      const n = [(Math.cos(a) * (z1 - z0)) / long, (Math.sin(a) * (z1 - z0)) / long, (r0 - r1) / long].map((v) => (i === 0 ? -v : v))
      s.quad(at(a, r0, z0), at(a, r1, z1), at(b, r1, z1), at(b, r0, z0), n, [[0.1, a], [0.2, a], [0.2, b], [0.1, b]], [1, 1, 1], wood)
    }
  }
}
/** A picture (art.js) in a frame, on a wall. */
export function framed(s, x, y, z, w, h, which, colour = [1, 1, 1]) {
  s.at(x, y, z, 0, () => {
    const [a, b, t] = [w / 2, h / 2, 0.045]
    s.quad([-a, -b, 0.012], [a, -b, 0.012], [a, b, 0.012], [-a, b, 0.012], [0, 0, 1], [[0, 1], [1, 1], [1, 0], [0, 0]], [which, 0, 0], picture)
    s.box([-a - t, b, 0], [a + t, b + t, 0.03], wood, colour)
    s.box([-a - t, -b - t, 0], [a + t, -b, 0.03], wood, colour)
    s.box([-a - t, -b, 0], [-a, b, 0.03], wood, colour)
    s.box([a, -b, 0], [a + t, b, 0.03], wood, colour)
  })
}

const SEAT = [0.055, 0.12, 0.11]
export function armchair(s, colour = SEAT) {
  const dark = colour.map((v) => v * 0.8)
  s.cushion([0, 0.235, 0], [0.8, 0.2, 0.74], 0.05, cloth, dark)
  s.cushion([0, 0.39, 0.03], [0.52, 0.17, 0.62], 0.06, cloth, colour, { puff: 0.03, steps: 9 })
  s.cushion([0, 0.67, -0.3], [0.62, 0.74, 0.17], 0.08, cloth, dark, { lean: 0.16, steps: 9 })
  s.cushion([0, 0.7, -0.225], [0.5, 0.56, 0.14], 0.065, cloth, colour, { lean: 0.16, puff: 0.03, steps: 9 })
  for (const side of [-1, 1]) {
    s.cushion([side * 0.345, 0.41, 0.0], [0.13, 0.36, 0.72], 0.05, cloth, colour, { steps: 8 })
    s.cushion([side * 0.35, 0.585, 0.01], [0.17, 0.12, 0.74], 0.058, cloth, colour, { steps: 8 })
    // Wings at the head.
    s.cushion([side * 0.33, 0.83, -0.2], [0.09, 0.36, 0.26], 0.042, cloth, colour, { lean: 0.12 })
    for (const z of [-0.28, 0.3]) s.turned(side * 0.32, 0, z, [[0.013, 0], [0.024, 0.09], [0.028, 0.15]], [1, 1, 1], wood, 12)
  }
  // Something to lean on, and a blanket over an arm.
  s.cushion([-0.06, 0.61, -0.09], [0.36, 0.34, 0.1], 0.05, cloth, [0.5, 0.2, 0.05], { lean: 0.32, puff: 0.03 })
  s.sheet((u, v) => {
    const [a, w] = [(v - 0.42) * 2.6, 0.02 * Math.sin(u * 21) * Math.abs(v - 0.4)]
    const over = Math.abs(a) < 0.62 ? [Math.sin(a * 1.6) * 0.099, 0.652 - (1 - Math.cos(a * 1.6)) * 0.06] : [Math.sign(a) * (0.093 + w), 0.625 - (Math.abs(a) - 0.62) * 0.33]
    return [0.35 + over[0], over[1], 0.32 - u * 0.36 + w]
  }, 16, 30, [0.62, 0.55, 0.42], knit, [0.36, 0.62])
}

export function sideTable(s) {
  s.turned(0, 0.5, 0, [[0.0001, 0], [0.225, 0], [0.24, 0.008], [0.24, 0.018], [0.23, 0.024], [0.0001, 0.024]], [1, 1, 1], wood, 40)
  s.turned(0, 0.03, 0, [[0.03, 0], [0.036, 0.03], [0.018, 0.08], [0.02, 0.2], [0.03, 0.3], [0.018, 0.38], [0.04, 0.47]], [1, 1, 1], wood, 18)
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.4
    s.bar([[0, 0.09, 0], [Math.cos(a) * 0.1, 0.06, Math.sin(a) * 0.1], [Math.cos(a) * 0.2, 0.014, Math.sin(a) * 0.2]], [0.02, 0.016, 0.013], [0.2, 0.09, 0.04], paint)
  }
}
export function mug(s) {
  s.turned(0, 0, 0, [[0.0001, 0], [0.03, 0], [0.036, 0.006], [0.039, 0.085], [0.0365, 0.088], [0.034, 0.072], [0.0001, 0.072]], [0.62, 0.24, 0.12], glazed)
  s.turned(0, 0.073, 0, [[0.034, 0], [0.0001, 0.0001]], [0.11, 0.045, 0.015], glazed)
  s.bar(Array.from({ length: 9 }, (_, i) => (i / 8) * Math.PI).map((a) => [0.037 + Math.sin(a) * 0.026, 0.045 - Math.cos(a) * 0.026, 0]), 0.005, [0.62, 0.24, 0.12], glazed)
}

/** Its shade begins at LAMP.shade over the floor. */
export const LAMP = { shade: 1.36, light: 1.5, chain: [0.085, 1.37, 0.06] }
export function floorLamp(s) {
  s.turned(0, 0, 0, [[0.0001, 0], [0.15, 0], [0.15, 0.014], [0.13, 0.024], [0.03, 0.034], [0.0001, 0.034]], BRASS, metal, 32)
  s.turned(0, 0.03, 0, [[0.012, 0], [0.0105, 0.6], [0.018, 0.62], [0.0105, 0.64], [0.0105, 1.4]], BRASS, metal, 12)
  s.turned(0, LAMP.shade, 0, [[0.19, 0], [0.115, 0.24]], [0.86, 0.72, 0.5], shade, 64)
  s.turned(0, LAMP.shade, 0, [[0.192, -0.004], [0.192, 0.008]], [0.3, 0.17, 0.07], paint, 40)
  s.turned(0, LAMP.shade, 0, [[0.117, 0.232], [0.117, 0.244]], [0.3, 0.17, 0.07], paint, 40)
  s.turned(0, 1.42, 0, ball(0.034, 0.045), [1, 0, 0], bulb, 14)
}
/** What one pulls to turn the lamp on. Drawn by itself, from where it hangs. */
export function lampChain(s) {
  s.bar([[0, 0, 0], [0, -0.13, 0]], 0.0014, BRASS, metal, 5)
  s.turned(0, -0.155, 0, [[0.0001, 0], [0.009, 0.006], [0.007, 0.02], [0.0001, 0.026]], BRASS, metal, 10)
}

/** Asleep, curled up, with its head on its paws. */
export function cat(s) {
  // Asleep, rolled up: the back goes around from the hips to the shoulders, the head lies on the tail in front.
  const around = (degrees, far, y) => [Math.cos((degrees * Math.PI) / 180) * far, y, -Math.sin((degrees * Math.PI) / 180) * far * 0.86]
  const back = [[212, 0.088, 0.066, 0.064], [178, 0.096, 0.076, 0.078], [138, 0.098, 0.08, 0.08], [98, 0.098, 0.078, 0.075], [58, 0.1, 0.074, 0.068], [20, 0.102, 0.068, 0.06], [-12, 0.098, 0.066, 0.05]]
  const tail = [[196, 0.15, 0.03, 0.021], [224, 0.158, 0.024, 0.021], [250, 0.166, 0.023, 0.0205], [274, 0.172, 0.022, 0.02], [296, 0.176, 0.022, 0.0185], [314, 0.178, 0.022, 0.015]]
  const head = [0.05, 0.068, 0.098]
  // The face looks to the front and a little down.
  const face = (x, y, z) => [head[0] + x * 0.97 - z * 0.22, head[1] + y - z * 0.2, head[2] + z * 0.95 + x * 0.22 + y * 0.12]
  const line = (list) => list.map(([a, far, y, thick]) => [around(a, far, y), thick])
  const [spine, tip] = [line(back), line(tail)]
  const chain = (p, list, k) => {
    let d = 1
    for (let i = 1; i < list.length; i++) d = melt(d, limb(p, list[i - 1][0], list[i][0], list[i - 1][1], list[i][1]), k)
    return d
  }
  const ears = [-1, 1].map((side) => [face(side * 0.029, 0.03, -0.004), face(side * 0.041, 0.071, -0.004)])
  const far = (p) => {
    let d = chain(p, spine, 0.012)
    d = melt(d, egg(p, [0, 0.045, 0.01], [0.09, 0.055, 0.08]), 0.04)
    // A hind leg, folded.
    d = melt(d, egg(p, [-0.075, 0.05, 0.075], [0.058, 0.05, 0.045]), 0.018)
    let h = egg(p, head, [0.05, 0.043, 0.046])
    for (const side of [-1, 1]) {
      h = melt(h, egg(p, face(side * 0.014, -0.014, 0.041), [0.019, 0.014, 0.016]), 0.012)
      h = melt(h, limb(p, ...ears[side < 0 ? 0 : 1], 0.0165, 0.0022), 0.009)
    }
    d = melt(d, h, 0.014)
    d = melt(d, limb(p, [0.11, 0.022, 0.075], [0.045, 0.02, 0.142], 0.021, 0.018), 0.012)
    return melt(d, chain(p, tip, 0.01), 0.01)
  }
  const ginger = [0.6, 0.255, 0.075]
  const cream = [0.86, 0.72, 0.55]
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * Math.min(1, Math.max(0, t)))
  const colour = (p) => {
    const q = [p[0] - head[0], p[1] - head[1], p[2] - head[2]]
    const onHead = Math.hypot(...q) < 0.075
    // Stripes over the back and around the tail, a light nose, chest and paw.
    const turn = Math.atan2(-p[2] / 0.86, p[0])
    const stripe = onHead ? (q[1] > 0.012 ? Math.sin(q[0] * 330 + 1.6) : 0) : Math.sin(turn * 13 + Math.sin(p[1] * 60) * 0.5)
    const base = mix(ginger, [0.33, 0.115, 0.03], (stripe - 0.45) * 1.7 * (p[1] > 0.02 ? 1 : 0.7))
    const nose = onHead ? 1 - Math.hypot(...[0, 1, 2].map((i) => (p[i] - face(0, -0.018, 0.042)[i]) / [0.032, 0.022, 0.03][i])) : 0
    const paw = 1 - Math.hypot(p[0] - 0.045, p[1] - 0.02, p[2] - 0.145) / 0.04
    const end = 1 - Math.hypot(...[0, 1, 2].map((i) => p[i] - tip[5][0][i])) / 0.045
    return mix(base, cream, Math.max(nose, paw, end) * 3)
  }
  s.clay(sculpt(far, [-0.22, -0.02, -0.2], [0.22, 0.17, 0.2], 0.0075), colour, fur)
  s.cushion(face(0, -0.004, 0.0565), [0.0105, 0.0075, 0.007], 0.003, paint, [0.5, 0.16, 0.14], { steps: 2 })
  for (const side of [-1, 1]) {
    const eye = Array.from({ length: 7 }, (_, i) => {
      const t = (i / 6) * 2 - 1
      return face(side * 0.0215 + t * 0.0095, 0.0045 - (1 - t * t) * 0.0042, 0.0445 - Math.abs(side * 0.0215 + t * 0.0095) * 0.24)
    })
    s.bar(eye, 0.0013, [0.05, 0.02, 0.012], paint, 5)
    const [low, high] = ears[side < 0 ? 0 : 1]
    const inner = [0.18, 0.52, 0.86].map((t) => low.map((v, i) => v + (high[i] - v) * t + (i === 2 ? 0.0125 * (1 - t) + 0.002 : 0)))
    s.bar(inner, [0.0075, 0.0052, 0.001], [0.55, 0.25, 0.19], paint, 6)
  }
}

export function plant(s, seed, size = 1) {
  const pick = (list, salt) => list[Math.floor(chance(`${seed}`, salt) * list.length)]
  const o = [[0.0001, 0], [0.036, 0], [0.05, 0.072], [0.053, 0.072], [0.053, 0.084], [0.046, 0.084], [0.045, 0.074], [0.0001, 0.074]]
  s.turned(0, 0, 0, o.map((p) => p.map((v) => v * size)), pick(CLAY, 1))
  const green = pick(GREEN, 2)
  for (let i = 0; i < 17; i++) {
    const c = (salt) => chance(`${seed}${i}`, salt)
    s.leaf([0, 0.074 * size, 0], i * 2.4 + c(3), (0.1 + c(4) * 0.07) * size, (0.011 + c(5) * 0.006) * size, 0.25 + (i % 5) * 0.13, 0.15 + (i % 3) * 0.2, green)
  }
}
/** A tall one, for the floor. */
export function palm(s) {
  s.turned(0, 0, 0, [[0.0001, 0], [0.13, 0], [0.17, 0.3], [0.18, 0.3], [0.18, 0.33], [0.16, 0.33], [0.155, 0.29], [0.0001, 0.29]], [0.5, 0.42, 0.3], wicker, 30)
  for (let i = 0; i < 16; i++) {
    const c = (salt) => chance(`palm${i}`, salt)
    const [a, l, rise] = [i * 2.4 + c(1) * 0.5, 0.5 + c(2) * 0.45, 0.3 + c(3) * 0.38]
    const at = (t) => [Math.cos(a) * l * t * rise, 0.29 + l * (t * (1.2 - rise) - 0.32 * t * t), Math.sin(a) * l * t * rise]
    s.bar([0, 0.25, 0.5, 0.75, 1].map(at), [0.006, 0.005, 0.004, 0.003, 0.002], [0.05, 0.13, 0.04], paint, 5)
    for (let k = 3; k <= 13; k++) for (const side of [-1, 1]) s.leaf(at(k / 13), a + side * (1.25 - k * 0.055), 0.17 * (1.15 - k / 17), 0.013, 0.85, 0.38, GREEN[(i + k) % 3], 3)
  }
}
/** One that hangs down from the top of a bookcase. */
export function ivy(s, seed) {
  plant(s, seed, 1.25)
  for (let i = 0; i < 7; i++) {
    const c = (salt) => chance(`${seed}ivy${i}`, salt)
    const [x, long] = [(c(1) - 0.5) * 0.34, 0.2 + c(2) * 0.4]
    const at = (t) => [x * Math.min(1, t * 2.4), 0.095 - Math.max(0, t - 0.28) * long * 1.4 + Math.sin(t * 9 + i) * 0.006, Math.min(1, t * 3.4) * (0.175 + c(3) * 0.02)]
    s.bar([0, 0.15, 0.3, 0.5, 0.75, 1].map(at), 0.0018, [0.06, 0.12, 0.04], paint, 4)
    for (let k = 2; k < 17; k++) s.leaf(at(k / 17), 1.57 + (k % 2 ? 1.1 : -1.1) + c(k) * 0.4, 0.034 + c(k + 20) * 0.016, 0.014, 0.55, 0.75, GREEN[k % 2], 2)
  }
}

/** The things between the books. */
export function prop(s, { kind, x, y, seed }) {
  const pick = (list, salt) => list[Math.floor(chance(`${seed}`, salt) * list.length)]
  s.at(x, y, 0.15, 0, () => {
    if (kind === 'plant') plant(s, seed)
    else if (kind === 'vase')
      s.turned(0, 0, 0, [[0.0001, 0], [0.026, 0], [0.034, 0.012], [0.052, 0.055], [0.054, 0.085], [0.042, 0.125], [0.02, 0.155], [0.017, 0.175], [0.024, 0.196], [0.02, 0.196], [0.013, 0.176], [0.0001, 0.17]], pick(CLAY, 1), glazed)
    else if (kind === 'globe') {
      s.turned(0, 0, 0, [[0.0001, 0], [0.042, 0], [0.042, 0.008], [0.012, 0.018], [0.007, 0.04], [0.0001, 0.04]], [1, 1, 1], wood)
      s.turned(0, 0, 0, ball(0.068, 0.108), [0.05, 0.15, 0.21], glazed, 32)
      s.turned(0, 0, 0, [[0.0675, 0.104], [0.0705, 0.104], [0.0705, 0.112], [0.0675, 0.112]], BRASS, metal, 32)
    } else if (kind === 'pots') {
      s.turned(-0.045, 0, 0, [[0.0001, 0], [0.034, 0], [0.04, 0.02], [0.04, 0.06], [0.03, 0.078], [0.026, 0.078], [0.0001, 0.07]], pick(CLAY, 1), glazed)
      s.turned(0.05, 0, 0.02, [[0.0001, 0], [0.022, 0], [0.03, 0.03], [0.016, 0.085], [0.015, 0.11], [0.019, 0.122], [0.0001, 0.118]], pick(CLAY, 6), glazed)
    } else if (kind === 'basket') {
      s.cushion([0, 0.1, 0], [0.42, 0.2, 0.24], 0.03, wicker, [0.42, 0.24, 0.1], { steps: 6 })
      s.cushion([0, 0.2, 0], [0.43, 0.022, 0.25], 0.01, wicker, [0.3, 0.16, 0.06], { steps: 6 })
      s.box([-0.05, 0.13, 0.119], [0.05, 0.155, 0.124], paint, [0.12, 0.05, 0.02])
    } else pile(s, seed)
  })
}
/** A few old volumes, lying on each other. */
function pile(s, seed) {
  let y = 0
  for (let i = 0; i < 3; i++) {
    const c = (salt) => chance(`${seed}${i}`, salt)
    const [w, h, d] = [0.1 - i * 0.008 + c(1) * 0.012, 0.024 + c(2) * 0.014, 0.075]
    const colour = [[0.17, 0.02, 0.02], [0.02, 0.06, 0.055], [0.26, 0.15, 0.04], [0.025, 0.035, 0.1]][Math.floor(c(3) * 4)]
    s.box([-w, y, -d], [w, y + 0.003, d], paint, colour)
    s.box([-w + 0.003, y + 0.003, -d + 0.004], [w - 0.004, y + h - 0.003, d - 0.003], paper)
    s.box([-w, y + h - 0.003, -d], [w, y + h, d], paint, colour)
    s.box([-w - 0.002, y, -d], [-w + 0.003, y + h, d], paint, colour)
    y += h
  }
}
export function logBasket(s) {
  s.turned(0, 0, 0, [[0.0001, 0], [0.13, 0], [0.16, 0.2], [0.17, 0.2], [0.17, 0.215], [0.15, 0.215], [0.145, 0.05], [0.0001, 0.05]], [0.36, 0.2, 0.08], wicker, 26)
  for (const [x, z, a] of [[-0.05, 0.02, 0.15], [0.05, -0.03, -0.1], [0.01, 0.06, 0.05], [0.0, -0.06, 0.2]]) {
    s.bar([[x, 0.05, z], [x + a * 0.6, 0.33 + x, z + a * 0.2]], 0.034, [0.16, 0.085, 0.045], paint, 10)
    s.bar([[x + a * 0.6, 0.33 + x, z + a * 0.2], [x + a * 0.6, 0.332 + x, z + a * 0.2]], [0.034, 0.001], [0.5, 0.33, 0.18], paint, 10)
  }
}

/** The frame of a window, w by h, on a wall at z = 0. The glass is drawn by itself (stage.js). */
export function windowFrame(s, w, h) {
  const [a, b, white] = [w / 2, h / 2, [0.72, 0.68, 0.6]]
  const slat = (x0, y0, x1, y1, z = 0.05) => s.box([x0, y0, 0], [x1, y1, z], paint, white)
  slat(-a - 0.07, b, a + 0.07, b + 0.08, 0.06)
  slat(-a - 0.07, -b, -a, b)
  slat(a, -b, a + 0.07, b)
  slat(-a - 0.12, -b - 0.045, a + 0.12, -b, 0.15)
  slat(-0.02, -b, 0.02, b, 0.032)
  for (const y of [-1 / 6, 1 / 6]) slat(-a, y * h - 0.012, a, y * h + 0.012, 0.026)
}
export function curtains(s, w, h, colour) {
  const y = h / 2 + 0.16
  s.bar([[-w / 2 - 0.3, y, 0.09], [w / 2 + 0.3, y, 0.09]], 0.012, BRASS)
  for (const side of [-1, 1]) s.turned(side * (w / 2 + 0.31), y - 0.02, 0.09, ball(0.022, 0.02), BRASS, metal, 12)
  const long = h + 0.52
  for (const side of [-1, 1])
    s.sheet((u, v) => {
      // Drawn together by a cord, a little under the middle.
      const tight = 1 - 0.42 * Math.exp(-(((v - 0.62) / 0.2) ** 2))
      const x = side > 0 ? w / 2 + 0.26 - (1 - u) * 0.33 * tight : -w / 2 - 0.26 + u * 0.33 * tight
      return [x, y - v * long, 0.085 + Math.sin(u * 34 + v * 1.5) * 0.02 * (0.6 + 0.4 * v) * tight]
    }, 44, 16, colour, cloth, [0.4, long])
}
/** A bench under a window, w wide, with something soft on it. */
export function windowSeat(s, w, seed) {
  s.box([-w / 2, 0, 0], [w / 2, 0.4, 0.4])
  for (const x of [-0.25, 0.25]) s.box([x * w - 0.21 * w, 0.07, 0.4], [x * w + 0.21 * w, 0.34, 0.408], wood, [0.86, 0.86, 0.86])
  s.cushion([0, 0.44, 0.2], [w - 0.02, 0.09, 0.4], 0.035, cloth, [0.5, 0.42, 0.3], { puff: 0.012, steps: 9 })
  s.cushion([-w / 2 + 0.24, 0.63, 0.13], [0.36, 0.34, 0.11], 0.05, cloth, [0.42, 0.1, 0.05], { lean: 0.3, puff: 0.03 })
  s.cushion([-w / 2 + 0.52, 0.6, 0.17], [0.3, 0.28, 0.1], 0.046, cloth, [0.06, 0.13, 0.13], { lean: 0.42, puff: 0.03 })
  s.at(w / 2 - 0.2, 0.49, 0.18, 0, () => plant(s, seed, 1.5))
}
export function door(s) {
  s.box([-0.52, 0, 0], [-0.44, 2.08, 0.05], paint, [0.72, 0.68, 0.6])
  s.box([0.44, 0, 0], [0.52, 2.08, 0.05], paint, [0.72, 0.68, 0.6])
  s.box([-0.55, 2.08, 0], [0.55, 2.17, 0.06], paint, [0.72, 0.68, 0.6])
  s.box([-0.44, 0, 0], [0.44, 2.08, 0.02])
  for (const [y0, y1] of [[0.16, 0.86], [1.02, 1.94]]) for (const x of [-0.21, 0.21]) s.box([x - 0.15, y0, 0.02], [x + 0.15, y1, 0.032], wood, [0.88, 0.88, 0.88])
  s.turned(0.36, 0.95, 0.055, ball(0.028, 0.028), BRASS, metal, 14)
}
