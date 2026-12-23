# Store listing text

What to paste into Google Play Console and Microsoft Partner Center, field by field, in English (en-US). The limits are
each store's, and `python scripts/store/check-listing.py` counts every field against them.

Rules both stores enforce or strongly recommend, and that this text follows:

- No "best", "#1", "top", "free", "new", "sale" or other ranking and price words in the name, short description or
  images (Google Play), and no calls to action like "Download now".
- No keyword lists or repeated keywords (Google Play can suspend a listing for it).
- Nothing the app doesn't do: Kindle store books and other books with DRM don't open, and there is no iPhone, Mac or
  Linux version.

---

## Google Play

### App name

<!-- field: play.name, max 30 -->
Readahead: EPUB & PDF Reader

### Short description

<!-- field: play.short, max 80 -->
Read EPUB, PDF and more. Highlight, keep notes, track characters, and sync.

### Full description

<!-- Play shows <b> as bold and keeps the line breaks: copy this source, not a Markdown preview, which joins the lines. -->
<!-- field: play.full, max 4000 -->
Your way to read anything. Readahead is an ebook reader for Android and Windows. It opens the books you already have, keeps your place, your highlights and your notes, and can carry them between your phone and your computer. No account, no ads.

<b>Reads what you have</b>
EPUB, PDF, MOBI, AZW3, FB2, CBZ comics, plain text and Markdown, and also Word documents, PowerPoint slides and spreadsheets. Open a book from your files or share it to Readahead from another app. Importing the same book twice never makes a duplicate.

<b>A library that is easy to scan</b>
Covers in a grid or a list, with search, sorting, folders and tags. Continue reading picks up the book you were in with one tap. Each book has its own page: its description, your progress, your notes and its characters.

<b>Comfortable to read</b>
• Pages or scrolling
• Light, dark, sepia and more themes, or your own colours
• Fonts, size, margins, line height, spacing and alignment
• Swipe or tap to turn pages, or use the volume keys
• Pinch to zoom PDFs and comics
• Table of contents, search inside the book and footnotes in a popup

<b>Mark it up</b>
Select text and a small menu appears above it: highlight or underline in five colours, add a note, copy, read it aloud, look it up or translate it. Bookmark a page and give it a name. Every highlight, note and bookmark is a tap away, with its page. Export them, with a book's characters, as Markdown or a PDF.

<b>Look it up</b>
Search selected words: see what Wikipedia says without leaving the page, or open them in the search engine you choose. Translate them with your phone's translator or a web one.

<b>Keep track of characters</b>
Select a name and add who they are and the other names they go by. Select a name later to see who it is, even with a different ending or a nickname. Keep a character's best lines as quotes: tap one to go back to it in the book. Not reading fiction? Turn characters off in Settings.

<b>Pictures up close</b>
Tap a picture in a book, or hold a book's cover, to see it over the whole screen. Pinch to zoom, and save it to your phone.

<b>On your phone and your PC</b>
Sync is optional and off until you set it up. Connect Google Drive, or pick a folder that Dropbox, OneDrive or Syncthing keeps in step, and your books, reading position, highlights, bookmarks and characters follow you between Android and Windows. Readahead can see only the files it creates in your Drive.

<b>Small and private</b>
Your library stays on your device. Your books and notes go nowhere unless you turn sync on, and then only to the place you chose. No ads, no analytics, no account.

Open source under the GNU GPL 3.0 license: https://github.com/TimurCravtov/Readahead

Books with copy protection (DRM), such as books bought in the Kindle store, open only in their store's own app.

### Screenshot alt text

<!-- field: play.alt, max 140 each -->
1. The library: book covers in a grid, with Continue reading at the top
2. Reading Pride and Prejudice in the sepia theme, with a highlight and an underline
3. The menu over selected text: colours, note, copy, read aloud, character, search and translate
4. The characters of Pride and Prejudice, with Mr. Darcy opened: his other names, who he is and a quote
5. The notes of a book: highlights in colour, with notes and pages
6. Choosing a theme while reading: light, dark, sepia, mint, nord and more
7. A drawing from Alice in Wonderland over the whole screen, with zoom and save
8. Sync settings: Google Drive connected, synced two minutes ago

### Feature graphic alt text

<!-- field: play.featureAlt, max 140 -->
Readahead, your way to read anything, beside two phones showing the library and a book

### Store settings

- **Category:** Books & Reference
- **Tags:** Ebook reader, Books, Reading
- **Contact email:** (required: your support address)
- **Website:** https://timurcravtov.github.io/Readahead/
- **Privacy policy:** https://timurcravtov.github.io/Readahead/privacy.html
- **Content rating:** answer the questionnaire; the app has no user-to-user content, ads or purchases (expect "Everyone").
- **Ads:** No. **In-app purchases:** No.

### Data safety (the form's answers, from the privacy policy)

- **Does the app collect or share user data: Yes.** Google counts anything sent off the device as collected, even to
  the user's own Drive; the only exceptions are on-device and end-to-end encrypted data.
- **Collected, optional** (sync is off until the user turns it on), **not shared**, not ephemeral, for **App
  functionality**: *Files and docs* (the synced books) and *App activity → Other user-generated content*
  (highlights, notes, bookmarks, characters). There is no server: it goes only to the user's own Drive or folder.
