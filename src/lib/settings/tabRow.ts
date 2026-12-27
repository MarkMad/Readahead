/**
 * A row of tabs that goes on out of sight must look like it: if a tab happens to end just where the screen does, the row
 * seems to be over. This finds the padding of the tabs, near the usual one, with which the last one in sight is cut.
 *
 * `widths` are those the tabs have with the padding `usual` at either side, `start` is where the first one begins, `gap` is
 * between them, and `edge` is where they go out of sight.
 */
export function cutPadding(widths: number[], usual: number, { start, gap, edge }: { start: number; gap: number; edge: number }): number {
  /** How far the share of the cut tab that shows is from a half; 1 if none is cut. */
  const off = (padding: number) => {
    let left = start
    for (const w of widths) {
      const width = w + 2 * (padding - usual)
      if (left + width > edge) return left >= edge ? 1 : Math.abs((edge - left) / width - 0.5)
      left += width + gap
    }
    return 0 // they all fit
  }
  let best = usual
  for (const by of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, 6, 7, 8]) {
    if (off(usual + by) <= 0.18) return usual + by
    if (off(usual + by) < off(best)) best = usual + by
  }
  return best
}
