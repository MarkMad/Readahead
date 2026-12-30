# Store listing text

What to paste into Google Play Console and Microsoft Partner Center, field by field, in English (en-US). The Russian is
in [`listing.ru.md`](listing.ru.md): change both together. The limits are each store's, and `python scripts/store/check-listing.py` counts every field against them.

Rules both stores enforce or strongly recommend, and that this text follows:

- No "best", "#1", "top", "free", "new", "sale" or other ranking and price words in the name, short description or
  images (Google Play), and no calls to action like "Download now".
- No keyword lists or repeated keywords (Google Play can suspend a listing for it).
- Nothing the app doesn't do: Kindle store books and other books with DRM don't open.
- No link to the repository in Google Play: its page asks for sponsors, and Play has turned down apps whose links lead to
  another way to pay ([Payments policy](https://support.google.com/googleplay/android-developer/answer/9858738)).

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
Readahead opens the books you already have and remembers where you stopped, what you highlighted and what you wrote down. Read on your phone, carry on at your computer. No account, no ads.

<b>Opens almost anything</b>
EPUB, PDF, DjVu, MOBI, AZW3, FB2, CBZ and CBR comics, plain text, Markdown, Word and RTF documents, PowerPoint slides and spreadsheets. Open a file, share one from another app, or import a whole folder. You can also save web articles to read later and add books from online catalogs (OPDS).

<b>Reading, the way you like it</b>
• Turn pages or scroll
• Light, dark, sepia and other themes, or your own colours
• Choose the font, size, margins, spacing and alignment
• Swipe, tap or use the volume keys
• Pinch to zoom PDFs and comics
• Search inside the book and open footnotes without losing your place
• Listen to the book read aloud

<b>Highlights and notes</b>
Select text to highlight or underline it in five colours, or to add a note. Bookmark pages and name them. Everything you mark is listed with its page, and you can export it as Markdown or PDF.

<b>Remember who everyone is</b>
Lost track of the cast in a long novel? Select a name and write down who they are. Select it again later, even as a nickname or with a different ending, and Readahead reminds you. You can save their best quotes too. If you don't read fiction, turn this off in Settings.

<b>Look things up as you read</b>
See what Wikipedia says about the selected words without leaving the page, search the web, or translate them with your phone's translator or an online one.

<b>A tidy library</b>
View your books as covers or a list, and sort them with folders and tags. One tap takes you back to the book you were reading. Reading statistics and home screen widgets show your streak and the time you've spent reading.

<b>Add more with plugins</b>
Plugins are optional extras you install from Settings. Look up words in a dictionary, record voice notes on a sentence, bold the first letters of words to guide your eyes, convert a PDF to EPUB, or lay out quotes and ideas on an endless canvas. Before you install one, Readahead shows what it's allowed to do.

<b>Sync, if you want it</b>
Sync is off until you set it up. Use Google Drive, WebDAV, or a folder kept in step by Dropbox, OneDrive or Syncthing. Your books, reading position, highlights, bookmarks and characters then follow you between devices. In Google Drive, Readahead can see only the files it created. You can also back everything up to a single file.

<b>Private by design</b>
Your library stays on your device, and sync sends it only to the place you choose. Looking up or translating words, and some plugins, use online services, but only when you use them. No account, no ads, no analytics.

Readahead is open source under the GNU GPL 3.0.

Books with copy protection (DRM), such as those bought in the Kindle store, open only in their own store's app.

### Screenshot alt text

<!-- field: play.alt, max 140 each -->
1. The library in the dark theme: book covers in a grid, with Continue reading at the top
2. Choosing a theme: the picker over a dark page, with the same page in light, sepia, mint and Nord behind it
3. The menu over selected text: colours, underline, note, copy, read aloud, share, character, search and translate
4. The characters of Pride and Prejudice, with Mr. Darcy opened: his other names, who he is and a quote
5. A book being read aloud: the sentence being said is marked, with the player under the page
6. The notes of a book: highlights in four colours, with notes and page numbers
7. Reading statistics: time, pages, days in a row and a calendar of the year
8. Sync settings: Google Drive connected, synced two minutes ago

Tablet screenshots: 1, 2, 3, 4 and 7 of these.

### Feature graphic alt text

<!-- field: play.featureAlt, max 140 -->
Readahead, your way to read anything, beside three phones: a library in the dark theme, and pages in sepia and Nord

### Store settings

- **Category:** Books & Reference
- **Tags:** Ebook reader, Books, Reading
- **Contact email:** (required: your support address)
- **Website:** https://readaheadnow.com/
- **Privacy policy:** https://readaheadnow.com/privacy.html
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
- **Check before a submission:** plugins came after these answers. The Dictionary sends the word looked up to Wiktionary,
  and Voice notes records sound.
- Not declared: looking up words (sent to Wikipedia for that one request and kept nowhere, which Google calls
  ephemeral); Search, Translate and online voices, which the user starts and which go to services they chose.

---

## Microsoft Store

### Product name

Readahead (reserve it in Partner Center first; the listing must use the reserved name).

### Description

<!-- field: ms.description, max 10000 -->
Readahead opens the books you already have and remembers where you stopped, what you highlighted and what you wrote down. Read at your computer, carry on with your phone. No account, no ads.

Opens almost anything
EPUB, PDF, DjVu, MOBI, AZW3, FB2, CBZ and CBR comics, plain text, Markdown, Word and RTF documents, PowerPoint slides and spreadsheets. Drop files or a whole folder onto the window, save web articles to read later, or add books from online catalogs (OPDS).

Reading, the way you like it
One page, two pages side by side, or continuous scrolling. Light, dark, sepia and other themes, or your own colours. Choose the font, size, margins, spacing and alignment, or keep the book's own style. Search inside the book (Ctrl+F), open footnotes without losing your place, and read in full screen (F11).

Several books at once
Keep books open in tabs, put up to four side by side, or give each one a window of its own.

Listen to your books
Have a book read aloud, with the sentence being said marked on the page. Use the voices Windows has, or download natural ones that work offline.

Highlights and notes
Select text to highlight or underline it in five colours, or to add a note. Bookmark pages (Ctrl+D) and name them. Everything you mark is listed with its page, and you can export it as Markdown or PDF.

Remember who everyone is
Lost track of the cast in a long novel? Select a name and write down who they are. Select it again later, even as a nickname or with a different ending, and Readahead reminds you. You can save their best quotes too. If you don't read fiction, turn this off in Settings.

Look things up as you read
See what Wikipedia says about the selected words without leaving the page, search the web, or translate them online.

A tidy library
View your books as covers or a list, and sort them with folders and tags. One click takes you back to the book you were reading. Reading statistics show your streak, your pace and the time you've spent reading.

Add more with plugins
Plugins are optional extras you install from Settings. Look up words in a dictionary, record voice notes on a sentence, bold the first letters of words to guide your eyes, convert a PDF to EPUB, or lay out quotes and ideas on an endless canvas. Before you install one, Readahead shows what it's allowed to do.

Sync, if you want it
Sync is off until you set it up. Use Google Drive, WebDAV, or a folder kept in step by Dropbox, OneDrive or Syncthing. Your books, reading position, highlights, bookmarks and characters then follow you between devices. In Google Drive, Readahead can see only the files it created. You can also back everything up to a single file.

Private by design
Your library stays on your computer, and sync sends it only to the place you choose. Looking up or translating words, and some plugins, use online services, but only when you use them. No account, no ads, no analytics.

Readahead is open source under the GNU GPL 3.0: https://github.com/TimurCravtov/Readahead

Books with copy protection (DRM), such as those bought in the Kindle store, open only in their own store's app.

### Short description

<!-- field: ms.short, max 270 -->
Opens EPUB, PDF, DjVu, MOBI, FB2, comics, Word and more, and keeps your place, highlights and notes. Themes, tabs, reading aloud, statistics and plugins, with optional sync between your devices. No account, no ads.

### Product features

<!-- field: ms.features, max 200 each, at most 20 -->
1. Opens EPUB, PDF, DjVu, MOBI, AZW3, FB2, CBZ and CBR comics, text, Markdown, Word, RTF, PowerPoint and spreadsheets
2. A library of covers or a list, with search, folders and tags
3. One page, two pages side by side, or continuous scrolling
4. Light, dark, sepia and other themes, or your own colours
5. Your choice of font, size, margins, spacing and alignment
6. Books in tabs, up to four side by side, or in windows of their own
7. Reading aloud, with natural voices that work offline
8. Highlights and underlines in five colours, with notes
9. Named bookmarks, and every note listed with its page
10. A list of each book's characters: who they are, other names and quotes
11. Wikipedia, web search and translation for the selected words
12. Reading statistics: time, pages, pace and streaks
13. Plugins: a dictionary, voice notes, PDF to EPUB, an endless canvas and more
14. Web articles saved to read later, and online book catalogs (OPDS)
15. Notes, bookmarks and characters exported as Markdown or PDF
16. Optional sync through Google Drive, WebDAV or any synced folder
17. Backup of everything in one file
18. No account, no ads, no analytics; open source

### Search terms

<!-- field: ms.keywords, max 40 each, at most 7, at most 21 words in all -->
ebook reader
epub reader
pdf reader
fb2 mobi djvu
comics cbz cbr
read aloud
highlights notes

### What's new in this version

<!-- field: ms.whatsnew, max 1500 -->
Leave it empty for the first submission. For later ones, paste that version's notes from CHANGELOG.md.

### Other fields

- **Category:** Books & reference
- **Copyright and trademark info:** © 2026 Timur Cravtov
- **Developed by:** Timur Cravtov
- **Applicable license terms:** GNU General Public License 3.0 or later, https://github.com/TimurCravtov/Readahead/blob/main/LICENSE
- **Privacy policy:** https://readaheadnow.com/privacy.html (required: the app connects to the
  internet and to Google Drive)
- **Website:** https://readaheadnow.com/
- **Support contact:** https://github.com/TimurCravtov/Readahead/issues
- **System requirements:** Windows 10 or 11, 64-bit.
