// npm test: reading statistics: the tracker, the sums, the files, and syncing them in the web version (the desktop app's
// side of that is tested in src-tauri/src/sync/stats.rs).

import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

// The app's modules leave the ending out, which Vite fills in.
registerHooks({ resolve: (name, context, next) => next(/^\.{1,2}\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) })
const { createTracker, AWAY } = await import('../src/lib/stats/tracker.ts')
const c = await import('../src/lib/stats/compute.ts')
const { toCsv, toJson, stamp } = await import('../src/lib/stats/exportStats.ts')
const { migrate } = await import('../src/lib/backend/web/store/schema.ts')
const { default: commands } = await import('../src/lib/backend/web/store/stats.ts')
const { syncStats } = await import('../src/lib/backend/web/store/sync/stats.ts')

const MIN = 60_000
const at = (text) => Date.parse(`${text}Z`)
let ids = 0
const session = (start, minutes, more = {}) => ({
  id: `s${++ids}`, bookId: 'novel', title: 'Novel', author: 'A', mode: 'read', startedAt: at(start), endedAt: at(start) + minutes * MIN,
  seconds: minutes * 60, words: minutes * 200, pages: minutes, from: 0, to: 0.1, offset: 0, ...more,
})

// ---- The tracker

function reading() {
  const kept = new Map()
  const t = { time: at('2026-01-01T10:00:00'), refuse: false, kept, all: () => [...kept.values()] }
  let n = 0
  t.tracker = createTracker({
    book: { id: 'novel', title: 'Novel', author: 'A' },
    now: () => t.time,
    newId: () => `id${++n}`,
    save: async (s) => (t.refuse ? false : (kept.set(s.id, s), true)),
  })
  t.wait = (seconds) => (t.time += seconds * 1000)
  t.at = (page, more = {}) => t.tracker.moved({ bytes: page * 2400, lettersPerByte: 0.5, wordsPerLetter: 0.2, page, flows: true, progress: page / 100, ...more })
  return t
}

test('pages read are counted, with their words and time', () => {
  const t = reading()
  t.at(10) // where the book opens
  t.tracker.resume('read')
  for (const page of [11, 12, 13]) (t.wait(60), t.at(page))
  t.wait(30)
  t.tracker.pause()
  const [s] = t.all()
  assert.deepEqual([s.seconds, s.words, s.pages, s.from, s.to], [210, 720, 3, 0.1, 0.13])
  assert.equal(s.endedAt - s.startedAt, 210_000)
  assert.ok(!('ms' in s))
})

test('a page whose number was only guessed at first is counted once', () => {
  const t = reading()
  t.tracker.resume('read')
  t.at(10, { page: 14 })
  t.tracker.renumbered(10)
  t.wait(60)
  t.at(11, { page: 11 })
  t.wait(1)
  t.at(12, { page: 12 }) // not read yet
  t.tracker.renumbered(212) // the font changed
  t.wait(60)
  t.at(13, { page: 213 })
  t.tracker.pause()
  assert.equal(t.all()[0].pages, 3)
})

test('leafing and jumping add no words, going back takes none away', () => {
  const t = reading()
  t.tracker.resume('read')
  t.at(0)
  for (const page of [1, 2, 3, 4]) (t.wait(1), t.at(page))
  t.wait(19)
  t.at(80) // by the contents
  t.wait(20)
  t.at(79)
  t.tracker.pause()
  assert.deepEqual([t.all()[0].words, t.all()[0].pages, t.all()[0].seconds], [0, 0, 43])
})

test('a screen scrolled at once is read once it has been up long enough', () => {
  const t = reading()
  t.tracker.resume('read')
  t.at(0)
  for (const top of [1, 2, 3]) {
    t.wait(30)
    for (const step of [0.25, 0.5, 0.75, 1]) (t.wait(0.1), t.at(top - 1 + step))
  }
  t.wait(30)
  t.tracker.pause()
  assert.equal(t.all()[0].words, 720)
})

test('a voice that was paused does not go on counting', () => {
  const t = reading()
  t.tracker.resume('listen')
  t.wait(60)
  t.tracker.here()
  t.wait(240)
  t.tracker.here()
  t.tracker.pause()
  assert.deepEqual(t.all().map((s) => s.seconds), [70])
})

test('a book left open stops counting, and a short break does not end the session', () => {
  const t = reading()
  t.tracker.resume('read')
  t.at(1)
  t.wait(60)
  t.at(2)
  t.tracker.pause()
  t.wait(120) // the phone was locked
  t.tracker.resume('read')
  t.wait(60)
  t.at(3)
  t.wait(AWAY / 1000 + 3600)
  t.at(4)
  t.wait(60)
  t.at(5)
  t.tracker.pause()
  assert.deepEqual(t.all().map((s) => s.seconds), [180, 60], 'the hour away counts for a minute')
  assert.equal(t.all()[0].endedAt - t.all()[0].startedAt, 300_000)
})

