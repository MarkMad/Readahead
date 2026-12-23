// Runs in every page the app's window opens, in any frame, before anything else there (plugins/serve.rs). A page without
// an origin is a plugin's: it gets nothing of what the system puts in every page. runtime.js does the same for the
// plugin's own page. This is for any other a plugin might find a way to.
if (self.origin === 'null')
  for (const name of Object.getOwnPropertyNames(window))
    if (/^(__TAURI|__READAHEAD|Readahead|ipc$|chrome$|(webkit)?RTC|WebTransport)/.test(name))
      try {
        delete window[name]
        if (window[name] !== undefined) Object.defineProperty(window, name, { value: undefined })
      } catch {
        // Tauri's own object stays, with nothing behind it.
      }
