# Changelog

What changed in each version, newest first, in words for the people using the app. The app shows this file: after an
update, with the notes of an update that is available, and in Settings → More → About Readahead → What's new.

Add to **Unreleased** as you go; `npm run release` moves it under the new version (and writes it from the commit
messages if it is empty). Keep the format: `## <version> — <date>`, then `### New`, `### Improved` or `### Fixed`,
each with a list.

## Unreleased

## 0.22.0 — 2027-01-01

### New

- Published in the Play Store.
- Rules can organize your library by themselves: when a book is added, edited or finished, it goes to the right folder, gets its
  tags and more. Make them in Settings → Library, and run them on the books you already have.
- Put books and folders in your own order: choose Custom under Sort by, then drag them. The order syncs to your other devices.
- Select folders as you do books, to move, sync, merge or delete them together, or to drag them in a pile. Ctrl+A selects the
  books here, and Ctrl+Alt+A the folders too.
- When you delete a folder, choose whether its books stay in the library or are deleted with it. All empty folders can be
  deleted at once, from any folder's menu.
- A folder moved to where there is one of the same name can be merged with it, and the window for moving can make a new folder.
- Moving or deleting folders can be undone: press Undo in the message, or Ctrl+Z.
- On a computer, books can stay in their own folders instead of being copied into the library: turn on Leave book files where
  they are in Settings → Library. A book's page shows where its file is.
- Custom CSS is coloured as you type it, and has a link to ready-made themes.
- More places to search and translate the words you select, such as Brave, Goodreads and Reverso. Add as many of your own as
  you like, each with a name, in Settings → Selection.

### Improved

- Syncing is much faster, most of all with Google Drive: several books go up or down at the same time, and a sync with
  nothing new asks far less of the server.
- Reading aloud with a downloaded voice no longer holds on to its memory: the voice is put away five minutes after it last
  spoke, which frees a few hundred MB.

### Fixed

- On Android 17, catalogs and WebDAV servers on your home network, such as Calibre or a NAS, can be reached again. Android
  asks for your permission the first time.
- On a phone, the top bar is no longer crowded with extra buttons for a moment while the library opens.

## 0.21.0 — 2026-12-29

### New

- Import a whole folder: Add → Import a folder finds the books in it and in the folders inside, on Android, on computers and
  in the web version. Pick the file types, and keep the folders, only the outer ones, or none. On a computer you can also
  drop a folder on the library.
- Spanish.
- Widgets can close the gaps between them by themselves: right-click beside them and turn on Close gaps automatically.
- A plugin such as PDF Tools can sit in a tab beside the book you are reading, and what you change there is shown in the
  book at once. Readahead asks first and keeps the original file.
- Check a folder for new books: a folder you imported stays in the Add menu, and one press finds what was added to it since.
- Pages that curl like paper as you turn them, and follow your finger: choose Page curl under Animation in Settings.
- Choose what the line above the page shows, as for the one under it: the chapter, the book's title, the page, the time left
  or the clock. A line with nothing in it leaves its room to the page. In Settings → Pages.
- Three more widgets for Android's home screen: Streak, Reading time and Heatmap.
- In a PDF, small pictures of the pages stand on the progress line, the biggest where you are. Press one to go there.
- On a computer, drag a box around books in the library to select them. Hold Ctrl to go on from what is selected already.
- Drag one of several selected books and they all come along in a pile: into a folder, onto a book to make a folder of them,
  into the bin, or to mark them read.
- When a book does not open, a button copies the error message, to send it to us.
- Back up everything into one file and import it on any device: books, notes, places, statistics and settings in a zip, or all
  but the books as an SQLite database. In Settings → Library.

### Improved

- On Android, iPhone and iPad, a book has the whole screen: the device's own bars are hidden while you read, and a tap for
  the controls brings them back. Settings → Screen → Full screen turns this off.
