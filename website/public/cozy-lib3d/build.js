// Asks the thread (builder.js) for shapes. Where there can be no thread they are made here.

export async function createBuilder(api) {
  const worker = await api.thread('builder.js').catch(() => null)
  if (!worker) {
    const [{ handMesh }, { furnish, parts }] = await Promise.all([import('./hand.js'), import('./room.js')])
    return { hand: async () => handMesh(), parts: async () => parts(), room: async (layout) => furnish(layout), close() {} }
  }
  const waiting = new Map()
  let last = 0
  worker.onmessage = ({ data: { id, made } }) => {
    waiting.get(id)?.(made)
    waiting.delete(id)
  }
  const ask = (make) => (given) =>
    new Promise((resolve) => {
      waiting.set(++last, resolve)
      worker.postMessage({ id: last, make, given })
    })
  return { hand: ask('hand'), parts: ask('parts'), room: ask('room'), close: () => worker.terminate() }
}
