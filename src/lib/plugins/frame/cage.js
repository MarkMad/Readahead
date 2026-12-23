// The page around a plugin's page: all of it is the app's. A frame can always try to go to another page, and what may
// be in it is for the page around it to say (frame-src). The app's own page has to allow blob: pages, as books are
// made of them, and a plugin that turned itself into one had back all that runtime.js takes away. So a plugin is put in
// this one, which allows its own page and nothing else.
//
// The app hands over where the plugin's page is, two ports (the plugin's, and one to say that it left) and what the
// plugin starts with.

addEventListener('message', function start({ source, ports: [port, own], data }) {
  if (source !== parent || !own || self.origin !== 'null') return
  removeEventListener('message', start)

  const url = new URL(data.page, location.href).href
  const only = document.createElement('meta')
  only.httpEquiv = 'Content-Security-Policy'
  only.content = `frame-src ${url}`
  document.head.append(only)

  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts allow-forms')
  frame.referrerPolicy = 'no-referrer'
  // The keyboard is the plugin's page's. Focusing the frame does nothing while this page is still being given it, nor when
  // the frame is the active one already: so a moment later, and letting go of it first.
  let handing = false
  function handOver() {
    if (handing) return
    handing = true
    setTimeout(() => {
      frame.blur()
      frame.focus()
      setTimeout(() => (handing = false))
    })
  }
  let loads = 0
  const left = () => {
    own.postMessage('left')
    frame.remove()
  }
  frame.addEventListener('load', () => {
    if (++loads > 1) left()
    else {
      frame.contentWindow.postMessage(data.start, '*', [port])
      // The app may have handed over the keyboard before there was anyone to pass it to.
      if (document.hasFocus()) handOver()
    }
  })
  addEventListener('securitypolicyviolation', (e) => e.effectiveDirective === 'frame-src' && left())
  addEventListener('focus', handOver)
  frame.src = url
  document.body.append(frame)
})