test('listening is a session of its own and needs no signs', () => {
  const t = reading()
  t.tracker.resume('read')
  t.at(1)
  t.wait(60)
  t.tracker.resume('listen')
  for (let i = 0; i < 40; i++) (t.wait(30), t.tracker.here())
  t.tracker.pause()
  assert.deepEqual(t.all().map((s) => [s.mode, s.seconds]), [['read', 60], ['listen', 1200]])
})

test('a look at a book is not kept, and a deleted session is not brought back', async () => {
  const t = reading()
  t.tracker.resume('read')
  t.wait(10)
  t.tracker.pause()
  assert.equal(t.all().length, 0)
  t.wait(AWAY / 1000 + 1)
  t.tracker.resume('read')
  t.wait(60)
  t.refuse = true
  t.tracker.here()
  t.tracker.beat()
  await null
  await null
  t.refuse = false
  t.wait(60)
  t.tracker.pause()
  assert.deepEqual(t.all().map((s) => s.seconds), [60], 'only what was read since')
})

test('pages of a comic count without words', () => {
  const t = reading()
  const page = (n) => t.at(n, { lettersPerByte: 0, flows: false })
  page(0)
  t.tracker.resume('read')
  t.wait(20)
  page(2) // two side by side
  t.wait(1)
  page(4)
  t.tracker.pause()
  assert.deepEqual([t.all()[0].pages, t.all()[0].words], [2, 0])
})

// ---- The sums

test('a session over midnight is split between the days, on the clock of the reader', () => {
  const s = session('2026-01-01T21:30:00', 60, { offset: 120 }) // 23:30 there
  assert.deepEqual(c.hoursOf(s).map((p) => [p.day, p.hour, p.seconds]), [['2026-01-01', 23, 1800], ['2026-01-02', 0, 1800]])
  const days = c.daysOf([s])
  assert.deepEqual([...days.values()].map((d) => [d.day, d.words, d.sessions]), [['2026-01-01', 6000, 1], ['2026-01-02', 6000, 1]])
  // Both days list it, and no other does.
  assert.deepEqual(['2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03'].map((day) => c.sessionsOn([s], day).length), [0, 1, 1, 0])
  assert.deepEqual([c.overMidnight(s), c.overMidnight(session('2026-01-01T10:00:00', 60))], [true, false])
  const grid = c.weekHours([s])
  assert.equal(grid[3][23].seconds, 1800) // 1 January 2026 is a Thursday
  assert.equal(grid[4][0].seconds, 1800)
})

test('streaks last until yesterday, and a glance is no day of reading', () => {
  const on = (...days) => c.daysOf(days.map((d) => session(`2026-03-${d}T12:00:00`, 10)))
  assert.deepEqual(c.streaks(on('01', '02', '03', '06', '07'), '2026-03-08'), { now: 2, longest: 3, until: '2026-03-03' })
  assert.equal(c.streaks(on('01', '02'), '2026-03-04').now, 0)
  assert.equal(c.streaks(c.daysOf([session('2026-03-01T12:00:00', 0.5)]), '2026-03-01').now, 0)
  // Over the change to summer time.
  assert.equal(c.streaks(on('28', '29', '30'), '2026-03-30').now, 3)
})

test('a calendar has whole weeks, and shades by quarters', () => {
  const weeks = c.weeksOf('2026-01-01', '2026-01-12')
  assert.deepEqual(weeks.map((w) => w.filter(Boolean).length), [4, 7, 1])
  assert.ok(weeks.every((w) => w.length === 7))
  const level = c.levels([1, 2, 3, 4, 5, 6, 7, 1000])
  assert.deepEqual([0, 1, 3, 5, 1000].map(level), [0, 1, 2, 3, 4])
  assert.deepEqual([0, 5, 10].map(c.levels([5, 10])), [0, 2, 4])
})

test('pace leaves out what a voice read and what is too short to tell', () => {
  const all = [session('2026-01-05T10:00:00', 10), session('2026-01-07T10:00:00', 10, { words: 3000 }), session('2026-01-08T10:00:00', 60, { mode: 'listen' }), session('2026-02-05T10:00:00', 1)]
  assert.deepEqual(c.paceOver(all, 'week').map((p) => [p.day, p.wpm]), [['2026-01-05', 250]])
  assert.equal(c.totalsOf(all).listened, 3600)
})

test('the time in a book is spread along it', () => {
  const [b] = c.booksOf([session('2026-01-01T10:00:00', 30, { from: 0, to: 0.5 }), session('2026-01-02T10:00:00', 10, { from: 0.5, to: 0.5, title: 'New name' })])
  assert.equal(b.title, 'New name')
  assert.equal(b.strands.length, c.STRANDS)
  assert.ok(Math.abs(b.strands.reduce((a, x) => a + x) - 2400) < 1e-6)
  assert.ok(Math.abs(b.strands[0] - 60) < 1e-6 && b.strands[30] === 600 && b.strands[31] === 0)
})

test('the time left in a book goes by how long it has taken', () => {
  const read = [session('2026-01-01T10:00:00', 60, { from: 0, to: 0.2 }), session('2026-01-02T10:00:00', 30, { from: 0.2, to: 0.3 })]
  const leafed = session('2026-01-03T10:00:00', 5, { from: 0.3, to: 0.9, words: 0, pages: 0 })
  assert.equal(Math.round(c.timeLeft([...read, leafed], 0.5)), 9000)
  assert.equal(c.timeLeft([leafed], 0.5), null)
  assert.equal(c.timeLeft(read, 1), null)
})

