// Collects the triangles of the room. Per corner: place, normal, u, v, colour, what it is made of, and the middle of the
// bookcase it is in, for the shade there.
import { aroundY, cross, rotate, turned, unit } from './math.js'
import { chance } from './plan.js'

/** What a surface is made of (shaders.js). */
export const MADE = {
  paint: 0, wood: 1, plate: 2, wall: 3, floor: 4, leaf: 5, paper: 6, brick: 7, cloth: 8, rug: 9, metal: 10, shade: 11,
  bulb: 12, ember: 13, picture: 14, knit: 15, plaster: 16, fur: 17, wicker: 18, stone: 19, glazed: 20, soot: 21,
}
export const SIZE = 13
const NO_CASE = -1000

export function createShapes() {
  const out = []
  let [ox, oy, oz] = [0, 0, 0]
  let turn = null
  let inCase = NO_CASE
  const place = (p) => {
    const q = turn ? rotate(turn, p) : p
    return [q[0] + ox, q[1] + oy, q[2] + oz]
  }
  const corner = (p, n, u, v, c, made) => {
    const q = place(p)
    const m = turn ? rotate(turn, n) : n
    out.push(q[0], q[1], q[2], m[0], m[1], m[2], u, v, c[0], c[1], c[2], made, inCase)
  }
  const quad = (a, b, c, d, n, uv, colour, made) => {
    for (const i of [0, 1, 2, 0, 2, 3]) corner([a, b, c, d][i], n, uv[i][0], uv[i][1], colour, made)
  }
  const WHITE = [1, 1, 1]

  const shapes = {
    /** What is drawn in `draw` is drawn around (x, y, z), turned by `angle`. One inside another goes on from there. */
    at(x, y, z, angle, draw) {
      const before = [ox, oy, oz, turn]
      const [px, py, pz] = place([x, y, z])
      const more = angle ? aroundY(angle) : null
      ;[ox, oy, oz, turn] = [px, py, pz, turn && more ? turned(turn, more) : (more ?? turn)]
      draw()
      ;[ox, oy, oz, turn] = before
    },
    /** What is drawn in `draw` is part of the bookcase there. */
    within(middle, draw) {
      inCase = middle
      draw()
      inCase = NO_CASE
    },
    corner,
    quad,

    /** A box from one corner to the opposite one. The grain of wood goes along its longest side. */
    box([x0, y0, z0], [x1, y1, z1], made = MADE.wood, colour = WHITE, scale = 1) {
      const long = [x1 - x0, y1 - y0, z1 - z0]
      const grain = long.indexOf(Math.max(...long))
      const [su, sv] = [chance(`${x0 + ox}${y0 + oy}`, 1), chance(`${y1 + oy}${z0 + oz}`, 2)]
      const face = (n, ...points) => {
        const across = [0, 1, 2].find((i) => i !== grain && !n[i]) ?? (grain + 1) % 3
        const uv = made === MADE.wood ? (p) => [p[across] * 2.2 + su, p[grain] * 0.62 + sv] : (p) => (n[0] ? [p[2] * scale, p[1] * scale] : n[1] ? [p[0] * scale, p[2] * scale] : [p[0] * scale, p[1] * scale])
        quad(...points, n, points.map(uv), colour, made)
      }
      face([0, 0, 1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])
      face([0, 0, -1], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0])
      face([1, 0, 0], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1])
      face([-1, 0, 0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0])
      face([0, 1, 0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0])
      face([0, -1, 0], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1])
    },

    /** Something stuffed: a box with round edges, `soft` metres round. `lean` tips it back, `puff` blows it up. */
    cushion([cx, cy, cz], [w, h, d], soft, made, colour, { lean = 0, puff = 0, steps = 7 } = {}) {
      const half = [w / 2, h / 2, d / 2]
      const core = half.map((v) => Math.max(v - soft, 0))
      const [cos, sin] = [Math.cos(lean), Math.sin(lean)]
      const tip = ([x, y, z]) => [x, y * cos + z * sin, z * cos - y * sin]
      for (let axis = 0; axis < 3; axis++)
        for (const side of [-1, 1]) {
          const [p, q] = [(axis + 1) % 3, (axis + 2) % 3]
          const at = (i, j) => {
            const on = [0, 0, 0]
            // More corners where it is round than where it is flat.
            const spread = (t) => Math.sign(t) * (1 - (1 - Math.abs(t)) ** 1.6)
            on[axis] = side * half[axis]
            on[p] = spread((i / steps) * 2 - 1) * half[p]
            on[q] = spread((j / steps) * 2 - 1) * half[q]
            const inner = on.map((v, n) => Math.min(core[n], Math.max(-core[n], v)))
            const n = unit(on.map((v, m) => v - inner[m] || 0))
            const point = inner.map((v, m) => v + n[m] * soft)
            const fat = puff * (1 - (point[p] / half[p]) ** 2) * (1 - (point[q] / half[q]) ** 2)
            point[axis] += side * Math.max(0, fat)
            return [tip(point).map((v, m) => v + [cx, cy, cz][m]), tip(n), point[p], point[q]]
          }
          for (let i = 0; i < steps; i++)
            for (let j = 0; j < steps; j++) {
              const four = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
              for (const n of side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) corner(four[n][0], four[n][1], four[n][2], four[n][3], colour, made)
            }
        }
    },

    /** A shape turned on a wheel: `outline` goes from its foot up, as [radius, height]. */
    turned(x, y, z, outline, colour, made = MADE.paint, steps = 24) {
      let run = 0
      for (let i = 0; i < outline.length - 1; i++) {
        const [[r0, h0], [r1, h1]] = [outline[i], outline[i + 1]]
        const long = Math.hypot(r1 - r0, h1 - h0) || 1
        for (let k = 0; k < steps; k++) {
          const at = (r, h, n, v) => {
            const a = (n / steps) * Math.PI * 2
            return [[x + Math.cos(a) * r, y + h, z + Math.sin(a) * r], [(Math.cos(a) * (h1 - h0)) / long, (r0 - r1) / long, (Math.sin(a) * (h1 - h0)) / long], (n / steps) * 6.28 * Math.max(r0, r1), v]
          }
          const [p, q, s, t] = [at(r0, h0, k + 1, run), at(r0, h0, k, run), at(r1, h1, k, run + long), at(r1, h1, k + 1, run + long)]
          for (const [point, n, u, v] of [p, q, s, p, s, t]) corner(point, n, u, v, colour, made)
        }
        run += long
      }
    },

    /** A round bar along a path. */
    bar(path, radius, colour, made = MADE.metal, steps = 8) {
      const rings = path.map((p, i) => {
        const way = unit((path[i + 1] ?? p).map((v, n) => v - (path[i - 1] ?? p)[n]))
        const side = unit(cross(way, Math.abs(way[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]))
        const up = cross(side, way)
        const thick = Array.isArray(radius) ? radius[i] : radius
        return Array.from({ length: steps + 1 }, (_, k) => {
          const a = (k / steps) * Math.PI * 2
          const n = side.map((v, m) => v * Math.cos(a) + up[m] * Math.sin(a))
          return [p.map((v, m) => v + n[m] * thick), n, (k / steps) * thick * 6.28]
        })
      })
      let run = 0
      for (let i = 0; i < rings.length - 1; i++) {
        const long = Math.hypot(...path[i + 1].map((v, n) => v - path[i][n]))
        for (let k = 0; k < steps; k++)
          for (const [r, c] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) {
            const [p, n, u] = rings[i + r][k + c]
            corner(p, n, u, run + r * long, colour, made)
          }
        run += long
      }
    },

    /** A sheet, bent as `at(u, v)` says, for u and v from 0 to 1. */
    sheet(at, across, along, colour, made, size = [1, 1]) {
      const e = 0.004
      const point = (u, v) => {
        const p = at(u, v)
        const n = unit(cross(at(u + e, v).map((c, i) => c - p[i]), at(u, v + e).map((c, i) => c - p[i])))
        return [p, n, u * size[0], v * size[1]]
      }
      for (let i = 0; i < across; i++)
        for (let j = 0; j < along; j++)
          for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) corner(...point((i + a) / across, (j + b) / along), colour, made)
    },

    /** A leaf that bends over: from `foot` towards `angle`, `long` metres. */
    leaf(foot, angle, long, wide, rise, droop, colour, steps = 6) {
      const way = [Math.cos(angle), 0, Math.sin(angle)]
      const across = [-way[2], 0, way[0]]
      const at = (s) => [foot[0] + way[0] * long * s * rise, foot[1] + long * (s * (1.15 - rise) - droop * s * s), foot[2] + way[2] * long * s * rise]
      for (let i = 0; i < steps; i++) {
        const [s0, s1] = [i / steps, (i + 1) / steps]
        const [p0, p1] = [at(s0), at(s1)]
        const [w0, w1] = [s0, s1].map((s) => wide * Math.sin(Math.PI * Math.min(1, s * 0.92 + 0.08)) ** 0.8)
        const n = unit(cross(across, [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]])).map((v) => -v)
        const point = (p, w) => [p[0] + across[0] * w, p[1], p[2] + across[2] * w]
        quad(point(p0, -w0), point(p0, w0), point(p1, w1), point(p1, -w1), n, [[0, s0], [1, s0], [1, s1], [0, s1]], colour, MADE.leaf)
      }
    },

    /** Triangles from clay.js. `colour` can be told by the place. */
    clay(corners, colour, made) {
      for (const c of corners) corner(c.slice(0, 3), c.slice(3), c[0], c[1], typeof colour === 'function' ? colour(c) : colour, made)
    },

    done: () => new Float32Array(out),
  }
  return shapes
}

