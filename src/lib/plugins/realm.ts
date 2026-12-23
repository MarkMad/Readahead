
/** A plugin that is running, in a frame of its own. */
export interface Realm {
  /** Ask it for something and wait: 'command', 'decorate' and so on (frame/runtime.js, `asked`). */
  ask(what: string, ...args: unknown[]): Promise<unknown>
  /** The same, without an answer. */
  tell(what: string, ...args: unknown[]): void
  frame: HTMLIFrameElement
  /** Let it put its things away, and take it down. */
  stop(): Promise<void>
}

const START_MS = 10_000
const STOP_MS = 1000
const PING_MS = 5000

/**
 * Run a plugin: `parent` is where its frame goes, and has to stay (a frame that is moved starts again).
 *
 * The frame has no origin (`sandbox` without allow-same-origin), so it cannot touch the page, the app's storage or its
 * commands; all it has is the port given to it here. That is the wall between a plugin and the reader's books: see
 * src-tauri/src/plugins/serve.rs.
 */
export function openRealm(opts: {
  /** The address of the page around its page (frame/cage.js), and of its page from there. */
  url: string
  page: string
  name: string
  parent: HTMLElement
  /** What the plugin starts with (frame/runtime.js, `run`). */
  start: Promise<Record<string, unknown>>
  /** It asks for something: what this gives back goes to it, and what it throws. */
  onCall(name: string, args: unknown[]): unknown
  onReady(): void
  /** It could not start, or it stopped answering: it has to be stopped. */
  onBroken(message: string): void
  /** It tried to go somewhere from its page, which it has no honest reason to: it has to be stopped for good. */
  onLeft(): void
  /** Something in it went wrong; it goes on. */
  onError(message: string): void
  onKey(key: KeyboardEventInit): void
}): Realm {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts allow-forms')
  frame.referrerPolicy = 'no-referrer'
  frame.title = opts.name
  frame.src = opts.url

  const { port1: port, port2 } = new MessageChannel()
  const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>()
  let last = 0
  let over = false
  let ready = false
  let watching = false
  const slow = setTimeout(() => opts.onBroken('It did not start in 10 seconds'), START_MS)

  // The plugin is one frame further in: the page around it lets it go nowhere, and says when it tried. (Trying may still
  // have looked up a website's name.)
  const cage = new MessageChannel()
  const left = () => !over && opts.onLeft()
  cage.port1.onmessage = left
  let loads = 0
  frame.addEventListener('load', () => {
    if (over) return
    if (++loads > 1) return left()
    opts.start.then(
      (start) => over || frame.contentWindow?.postMessage({ page: opts.page, start }, '*', [port2, cage.port2]),
      (e) => over || opts.onBroken(e instanceof Error ? e.message : String(e)),
    )
  })

  const text = (v: unknown) => String(v).slice(0, 2000)
  port.onmessage = async ({ data }) => {
    if (over || typeof data !== 'object' || !data) return
    if (data.reply) {
      waiting.get(data.reply)?.resolve(data.value)
      waiting.delete(data.reply)
    } else if (data.call) {
      const answer = { reply: data.id }
      try {
        const value = await opts.onCall(String(data.call), Array.isArray(data.args) ? data.args : [])
        if (!over) port.postMessage({ ...answer, value })
      } catch (e) {
        if (!over) port.postMessage({ ...answer, error: e instanceof Error ? e.message : String(e) })
      }
    } else if (data.ready) {
      clearTimeout(slow)
      ready = true
      opts.onReady()
    } else if (data.broken) opts.onBroken(text(data.broken))
    else if (data.failed) opts.onError(text(data.failed))
    else if (data.key) opts.onKey(data.key)
  }
  opts.parent.append(frame)

  const ask = (what: string, ...args: unknown[]) =>
    new Promise<unknown>((resolve, reject) => {
      if (over) return reject(new Error('The plugin has stopped'))
      waiting.set(++last, { resolve, reject })
      port.postMessage({ id: last, ask: what, args })
      void watch()
    })

  /**
   * A plugin stuck in a loop answers nothing ever again. It holds up only itself, but what it added would sit there
   * dead. So whenever it is asked for something, see that it still listens. Twice: the computer may have been asleep.
   */
  async function watch() {
    if (watching || !ready || over) return
    watching = true
    for (let missed = 0; missed < 2 && !over; missed++) {
      const late = new Promise((done) => setTimeout(() => done(false), PING_MS))
      if (await Promise.race([ask('ping').catch(() => false), late])) {
        watching = false
        return
      }
    }
    if (!over) opts.onBroken('It stopped answering')
  }

  return {
    frame,
    ask,
    tell(what, ...args) {
      if (over) return
      port.postMessage({ ask: what, args })
      void watch()
    },
    async stop() {
      if (over) return
      clearTimeout(slow)
      await Promise.race([ask('unload'), new Promise((done) => setTimeout(done, STOP_MS))]).catch(() => {})
      over = true
      for (const w of waiting.values()) w.reject(new Error('The plugin has stopped'))
      port.close()
      cage.port1.close()
      frame.remove()
    },
  }
}
