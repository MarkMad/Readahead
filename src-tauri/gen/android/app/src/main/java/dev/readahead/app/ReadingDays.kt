package dev.readahead.app

import kotlin.math.ceil
import kotlin.math.floor

/**
 * What the statistics widgets show, worked out from how long was read on each day. The same sums as in the app
 * (src/lib/stats/compute.ts). A day is its number since 1 January 1970, on the reader's own clock.
 */
class ReadingDays(private val seconds: Map<Int, Int>, private val today: Int) {
  /** Days in a row up to today; or up to yesterday, as today is not over. */
  val streak: Int
  val longest: Int

  init {
    var run = 0
    var most = 0
    var now = 0
    var before = Int.MIN_VALUE
    for (day in seconds.filterValues { it >= STREAK_LEAST }.keys.sorted()) {
      run = if (day - 1 == before) run + 1 else 1
      most = maxOf(most, run)
      if (day == today || day == today - 1) now = run
      before = day
    }
    streak = now
    longest = most
  }

  val isEmpty get() = seconds.values.none { it > 0 }
  val readToday get() = on(today) >= STREAK_LEAST
  fun on(day: Int) = seconds[day] ?: 0

  /** The last seven days, today being the last. */
  val week get() = (today - 6..today).map { it to on(it) }

  private val year = seconds.filter { it.key in today - 364..today && it.value > 0 }
  val yearSeconds get() = year.values.sum()
  val yearDays get() = year.size

  /**
   * The last `count` weeks, Monday first: 0 to 4 for how much was read on each day, by the quarter it is in of all the
   * year's. Null for the days still to come.
   */
  fun weeks(count: Int): List<List<Int?>> {
    val monday = today - weekday(today)
    return (count - 1 downTo 0).map { back -> (0..6).map { d -> (monday - back * 7 + d).takeIf { it <= today }?.let { level(on(it)) } } }
  }

  private val sorted = year.values.sorted()
  private fun level(value: Int): Int {
    if (value <= 0) return 0
    // With little to compare, by its share of the most.
    if (sorted.size < 8) return ceil(value * 4.0 / (sorted.lastOrNull() ?: value)).toInt().coerceIn(1, 4)
    return 1 + listOf(0.25, 0.5, 0.75).count { value > sorted[floor(it * (sorted.size - 1)).toInt()] }
  }

  companion object {
    /** A day counts for a streak from this many seconds on. */
    const val STREAK_LEAST = 60

    /** 0 is Monday: day 0 was a Thursday. */
    fun weekday(day: Int) = Math.floorMod(day + 3, 7)
  }
}
