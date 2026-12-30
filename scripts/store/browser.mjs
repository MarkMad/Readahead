// Headless Edge or Chrome, driven over the DevTools protocol: shared by capture.mjs and compose.mjs.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

export { wait }

export function findBrowser() {
  const candidates = [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ]
  const found = candidates.find((p) => p && existsSync(p))
  if (!found) throw new Error('No Edge or Chrome found: set BROWSER to its path.')
  return found
}

/** A tab to drive: `send` a DevTools command, wait for an event with `once`. */
export class Tab {
  constructor(ws) {
    this.ws = ws
    this.next = 1
    this.pending = new Map()
    this.waiting = []
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data)
      if (msg.id) {
        const p = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) p?.reject(new Error(`${p.method}: ${msg.error.message}`))
        else p?.resolve(msg.result)
      } else {
        if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'debug'].includes(msg.params.type)) {
          const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')
          if (!/Download the Svelte|\[vite\]/.test(text)) console.log(`    page ${msg.params.type}:`, text.slice(0, 300))
        }
        if (msg.method === 'Runtime.exceptionThrown') console.log('    page error:', msg.params.exceptionDetails.exception?.description?.slice(0, 1500))
        this.waiting = this.waiting.filter((w) => (w.method === msg.method ? (w.resolve(msg.params), false) : true))
      }
    }
  }
  static async open(port) {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    const page = targets.find((t) => t.type === 'page')
    const ws = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)))
    return new Tab(ws)
  }
  send(method, params = {}) {
    const id = this.next++
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject, method }))
  }
  once(method) {
    return new Promise((resolve) => this.waiting.push({ method, resolve }))
  }
  /** Run `fn` (a function, or the source of an expression) in the page and return its result. */
  async run(fn, ...args) {
    const expression = typeof fn === 'function' ? `(${fn})(...${JSON.stringify(args)})` : fn
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  /** Wait until `fn` returns something truthy in the page. */
  async until(fn, what, timeout = 20000, ...args) {
    const end = Date.now() + timeout
    for (;;) {
      const v = await this.run(fn, ...args).catch(() => null)
      if (v) return v
      if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
      await wait(150)
    }
  }
  async click(selector, text) {
    const ok = await this.run(
      (sel, text) => {
        const el = [...document.querySelectorAll(sel)].find((e) => !text || e.textContent.includes(text))
        el?.click()
        return !!el
      },
      selector,
      text ?? null,
    )
    if (!ok) throw new Error(`Nothing to click: ${selector} ${text ?? ''}`)
  }
  async shoot(file) {
    await wait(350)
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, Buffer.from(data, 'base64'))
    console.log('  saved', file)
  }
}


/** Start the browser with a fresh profile in `profile`, and give its first tab. `close()` ends it. */
export async function launch(profile, port) {
  rmSync(profile, { recursive: true, force: true })
  const browser = spawn(
    findBrowser(),
    ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--hide-scrollbars',
     '--force-color-profile=srgb', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--window-size=1400,1000', 'about:blank'],
    { stdio: 'ignore' },
  )
  let tab
  for (let i = 0; !tab; i++) {
    await wait(300)
    tab = await Tab.open(port).catch((e) => (i > 30 ? Promise.reject(e) : null))
  }
  await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable'].map((m) => tab.send(m)))
  return { tab, close: () => browser.kill() }
}
