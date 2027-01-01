# Plugins

How plugins work inside the app, and why. What a plugin's author needs is in the store's repository
([ReadaheadPluginStore](https://github.com/TimurCravtov/ReadaheadPluginStore)): the README, `readahead.d.ts` with the
whole API, and `examples/SamplePlugin`.

## The idea

As in Obsidian, a plugin is a folder with a `manifest.json` and plain JavaScript, whose `onload(api)` adds commands,
panels, buttons and settings to the app. Unlike there, a plugin does not run in the app's page: it is in a sandbox, and
gets only what the reader agreed to when adding it.

## Where things are

| | |
| --- | --- |
| `src-tauri/src/plugins/` | The files: checking a manifest and a `.zip`, the `plugins` table, serving a plugin its files, and its website requests and folder |
| `src/lib/plugins/frame/` | The app's side inside a plugin's frame: `cage.js` is the page around the plugin's, `runtime.js` builds `api`, `look.css` is the app's look for panels |
| `src/lib/plugins/realm.ts` | One running plugin: its frame and the port to it |
| `src/lib/plugins/github.ts` | The list of the store's plugins, and downloading one from GitHub |
| `src/lib/plugins/calls.ts` | Everything a plugin can ask for, with the permission for each |
| `src/lib/plugins/plugins.svelte.ts` | What runs, what the plugins added, starting and stopping |
| `src/lib/plugins/decorations.ts` | Marking words in the book |
| `src/lib/backend/web/plugins/` | What Rust does, for the web version |
| `src/lib/plugins/signs.ts` | What plugins have at words in books |
| `src/lib/plugins/recorder.svelte.ts` | The microphone, for plugins that may record |
| `src/lib/plugins/discord.ts` | The reader's Discord profile, for plugins that may show something there |
| `src/lib/plugins/reading.ts` | What the reader (`Reader.svelte`) lets plugins do with the open book |

## The wall around a plugin

A page from one of the app's own addresses can call every command the app has, so what keeps a plugin away from them
matters most. Each of these is tested, in `serve.rs`, `net.rs` and `lib.rs`:

1. **No origin.** A plugin's page is served with `Content-Security-Policy: sandbox allow-scripts`, and its frame has the
   same. It cannot reach the app's page, storage or commands. All it has is a message port.
2. **No network.** The policy has `default-src 'none'`. `api.fetch` goes through Rust, which checks the website against
   what was agreed, for every redirect too. With `server:own` that includes one address more, which the reader types in
   the app's own dialog (`ServerDialog.svelte`): a plugin can have it shown, and never fills it in.
3. **No page inside its page.** Trusted types and `runtime.js` refuse HTML as text, frames, links and scripts, because
   a frame inside would have WebRTC back, which no policy covers.
4. **No leaving.** What a frame may turn into is for the page around it to say, and the app's page has to allow `blob:`
   pages, as books are made of them. So the plugin's page is inside one more page of the app's (`cage.js`), which allows
   that page and nothing else. A plugin that tries to go elsewhere is stopped and turned off.
5. **Nothing in a fresh page.** Should a plugin still find a way to another page, `guard.js` runs before anything in every
   page without an origin and takes away WebRTC and what the system puts there.
6. **A site of its own.** The browser keeps frames of one site in one process, so one plugin stuck in a loop would hold
   up the others. Each gets one of 16 addresses (`readahead-plugin.a.localhost` and on). With more than 16 plugins some
   share one, which costs only this.

**What is left.** A plugin that tries to leave its page may make the browser look up the name of the website before
it is refused, so a few letters could get out that way, once.

Permissions are checked in `calls.ts`, and again in Rust for the network, the folder and Discord. What was agreed is kept in the
database. A version that asks for more does not run until the reader agrees again.

## Marking words

A plugin never touches the pages of a book. It is given the text, a paragraph at a time, and says where a style goes.
The app paints that with CSS highlights, so the page's structure stays the same. It has to: the places of highlights,
bookmarks and the reading position count its elements. Bold is drawn as a thin shadow of the letters, because a highlight
cannot change their width.

## Panels, pages and dialogs

A frame that is moved in the page starts again. So the frames all stay in one place (`PluginHost.svelte`) and are laid
over the panel, the page or the dialog, whose edges and title are the app's own: a plugin cannot pass its window off as
one of the app's. A plugin has one frame, so it shows one of them at a time, with a dialog over the other two.

A page can be in tabs as well, among the books (`openTab`; `tabs/pageTabs.svelte.ts`, `PageTab.svelte`). The frame is laid
over the tab in use, or over one that is on screen; a second tab of the same plugin beside it waits until it is pressed.

A page meant for the library can also be opened while reading, if books open in tabs: the app puts it in a tab beside the
book, with an empty key.

## Changing a book

`api.library.replace` puts another file in a book's place (`library/changeFile.ts`). It needs `library:add`, and the app asks
in its own dialog before a plugin changes a book for the first time since the app was started. The file the book came with
is kept beside it, as for the app's own editor, and `api.library.restore` gives it back. Notes, bookmarks and the place in
the book stay as they are.

Where the book is open, `TabView.svelte` opens it again behind the reader on screen, at the same page, and puts it in front
once that page is drawn, so nothing flashes. The cover is made anew, unless the reader picked one.

## Widgets

A plugin says what is on its widget at the top of the library, and the app draws it (`WidgetCard.svelte`). A frame there
would take a moment to appear and move the books down at every start. This way what was on it last is kept
(`widgets.ts`) and is there at once.

The app's own widgets (`library/appWidgets.svelte.ts`) are in the same list and drawn by the same card: Continue reading,
today, streak, the last 12 months, a highlight, and a book not started. The last four wait to be added; a plugin's is there
until it is hidden. On the library's page (`HomeWidgets.svelte`) the reader drags them into order, resizes them by the corner
or from the menu of each (right click, or hold), hides them, and adds others from the button beside the search. The settings have a list too
(`WidgetList.svelte`). A widget has columns and rows (`sizeOf`): with more than one row its chart, text and cover are larger,
and a narrow one leaves out its chart and buttons. A plugin does not choose or know the size.

## The + menu

`addSource` puts a line in the menu of the library's + button (`AddSheet.svelte` on a phone, a menu in `Home.svelte` on a
computer), after the app's own. All it does is call the plugin: the plugin asks what is wanted in a dialog or page of its
own, gets it with `api.fetch` from the websites it was allowed, and adds the book with `api.library.add`. So the line needs
no permission, and adding a book needs the usual one.

"Article from a link" is the app's own (`src/lib/articles`), and a plugin cannot use it for an address it chose: the app may
go to any website, so an address made by a plugin could carry off what the plugin knows.

## Signs

A plugin that has something at words in a book, such as a recording, says where (`api.addSigns`). The app draws the sign:
its picture at the end of the words, highlighted or not (`withMarks` in `highlightController.svelte.ts`), and a button in
the menu over them and in the lists of notes (`Signs.svelte`).

They are kept like widgets are (`signs.ts`), so a plugin that rests does not have to run for them. What it knows may be
old after a sync. So the app also keeps a stamp of the plugin's items (`plugin_items_stamp`), and starts the plugin if
that is another one now.

## The microphone

A page without an origin never gets a microphone from the browser, and a plugin should not have one to itself anyway. So
the app records (`recorder.svelte.ts`) and hands over what was recorded. It does so only while a dialog, panel or page of
the plugin's is on screen, says so beside the title, where a plugin cannot draw, and lets go when that closes.

The system or the webview asks the reader too: Android by the manifest's `RECORD_AUDIO`, Apple's by
`NSMicrophoneUsageDescription` in `Info.plist` and `Info.ios.plist`. Linux's webview has no such question and would
refuse, so there the app answers for it (`lib.rs`).

A recording is kept as any other item, so it syncs, and counts towards the 5 MB of `api.items`: about 16 minutes of speech
at 32 kbit/s, as text (base64) takes a third more than the sound.

## Discord

Discord shows what a program on the same computer tells its app, over a named pipe (Windows) or a socket. A plugin cannot
reach that, and should not: over the same line a program can ask Discord for more. So `src-tauri/src/plugins/discord.rs`
has the line, and a plugin gives it two lines of text, a time and the address of a picture. There are no links or buttons,
which would be room for ads. Discord fetches the picture, so its address could tell a website something: it has to be one
the plugin may talk to (`network:<domain>`). Without a picture the application's own is shown.

Discord goes by an application registered with it, whose name and picture are on the profile. Its id is
`READAHEAD_DISCORD_APP_ID`, in the environment or `.env` when the app is built. It is not a secret. Without one,
`api.discord.set` is refused.

There is one line for the app, while a plugin runs in every window: the profile shows what was said last, and when that
window closes or takes it back, what was said before it. Discord takes five changes in 20 seconds, so they are spaced out
and only the last counts. Taking it off the profile does not wait: the line is hung up. Discord may be started later or
again, so while there is something to show it is tried every 15 seconds or so.

## Plugins from GitHub

The app comes with no plugins. Settings → Plugins lists the ones in the store's repository, on its default branch: every
`plugins/<Name>/` with a `manifest.json`. What is merged there is in the app at once, and a higher `version` shows as an
update. Nothing updates by itself.

`github.ts` does this on every device, as GitHub lets web pages read its API and files. It takes the newest commit, then
its list of files, then the files as of that commit. GitHub answers 60 such requests an hour for one address (files do
not count), so the list is kept for ten minutes. A plugin is handed over as a `.zip`, so it goes through the same checks
as one from a file, and what is installed is the very download the reader was asked about.

Where a plugin is from is kept in the `origin` column. Plugins from the store run without developer mode, so merging
into that repository is what reviews them. One from another repository, by its link, needs developer mode, as a `.zip`
or a folder does.

"Official" beside the author's name means that Readahead made the plugin. Anyone can write that name in a manifest, so it
is shown only for a plugin from the store (`isOfficial` in `plugins.ts`).

## Sync

Plugins sync in a file of their own, `plugins.json`, beside `state.json` (`src-tauri/src/sync/plugins.rs`, and
`src/lib/backend/web/store/sync/plugins.ts` in the web version). A version of the app that does not know it leaves it
alone, and a problem with it holds up nothing else. It has, for each plugin:

- **Which devices have it.** Settings → Plugins lists the store's plugins that are on another device and not on this one.
  Nothing is installed or removed by a sync: what a plugin may do is agreed to on each device. A device says every 30 days
  that it still has the plugin, and one not heard from for 180 days no longer counts.
- **Its settings,** each with the time it was changed. A `secret` one is never written down for sync.
- **Its items** (`api.items`), each with its time, so two devices' changes are put together as highlights are. One that is
  removed is remembered for 90 days.

What stays on the device: what is kept with `api.data`, which is one piece and could only overwrite the other device's;
binary files in `api.cache` (stored under `plugin-cache/<id>/` on desktop/mobile and in OPFS on web, up to 64 MB per
file and 512 MB per plugin, removed with the plugin);
the folder picked for the plugin; whether it is on. All of it is in `plugin_items` and `plugin_devices` in the library's
database, for plugins that are not here too, so one that is added has its things at once. Removing a plugin while sync is
set up leaves them there, or deletes them on every device, as the reader chooses. After a sync, `plugins-synced` has every running plugin compare its items with the ones it saw.

## Starting only when needed

A frame costs memory and a moment at every start. A plugin with `"onDemand": true` in its manifest rests: what it added
at its last start (`plugin-things` in the page's storage) is shown without running it, and it starts when one of those is
used. It hears no events before that. One loaded from its author's folder always runs, so its errors show.

## The keyboard

A plugin's page is two frames deep, and each has to be given the keyboard by the one around it: the app focuses the frame
once the plugin runs, `cage.js` passes that on, and `runtime.js` puts it in the field marked `autofocus`. A plugin's own
`focus()` does nothing before that.

## Threads

A plugin's page is on the app's own thread on a phone, so long work there makes the whole app wait. `api.thread('work.js')`
runs one of the plugin's files on another (a `Worker`), and `runtime.js` is the only one that can start it:

- A `Worker` needs an address made by a trusted types policy. The page allows one policy, `thread`, which `runtime.js`
  makes and uses before the plugin's code runs, and does not keep.
- The thread starts from a `blob:` with our own first lines, so it has the page's policy: no network, no `eval`, no
  origin. Those lines take the name `thread` there too, and take away what no policy covers (WebRTC, WebTransport) and
  what starts more threads. Only then do they load the plugin's file.
- A plugin can have four at a time. They end with the plugin's frame.

## Windows

Plugins run once in every window. Lists they change, settings and data are announced to the other windows
(`plugin-wrote`, `plugins-changed`, `plugin-data`, `plugin-items`).

## Android

Plugins are served as on Windows, from the same addresses. Three things are different:

- **The app's helpers.** The webview gives what `MainActivity.kt` adds with `addJavascriptInterface` (and Tauri's `ipc`) to
  every frame. `guard.js` and `runtime.js` take them away before any of a plugin's code runs. A new helper has to have a
  name that starts with `Readahead`, or it has to be added to both lists.
- **One process.** All frames share it, so a plugin stuck in a loop stops the whole app, and nothing in the page can end
  it. The app says to Rust when it starts waiting for a plugin and when it has its answer (`plugin_busy`). What takes
  over a second is written down (`stuck`), and a plugin the app was closed on is not started again until the reader
  presses "Start again" or turns it off and on. The web version does the same on a phone.
- **No folders.** Only a `.zip` can be added, and `api.folder` cannot be used.

## The web version

A web page has no address of its own to serve a plugin from, and nothing like Rust beside it. So there
(`src/lib/backend/web/plugins/` and `store/plugins.ts`):

- A plugin's files are in the library's database, in the browser. Only a `.zip` can be added, not a folder.
- `cage.js` and `runtime.js` are in two pages of the site (`plugin/cage.html`, `plugin/frame.html`, made in
  `vite.config.ts`). Their policy is in the page, and allows our script by its hash. The frame's `sandbox` attribute takes
  away the origin, and both do nothing if they have one.
- The app hands over the plugin's code with the start. `link.ts` puts the modules in order and the frame makes a `blob:`
  link of each. So files that load each other in a circle, and `import(name)` with a made-up name, do not work there.
- There is no server of the reader's own (`api.server`): a page on https reaches no http address.
- `api.fetch` is the browser's: without cookies, only to the websites agreed to, following no redirects, and only where
  the website lets web pages read it (CORS).
- A browser without trusted types has no plugins at all, as point 3 above would not hold.

The checks of a manifest exist twice, in Rust and in TypeScript. Both are held to the examples in
`src-tauri/src/plugins/manifests.json`, by `cargo test` and `npm test`.

## Not there yet

- **Signing** reviewed plugins. Until then the app trusts what is in the store's repository.
- **Signing in to a website** (OAuth): there is no window for it. A plugin can ask for a key.