- Dragging the progress line shows the pages as you go, not only when you let go.
- PDFs with several pages on the screen turn much faster, and on a phone held upright the pages are bigger.
- Selecting books in a library of thousands no longer lags.
- The library always has a Plugins button, with the way to the plugin store in it, and it is there at once when the app
  starts.
- A big import can be stopped, goes on while you read, and picks up the titles and covers it had not got to after a restart.

### Fixed

- On a phone, the red button that confirms a deletion shows its words again.
- PDFs open again on computers and phones whose web engine is not the newest, as on some Windows 10 computers. They showed
  "toHex is not a function" instead.
- Reading aloud no longer stops in the middle of a sentence where the book's file happens to have a line break.
- On Android, reading aloud with the screen off goes on to the next chapter, where it used to stop at the end of one.
- On a phone whose volume buttons turn the pages, they set the volume again while the controls are up.
- A long footnote at the foot of a page scrolls under your finger. Before, it could not be read to its end on a phone.
- Footnotes at the foot of a page: a long one is no longer cut off when its line fits on the next page, and in books made
  from Wikipedia they no longer begin with stray numbers or show a piece of the chapter as a note.

## 0.20.0 — 2026-12-27

### New

- Online catalogs with a password: read from your own server, such as Jellyfin (with its OPDS plugin), Calibre-Web or
  Komga. Add its address and your username under Add → Online catalogs. The password stays on your device.
- Reading statistics: a heatmap of your year and of the hours you read, streaks, your pace, and where in each book the time
  went. The button is in the library. They sync, save as JSON or CSV, and can be hidden, deleted or turned off.
- A book's page shows its own statistics, with about how long is left to read.
- Widgets at the top of the library: today's reading, your streak, a heatmap, a passage you highlighted, a book you haven't
  started. Drag them where you like, resize them by the corner, add and hide them there, together with the ones plugins add.
- Read articles from the web: Add → Article from a link keeps a page in your library as a book, with its pictures, so you can
  read it offline, highlight it or listen to it. A link to a PDF or another book works too.
- Your own fonts: Settings → Text → Add font takes TTF, OTF, WOFF and WOFF2 files. They stay on the device you add them on.
- Share your statistics as a picture or a short animated video, in the same styles and sizes as quote cards.
- On a phone, hold a picture from a book, a cover or a card you are making to save or share it.
- Plugin pages can open in tabs, like books, so you can keep one beside the book you are reading.
- The library's tags take one line, which you can scroll. Press the tag icon in front of them to have them on several lines,
  or collapsed behind one button.
- Pinch the library to make the covers larger or smaller. On a computer, pinch on the trackpad, or hold Ctrl and turn the mouse
  wheel.
- Alt+click a tab to open it in split view, beside the book you are reading.
- A new app icon: the same book with two eyes, drawn cleaner.

### Fixed

- Look around the book while it is read aloud: the page no longer jumps back at every sentence, and "Back to the narration"
  in the player takes you to the line being read, also from another chapter.
- Reading aloud on a phone could go on to the next page without turning to it.
- Scrolling back in a PDF on a phone or tablet no longer adds or removes a bookmark.
- The mouse's back and forward buttons now work over the page too: after following a link, they take you back to where you
  were and forward again, like Alt+← and Alt+→.

## 0.19.0 — 2026-12-26

### New

- Notes take Markdown and LaTeX math (`$x^2$`, or `$$…$$` on its own lines), shown formatted as you type, wherever
  your notes are listed and in the PDF export.
- A wavy underline, a third way to mark a passage besides highlighting and underlining it.
- A search in Settings → Plugins, for the plugins you have and the ones in the store.
- Press a book's sync icon to see what it means, and to sync the book or stop. Settings → Sync explains the icons, and
  can leave new books on the device until you sync them.
- Pick the app's icon in Settings → Appearance: black and white, minimal, red and more, or on a computer your own picture.

### Fixed

- The web version asks before closing or reloading a tab with unsaved changes in the book editor.

## 0.18.0 — 2026-12-25

