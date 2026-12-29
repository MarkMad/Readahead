# Reading statistics

When, how long and how far each book was read, for the reader to look at (library → the bars button), to save as a file,
and for plugins to build on.

| Where | What |
| --- | --- |
| `src/lib/stats/tracker.ts` | Turns page turns into sessions. `Reader.svelte` tells it when the book is read, listened to, or out of sight |
| `src-tauri/src/stats.rs`, `src/lib/backend/web/store/stats.ts` | Keep the sessions (table `reading_sessions`) |
| `src-tauri/src/sync/stats.rs`, `src/lib/backend/web/store/sync/stats.ts` | Sync them |
| `src/lib/stats/compute.ts` | Everything shown is worked out here, from the sessions |
| `src/lib/stats/exportStats.ts` | The JSON and CSV files |
| `src/lib/stats/StatsPage.svelte`, `stats.css` | The page, and all of its look |
| `src/lib/stats/BookStats.svelte` | One book's statistics, on its page (with the button in the library off, they are not there) |
| `src/lib/stats/StatsCardDialog.svelte`, `statsCard.ts` | The picture or video to share, drawn on a canvas with the backgrounds and the mark of a quote card (`ui/quoteCard.ts`, `ui/CardStudio.svelte`) |

Tests: `scripts/stats.test.mjs` and the two Rust modules.

## What counts

A **session** is one sitting with a book. It goes on over breaks of up to 5 minutes, and is kept from 15 seconds on.

- **Time** runs from one sign of the reader (a page turned, a press on the page) to the next. A page left open for over 5
  minutes counts for 1. It stops while the book is out of sight. For a book read aloud, each sentence is a sign.
- **Words and pages** count when the text went by at 60 letters a second or slower. Leafing and jumping add none.
- **Pace** is words by time, only of what the reader read themselves.
- **A day** counts for a streak from 1 minute on, by the reader's clock at the time.

## Sync

A document of its own, `stats.json`, beside `state.json`. An app version that does not know it leaves it alone. The latest
change of each session wins. A deleted one leaves a mark with nothing about the book in it, dropped after 90 days.
Deleting everything sends a time: whatever began before it goes, on every device.

Sessions of books that do not sync stay on the device, also after the book is removed. When a book is taken out of sync,
its sessions leave the document and stay on the devices. "Sync statistics" in Settings → Library is for this device.

What the reader hides (parts of the page, books left out) is a setting of the device, and does not sync. Books left out are
still recorded, but are not shown, exported or given to plugins.

## The files

**JSON**: `format` is `readahead-stats`, and `version` goes up when a field changes its meaning or goes. New fields may
come at any time.

```json
{
  "format": "readahead-stats",
  "version": 1,
  "exportedAt": "2026-12-27T19:40:00.000Z",
  "books": [{ "id": "…", "title": "Dracula", "author": "Bram Stoker" }],
  "days": [{ "date": "2026-12-27", "seconds": 1800, "words": 7000, "pages": 25, "sessions": 1, "books": ["…"] }],
  "sessions": [{
    "id": "…", "bookId": "…", "title": "Dracula", "author": "Bram Stoker", "mode": "read",
    "startedAt": 1798392000000, "endedAt": 1798393900000, "seconds": 1800, "words": 7000, "pages": 25,
    "from": 0.41, "to": 0.45, "offset": 120
  }]
}
```

`mode` is `read` or `listen`. `startedAt` and `endedAt` are in milliseconds since 1970, `offset` is how many minutes the
reader's clock was ahead of UTC, and `from` and `to` are places in the book, 0 to 1.

**CSV**: a row for each session, with the times as the reader's clock showed them (`2026-12-27T21:40:00+02:00`).

## Movement

A part of the page plays its animation when it is first on screen: `data-seen` sets it going. `--rh-stats-i` on a week, a
square of the clock or a bar says how many come before it. To stop only these: `.rh-stats * { animation: none; }`.
"Animations" in Settings stops them all.

The picture to share plays too, and is saved whole. It can be saved as a video (MP4, or WebM where the web view makes no
MP4) wherever the web view can record a canvas; elsewhere there is no button for it.

## Plugins

