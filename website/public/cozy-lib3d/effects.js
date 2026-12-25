// What lives in the room by itself: the fire and its light, sparks, dust, steam, lightning. Everything here follows from the
// time, but for the sparks.
import { SHINE } from './shaders.js'
import { mix } from './math.js'
import { chance } from './plan.js'

const { fire, dot, halo, steam, candle } = SHINE
const wave = (t) => Math.sin(t) * 0.5 + Math.sin(t * 2.3 + 1) * 0.3 + Math.sin(t * 5.1 + 4) * 0.2

export function createEffects() {
  /** How bright each light is now, on its way to `state`. */
  const level = { lamp: 0, fire: 0, shelves: 0, wire: 0, candles: 0 }
  let sparks = []
  let flare = 0
  let strike = 40
  let flash = 0
  let onThunder = null

  return {
    level,
    /** Somebody stirs the fire. */
    stoke(at) {
      flare = 1
      for (let i = 0; i < 46; i++)
        sparks.push({ at: [at[0] + (Math.random() - 0.5) * 0.4, at[1] + 0.15, at[2] + (Math.random() - 0.3) * 0.16], way: [(Math.random() - 0.5) * 0.5, 0.5 + Math.random() * 1.1, Math.random() * 0.22], age: 0, long: 0.6 + Math.random() * 1.1 })
    },
    /** A book lands in the hearth and bursts into flame. */
    ignite(at) {
      flare = 1.65
      for (let i = 0; i < 72; i++)
        sparks.push({
          at: [at[0] + (Math.random() - 0.5) * 0.26, at[1] + Math.random() * 0.08, at[2] + (Math.random() - 0.5) * 0.16],
          way: [(Math.random() - 0.5) * 0.7, 0.55 + Math.random() * 1.35, 0.05 + Math.random() * 0.32],
          age: 0,
          long: 0.7 + Math.random() * 1.25,
        })
    },
    /** Glowing embers and rising paper ash while a book burns away. */
    ember(at, dt) {
      flare = Math.max(flare, 0.85)
      if (Math.random() > Math.min(1, dt * 36)) return
      for (let i = 0; i < 2; i++)
        sparks.push({
          at: [at[0] + (Math.random() - 0.5) * 0.22, at[1] + Math.random() * 0.06, at[2] + (Math.random() - 0.5) * 0.14],
          way: [(Math.random() - 0.5) * 0.36, 0.45 + Math.random() * 0.85, (Math.random() - 0.35) * 0.18],
          age: 0,
          long: 0.65 + Math.random() * 1.0,
        })
    },
    set onThunder(f) {
      onThunder = f
    },
    /** `state`: what is on, and how bright the lamp is. True while a light is on its way. */
    step(dt, state, look, still) {
      let busy = false
      for (const [name, to, rate] of [['lamp', state.lamp ? state.bright : 0, 9], ['fire', state.fire ? 1 : 0, 2.2], ['shelves', state.shelves ? 1 : 0, 6], ['wire', state.wire ? 1 : 0, 6], ['candles', state.candles ? 1 : 0, 6]]) {
        const off = to - level[name]
        level[name] = still || Math.abs(off) < 0.004 ? to : level[name] + off * (1 - Math.exp(-rate * dt))
        if (off) busy = true
      }
      flare = Math.max(0, flare - dt * 0.7)
      for (const s of sparks) {
        s.age += dt
        s.at = s.at.map((v, i) => v + s.way[i] * dt)
        s.way[0] += (Math.random() - 0.5) * 3 * dt
      }
      sparks = sparks.filter((s) => s.age < s.long)
      flash = Math.max(0, flash - dt * 2.4)
      if (look.storm && !still) {
        strike -= dt
        if (strike < 0) {
          strike = 25 + Math.random() * 50
          flash = 0.55
          onThunder?.()
        }
      }
      return busy || sparks.length > 0
    },
    /** The light in the room now (stage.js). */
    mood(room, look, t) {
      const flicker = 1 + 0.13 * wave(t * 7.3) + 0.07 * wave(t * 17) + flare * 0.7
      const [x, y, z] = room.fire
      const scaled = (c, by) => c.map((v) => v * by)
      const day = look.evening ? 1 : 0.55
      return {
        lampAt: room.lamp,
        lamp: scaled([1, 0.63, 0.32], 3.4 * level.lamp * (look.evening ? 1 : 0.6)),
        fireAt: [x + 0.03 * wave(t * 5), y + 0.3 + 0.02 * wave(t * 6 + 9), z + 0.26],
        fire: scaled([1, 0.36, 0.09], 2.5 * level.fire * flicker * day),
        shelf: scaled([1, 0.7, 0.42], 0.62 * level.shelves * (look.evening ? 1 : 0.5)),
        pane: look.pane.map((v, i) => v + flash * [2.4, 2.7, 3.4][i]),
        flash,
        on: [level.lamp, level.shelves, level.wire, level.fire * flicker],
      }
    },
    /** Everything that only shines: place, width, height, what it is, a number of its own, colour. */
    shining(room, look, t, eye) {
      const out = []
      const put = (at, w, h, kind, seed, colour, by = 1) => out.push(at[0], at[1], at[2], w, h, kind, seed, colour[0] * by, colour[1] * by, colour[2] * by)
      const [x, y, z] = room.fire
      const night = look.evening ? 1 : 0.55
      if (level.fire > 0.02) {
        const f = level.fire * (1 + flare * 0.35)
        for (const [dx, dz, w, h, seed] of [[0, 0, 0.27, 0.27, 0.1], [-0.13, 0.05, 0.17, 0.19, 0.5], [0.14, 0.03, 0.18, 0.21, 0.8], [0.02, 0.1, 0.2, 0.14, 0.3]])
          put([x + dx, y + 0.09 + h * f, z + dz - 0.03], w, h * f, fire, seed, [1, 1, 1], 0.62 * level.fire)
        put([x, y + 0.28, z + 0.2], 1.15, 0.95, halo, 0, [1, 0.32, 0.07], 0.15 * level.fire * night * (1 + 0.1 * wave(t * 7)))
        // A few sparks go up all the time.
        for (let i = 0; i < 9; i++) {
          const age = (t * (0.32 + chance(`s${i}`) * 0.25) + chance(`s${i}`, 1)) % 1
          const seed = Math.floor(t * 0.4 + i) + i * 31
          put([x + (chance(`${seed}`) - 0.5) * 0.4 + Math.sin(age * 9 + i) * 0.02, y + 0.14 + age * 0.6, z + 0.03], 0.0032, 0.0032, dot, 0, [1, 0.42, 0.08], (1 - age) * 1.3 * level.fire)
        }
      }
      for (const s of sparks) put(s.at, 0.0036, 0.0036, dot, 0, [1, 0.45, 0.1], 1.5 * (1 - s.age / s.long))
      if (level.candles > 0.02)
        room.candles.forEach((c, i) => {
          put([c[0], c[1] + 0.024, c[2]], 0.011, 0.024, candle, i * 0.37, [1, 1, 1], level.candles)
          put([c[0], c[1] + 0.02, c[2]], 0.17, 0.17, halo, 0, [1, 0.5, 0.17], (0.2 + 0.02 * wave(t * 6 + i * 3)) * level.candles * night)
        })
      if (level.lamp > 0.02) {
        put(room.lamp, 0.62, 0.62, halo, 0, [1, 0.58, 0.25], 0.17 * level.lamp * night)
        // Dust, where the light falls.
        for (let i = 0; i < 34; i++) {
          const c = (salt) => chance(`d${i}`, salt)
          const a = c(1) * 6.28 + t * 0.03 * (c(2) - 0.5)
          const at = [room.lamp[0] + Math.cos(a) * (0.15 + c(3) * 0.75), 0.5 + ((c(4) * 1.6 + t * 0.012 * (c(5) - 0.6)) % 1.6), room.lamp[2] + Math.sin(a) * (0.15 + c(3) * 0.75)]
          put(at.map((v, n) => v + 0.05 * wave(t * 0.35 + i + n * 2)), 0.0024, 0.0024, dot, 0, [1, 0.72, 0.42], 0.3 * level.lamp * (0.5 + 0.5 * wave(t * 0.5 + i)))
        }
      }
      if (level.wire > 0.02)
        for (const [i, at] of room.lights.entries())
          if (Math.abs(at[0] - eye[0]) < 7) put(at, 0.045, 0.045, halo, 0, [1, 0.52, 0.18], (0.42 + 0.1 * Math.sin(t * 1.3 + i * 2.4)) * level.wire * night)
      for (const k of [0, 1]) put([room.mug[0] + k * 0.008, room.mug[1] + 0.055, room.mug[2]], 0.022, 0.065, steam, k * 0.6, [0.9, 0.85, 0.8], mix(0.1, 0.16, night))
      return new Float32Array(out)
    },
  }
}