### New

- More kinds of books open: DjVu, with its contents, search and highlights; comics in CBR and CB7; and RTF documents.
- Auto-scroll: the book moves by itself, at the words a minute you set. Text glides, and pages turn. Start it from the
  title bar on a computer, or in Settings → Pages; a tap in the middle of the page pauses it.
- Choose what a tap on each part of the page does: turn the page, open the contents or the search, add a bookmark, read
  aloud and more, with a layout for one hand. In Settings → Pages.
- On Android, a book read aloud is on the lock screen and in the notifications, with its cover, how far into the chapter
  or the book it is, and the play, sentence and stop buttons. Headphone buttons work too. It goes on with the screen off,
  and pauses for a call.
- The margins of a PDF's pages can be cropped, so the words get larger: by themselves, or to an area you draw. For books
  in two columns, draw two areas and they are shown one after the other. In a PDF: Settings → Pages → Page margins.
- When you stop syncing a book, you can also delete it from Google Drive, or wherever you sync, to free up space. The
  devices that have the book keep it.
- Drag a folder onto another to put it inside, or onto the path above the books to take it out. On phones, hold the
  folder and then move it.
- A portable version for Windows: unpack the ZIP file and start it, with nothing to install. Books, notes and settings
  stay in its folder, so it can move to another computer or live on a USB stick.
- The library's search finds your notes and bookmarks too, and looks in the text of the books you pick: some of them,
  whole folders, or all. What it finds is listed by book, and opens at its place. Pick where to look as you type, or
  write it: `in:notes`, `for:dune`.
- Footnotes in the book editor: add one where the cursor is, and the others are numbered again. Click a marker to go
  to its note and back, or double-click it to change or delete the note.

### Fixed

- Changing a chapter in the book editor no longer alters the rest of it, such as formulas and formatting.
- Undo and redo in the book editor work after every change, also alignment, scene breaks and replacing text.
- Merging or splitting chapters in the book editor keeps the contents and the links pointing to the right place.
- The book editor's shortcuts work with Russian and other keyboard layouts.
- Closing a PDF or a comic frees the memory it used.
- A search result on a PDF page that is still loading opens at its words.
- Text files in Russian are divided into their chapters.
- A comic you add has the name of its file for a title, not a row of letters and numbers. (Those added before keep it until you
  edit their title.)
- Comics whose pages are named .JPG, in capitals, open.
- Reading a PDF aloud no longer runs together the last word of a line and the first of the next.
- On iPhone and iPad, signing in to Google Drive finishes, instead of waiting on after Google says you are signed in.

## 0.17.0 — 2026-12-24

### New

- Tabs: several books stay open, or one book at several places, up to four of them on screen in the layout you pick.
  Tabs can be saved as groups to open again. Turn them on in Settings → Library, or in a book under Settings → Screen.
- How many words a minute reading aloud says, beside the time left to listen and where you set the speed.

### Improved

- Reading aloud goes up to 4x. Tapping the speed opens the speeds to choose from, instead of going on to the next one.

### Fixed

- Scanned PDFs whose pages are JPEG 2000 pictures no longer show as white pages.
- Going on with a PDF in the scrolling view and scrolling back up no longer leaves the first pages empty.
- Pinching zooms a PDF or a comic with a finger on each of two pages side by side, as on a phone on its side.
- On iPhone and iPad, pinching to zoom a PDF no longer scrolls it as well, which made it jump between pages.
- On iPhone and iPad, sync with Google Drive signs in right away, without asking for a client ID and secret.
- On an iPad, the app is laid out for a touch screen, and leaves out what only a computer can do.
- After a book was closed, the app went on working in the background until it was restarted, which used up battery.

## 0.16.0 — 2026-12-23

### New

- PDF: 4, 6 or 8 pages on screen at once, or several in a row while scrolling, with the space between and around them
  to your liking. Press More, next to Pages on screen, while reading.
