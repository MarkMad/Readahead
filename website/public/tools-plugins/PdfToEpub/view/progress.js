// How far a PDF has got before its book can be made, in words and as a part of 1: for the desk, the dialog that waits for
// it, and the widget in the library.

export function soFar(t, app, session) {
  const total = session.pages.length
  if (session.looked < 1) return { line: t.lookingAt(Math.min(total, Math.round(session.looked * total) + 1), total), part: session.looked }
  const read = session.scansRead()
  const all = session.scansLeft() + read
  if (!all) return { line: t.count(total), part: 1 }
  const minutes = (ms) => (ms < 50_000 ? t.lessThanMinute : ms < 5_400_000 ? t.minutes(Math.max(1, Math.round(ms / 60_000))) : t.hours((ms / 3_600_000).toLocaleString(app.language, { maximumFractionDigits: 1 })))
  const time = session.timeLeft()
  const reading = session.pages.find((p) => p.state === 'reading')
  return { line: `${t.readingScans(Math.min(all, read + 1), all)}${time && !session.paused ? ` · ${minutes(time)}` : ''}`, part: Math.min(1, (read + (reading?.part ?? 0)) / all) }
}
