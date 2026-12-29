// Runs on a thread of its own, and does what the page asks for (open.js): each thing it is sent has an `id`, and so has
// the answer.

import { tasksFor } from './tasks.js'

// The page does it instead, where this is missing.
if (!globalThis.OffscreenCanvas || !globalThis.fonts) throw new Error('A thread cannot draw here')

let tasks = null
/** What is being done, by its id: whether to give up. */
const going = new Map()

// ---- The password, which only the page can ask for
let answer = null
const password = (wrong) => {
  postMessage({ password: true, wrong })
  return new Promise((done) => (answer = done))
}

async function open(bytes, how) {
  const opened = await tasksFor(bytes, { ...how, password })
  tasks = opened.tasks
  return opened.about
}

/** What can be handed over rather than copied. */
const partsIn = (value) => (value instanceof ImageBitmap ? [value] : value instanceof Map ? [...value.values()].map((v) => v.bytes.buffer) : value?.bytes ? [value.bytes.buffer] : [])

onmessage = async ({ data }) => {
  if ('password' in data) return answer?.(data.password)
  const { id, name, args = [] } = data
  if (data.stop) {
    if (going.has(id)) going.set(id, true)
    return
  }
  going.set(id, false)
  try {
    const told = { progress: (part) => postMessage({ id, part }), stopped: () => going.get(id) }
    let value = await (name === 'open' ? open(...args) : tasks[name](...args, told))
    if (value instanceof OffscreenCanvas) value = value.transferToImageBitmap()
    postMessage({ id, value }, partsIn(value))
  } catch (e) {
    postMessage({ id, error: { name: String(e?.name ?? 'Error'), message: String(e?.message ?? e) } })
  } finally {
    going.delete(id)
  }
}