With the permission `stats:read`: `api.stats.sessions({ bookId, since, until })`, `api.stats.days(…)` with the same
choices, and the event `stats`, when something was added or deleted (about twice a minute while reading). The types are in
`readahead.d.ts` of the plugin store. A plugin cannot change the statistics.

## Restyling the page

Every class begins with `rh-stats`, which nothing else in the app uses, and is left as written, not made unique by Svelte.
Each rule in `stats.css` is as weak as it can be, so the same selector in Settings → Advanced → Custom CSS wins. **Themes use
these names: do not rename them.**

```css
/* Every chart in the theme's accent, a pink year of round dots, and no records */
.rh-stats-card { --rh-stats-hue: var(--accent); }
.rh-stats-card[data-card='calendar'] { --rh-stats-hue: hotpink; --rh-stats-cell-radius: 50%; }
.rh-stats-card[data-card='records'] { display: none; }

/* Every shade your own, instead of five steps: --rh-stats-heat goes from 0 to 1 */
.rh-stats-cell[data-tip] { background: hsl(calc(240 - 240 * var(--rh-stats-heat)) 80% 50%); }
```

Variables on `.rh-stats-card`: `--rh-stats-hue` (the colour of its chart) and `--rh-stats-level-0` to `-4` (the shades made
of it). On `.rh-stats`, for the whole page: `--rh-stats-gap`,
`--rh-stats-cell-radius`, `--rh-stats-card-bg`, `--rh-stats-card-radius`, `--rh-stats-rule`, `--rh-stats-ink`,
`--rh-stats-quiet`.

| Class | What | Attributes |
| --- | --- | --- |
| `rh-stats` | The page, and the card on a book's page (`data-on="book"`) | `data-measure` (`seconds`, `words`, `pages`), `data-range` (`month`, `year`, `all`, or a year) |
| `rh-stats-top` | The line of choices | |
| `rh-stats-cards`, `rh-stats-card` | The parts | `data-card`: `totals`, `calendar`, `clock`, `pace`, `books`, `lengths`, `records`, `log`, `options`, and `book` on a book's page; `data-seen` once it has been on screen |
| `rh-stats-card-head`, `rh-stats-heading`, `rh-stats-note`, `rh-stats-label` | Headings, the lines under them, small gray words | |
| `rh-stats-tiles`, `rh-stats-tile`, `rh-stats-value`, `rh-stats-sub` | The numbers at the top | `data-stat`: `time`, `streak`, `words`, `pages`, `pace`, `days`, `books`, `left` |
| `rh-stats-cell` | A square of any heatmap | `data-level` (0 to 4), `--rh-stats-heat` (0 to 1); `data-day`, or `data-weekday` (0 is Monday) and `data-hour`; `data-outside` |
| `rh-stats-calendar`, `-months`, `-weekdays`, `-squares`, `-week`, `-scale` | The year | `--rh-stats-weeks` |
| `rh-stats-day` | The day picked in it | |
| `rh-stats-clock`, `rh-stats-hour` | The hours of the week | |
| `rh-stats-plot`, `-gridline`, `-line`, `-area`, `-usual`, `-reach`, `-ends` | Pace | `--rh-stats-x`, `--rh-stats-y` on a point |
| `rh-stats-books`, `rh-stats-book`, `-book-title`, `-book-acts`, `-strands`, `-book-sums` | The strips of the books | `data-book` |
| `rh-stats-bars`, `-bar-slot`, `-bar-room`, `rh-stats-bar` | The lengths | `--rh-stats-share` (0 to 1), `data-empty` |
| `rh-stats-records`, `rh-stats-record` | Records | `data-record`: `longest`, `best`, `streak`, `median`, `hour`, `latest`, `earliest`, `tolstoy` |
| `rh-stats-table`, `-when`, `-title`, `-num`, `-listened` | Sessions | `data-mode` on a row, `data-col` on a cell |
| `rh-stats-button`, `rh-stats-icon` | Buttons | `data-act`: `delete`, `hide`, `share`, `more` |
| `rh-stats-tip` | The numbers under the pointer or finger | `data-under`, `data-finger`; what they are of has `data-at` |
| `rh-stats-empty` | When there is nothing | |
