// The sounds of the room, made here from nothing but noise: rain, a fire, a purr, a page, a switch, thunder far away.

export function createSound() {
  let context = null
  let out = null
  let noise = null
  const going = new Map()
  let level = 0.6
  let quiet = 0
  let crackle = 0

  function begin() {
    if (context) return
    context = new AudioContext()
    out = context.createGain()
    out.gain.value = level
    out.connect(context.destination)
    // Four seconds of noise, soft as falling water: each number is near the last one.
    noise = context.createBuffer(2, context.sampleRate * 4, context.sampleRate)
    for (let c = 0; c < 2; c++) {
      const data = noise.getChannelData(c)
      let last = 0
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1
        last = (last + 0.09 * white) / 1.09
        data[i] = last * 2.4 + white * 0.12
      }
      // The end runs into the beginning.
      for (let i = 0; i < 4000; i++) data[data.length - 4000 + i] = data[data.length - 4000 + i] * (1 - i / 4000) + data[i] * (i / 4000)
    }
  }
  const node = (kind, set, to) => {
    const made = context[`create${kind}`]()
    for (const [name, value] of Object.entries(set)) {
      if (made[name] instanceof AudioParam) made[name].value = value
      else made[name] = value
    }
    if (to) made.connect(to)
    return made
  }
  /** Noise through a filter, for as long as it is wanted. */
  function stream(name, loud, type, frequency, Q = 0.5) {
    if (going.has(name)) return
    const gain = node('Gain', { gain: 0 }, out)
    const source = node('BufferSource', { buffer: noise, loop: true }, node('BiquadFilter', { type, frequency, Q }, gain))
    source.start(0, Math.random() * 3)
    gain.gain.setTargetAtTime(loud, context.currentTime, 0.7)
    going.set(name, { source, gain })
  }
  function hush(name, soon = 0.4) {
    const stream = going.get(name)
    if (!stream) return
    going.delete(name)
    stream.gain.gain.setTargetAtTime(0, context.currentTime, soon)
    stream.source.stop(context.currentTime + soon * 6)
  }
  /** A short noise that dies away. */
  function burst({ loud, type, frequency, Q = 0.8, long, at = 0, rise = 0.002 }) {
    const when = context.currentTime + at
    const gain = node('Gain', { gain: 0 }, out)
    gain.gain.setValueAtTime(0, when)
    gain.gain.linearRampToValueAtTime(loud, when + rise)
    gain.gain.exponentialRampToValueAtTime(0.0001, when + rise + long)
    const source = node('BufferSource', { buffer: noise }, node('BiquadFilter', { type, frequency, Q }, gain))
    source.start(when, Math.random() * 3)
    source.stop(when + rise + long + 0.05)
  }
  const plays = (f) => (...given) => {
    if (context && context.state === 'running' && out.gain.value > 0) f(...given)
  }

  return {
    /** `now`: { rain, fire }, or null for silence. Only after a press: nothing sounds by itself. */
    set(now, loud) {
      level = loud
      if (!now && !context) return
      begin()
      clearTimeout(quiet)
      if (now) context.resume()
      // Once it has faded away, nothing is left running.
      else quiet = setTimeout(() => context.suspend(), 1500)
      out.gain.setTargetAtTime(now ? level : 0, context.currentTime, 0.25)
      if (now?.rain) {
        stream('rain', 0.32, 'highpass', 1100)
        stream('drops', 0.36, 'lowpass', 520)
      } else for (const name of ['rain', 'drops']) hush(name)
      if (now?.fire) stream('fire', 0.42, 'lowpass', 190)
      else hush('fire')
      clearInterval(crackle)
      if (now?.fire) {
        crackle = setInterval(() => {
          if (document.hidden || Math.random() < 0.45) return
          for (let i = Math.floor(Math.random() * 3); i >= 0; i--) burst({ loud: 0.1 + Math.random() ** 3 * 0.6, type: 'bandpass', frequency: 900 + Math.random() * 3600, Q: 2.5, long: 0.012 + Math.random() * 0.05, at: Math.random() * 0.3 })
        }, 330)
      }
    },
    click: plays(() => {
      burst({ loud: 0.5, type: 'bandpass', frequency: 2600, Q: 4, long: 0.02 })
      burst({ loud: 0.4, type: 'bandpass', frequency: 1500, Q: 4, long: 0.03, at: 0.07 })
    }),
    page: plays(() => {
      for (const [at, loud] of [[0, 0.5], [0.16, 0.7], [0.4, 0.4]]) burst({ loud, type: 'bandpass', frequency: 2400 + at * 2000, Q: 0.6, long: 0.22, at, rise: 0.07 })
    }),
    book: plays(() => burst({ loud: 0.6, type: 'lowpass', frequency: 420, long: 0.14, rise: 0.012 })),
    stoke: plays(() => {
      for (let i = 0; i < 16; i++) burst({ loud: 0.2 + Math.random() * 0.5, type: 'bandpass', frequency: 700 + Math.random() * 3000, Q: 2, long: 0.03, at: Math.random() * 0.9 })
    }),
    toss: plays(() => {
      burst({ loud: 0.55, type: 'bandpass', frequency: 680, Q: 0.7, long: 0.24, rise: 0.05 })
      burst({ loud: 0.35, type: 'bandpass', frequency: 1850, Q: 0.9, long: 0.16, at: 0.06, rise: 0.04 })
    }),
    burn: plays(() => {
      burst({ loud: 0.95, type: 'lowpass', frequency: 340, long: 1.15, rise: 0.06 })
      burst({ loud: 0.7, type: 'bandpass', frequency: 950, Q: 0.7, long: 0.9, at: 0.05, rise: 0.08 })
      for (let i = 0; i < 28; i++)
        burst({ loud: 0.25 + Math.random() * 0.55, type: 'bandpass', frequency: 900 + Math.random() * 3600, Q: 2.2, long: 0.025 + Math.random() * 0.04, at: 0.08 + Math.random() * 1.9 })
    }),
    purr: plays(() => {
      // Breath by breath, about 26 beats a second.
      const [now, long] = [context.currentTime, 4.6]
      const breath = node('Gain', { gain: 0 }, out)
      for (let i = 0; i < 4; i++) {
        breath.gain.setTargetAtTime(i % 2 ? 0.5 : 0.75, now + i * 1.15, 0.22)
        breath.gain.setTargetAtTime(0.06, now + i * 1.15 + 0.85, 0.12)
      }
      breath.gain.setTargetAtTime(0, now + long - 0.4, 0.12)
      const beat = node('Gain', { gain: 0.5 }, breath)
      const pulse = node('Oscillator', { type: 'sawtooth', frequency: 26 }, node('Gain', { gain: 0.5 }, beat.gain))
      const source = node('BufferSource', { buffer: noise, loop: true }, node('BiquadFilter', { type: 'lowpass', frequency: 260 }, beat))
      for (const s of [pulse, source]) {
        s.start(now)
        s.stop(now + long)
      }
    }),
    thunder: plays(() => {
      for (const [at, loud, frequency, long] of [[1.4, 1.1, 150, 2.2], [1.9, 0.9, 95, 3.6], [2.9, 0.6, 120, 2.6]]) burst({ loud, type: 'lowpass', frequency, long, at, rise: 0.25 })
    }),
    close() {
      clearInterval(crackle)
      clearTimeout(quiet)
      context?.close()
      context = null
      going.clear()
    },
  }
}
