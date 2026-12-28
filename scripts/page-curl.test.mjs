// npm test: the shapes of a page that curls as it turns (vendor/foliate-js/page-curl.js).

import assert from 'node:assert/strict'
import test from 'node:test'
import { foldPage, goesOn, turnedBy } from '../vendor/foliate-js/page-curl.js'

const area = (points) =>
  Math.abs(points.reduce((sum, [x, y], i) => {
    const [u, v] = points[(i + 1) % points.length]
    return sum + x * v - u * y
  }, 0)) / 2
const near = (a, b, by = 0.5) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`)
const page = { w: 400, h: 700 }
const steps = Array.from({ length: 21 }, (_, i) => i / 20)

test('a page lies flat before its turn, and is gone after it', () => {
  for (const tilt of [-0.35, 0, 0.3]) {
    near(area(foldPage({ ...page, tilt, t: 0 }).flat), 400 * 700)
    near(area(foldPage({ ...page, tilt, t: 1 }).lifted), 400 * 700)
  }
})

test('the flat part and the lifted part make up the page, and the back is as large as what was lifted', () => {
  for (const tilt of [-0.35, 0, 0.3])
    for (const t of steps) {
      const { flat, lifted, back } = foldPage({ ...page, tilt, t })
      near(area(flat) + area(lifted), 400 * 700)
      near(area(back), area(lifted))
    }
})

test('more is lifted the further it is turned', () => {
  for (const tilt of [-0.35, 0, 0.3]) {
    const lifted = steps.map((t) => area(foldPage({ ...page, tilt, t }).lifted))
    for (let i = 1; i < lifted.length; i++) assert.ok(lifted[i] >= lifted[i - 1] - 0.01, `at ${steps[i]}`)
  }
})

test('beside another page it stays at the spine, and comes down on that page', () => {
  const spread = { w: 1000, h: 600, spine: 500 }
  for (const tilt of [-0.35, 0, 0.35])
    for (const t of steps) for (const [x] of foldPage({ ...spread, tilt, t }).lifted) assert.ok(x > 500 - 0.01, `${x} at ${t}`)
  const { back } = foldPage({ ...spread, tilt: 0.3, t: 1 })
  near(Math.min(...back.map(([x]) => x)), 0)
  near(Math.max(...back.map(([x]) => x)), 500)
})

test('a finger turns the page the way it moves, from wherever it came down', () => {
  assert.equal(turnedBy({ from: 380, dx: 0, width: 400, toRight: true }), 0)
  assert.equal(turnedBy({ from: 380, dx: -380, width: 400, toRight: true }), 1)
  assert.equal(turnedBy({ from: 380, dx: 50, width: 400, toRight: true }), 0)
  assert.equal(turnedBy({ from: 100, dx: 150, width: 400, toRight: false }), 0.5)
  assert.equal(turnedBy({ from: 390, dx: 100, width: 400, toRight: false }), 0.5) // never too little room to turn it
})

test('let go, a page goes on if it was far enough or fast enough', () => {
  assert.equal(goesOn(0.5, 0), true)
  assert.equal(goesOn(0.1, 0), false)
  assert.equal(goesOn(0.05, 0.8), true)
  assert.equal(goesOn(0.6, -0.8), false)
})