/**
 * The same triangles, put together by where along the long wall they are: only the pieces in sight need drawing.
 * Gives back { mesh, pieces: [{ first, corners, from, to }] }.
 */
export function inPieces(data) {
  const LONG = 1.3
  const EACH = SIZE * 3
  const xOf = (i) => [data[i], data[i + SIZE], data[i + SIZE * 2]]
  const lists = new Map()
  for (let i = 0; i < data.length; i += EACH) {
    const xs = xOf(i)
    // What goes through much of the room, such as a wall, is a piece of its own.
    const key = Math.max(...xs) - Math.min(...xs) > LONG ? -1 : Math.max(0, Math.floor(Math.min(...xs) / LONG))
    if (!lists.has(key)) lists.set(key, [])
    lists.get(key).push(i)
  }
  const mesh = new Float32Array(data.length)
  const pieces = []
  let at = 0
  for (const key of [...lists.keys()].sort((a, b) => a - b)) {
    const [from, to] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
    const first = at / SIZE
    for (const i of lists.get(key)) {
      mesh.set(data.subarray(i, i + EACH), at)
      at += EACH
      for (let c = i; c < i + EACH; c += SIZE)
        for (let n = 0; n < 3; n++) {
          from[n] = Math.min(from[n], data[c + n])
          to[n] = Math.max(to[n], data[c + n])
        }
    }
    pieces.push({ first, corners: at / SIZE - first, from, to })
  }
  return { mesh, pieces }
}
