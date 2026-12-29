// The text handed to the voices (src/lib/reader/speechText.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanSpeechText, LINE_END as N } from '../src/lib/reader/speechText.ts'
import { getSegmenter } from '../vendor/foliate-js/tts.js'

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

/** The sentences found in a paragraph's pieces of text, cut from the text as it is in the book. */
const sentences = (strs, pre) => {
  const at = (i, offset) => strs.slice(0, i).join('').length + offset
  return [...getSegmenter('en', 'sentence', pre)(strs, (a, b, c, d) => strs.join('').slice(at(a, b), at(c, d)))].map(([, s]) => s)
}

test('a line break in the file does not end a sentence', () => {
  assert.deepEqual(sentences(['bringing our\n      appointment as commander. ', 'Then\r\nhe', ' left.']), ['bringing our\n      appointment as commander. ', 'Then\r\nhe left.'])
})

test('in preformatted text only an empty line does', () => {
  assert.deepEqual(sentences(['a line\nof verse\n\nanother'], true), ['a line\nof verse\n', '\n', 'another'])
})
