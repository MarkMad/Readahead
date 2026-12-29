import { locale } from '../i18n'
import type { Measure, Sum } from './compute'
import { timeOf } from './compute'
import { t } from '../i18n'

const unit = (name: 'hour' | 'minute' | 'second') => new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'short', maximumFractionDigits: 0 })
const [hours, minutes, secs] = [unit('hour'), unit('minute'), unit('second')]
const plain = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })
const short = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
const percents = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 })

/** "3 hr 20 min" */
export function duration(seconds: number): string {
  if (seconds > 0 && seconds < 60) return secs.format(seconds)
  const m = Math.round(seconds / 60)
  if (m < 60) return minutes.format(m)
  return m % 60 ? `${hours.format(Math.floor(m / 60))} ${minutes.format(m % 60)}` : hours.format(m / 60)
}
export const number = (n: number) => plain.format(n)
export const compact = (n: number) => (n < 10_000 ? plain.format(n) : short.format(n))
export const percent = (n: number) => percents.format(n)

/** "3 hr 20 min", "1,200 words" or "14 pages" */
export const amount = (s: Sum, by: Measure) =>
  by === 'seconds' ? duration(s.seconds) : t(by === 'words' ? 'stats.nWords' : 'stats.nPages', { n: Math.round(s[by]), count: number(s[by]) })

// Days are counted in UTC (compute.ts).
const date = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
  return (at: number) => f.format(at)
}
const full = date({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const brief = date({ day: 'numeric', month: 'short', year: 'numeric' })
const month = date({ month: 'short' })
const monthYear = date({ month: 'short', year: 'numeric' })
const day = date({ weekday: 'short' })
const longDay = date({ weekday: 'long' })
const clock = date({ hour: 'numeric', minute: '2-digit' })
const hour = date({ hour: 'numeric' })

export const fullDay = (d: string) => full(timeOf(d))
export const briefDay = (d: string) => brief(timeOf(d))
export const monthName = (d: string) => month(timeOf(d))
export const monthAndYear = (d: string) => monthYear(timeOf(d))
/** 0 is Monday. 5 January 1970 was one. */
export const dayName = (i: number, long = false) => (long ? longDay : day)(Date.UTC(1970, 0, 5 + i))
/** The time of day on the reader's clock. */
export const timeOfDay = (localTime: number) => clock(localTime)
export const hourName = (h: number) => hour(Date.UTC(1970, 0, 1, h))
