// npm test: comics in RAR and 7z archives (src/lib/formats/archive.ts, rar.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { Archive } from '../src/lib/formats/archive.ts'
import { readRarHead } from '../src/lib/formats/rar.ts'

const file = (base64) => new Uint8Array(Buffer.from(base64, 'base64'))
// 1.jpg ("first page"), Глава/2.jpg ("second page") and Глава/10.jpg ("third page"), packed by WinRAR 7 and 7-Zip.
const PLAIN = file('UmFyIRoHAQAzkrXlCgEFBgAFAQGAgABubaUKNQIDI4oAAIoAIIAAAAUxLmpwZyICAErg0Zuh/x0Q6/mcpzoGXu/0tpfZHx2PRue9bY8h6nepZmlyc3QgcGFnZcoTUSVBAgMjigAAigAggAAAEdCT0LvQsNCy0LAvMTAuanBnIgIAZ0oRWVYpK1qqGHtu/EWobK5FcYMl8xsQsChxELTFy910aGlyZCBwYWdl4k9otkACAyOLAACLACCAAAAQ0JPQu9Cw0LLQsC8yLmpwZyICAJdBNg4nY8URxiFR39h+ffhQiDrPYhC5rA7tbXYgEKQjc2Vjb25kIHBhZ2VwLTMkFAICAAEAEIAAAArQk9C70LDQstCwHXdWUQMFBAA=')
const SOLID = file('UmFyIRoHAQAgtvoRCgEFBgQFAQGAgAC3W+y8NQIDI5wAAIoAIIAbAAUxLmpwZyICAErg0Zuh/x0Q6/mcpzoGXu/0tpfZHx2PRue9bY8h6nepxYYZQwAj+EAyStWt494gcA/9wTkyjqNqvPT9CAj0fn5BAgMjhwAAigAgwBsAEdCT0LvQsNCy0LAvMTAuanBnIgIAZ0oRWVYpK1qqGHtu/EWobK5FcYMl8xsQsChxELTFy91CHATFah2gYt3sOkACAyOHAACLACDAGwAQ0JPQu9Cw0LLQsC8yLmpwZyICAJdBNg4nY8URxiFR39h+ffhQiDrPYhC5rA7tbXYgEKQjQhwEsgh+wIHaimUUAgIAAQAQwAAACtCT0LvQsNCy0LAdd1ZRAwUEAA==')
const SEVEN = file('N3q8ryccAAQvxAdtiQAAAAAAAAAhAAAAAAAAAEheNUfgAB4AG10AMxpKrAxyv5zaeLzgTpiRUFYA9nwqEZH7GMwAAAAAgTMHrg/QPBb8nz9HQQcKvruEq6uj1gH+20WZpRwueZaxh6w7N6mHpKWQfhf2irHDTW1yJhPY9hvOzWvuW6hQGICrIqBhEQkoUhCj/BF6X0G4OOTuf1Yz4FIo50LKnDI70kccABcGIwEJZgAHCwEAASMDAQEFXQAQAAAMgKIKARh7jd8AAA==')
/** With a password: on the list of files too, and on the files alone. */
const LOCKED = file('UmFyIRoHAQCuY/8pIQQAAAEPJtyzqfH9DHrCxsyRXZKlzr/NHLv5Ew5Ius4kyuGuBKjVCoNIG+nofMk2X+9UmCsOwNb4r3NZvY9j1G+avACOYVM+fSUKPnQDkLQD0c03TuU1mhQ49I7InqpfUUc4o+K5hzrgsqmOLUUNtHfcg90KW9ICEhu9Aq1Uh/Gg0Un835SN334RfM7M4udvPuysD+RD6bnLQ2rhj+BnfAdJUwdR0gOjH0LkesD7LIb1IsvLlysdqSr58EbpadrG3DESvOklybxjp0njQCbL6Bp17nzNaGVb4g4PyNPpcW1J9MOz1yPLf/9BZl90HsQse7oHrfauk25OJuwyXQaDFqLXgdCoTaUuipIHOpxDVgr2bajiISA5heXpG144MH43gWnHXu3KIqgVelDrZgvvFYftNKoyxK9285G8C2uZgpWQHMcZxLe+SJ+/NyNgNgLIdytNLg6+ZvzBCxBpKCgh7kpT/LiKo+JGIMszHkr8HjYjarFxH+hHC9LJ7T9VXJE+DEq7MnwUcoJ9VKWY9Qb6zZscirOqM7CYWTJFYYnd1YOj7csscNNKxQ93SsCmym2K12VuLzGAe8oukb/1s7D0xSHmtgoyT7PlwZYcVQ9N7GL0mxk61GegfXs781fFWJPeSYOtdzhob8Jrf8NPvMR2GtqORomNHJyJeu+ji4MiVMXC+4P8sN4EKzwlab0HdE3D1Z2IVF3tUROW29xazfssEBed59S6lb8325Gj+xqwewhWLYx5FMnuidWXGWZd+A7Slnsr9kf7rC3RPO3+6mOjwwk03Fp3MCV8Iuk0AIKiJsEV029803y2MRJ/nt2KwICF+tZddK3VHteoo6TS1zrN8hzZ8Sv7STh3yWB0DKW+p3pzaA==')
const PASS = file('UmFyIRoHAQAzkrXlCgEFBgAFAQGAgAAmWv//ZgIDVKAAAIoAIIADAAUxLmpwZzABAAMP2QeK7WD1km1qXu6RXNiKjm4Mhe0fCHPQsC6vbJ4E9kQ450A0Y1cu5vwzG5kiAgAl9RaayoX36TIHzOZsvsX4e2Yg3s8aD8zCgMqHC6B3KCamvjgKEfhlD6l+BCyHu9ukqR2PvSZSj+WO3JZtwgWJaPBAw3ICA1SgAACKACCAAwAR0JPQu9Cw0LLQsC8xMC5qcGcwAQADD9kHiu1g9ZJtal7ukVzYio6b9PU7L3BVeArKoYS+/BgxOOdANGNXLub8MxuZIgIABdGmeAwLHObM6WZ0uKbR39JHKr37u/+p5zaxW7a1EechrpMvIRZW6oJYeThYOMfaQxh5i+BXyvqf1mg7J9xX+aW3PtlxAgNUoAAAiwAggAMAENCT0LvQsNCy0LAvMi5qcGcwAQADD9kHiu1g9ZJtal7ukVzYio5QmQ9yHw9ORSQBw9P7i6huOOdANGNXLub8MxuZIgIAxXPdc9SPeYOwC6ak8+sB0OOrkmLrj7F7OP0CFBcrLHyvP/e+I2veYuavWr3Rq7lhS2uu2v9neRzzBSop6aZyXHAtMyQUAgIAAQAQgAAACtCT0LvQsNCy0LAdd1ZRAwUEAA==')
// RAR 4, from libarchive's own tests (test_read_format_rar_unicode.rar).
const UNICODE = file('UmFyIRoHAM+QcwAADQAAAAAAAACoKXQgkpQAAAAAAAAAAAACAAAAACJp4T4UMG8AIAAAAJVcgr6C5lyQVoK1gqKDdINIg4uDX1yQVotLg2WDTINYg2cgg2iDTIOFg4GDk4NnLnR4dACIaGhgMIgwXKqwZVcwRDDVMKipMOswwDBcqrBlj4nGMK0workwyDAgyTCqrTDlMOEw8zCAyDAudHgAdADwJjmE5Jh0IJKTAAUAAAAFAAAAAtydb0K2VHQ+FDBuACAAAACVXIK+guZcir+OmpK3gqKDdINAg0ODi5a8bG9uZy1maWxlbmFtZS1pbi2Kv46aLnR4dACIaGhgMIgwXKoib1dbd5VEMKrVMKEwpDDrMIANVGxvbgBnLWZpAGxlbmEAbWUtaQpuLSJvV1sALnR4dACwdnpoa2FuammULHTgklMAAAAAAAAAAAACAAAAACJp4T4UMC4AEAAAAJVcgr6C5lyQVoK1gqKDdINIg4uDXwCIaGhgMIgwXKqwZVcwRDDVMKipMOswwDAA8CY5hG14dOCSMwAAAAAAAAAAAAIAAAAAD2nhPhQwDgAQAAAAlVyCvoLmAIhoaGAwiDAA8OoJflkOdCCCSAA2AAAANgAAAAMlgvtdWFQLPxQwKADtoQAA6KGo44Gg44KIXOODleOCoeOCpOODqwCIaGhgMIgwXKrVMKEwpDDrMOa8ouWtl+mVt+OBhOODleOCoeOCpOODq+WQjWxvbmctZmlsZW5hbWUtaW4t5ryi5a2XLnR4dJtqdCCAQAAPAAAAEAAAAAMF0LYV3YRnQB0zIAC0gQAAYWJjZGVmZ2hpamtsbW5vcHFyc+ODhuOCueODiC50eHQAkP8Qf+S5/CeDMD0uHNLEPXsAQAcA')

