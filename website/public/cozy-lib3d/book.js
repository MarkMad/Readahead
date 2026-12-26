// The shape of a book, the same for all of them, and of the pages that turn when one is opened.
import { unit } from './math.js'

/** How the surface of a part of a book is drawn (shaders.js). */
export const PART = { spine: 0, front: 1, board: 2, pages: 3, ribbon: 4, page: 5 }

/**
 * A book of any size, for all of them at once. A corner is given as a side of the book (-1 to 1 each way) and how far from
 * it, in metres: covers are as thick on a large book as on a small one. It stands with its spine to the front (+z), and
 * its front cover is at the right (+x). Per corner: side, distance, normal, [u, v, part, is it on the cover that opens].
 */
export function bookMesh() {
  const out = []
  const corner = (side, off, normal, u, v, part, opens) => out.push(...side, ...off, ...normal, u, v, part, opens)
  /** A box from `a` to `b`, each a side and a distance. `faces` says how each of its six is drawn. */
  function box(a, b, faces, opens = 0) {
    const pick = (i, axis) => (i ? [b.side[axis], b.off[axis]] : [a.side[axis], a.off[axis]])
    for (let axis = 0; axis < 3; axis++)
      for (const end of [0, 1]) {
        const part = faces[axis * 2 + end]
        if (part == null) continue
        const [p, q] = [(axis + 1) % 3, (axis + 2) % 3]
        const normal = [0, 0, 0]
        normal[axis] = end ? 1 : -1
        const at = (i, j) => {
          const side = []
          const off = []
          for (const [ax, n] of [[axis, end], [p, i], [q, j]]) [side[ax], off[ax]] = pick(n, ax)
          // As on a cover: from the spine to the edge, and from the head to the foot.
          corner(side, off, normal, (1 - side[2]) / 2, (1 - side[1]) / 2, part, opens)
        }
        const order = end ? [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] : [[0, 0], [1, 1], [1, 0], [0, 0], [0, 1], [1, 1]]
        for (const [i, j] of order) at(i, j)
      }
  }
  const thick = 0.0024
  const { spine, front, board, pages, ribbon, page } = PART
  box({ side: [1, -1, -1], off: [-thick, 0, 0] }, { side: [1, 1, 1], off: [0, 0, 0] }, [page + 1, front, board, board, board, board], 1)
  box({ side: [-1, -1, -1], off: [0, 0, 0] }, { side: [-1, 1, 1], off: [thick, 0, 0] }, [board, page + 1, board, board, board, board])
  const inset = 0.0038
  box({ side: [-1, -1, -1], off: [thick, inset, inset] }, { side: [1, 1, 1], off: [-thick, -inset, 0] }, [null, page, pages, pages, pages, null])
  // The ribbon of a book that is being read: it comes out over the pages, near the spine.
  box({ side: [0, 1, 1], off: [-0.0035, -inset, -0.024] }, { side: [0, 1, 1], off: [0.0035, 0.014, -0.0225] }, Array(6).fill(ribbon))
  // The spine is round: `bulge`, the part of the thickness it stands out by, is added in the shader.
  const steps = 8
  for (let i = 0; i < steps; i++) {
    const [a, b] = [i, i + 1].map((n) => -1 + (2 * n) / steps)
    for (const [x, y] of [[a, -1], [b, -1], [b, 1], [a, -1], [b, 1], [a, 1]]) corner([x, y, 1], [0, 0, 0], [0, 0, 1], (1 - y) / 2, (1 - x) / 2, spine, 0)
  }
  // Its ends, seen from above and below.
  for (const y of [-1, 1])
    for (let i = 0; i < steps; i++) {
      const [a, b] = [i, i + 1].map((n) => -1 + (2 * n) / steps)
      const fan = y > 0 ? [[a, 1], [b, 1], [0, 0]] : [[b, 1], [a, 1], [0, 0]]
      for (const [x, round] of fan) corner([x, y, 1], [0, 0, round ? 0 : -0.0001], [0, y, 0], 0.5, 0.5, board, 0)
    }
  return { data: new Float32Array(out), size: 13 }
}

/** How far the cover is open (0 to 1), as an angle. */
export const openAngle = (open) => open * 2.75

/** Pages on their way over in an open book, bent as paper is. `turns`: how far each has gone, 0 to 1. In the book's own space, as shapes.js has it. */
export function sheetsMesh({ t, h, d }, turns, paper) {
  const out = []
  const steps = 14
  const [wide, half] = [d - 0.004, h / 2 - 0.0042]
  for (const turn of turns) {
    if (turn <= 0) continue
    // The edge of the page is ahead of its middle at first, and behind it at the end.
    const bend = Math.sin(turn * Math.PI) * 0.9
    const points = [[t / 2 - 0.002, d / 2 - 0.001]]
    for (let i = 0; i < steps; i++) {
      const angle = turn * 2.72 + bend * (0.45 - (i + 0.5) / steps)
      const [x, z] = points[i]
      points.push([x + (Math.sin(angle) * wide) / steps, z - (Math.cos(angle) * wide) / steps])
    }
    for (let i = 0; i < steps; i++) {
      const [[x0, z0], [x1, z1]] = [points[i], points[i + 1]]
      const n = unit([-(z1 - z0), 0, x1 - x0])
      for (const [x, y, z, u] of [[x0, -half, z0, i], [x1, -half, z1, i + 1], [x1, half, z1, i + 1], [x0, -half, z0, i], [x1, half, z1, i + 1], [x0, half, z0, i]])
        out.push(x, y, z, ...n, u / steps, y > 0 ? 0 : 1, 1, 1, 1, paper, -1000)
    }
  }
  return new Float32Array(out)
}
