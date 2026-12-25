// The little 3D arithmetic there is: matrices of 16 numbers by column, as WebGL takes them, and turns as quaternions.

export const mix = (a, b, t) => a + (b - a) * t
export const clamp = (v, least, most) => Math.min(most, Math.max(least, v))
/** From 0 to 1, slow at both ends. */
export const ease = (t) => ((t = clamp(t, 0, 1)), t * t * (3 - 2 * t))
/** The part of the way that is gone after `dt` seconds, for something that nears its goal at the speed `rate`. */
export const near = (rate, dt) => 1 - Math.exp(-rate * dt)

export function multiply(a, b) {
  const out = new Float32Array(16)
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[r + 4] * b[c * 4 + 1] + a[r + 8] * b[c * 4 + 2] + a[r + 12] * b[c * 4 + 3]
  return out
}

/** `tall`: the tangent of half the angle of view, up and down. */
export function perspective(tall, aspect, close, far) {
  const deep = 1 / (close - far)
  return new Float32Array([1 / (tall * aspect), 0, 0, 0, 0, 1 / tall, 0, 0, 0, 0, (far + close) * deep, -1, 0, 0, 2 * far * close * deep, 0])
}

/** What a light far away sees: a box around `centre`, looking against `from`. */
export function lightView(from, centre, wide, tall, deep) {
  const right = unit(cross([0, 1, 0], from))
  const up = cross(from, right)
  const at = (axis) => -(axis[0] * centre[0] + axis[1] * centre[1] + axis[2] * centre[2])
  const [x, y, z] = [right.map((v) => v / wide), up.map((v) => v / tall), from.map((v) => -v / deep)]
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, at(x), at(y), at(z), 1])
}

/** The world as seen from `eye`, by someone turned by `turn`. */
export function viewFrom(eye, turn) {
  const back = [-turn[0], -turn[1], -turn[2], turn[3]]
  const [x, y, z] = [rotate(back, [1, 0, 0]), rotate(back, [0, 1, 0]), rotate(back, [0, 0, 1])]
  const at = (r) => -(x[r] * eye[0] + y[r] * eye[1] + z[r] * eye[2])
  return new Float32Array([...x, 0, ...y, 0, ...z, 0, at(0), at(1), at(2), 1])
}

/** Something at `place`, turned by `turn`. */
export function modelAt(place, turn) {
  return new Float32Array([...rotate(turn, [1, 0, 0]), 0, ...rotate(turn, [0, 1, 0]), 0, ...rotate(turn, [0, 0, 1]), 0, ...place, 1])
}

export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const unit = (v) => {
  const long = Math.hypot(...v) || 1
  return v.map((n) => n / long)
}
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)

// ---- Turns: [x, y, z, w]

export const STILL = [0, 0, 0, 1]
export const around = ([x, y, z], angle) => {
  const s = Math.sin(angle / 2)
  return [x * s, y * s, z * s, Math.cos(angle / 2)]
}
export const aroundX = (angle) => around([1, 0, 0], angle)
export const aroundY = (angle) => around([0, 1, 0], angle)
export const aroundZ = (angle) => around([0, 0, 1], angle)

/** First `b`, then `a`. */
export const turned = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
export const undo = (q) => [-q[0], -q[1], -q[2], q[3]]

export function rotate(q, v) {
  const t = cross(q, v).map((n) => n * 2)
  const u = cross(q, t)
  return [v[0] + q[3] * t[0] + u[0], v[1] + q[3] * t[1] + u[1], v[2] + q[3] * t[2] + u[2]]
}

/** Part of the way from one turn to another, the short way round. */
export function between(a, b, t) {
  const same = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1
  return unit(a.map((v, i) => v + (b[i] * same - v) * t))
}

/** The turn that brings the axes x, y and z to these three. */
export function fromAxes(x, y, z) {
  const sum = x[0] + y[1] + z[2]
  if (sum > 0) return unit([y[2] - z[1], z[0] - x[2], x[1] - y[0], 1 + sum])
  if (x[0] > y[1] && x[0] > z[2]) return unit([1 + x[0] - y[1] - z[2], y[0] + x[1], z[0] + x[2], y[2] - z[1]])
  if (y[1] > z[2]) return unit([y[0] + x[1], 1 + y[1] - x[0] - z[2], z[1] + y[2], z[0] - x[2]])
  return unit([z[0] + x[2], z[1] + y[2], 1 + z[2] - x[0] - y[1], x[1] - y[0]])
}