const readAll = async (archive, order) => {
  const text = {}
  for (const name of order) text[name] = await archive.read(archive.files.find((f) => f.name === name).at).text()
  return text
}
const PAGES = { '1.jpg': 'first page', 'Глава/2.jpg': 'second page', 'Глава/10.jpg': 'third page' }

test('pages come out in any order, also from an archive packed as one piece', async () => {
  for (const bytes of [PLAIN, SOLID, SEVEN]) {
    const archive = await Archive.open(bytes)
    // Letters that are not Latin are lost in 7z files.
    const pages = bytes === SEVEN ? Object.fromEntries(Object.entries(PAGES).map(([name, text]) => [name.replace('Глава', '*****'), text])) : PAGES
    const names = Object.keys(pages)
    assert.deepEqual(archive.files.map((f) => f.name).sort(), [...names].sort())
    for (const order of [names, [...names].reverse(), names]) assert.deepEqual(await readAll(archive, order), pages)
  }
})

test('what cannot be read says why', async () => {
  await assert.rejects(Archive.open(LOCKED), /^Error: archive-locked$/)
  await assert.rejects(Archive.open(PASS), /^Error: archive-locked$/)
  const solid4 = UNICODE.slice()
  solid4[10] |= 8
  await assert.rejects(Archive.open(solid4), /^Error: rar-solid$/)
  assert.deepEqual((await Archive.open(PLAIN.slice(0, 12))).files, [])
})

test('an archive that breaks off gives the pages before that', async () => {
  const archive = await Archive.open(PLAIN.slice(0, 150))
  assert.deepEqual(await readAll(archive, ['1.jpg']), { '1.jpg': 'first page' })
})

test('the head of a RAR file', () => {
  assert.deepEqual(readRarHead(PLAIN), { version: 5, solid: false, locked: false, names: [] })
  assert.equal(readRarHead(SOLID).solid, true)
  assert.equal(readRarHead(LOCKED).locked, true)
  assert.equal(readRarHead(SEVEN), null)
})

test('names in other alphabets in RAR 4 files', async () => {
  const names = [
    '表だよ/新しいフォルダ/新規テキスト ドキュメント.txt',
    '表だよ/漢字長いファイル名long-filename-in-漢字.txt',
  ]
  assert.deepEqual(readRarHead(UNICODE).names.slice(0, 2), names)
  const archive = await Archive.open(UNICODE)
  assert.deepEqual(archive.files.slice(0, 2).map((f) => f.name), names)
})
