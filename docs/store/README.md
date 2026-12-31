# Store assets

Everything for listing Readahead in **Google Play** and the **Microsoft Store**: the text to paste, the screenshots and
graphics at the sizes each store asks for, and how to make them again after the app changes.

| File | What it is |
|---|---|
| [`listing.md`](listing.md), [`listing.ru.md`](listing.ru.md) | Name, descriptions, features, keywords and alt texts in English and Russian; the English one also has the categories, privacy and data-safety answers |
| `google-play/icon.png` | App icon, 512 × 512, for every language |
| `google-play/{en,ru}/feature-graphic.png` | Feature graphic, 1024 × 500 |
| `google-play/{en,ru}/phone/01…08-*.png` | Phone screenshots, 1080 × 1920 (9:16), in listing order |
| `google-play/{en,ru}/tablet/01…05-*.png` | Tablet screenshots, 1080 × 1920 (9:16): upload the same five for 7-inch and 10-inch |
| `microsoft-store/{en,ru}/screenshots/01…09-*.png` | Desktop screenshots, 1920 × 1080 (16:9), in listing order |
| `microsoft-store/box-art.png` | Store logo, 1:1 box art, 2160 × 2160 |
| `microsoft-store/{en,ru}/poster-art.png` | Store logo, 2:3 poster art, 1440 × 2160 |
| `microsoft-store/tile-icon.png` | 1:1 app tile icon, 300 × 300 |

All images are RGB PNGs without an alpha channel. The books shown are public-domain editions from
[Standard Ebooks](https://standardebooks.org) (CC0); the Russian pictures have the same cover paintings with Russian
titles, and Tolstoy's own text from [Wikisource](https://ru.wikisource.org). The app is shown in its dark theme, with the
others in the themes picture. The characters, highlights and notes are made up for the demo.

## What each store asks for

Checked against the stores' own help pages in December 2026: read them again before a submission, since they change.

### Google Play ([preview assets](https://support.google.com/googleplay/android-developer/answer/9866151), [listing text](https://support.google.com/googleplay/android-developer/answer/9859152))

| Asset | Rule | Here |
|---|---|---|
| App icon | Required. 512 × 512, 32-bit PNG, at most 1 MB. Play rounds the corners and adds the shadow itself. | 512 × 512 |
| Feature graphic | Required. 1024 × 500, JPEG or 24-bit PNG, no alpha. Keep the important parts away from the edges; avoid white, black or dark gray backgrounds (advice, not a rule: ours is dark on purpose). | 1024 × 500 |
| Phone screenshots | Required: 2 to 8. JPEG or 24-bit PNG, up to 8 MB, sides 320 to 3840 px, the long side at most 2.3 × the short. For recommendations and promotion: at least 4, at least 1080 px, 9:16 or 16:9. | 8 at 1080 × 1920 |
| Tablet screenshots | Optional, at least 4 for each size (7-inch and 10-inch), 1080 to 7680 px, 9:16 or 16:9. Needed for the app to be suggested on tablets. | 5 at 1080 × 1920 |
| App name | 30 characters | 28, Russian 29 |
| Short description | 80 characters; no emoji, ranking words or calls to action | 75, Russian 76 |
| Full description | 4000 characters | about 2900, Russian 3200 |
| Alt text | 140 characters for each image | in the listings |

Google also recommends, for screenshots: real footage of the app, a caption no bigger than a fifth of the image, no
device frames or hands, no "best", "#1", "free" or "new", and no other company's trademarks. These follow all of that.

### Microsoft Store ([images](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/screenshots-and-images), [listing text](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/add-and-edit-store-listing-info))

| Asset | Rule | Here |
|---|---|---|
| Screenshots | Required: at least 1, 4 or more recommended, at most 10. | 9 at 1920 × 1080 |
| 1:1 box art | Required (the store logo). Upload a large size; the store scales it down. | 2160 × 2160 |
| 2:3 poster art | Recommended. | 1440 × 2160 |
| 1:1 app tile icon | Optional. | 300 × 300 |
| Description | Required, 10 000 characters | about 3100, Russian 3400 |
| Short description | 1000 characters, but some pages show only the first 270 | 214, Russian 215 |
| Product features | Up to 20, 200 characters each; the store adds the bullets | 18 |
| Search terms | Up to 7, 40 characters each, 21 different words in all | 7, 14 words |
| What's new | 1500 characters; leave empty on the first submission | |
| Privacy policy URL | Required when the app reaches the internet or personal data | the website's privacy page |

The Microsoft pages give no pixel limits for screenshots any more. 1920 × 1080 PNG is what Partner Center has always
accepted and what other Windows apps use.

## Before submitting

- **Update the privacy policy** (`website/src/fragments/*/privacy.html`): it doesn't yet say that Search and Translate send the selected
  words to Wikipedia, the chosen search engine or the translator, or that characters are synced. Both stores ask
  about data that leaves the device, and the answers must match the policy.
- **Microsoft Store package:** an MSIX, which the store signs, built by `npm run msix` and by CI on every release
  tag. Fill in `scripts/msix/identity.json` first. See "Microsoft Store" in [`docs/updates.md`](../updates.md).
- **Google Play build:** `.github/workflows/play.yml` makes the Play bundle (no self-updates, no exact alarms).

## Making them again

The screenshots are taken from the real app, running in a headless Edge or Chrome on this computer with a stand-in
for its Rust side (`scripts/store/fake-backend.js`), so they always show the current design. It needs Node, Python with
Pillow, and Edge or Chrome.

```bash
python scripts/store/books.py            # once: downloads the demo books into scripts/store/.cache (git-ignored)
python scripts/store/books-ru.py         # once, after it: the Russian ones
npm run dev                              # the app's pages on port 1420 (npm run app serves them too)
node scripts/store/capture.mjs           # every screen, plain, into scripts/store/.cache/raw/
node scripts/store/compose.mjs           # captions, logos and sizes, into docs/store/
                                         # and the README's two pictures, into docs/readme/
node scripts/store/capture.mjs --lang=ru # the same two in Russian
node scripts/store/compose.mjs --lang=ru
python scripts/store/check-listing.py    # every field of both listings against its limit
```

- `capture.mjs phone-reading desktop-stats` takes only the scenes named; the list is at the end of the script.
  Each scene opens the demo library afresh, so they don't depend on each other: `SLOT=1`, `SLOT=2` … take several sets at
  the same time. More than two or three at once time out against the dev server; `npx vite build --outDir <folder>` and
  `npx vite preview --port 1420 --strictPort --outDir <folder>` load faster.
- `compose.mjs phone tablet desktop art readme share` makes only those groups (`share` is the picture shown with a link
  to the website and to the online reader). The captions, in both languages, are at the top of the script.
- `BROWSER=<path to chrome.exe>` chooses the browser; otherwise it is Edge when there is one.
- To show another book, highlight or character, change the demo at the top of the scenes in `capture.mjs`
  (`PRIDE_NOTES`, `PRIDE_PEOPLE`, `RUSSIAN`). Phrases must be the book's exact words: Standard Ebooks writes "good looking",
  and puts a no-break space after "Mr.".
- Opening a book in the headless browser sometimes stops on a page laid out before it loaded; the script tries such
  a scene up to three times.
