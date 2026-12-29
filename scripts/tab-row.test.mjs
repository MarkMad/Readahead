// npm test: the row of tabs in the settings (src/lib/settings/tabRow.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { cutPadding } from '../src/lib/settings/tabRow.ts'

const row = { start: 16, gap: 6 }
/** The share of the last tab in sight that shows. */
function shows(widths, padding, edge) {
  let left = row.start
  for (const w of widths) {
    const width = w + 2 * (padding - 16)
    if (left + width > edge) return (edge - left) / width
    left += width + row.gap
  }
  return 1
}

test('the last tab in sight is cut in the middle, on a phone of any width', () => {
  const widths = [142, 88, 100, 118, 104, 88, 100, 104, 120, 96]
  for (let edge = 280; edge <= 440; edge++) {
    const padding = cutPadding(widths, 16, { ...row, edge })
    assert.ok(padding >= 12 && padding <= 24, `${edge}: ${padding}`)
    const share = shows(widths, padding, edge)
    assert.ok(share > 0.2 && share < 0.8, `${edge}: ${share}`)
  }
})

test('tabs that all fit, or are cut well already, stay as they are', () => {
  assert.equal(cutPadding([80, 80], 16, { ...row, edge: 300 }), 16)
  assert.equal(cutPadding([100, 100, 100], 16, { ...row, edge: 278 }), 16)
})