test('lengths and records', () => {
  const all = [session('2026-01-01T23:30:00', 90), session('2026-01-02T06:00:00', 4), session('2026-01-03T20:00:00', 200)]
  assert.deepEqual(c.lengthsOf(all), [1, 0, 0, 0, 0, 0, 1, 1])
  const r = c.recordsOf(all)
  assert.deepEqual([r.longest, r.latest, r.earliest].map((s) => all.indexOf(s)), [2, 0, 1])
  assert.equal(r.median, 5400)
  assert.deepEqual(c.recordsOf([]), { longest: null, best: null, hour: null, latest: null, earliest: null, median: 0 })
})

// ---- The files

test('the exports hold every session', () => {
  const s = session('2026-01-01T21:30:00', 10, { title: 'A "good", long\nname', offset: -90, from: 0.123456 })
  assert.equal(stamp(s.startedAt, 120), '2026-01-01T23:30:00+02:00')
  const [head, row] = toCsv([s]).slice(1).split('\r\n')
  assert.equal(head.split(',').length, 12)
  assert.ok(row.startsWith('2026-01-01T20:00:00-01:30,2026-01-01T20:10:00-01:30,"A ""good"", long\nname",A,read,600,2000,10,0.1235,'))
  const json = JSON.parse(toJson([s]))
  assert.deepEqual([json.format, json.version, json.books.length, json.days[0].date, json.sessions[0].id], ['readahead-stats', 1, 1, '2026-01-01', s.id])
})

// ---- The web version's store

function device() {
  const raw = new DatabaseSync(':memory:')
  const run = (sql, params) => {
    const given = params.map((p) => (typeof p === 'boolean' ? Number(p) : (p ?? null)))
    return raw.prepare(sql).all(...given.slice(0, Math.max(0, ...[...sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1])))))
  }
  const db = { all: (sql, ...p) => run(sql, p), one: (sql, ...p) => run(sql, p)[0], run: (sql, ...p) => void run(sql, p), exec: (sql) => raw.exec(sql), tx: (fn) => fn() }
  migrate(db)
  const ask = (name, args) => commands[name]({ db }, args, { headers: {} })
  return { db, ask, ids: () => ask('list_sessions').map((s) => s.id), save: (s) => ask('save_session', { session: s }) }
}
function cloud() {
  const files = new Map()
  const place = { files, writes: 0, said: () => new TextDecoder().decode(files.get('stats.json')), readRoot: async (name) => files.get(name) ?? null, writeRoot: async (name, data) => (place.writes++, void files.set(name, data)) }
  return place
}

test('sessions, deletions and clearing go between devices', async () => {
  const [a, b, place] = [device(), device(), cloud()]
  const all = async (...devices) => { for (const d of devices) await syncStats(d.db, place) }
  await all(a)
  assert.equal(place.writes, 0, 'nothing read, no file')
  const now = Date.now()
  const s = (id, start) => session('2026-01-01T10:00:00', 1, { id, startedAt: start, endedAt: start + MIN })
  a.save(s('a1', now))
  b.save(s('b1', now + 1))
  await all(a, b, a)
  assert.deepEqual([a.ids(), b.ids()], [['a1', 'b1'], ['a1', 'b1']])
  assert.deepEqual(a.ask('list_sessions')[1], b.ask('list_sessions')[1])
  const { writes } = place
  await all(a, b)
  assert.equal(place.writes, writes, 'nothing new is not written')

  b.ask('delete_sessions', { ids: ['a1'] })
  assert.equal(b.save(s('a1', now)), false)
  await all(b, a)
  assert.deepEqual(a.ids(), ['b1'])

  a.db.run("UPDATE reading_sessions SET started_at = started_at - 60000")
  a.ask('clear_sessions')
  a.save(s('a2', Date.now() + 5))
  // What the other device has began before the clearing.
  b.db.run('UPDATE reading_sessions SET started_at = started_at - 60000')
  await all(a, b, a)
  assert.deepEqual([a.ids(), b.ids()], [['a2'], ['a2']])
})

test('a book that does not sync is not told of, and a device can keep all to itself', async () => {
  const [a, place] = [device(), cloud()]
  a.db.run("INSERT INTO books (id, title, format, added_at, sync_enabled) VALUES ('secret', 'T', 'epub', 1, 0)")
  a.save(session('2026-01-01T10:00:00', 1, { bookId: 'secret' }))
  a.save(session('2026-01-01T11:00:00', 1))
  a.ask('set_stats_sync', { on: false })
  await syncStats(a.db, place)
  assert.equal(place.writes, 0)
  a.ask('set_stats_sync', { on: true })
  await syncStats(a.db, place)
  assert.ok(place.said().includes('novel') && !place.said().includes('secret'))
  await syncStats(a.db, place, (id) => id === 'novel')
  assert.ok(!place.said().includes('novel'))
  assert.equal(a.ids().length, 2, 'they stay here')
})
