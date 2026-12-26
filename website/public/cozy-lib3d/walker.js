// Where the reader stands and looks: walking with keys, with a stick on a phone or by pressing the floor, looking around,
// sitting down, and the ways the room takes them by itself, such as up to a book.
import { CASE, TALL, WIDE } from './plan.js'
import { aroundX, aroundY, clamp, near, rotate, turned } from './math.js'

/** How high the eyes are of someone who stands. */
export const STANDING = 1.5
const PACE = 2.1
const ALL = ['x', 'y', 'z', 'yaw', 'pitch', 'view']

export function createWalker({ motion }) {
  /** view: the tangent of half the angle of view, up and down. yaw 0 looks at the long wall. */
  const now = { x: 0, y: STANDING, z: 4, yaw: 0, pitch: 0, view: 0.52 }
  const goal = { ...now }
  const speed = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, view: 0 }
  const keys = new Set()
  const stick = { x: 0, y: 0 }
  let room = null
  let aspect = 1
  /** How fast it goes to `goal`: slowly on a way of its own, and at once under a finger. */
  let hurry = 4.6
  let sitting = false
  let guided = false

  const usual = () => (aspect < 0.85 ? 0.62 : 0.52)
  function keepIn() {
    const { from, to, near: front, far, fire, half } = room.free
    goal.x = clamp(goal.x, from, to)
    // One can go up to the hearth, but not into it.
    const least = Math.abs(goal.x - fire) < half - 0.1 ? Math.max(front, 1.15) : front
    goal.z = clamp(goal.z, least, far)
    goal.pitch = clamp(goal.pitch, -1.25, 1.1)
    goal.view = clamp(goal.view, 0.2, 0.75)
    if (sitting) return
    for (const [x, z, r] of room.solid) {
      const [dx, dz] = [goal.x - x, goal.z - z]
      const off = Math.hypot(dx, dz) || 0.001
      if (off < r) {
        goal.x = x + (dx / off) * r
        goal.z = z + (dz / off) * r
      }
    }
  }
  const standUp = () => {
    if (!sitting) return
    sitting = false
    ;[goal.x, goal.z] = room.seat.out
    goal.y = STANDING
  }

  const walker = {
    now,
    goal,
    keys,
    stick,
    get sitting() {
      return sitting
    },
    /** On a way of its own, and not there yet. */
    get guided() {
      return guided && Math.hypot(now.x - goal.x, now.z - goal.z) > 0.25
    },
    setRoom(next) {
      room = next
      keepIn()
    },
    setAspect(next) {
      const was = usual()
      aspect = next
      if (goal.view === was) goal.view = usual()
    },
    turn: () => turned(aroundY(now.yaw), aroundX(now.pitch)),
    place: () => [now.x, now.y, now.z],

    /** Up from the armchair. */
    stand() {
      standUp()
      hurry = 3.4
      guided = true
      keepIn()
    },
    /** Go there. What is left out stays as it is. */
    to(pose, { at = 4.6, sit = false, jump = false } = {}) {
      sitting = sit
      guided = true
      hurry = at
      Object.assign(goal, pose)
      // The short way round.
      goal.yaw = now.yaw + ((((goal.yaw - now.yaw) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
      keepIn()
      if (jump) Object.assign(now, goal)
    },
    /** Before a bookcase, so that all of it is in the picture. */
    before(x) {
      const [tall, wide] = [(TALL + 0.16) / (2 * usual()), (WIDE + 0.06) / (2 * usual() * aspect)]
      const z = CASE.depth + clamp(Math.max(tall, wide), 1, 3.4)
      const y = 1.22
      return { x, z, y, yaw: 0, pitch: Math.atan2(TALL / 2 + 0.02 - y, z - CASE.depth), view: usual() }
    },
    /** Look around: the room goes with the finger. */
    look(dx, dy, high) {
      goal.yaw += (dx / high) * 2 * now.view
      goal.pitch += (dy / high) * 2 * now.view
      hurry = 24
      guided = false
      keepIn()
    },
    /** A step to the side and up or down, for two fingers. */
    side(dx, dy) {
      standUp()
      goal.x -= Math.cos(goal.yaw) * dx
      goal.z += Math.sin(goal.yaw) * dx
      goal.y = clamp(goal.y + dy, 0.6, 1.95)
      hurry = 18
      guided = false
      keepIn()
    },
    /** Nearer to what is that way, or further from it. Close to the shelves it is as with a glass. */
    nearer(metres, way) {
      const flat = Math.hypot(way[0], way[2]) || 1
      if (sitting && metres < 0) standUp()
      if (metres < 0 && goal.view < usual() - 0.01) goal.view = Math.min(usual(), goal.view * (1 - metres * 0.7))
      else {
        const was = [goal.x, goal.z]
        if (!sitting) {
          goal.x += (way[0] / flat) * metres
          goal.z += (way[2] / flat) * metres
        }
        keepIn()
        if (metres > 0 && Math.hypot(goal.x - was[0], goal.z - was[1]) < metres * 0.4) goal.view *= 1 - metres * 0.5
      }
      hurry = 9
      guided = false
      keepIn()
    },
    /** True while anything moves. */
    step(dt) {
      const go = [stick.x + keys.has('right') - keys.has('left'), stick.y + keys.has('forward') - keys.has('back')]
      const turning = keys.has('turnLeft') - keys.has('turnRight')
      if (turning) {
        goal.yaw += turning * 1.7 * dt
        hurry = 14
        guided = false
      }
      const walks = Math.abs(go[0]) + Math.abs(go[1]) > 0.05
      if (walks) {
        standUp()
        const most = Math.max(1, Math.hypot(...go))
        const pace = PACE * (keys.has('run') ? 1.9 : 1) * dt
        const [side, , ahead] = rotate(aroundY(goal.yaw), [go[0] / most, 0, -go[1] / most])
        goal.x += side * pace
        goal.z += ahead * pace
        goal.y += (STANDING - goal.y) * near(4, dt)
        hurry = 12
        guided = false
        keepIn()
      }
      let busy = walks || !!turning
      for (const key of ALL) {
        const off = goal[key] - now[key]
        if (Math.abs(off) < 0.00015 && Math.abs(speed[key]) < 0.0005) {
          now[key] = goal[key]
          speed[key] = 0
          continue
        }
        busy = true
        if (!motion()) {
          now[key] = goal[key]
          speed[key] = 0
          continue
        }
        // A spring without a swing. In small steps, so that it is as calm on a slow device.
        for (let left = dt; left > 0; left -= 0.008) {
          const s = Math.min(left, 0.008)
          speed[key] += (hurry * hurry * (goal[key] - now[key]) - 2 * hurry * speed[key]) * s
          now[key] += speed[key] * s
        }
      }
      return busy
    },
  }
  return walker
}
