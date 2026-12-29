import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { check } from './check-16kb.mjs'

/** A 64-bit library with segments of these alignments. */
function library(...alignments) {
  const elf = Buffer.alloc(64 + 56 * alignments.length)
  elf.writeUInt32BE(0x7f454c46, 0)
  elf[4] = 2
  elf.writeBigUInt64LE(64n, 32)
  elf.writeUInt16LE(56, 54)
  elf.writeUInt16LE(alignments.length, 56)
  alignments.forEach((n, i) => {
    elf.writeUInt32LE(1, 64 + 56 * i)
    elf.writeBigUInt64LE(BigInt(n), 64 + 56 * i + 48)
  })
  return elf
}
/** A zip with one file, which begins at `start` if that is given. */
function zip(name, data, { start = 0, compressed = false } = {}) {
  const content = compressed ? deflateRawSync(data) : data
  const extra = Math.max(0, start - 30 - name.length)
  const local = Buffer.alloc(30 + name.length + extra)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(name.length, 26)
  local.writeUInt16LE(extra, 28)
  local.write(name, 30)
  const entry = Buffer.alloc(46 + name.length)
  entry.writeUInt32LE(0x02014b50, 0)
  entry.writeUInt16LE(compressed ? 8 : 0, 10)
  entry.writeUInt32LE(content.length, 20)
  entry.writeUInt16LE(name.length, 28)
  entry.write(name, 46)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(local.length + content.length, 16)
  return Buffer.concat([local, content, entry, end])
}
const APK = 'lib/arm64-v8a/libreadahead_lib.so'

test('a library built for 16 KB pages passes, in an APK and in a bundle', () => {
  assert.deepEqual(check(zip(APK, library(16384, 16384), { start: 16384 })).problems, [])
  assert.deepEqual(check(zip(APK, library(65536), { compressed: true })).problems, [])
  assert.deepEqual(check(zip(`base/${APK}`, library(16384), { compressed: true })).problems, [])
})

test('one segment for 4 KB pages is enough to fail', () => {
  assert.match(check(zip(APK, library(16384, 4096), { start: 16384 })).problems.join(), /pages of 4 KB/)
})

test('in an APK the library has to begin on a boundary too', () => {
  assert.match(check(zip(APK, library(16384), { start: 4096 })).problems.join(), /does not begin/)
})

test('a package without a 64-bit library is not passed over', () => {
  assert.equal(check(zip('lib/armeabi-v7a/lib.so', Buffer.alloc(4))).problems.length, 1)
})