- A PDF can have settings of its own: turn on Settings for this PDF only while reading it.
- PDFs and comics: swipe to turn pages, with the page following your finger, and page turn animations.
- A Fade page turn, beside Slide.
- Plugins: small programs that add to Readahead. Settings → Plugins lists the ones you can install, and shows what each
  may do before you add it. On a Mac, iPhone or iPad they need macOS 26 or iOS 26.
- The first three plugins: a dictionary, which also keeps the words you save; FixationReader, which bolds the start of
  every word; and Voice notes, to say what you think of a sentence. A small microphone in the book shows where a note is,
  and each can be downloaded.
- Sync covers plugins too: a plugin on one device is offered on the others, with its settings and what it saved, such as
  the words in your dictionary and your voice notes.
- Readahead for Mac (Apple silicon and Intel) and for Linux (AppImage, .deb and .rpm). It updates itself, as on Windows.
- Readahead for iPhone and iPad, to sideload with AltStore or SideStore. It is not in the App Store.
- Book view in the EPUB editor: edit chapters right on the formatted page with headings, lists, links, pictures, scene
  breaks, chapter splitting and merging, and find and replace across the whole book. Switch between Book, Split and Code
  with F2.
- Save options in the book editor: replace the book, save named versions to return to later, save a copy as a new book,
  save the edited file to disk, or replace the book from another file.

### Improved

- With several PDF pages on screen, the app tells by itself whether the first is a cover to show alone, so that facing
  pages face each other. To choose it yourself, press More, next to Pages on screen.
- On Android, reading aloud goes on to the next paragraph without a pause, which helps most at high speeds.
- The read aloud speed button goes up to 2.5x and 3x.

## 0.15.0 — 2026-12-22

### New

- Choose what the line under the page shows: pages or time left in the chapter or the book, the page, the percent or a
  clock, and a thin progress line. It is in Settings → Pages, and the time left learns how fast you read.
- While a book is read aloud, the time left to listen, in the chapter and in the book, shows under the player.
- Sync through your own WebDAV server, such as Nextcloud or a NAS: Settings → Sync.
- Sync with several places at once, like Google Drive, a server and a folder. Each keeps a full copy of your library.

### Improved

- Books in your sync folder are now named by title and author. The folder is moved to the new layout on its own:
  update Readahead on all your devices to keep them syncing.

## 0.14.0 — 2026-12-20

### New

- A Book theme: warm, grained paper and a serif font across the app, and in the reader the page lies on a desk.
- A Book style for quote cards, like a printed page.
- Show folders with the covers of their books, as the first items on the shelf: the folder button beside the grid and list
  switch turns it on.

### Improved

- Footnotes at the bottom of the page are part of it now: they turn with the page, and on two pages each has its own.
- Books with thousands of chapters, like long web novels, open in about a second; they used to freeze for up to 20 seconds.

### Fixed

- Footnotes at the bottom of the page no longer cover the text: the lines under them move on to the next page.
- With two pages chosen, a wide window at small margins shows two pages again, not one wide column.
- A quick second click while the library switches between grid and list, or opens a folder, no longer selects text.

## 0.13.2 — 2026-12-20

### New

- Pick the colour of the sentence being read aloud or narrated, in Settings → Appearance.

### Fixed

- In a narrated book, pressing Play after pausing and moving to another page now plays; it used to show "playing" in silence.

## 0.13.1 — 2026-12-20

### New

- In a narrated book, select text and tap "Read aloud from here" to start the recording at that paragraph.

### Improved

- Turn pages or jump around while a narrated book plays: the page no longer jumps back to the sentence being said. Tap
  "Play from this page" to listen from where you are, or "Back to the narration" to return to it.
- Switching between the recording and the synthetic voice carries on from the sentence being said, not the top of the page.

## 0.13.0 — 2026-12-20

### New

- Share a quote as a picture: select text and tap the share button, or use it on a highlight in the book's notes. The
  card has the book's cover, title and author, ready to send.