- **Encrypted in transit:** yes (HTTPS to Google). **Can users ask to delete data:** yes (delete the Readahead folder in
  Drive; uninstalling removes everything on the phone).
- Not declared: looking up words (sent to Wikipedia for that one request and kept nowhere, which Google calls
  ephemeral); Search, Translate and online voices, which the user starts and which go to services they chose.

---

## Microsoft Store

### Product name

Readahead (reserve it in Partner Center first; the listing must use the reserved name).

### Description

<!-- field: ms.description, max 10000 -->
Your way to read anything. Readahead is an ebook reader for Windows and Android. It opens the books you already have, keeps your place, your highlights and your notes, and can carry them between your computer and your phone. No account, no ads.

Reads what you have
EPUB, PDF, MOBI, AZW3, FB2, CBZ comics, plain text and Markdown, and also Word documents, PowerPoint slides and spreadsheets. Drop files onto the window or pick them from disk. Importing the same book twice never makes a duplicate.

A library that is easy to scan
Covers in a grid or a list, with search, sorting, folders and tags. Continue reading opens the book you were in with one click. Each book has its own page: its description, your progress, your notes and its characters.

Comfortable to read
Read in the library's window or open each book in a window of its own. One page, two pages side by side, or continuous scrolling. Light, dark, sepia and more themes, or your own colours. Choose the typeface, size, margins, line height, spacing and alignment, or keep the book's own style. Zoom with Ctrl and the wheel or a trackpad pinch. A table of contents, search inside the book (Ctrl+F), footnotes in a popup, and full screen (F11) with an optional clock.

Mark it up
Select text and a small menu appears above it: highlight or underline in five colours, add a note, copy, read it aloud, look it up or translate it. Bookmark a page (Ctrl+D) and give it a name. Every highlight, note and bookmark is a click away, with its page. Export them, with a book's characters, as Markdown or a PDF, grouped by chapter.

Look it up
Search selected words: see what Wikipedia says without leaving the page, or open them in the search engine you choose. Translate them with a web translator.

Keep track of characters
Select a name and add who they are and the other names they go by. Select a name later to see who it is, even with a different ending or a nickname. Keep a character's best lines as quotes, and jump back to them in the book. Not reading fiction? Turn characters off in Settings.

Pictures up close
Click a picture in a book to see it over the whole window. Zoom with the wheel or Ctrl and +, and save it.

On your PC and your phone
Sync is optional and off until you set it up. Connect Google Drive, or pick a folder that Dropbox, OneDrive or Syncthing keeps in step, and your books, reading position, highlights, bookmarks and characters follow you between Windows and Android. Readahead can see only the files it creates in your Drive.

Small and private
Built with Rust and Tauri rather than a bundled browser engine, so it is small to download and quick to open. Your library stays on your computer, and your books and notes go nowhere unless you turn sync on. No ads, no analytics, no account.

Open source under the GNU GPL 3.0 license: https://github.com/TimurCravtov/Readahead

Books with copy protection (DRM), such as books bought in the Kindle store, open only in their store's own app.

### Short description

<!-- field: ms.short, max 270 -->
Your way to read anything. An ebook reader for Windows and Android that opens EPUB, PDF, MOBI, FB2, comics and more, keeps your place, highlights, notes and characters, and syncs them through Google Drive or a folder.

### Product features

<!-- field: ms.features, max 200 each, at most 20 -->
1. Reads EPUB, PDF, MOBI, AZW3, FB2, CBZ comics, text, Markdown, Word, PowerPoint and spreadsheets
2. A library of covers in a grid or a list, with search, sorting, folders and tags
3. One page, two pages side by side, or continuous scrolling
4. Themes (light, dark, sepia and more) or your own colours, fonts, margins and spacing
5. Highlights and underlines in five colours, with notes
6. Named bookmarks, and every note a click away with its page
7. Look up selected words in Wikipedia or your search engine, or translate them
8. Keep track of a book's characters: who they are, other names and quotes
9. Pictures in books over the whole window, to zoom and save
10. Read aloud
11. Export highlights, notes, bookmarks and characters as Markdown or PDF
12. Open books in windows of their own beside the library
13. Optional sync with Android through Google Drive or any synced folder
14. No account, no ads, no analytics; open source

### Search terms

<!-- field: ms.keywords, max 40 each, at most 7, at most 21 words in all -->
ebook reader
epub reader
pdf reader
mobi fb2 reader
comics cbz
highlights notes
book library

### What's new in this version

<!-- field: ms.whatsnew, max 1500 -->
Leave it empty for the first submission. For later ones, paste that version's notes from CHANGELOG.md.

### Other fields

- **Category:** Books & reference
- **Copyright and trademark info:** © 2026 Timur Cravtov
- **Developed by:** Timur Cravtov
- **Applicable license terms:** GNU General Public License 3.0 or later, https://github.com/TimurCravtov/Readahead/blob/main/LICENSE
- **Privacy policy:** https://timurcravtov.github.io/Readahead/privacy.html (required: the app connects to the
  internet and to Google Drive)
- **Website:** https://timurcravtov.github.io/Readahead/
- **Support contact:** https://github.com/TimurCravtov/Readahead/issues
- **System requirements:** Windows 10 or 11, 64-bit.
