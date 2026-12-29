// Long work is done in parts: in between, the page is drawn, the reader can press things, and the app sees that the
// plugin still answers. On a phone the whole app waits for it.

const MOST_MS = 40

const channel = new MessageChannel()
const waiting = []
channel.port1.onmessage = () => waiting.shift()?.()
let since = performance.now()

/** Call this often in long work. A timer would do, but the browser slows those down while the plugin is not on screen. */
export async function breathe() {
  if (performance.now() - since < MOST_MS) return
  await new Promise((done) => {
    waiting.push(done)
    channel.port2.postMessage(0)
  })
  since = performance.now()
}
