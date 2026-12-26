// Soft shapes, such as a hand or a cat: described by how far a place is from them, then covered with triangles.

/** The distance to a line from `a` to `b` that is `ra` thick at one end and `rb` at the other. */
export function limb(p, a, b, ra, rb = ra) {
  const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const [u, v, w] = [p[0] - a[0], p[1] - a[1], p[2] - a[2]]
  const t = Math.min(1, Math.max(0, (u * x + v * y + w * z) / (x * x + y * y + z * z || 1)))
  return Math.hypot(u - x * t, v - y * t, w - z * t) - (ra + (rb - ra) * t)
}
/** The distance to an egg, nearly. */
export function egg(p, c, r) {
  const q = [(p[0] - c[0]) / r[0], (p[1] - c[1]) / r[1], (p[2] - c[2]) / r[2]]
  return (Math.hypot(...q) - 1) * Math.min(...r)
}
/** Two shapes that melt into each other over `k`. */
export function melt(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - (h * h * k) / 4
}

/** Triangles around everything where `far(p)` is below 0, within a box: [[x, y, z, nx, ny, nz], ...], three in a row. */
export function sculpt(far, from, to, step) {
  const n = from.map((v, i) => Math.ceil((to[i] - v) / step) + 1)
  const at = (i, j, k) => (k * n[1] + j) * n[0] + i
  const values = new Float32Array(n[0] * n[1] * n[2])
  const place = (i, j, k) => [from[0] + i * step, from[1] + j * step, from[2] + k * step]
  // Block by block: one that is far from the surface is all inside or all outside.
  const B = 4
  for (let k = 0; k < n[2]; k += B)
    for (let j = 0; j < n[1]; j += B)
      for (let i = 0; i < n[0]; i += B) {
        const middle = far(place(i + (B - 1) / 2, j + (B - 1) / 2, k + (B - 1) / 2))
        const all = Math.abs(middle) > B * step
        for (let z = k; z < Math.min(k + B, n[2]); z++)
          for (let y = j; y < Math.min(j + B, n[1]); y++)
            for (let x = i; x < Math.min(i + B, n[0]); x++) values[at(x, y, z)] = all ? middle : far(place(x, y, z))
      }

  // One corner in each cell the surface goes through: the middle of where it crosses the cell's edges.
  const corners = new Map()
  const cornerOf = (i, j, k) => {
    const key = at(i, j, k)
    if (corners.has(key)) return corners.get(key)
    const sum = [0, 0, 0]
    let count = 0
    for (let e = 0; e < 12; e++) {
      const axis = e >> 2
      const a = [0, 0, 0]
      a[(axis + 1) % 3] = e & 1
      a[(axis + 2) % 3] = (e >> 1) & 1
      const b = [...a]
      b[axis] = 1
      const [va, vb] = [values[at(i + a[0], j + a[1], k + a[2])], values[at(i + b[0], j + b[1], k + b[2])]]
      if (va < 0 === vb < 0) continue
      const t = va / (va - vb)
      for (let c = 0; c < 3; c++) sum[c] += a[c] + (b[c] - a[c]) * t
      count++
    }
    const p = [i, j, k].map((v, c) => from[c] + (v + sum[c] / count) * step)
    const h = step * 0.5
    const slope = [0, 1, 2].map((c) => {
      const [q, r] = [[...p], [...p]]
      q[c] += h
      r[c] -= h
      return far(q) - far(r)
    })
    const long = Math.hypot(...slope) || 1
    const corner = [...p, ...slope.map((v) => v / long)]
    corners.set(key, corner)
    return corner
  }
  const out = []
  for (let k = 1; k < n[2] - 1; k++)
    for (let j = 1; j < n[1] - 1; j++)
      for (let i = 1; i < n[0] - 1; i++)
        for (let axis = 0; axis < 3; axis++) {
          const here = values[at(i, j, k)] < 0
          const next = [i, j, k]
          next[axis]++
          if (here === values[at(...next)] < 0) continue
          const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
          const cell = (du, dv) => {
            const c = [i, j, k]
            c[u] -= du
            c[v] -= dv
            return cornerOf(...c)
          }
          const four = [cell(0, 0), cell(1, 0), cell(1, 1), cell(0, 1)]
          for (const m of here ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) out.push(four[m])
        }
  return out
}
