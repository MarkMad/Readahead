// Opens a PDF. What takes long with it (tasks.js) is done on a thread of its own: on a phone the whole app would wait for
// it otherwise. Where there can be no such thread it is done here, in small parts.

import { canvasOf } from '../read/canvas.js'

/** What a task is told with, for what is left out. */
const NOTHING = { progress() {}, stopped: () => false }
/** The tasks that say how far they are, and can be given up: what they are told comes last. */
const LONG = ['scan', 'pictures', 'pdf']

/**
 * `password` is asked when the file has one: it is given whether the last one was wrong, and gives back a promise of
 * another, or null to give up. Gives back { pages, title, author, language, close } and all the tasks.
 */
export async function openPdf(api, id, password) {
  const how = { mobile: !!api.app?.mobile }
  const starting = start(api)
  const bytes = await api.library.file(id).catch(async (e) => {
    ;(await starting)?.terminate()
    throw e
  })
  const thread = await starting
  if (thread) return onThread(thread, bytes, how, password)
  const { tasksFor } = await import('./tasks.js')
  const { about, tasks, close } = await tasksFor(bytes, { ...how, password })
  const told = Object.fromEntries(LONG.map((name) => [name, (...args) => tasks[name](...args.slice(0, 2), { ...NOTHING, ...args[2] })]))
  return { ...about, ...tasks, ...told, close }
}

async function start(api) {
  try {
    return await api.thread('work/thread.js')
  } catch (e) {
    console.warn('There is no thread to work on, so it is done in the page:', e)
    return null
  }
}

async function onThread(thread, bytes, how, password) {
  let last = 0
  let closed = false
  /** What was asked for and has no answer yet. */
  const waiting = new Map()

  /** What can be given up ends without an answer, and the rest fails. */
  const end = (name, { done, fail }) => (LONG.includes(name) ? done(null) : fail(new Error('The PDF was closed')))
  const ask = (name, args, tell, give = []) =>
    new Promise((done, fail) => {
      if (closed) return end(name, { done, fail })
      waiting.set(++last, { name, done, fail, ...NOTHING, ...tell })
      thread.postMessage({ id: last, name, args }, give)
    })

  thread.onmessage = async ({ data }) => {
    if (data.password) return thread.postMessage({ password: await password(data.wrong) })
    const one = waiting.get(data.id)
    if (!one) return
    if ('part' in data) {
      if (one.stopped()) thread.postMessage({ id: data.id, stop: true })
      else one.progress(data.part)
      return
    }
    waiting.delete(data.id)
    if (data.error) one.fail(Object.assign(new Error(data.error.message), { name: data.error.name }))
    else one.done(data.value instanceof ImageBitmap ? onCanvas(data.value) : data.value)
  }

  /** It is not asked to end but ended: it may be in the middle of something long. */
  const close = () => {
    closed = true
    thread.terminate()
    for (const one of waiting.values()) end(one.name, one)
    waiting.clear()
  }

  try {
    const about = await ask('open', [bytes, how], null, [bytes.buffer])
    const task = (name) => (LONG.includes(name) ? (a, b, tell) => ask(name, [a, b], tell) : (...args) => ask(name, args))
    return { ...about, ...Object.fromEntries(TASKS.map((name) => [name, task(name)])), close }
  } catch (e) {
    close()
    throw e
  }
}

const TASKS = ['outline', 'view', 'page', 'small', 'draw', 'learn', 'tilt', 'scan', 'picture', 'pictures', 'pdf']

function onCanvas(bitmap) {
  const canvas = canvasOf(bitmap.width, bitmap.height)
  canvas.getContext('2d').drawImage(bitmap, 0, 0)
  bitmap.close()
  return canvas
}
