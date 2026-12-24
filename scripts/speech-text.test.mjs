// The text handed to the voices (src/lib/reader/speechText.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanSpeechText, LINE_END as N } from '../src/lib/reader/speechText.ts'

test('words at the end of a line are not run together with the next', () => {
  assert.equal(cleanSpeechText(`plain network, we${N}insert shortcut${N} connections`, 'en'), 'plain network, we insert shortcut connections')
  assert.equal(cleanSpeechText(`one line,${N}Another line`, 'en'), 'one line, Another line')
})

test('a word split at the end of a line is one word again', () => {
  assert.equal(cleanSpeechText(`Down-${N}sampling is per-${N}formed`, 'en'), 'Downsampling is performed')
  assert.equal(cleanSpeechText(`the state-of-the-${N}art result`, 'en'), 'the state-of-the-art result')
  assert.equal(cleanSpeechText(`in 2010-${N}2015, the North-${N}South line`, 'en'), 'in 2010- 2015, the North- South line')
})

test('Chinese and Japanese go on without a space', () => {
  assert.equal(cleanSpeechText(`どこで生れたかとんと見当${N}がつかぬ`, 'ja'), 'どこで生れたかとんと見当がつかぬ')
})