- Footnotes show at the bottom of the page by themselves, and more footnotes in more books are recognised.
- Readahead now runs in a web browser too, at online.readaheadnow.com: the library stays in the browser, and you can
  sync it through Google Drive and add books from online catalogs.
- Books with a recorded narration (EPUB 3 with audio synced to the text) can be listened to: the headphones button plays
  the recording and marks each sentence. Switch to the app's synthetic voice, and back, whenever you like.

### Fixed

- Pinching or zooming a picture with the mouse wheel no longer zooms the book behind it.

## 0.12.0 — 2026-12-15

### New

- Edit a book's details: title, author, series, publisher, language, date, ISBN, description and cover. Pick Edit…
  from its menu. Your changes sync to your other devices.
- For EPUB and FB2, the new details and cover can go into the book's file too, so other apps show them: asked each
  time, or always or never in Settings → Library.
- Edit an EPUB, FB2, text or Markdown book itself, like Calibre: its files, their code and a live preview, with the
  book's table of contents. On a phone, tap a paragraph in the preview to change it. Add chapters and files, rename
  files (links to them follow) and delete them; on a phone, hold a file to select several. The book as it came is
  kept, and one button goes back to it.
- Drag a book to the bottom left corner to mark it read, or unread.
- Russian voices on a computer read stresses much better (за́мок and замо́к, до́ма and дома́, ё), and Kokoro now
  has Russian voices.
- On Android, pick the phone's speech engine (RHVoice, MultiTTS, Google…) in Settings → Read aloud.

### Improved

- Reading aloud on a computer leaves no pause between paragraphs.

### Fixed

- Reading aloud picks the right voice for a book that doesn't say its language, and no longer stops after initials
  such as "А. С. Пушкин".
- A button's words can no longer be selected or copied by mistake.

## 0.11.1 — 2026-12-14

### Fixed

- On Android, opening a book from Telegram no longer freezes the app.
- On Android, "Open with" lists Readahead once, not twice.

## 0.11.0 — 2026-12-14

### New

- Readahead is now in Russian, Romanian and French as well as English. It follows the device's language, or pick one
  in Settings → Appearance → Language.
- On a computer, natural voices for reading aloud: download them in Settings → Read aloud (Supertonic, in 31
  languages including Russian and Romanian; Kokoro; Piper). They work without the internet.
- Mark a book as read, or unread, from its menu. Read books move to the end of the library, and the mark syncs.
- A Support Readahead link in About.

### Fixed

- Reading aloud no longer reads footnote markers such as [3].

## 0.10.0 — 2026-12-12

### New

- On a computer, read books in windows of their own while the library stays open in its window: turn it on in
  Settings → Library, or pick "Open in a new window" from a book's menu.
- Export your highlights and notes, bookmarks and characters as Markdown or PDF: from the Notes page for every book,
  or from a book's page. Highlights are grouped under their chapters.

### Improved

- With books picked in the library: Ctrl+P pins them, Ctrl+M moves them, Ctrl+T tags them, Ctrl+S syncs them and
  Delete removes them.
- On the Notes page, a book's ⋯ menu (or a right click) pins, moves, tags, syncs or removes it, and its title opens the
  book's page.

### Fixed

- Ctrl+A (select every book), Ctrl+F and, in a book, Ctrl+D work with a Russian or other non-Latin keyboard layout.
- Drawings with a see-through background, such as a book's line illustrations, show on white when opened full screen;
  they were lost on the dark.

## 0.9.0 — 2026-12-11

### New

- Search selected words: see what Wikipedia says without leaving the page, or open them in Google, DuckDuckGo and
  other engines, or your own.
- Translate selected words with your phone's translator or a web one. Choose both in Settings.
- Keep track of a book's characters: select a name and tap the person button to add who they are and the other
  names they go by. Select a name later to see who it is, even with a different ending or a nickname. They have
  their own tab next to your notes, show on the book's page, and sync. Not reading fiction? Turn them off in Settings.
  To sync them, update the app on all your devices: version 0.8.0 doesn't keep them.
- Keep passages as a character's quotes: select one, tap the person button and pick who it is about. It is
  highlighted in the book, and tapping the quote takes you back to it.
- Tap a picture in a book, or hold the cover on a book's page, to see it over the whole screen. Zoom with a pinch,
  the mouse wheel or Ctrl and +, and save it.
- A Select button next to New folder in the library, to pick several books with a tap each.

### Fixed

- A book's page, Notes and Settings open at the top, not partway down; back in the library, you're where you left it.
- On phones, a dialog with a field (a new folder's name, a tag) stays above the keyboard, and the page under it no
  longer jumps.
- On phones, scrolling through settings no longer changes a slider (line spacing, say) the finger happens to start on.
- On phones, all the actions for picked books fit on screen; Sync and Remove were cut off.
- On narrower phones, Read aloud was cut off the end of the menu over selected text.
- On a computer, double-clicking a word near the left or right side selects it instead of turning the page.

## 0.8.0 — 2026-12-10

### New

- A Continue reading widget for the Android home screen: the book you're reading, its cover and how far you are, one
  tap from your page. A second widget, A book, shows a book you pick. Resize either one: down to one cell, it
  shows just the cover.
- Set the screen's brightness while you read (Settings → Screen). On a computer the window dims itself.
- Sync can be turned off for a while without signing out (Settings → Sync), and back on with nothing to set up again.
- Read aloud: the book is read with your device's voices from the page you're on, marking each sentence and turning
  pages, with speed, pitch, voice and a sleep timer. Select text to read from there.
- Pick several books to pin, move, tag, sync or remove them together: Ctrl or Shift + click, the tick on a cover,
  or Select in a book's menu on a phone.
- Right-click Readahead on the Windows taskbar, or hold its icon on an Android home screen, for the books you read
  last, with their covers, and to open a new one.
- PDFs can scroll like in a browser, with all pages in one column, or show one page at a time, centred, instead of two
  side by side (Settings → Pages).
- Search can match capital letters and whole words only (the Aa and ab buttons in the search field).
- On a computer, hold the right mouse button and move to drag a PDF around.
- PDFs have zoom buttons at the top on a computer: minus, the size (click it to fit the page again) and plus.
- A book's page has the same ⋯ menu as its cover in the library: pin, move, tags, share, sync and remove.

### Fixed

- Ctrl and the mouse wheel zoom in small steps; a high-resolution wheel no longer zooms all the way in at once.
- The contents open for books where two chapters point to the same place (some PDFs).
- In a narrow window, the reader's progress line no longer covers the buttons in its bottom bar.

## 0.7.0 — 2026-12-09

### New

- Write your own notes on highlights: select text (or tap a highlight) and press the pencil. They show in your notes,
  can be searched, and sync with your highlights.
- On phones, the volume buttons can turn pages (switch it on under Settings, Layout).
- Dark pages for PDFs: invert their colours (Settings, Theme).
- Keep the screen on while you read: for 5, 10 or 30 minutes without touching it, or never turn it off (Settings,
  More). On phones and computers.

### Improved

- The Notes page searches and sorts like the library, and a book's notes slide open.
- Sorting and grouping open the app's own list instead of the system's.
- On phones, the progress bar makes way while a book's settings are open.
- Removing a book (dragging it to the bin) opens a dialog of the app's own. For a synced book you choose between removing it
  everywhere and removing it from this device only.

### Fixed

- A short book description no longer has a "Show more" button that shows nothing more.
- The library keeps its title bar in full screen.
- Searching a book now happens in the title bar itself, so nothing jumps around and it takes less room on phones.
- Search matches are tinted softly on the page instead of boxed in red.
- In a narrow window on a computer, the back button in a book is just the arrow, and searching has the title bar to itself.

## 0.6.0 — 2026-12-08

### New

- PDFs: highlight and underline text, and search inside them. (Scanned pages are pictures, with no text to find.)
- Searching a book now has its own line under the top bar: press Enter for a list of matches with the words around
  them, tap one to go there, step through them with the arrows, and close it when you are done.
- The contents show the page each chapter starts on.
- On Windows, pinch on a trackpad to zoom.
- A sixth set of highlight colours, Sunset.

### Improved

- PDF pages turn and zoom much faster, and pages are drawn ahead of you.
- A new **Continue reading** card with the cover and how far you are.
- Settings are tidier, with sliding tabs, wider cards on phones and clearer sync choices. Your other light or dark theme
  (the one the page's corner switches to) is lightly tinted.
- Lighter search and sorting in the library; on phones the app's name is in the title bar.
- While reading, the book's title and author sit in the bottom bar, and a tap in the middle no longer shows the page
  number or percent.
- On phones, the contents and side panels leave room to tap outside and close them.
- Smaller messages at the bottom of the library.

### Fixed

- Books downloaded from online catalogs keep the cover you saw there when their file has none.
- Phones no longer offer a two-column layout.

## 0.5.0 — 2026-12-07

### New

- Drag books around the library: onto a folder to move them, onto another book to put both in a new folder, or onto
  the bin in the bottom right corner to remove them. On phones, hold a book and then move it.
- Tapping a book opens its page: **Read** at the top, then its description, genres, tags, details, bookmarks and notes.
  Tap a bookmark or note to start reading there.
- Hold a tag (or right click it) to rename it, merge it with other tags, or delete it from all books.
- Online catalogs: **+** now offers free OPDS libraries (Project Gutenberg and others) next to your own files.
  Search them (by author, title and more where the catalog allows it), download a book straight into your library, or add your own catalog address; the ones you add sync with your library, and holding one (or right clicking) edits it.
- Open EPUB, FB2, Kindle (MOBI, AZW3) and PDF books with Readahead from Downloads or a file manager, on Android and Windows. On Android you can also share them to it.
- Tap the top left corner of a page to switch between light and dark: the last light and the last dark theme you
  picked in Settings.
- Open Word documents (.docx), PowerPoint slides (.pptx) and spreadsheets (.xlsx, .csv). Slides show their text,
  pictures, shapes and tables; charts and animations are not drawn.

### Improved

- The add button in the title bar is square on phones.
- Book and folder menus grow into view and fade away.

### Fixed

- On phones, the sort list is no longer left outlined after you close it.
- On phones, typing in a book (naming a bookmark, searching) no longer moves you to an earlier page.

## 0.4.0 — 2026-12-07

### New

- Flatten a folder from its menu: the books in its subfolders move into it, and the subfolders are removed.
- Choose your highlight colours in Settings → Theme: ready-made palettes, or your own.
- Rest the mouse on a page's top right corner, or hold it on a phone, to bookmark the page, or to rename or remove its bookmark.
- An OK button when naming a bookmark, and on phones the bookmarks and notes panel leaves a third of the page in view.
- On Android, a daily reading reminder: turn it on and pick the time in Settings → More. It names the book you are
  reading, with a cheeky line to get you back to it. On Xiaomi phones, also turn on **Autostart** for Readahead, or
  it can't reach you while the app is closed.
- On phones, swipe down on the library to sync.
- Opening a book grows its cover to fill the screen, then fades into the page.
- Settings → More → **Animations** turns off every animation in the app, page turns included.

### Improved

- Bigger menus behind the ⋯ buttons, and a bigger ⋯ button on folders.
- Settings open as a page of their own, with a back arrow in the title bar.
- Notes show a back arrow and their name in the title bar too, and pages slide as you move between them.
- Settings use switches instead of checkboxes, and there are new cloud sync icons.
- Continue reading is below the Readahead name on the library page, with more room for the book's title. On phones,
  the search field is always in the title bar.
- The reader's bottom controls no longer repeat the chapter name shown above the page.
- The reader's title bar stays up while Contents, search, bookmarks or notes are open, and the panel sits under it.

### Fixed

- Web links in books open in your browser, instead of taking over the app with no way back.
- Turning pages in PDFs and comics no longer flashes an empty page.
- Clicking between the lines of a highlight now opens its menu.
- On phones, tapping a highlight no longer hides its menu straight away.
- On phones, the highlight menu is centred, and tapping the highlight again closes it.
- Scripts inside a book no longer run, so a book cannot reach into the app.
- On Android, Back on the notes page returns to the library instead of closing the app.
- In the library's list view, a book's row fits on a phone: the page is shown as 12/340.

## 0.3.0 — 2026-12-07

### New

- On Android, a book's menu has **Share…**: send its file to Telegram or another app, with a line about it and a link
  to Readahead.
- Folders for your books, inside each other up to three levels deep, and tags to filter the library by. Both sync
  between your devices.
- Create a folder inside another from its menu.
- Pin books to the top of the library.
- Continue reading is now a small chip in the title bar: author, title, how far you are, and a play button.
- An About window in Settings, with the version, what's new and a link to the source code.
- What's new: after an update the app shows what changed, and an available update shows it before you install.
- Settings are in tabs on every screen: Font and Text are one tab, and Sync has its own.
- In a book, the gear button opens the settings, with full screen inside it.
- On phones, pull a page down to bookmark it, or to remove its bookmark. A bookmarked page shows a ribbon in its
  corner.

### Improved

- The library’s top bar is tidier: no line under it, a gear for settings, and the add button lined up with the rest.
- The website has big download buttons for Windows and Android.
- The Google sign-in button shows how much time is left, and gives up after 3 minutes instead of waiting on.
- On Android, the app icon shows the whole logo on a white rounded tile.
- PDFs: zooming out stops where the whole page fits, and panning and zooming are lighter on phones.
- PDFs without a cover get their first page as one, shown whole.
- On phones, search is in the title bar, and the grid and list buttons are no taller than the sort box.
- While reading, the chapter name is above the page; the page number and percent stay below it.
- The library no longer has the All / Reading / Not started / Finished bar; search, sort and layout fit on one row
  on phones.

### Fixed

- Selecting text across pages on phones is smooth: the reader's own handles follow your finger, and holding one at
  the bottom of the page turns it.
- Signing in to Google Drive on Android finishes in the app, without “could not connect to 127.0.0.1”.
- Highlights are painted over the text only, and the space above and below the text is equal.
- On phones: no grey flash or ring when you tap a button, no stuck hover colours, dialogs in the middle of the
  screen, and the settings panel at full width.
- Clearer sync icons: a larger cloud, with arrows that fade while syncing.
- A book's or folder's menu closes when you scroll or swipe outside it.
- On phones, the highlight bar is compact and its colours are round again.
- On phones, selecting text in a book no longer brings up Android's own menu, and the highlight bar no longer covers
  what you selected.
- Books added on Android get their covers: saving them always failed there. Ones added earlier get them too.
- A zoomed-in PDF page can be scrolled to its left and top edges, and keeps its place while you zoom.
- Books added on Android are named after their file instead of “Untitled”, and junk titles inside PDFs
  (“Untitled”, “Document1”, “Microsoft Word - …”) give way to the file name. Adding an “Untitled” book again names it.

## 0.2.0 — 2026-12-05

### New

- The first release, for Windows and Android.
- Read EPUB, PDF, plain text and Markdown books, from a library with covers.
- Highlights and underlines in five colours, named bookmarks, notes, and a page with the notes from all your books.
- Sync books, reading positions and notes between devices through your own Google Drive or a folder.
- Themes (or your own colours and CSS), five built-in fonts, and settings for spacing, margins, alignment and layout.
- Full screen with the time and battery, footnotes in a panel, a table of contents and search in a book.
- Zoom with Ctrl+scroll, a pinch or the keyboard.
- Updates itself.
