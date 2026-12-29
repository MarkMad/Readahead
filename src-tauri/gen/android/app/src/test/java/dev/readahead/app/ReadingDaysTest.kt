package dev.readahead.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/** `./gradlew :app:testArm64DebugUnitTest` in src-tauri/gen/android. */
class ReadingDaysTest {
  /** Monday, 28 December 2026. */
  private val today = 20815

  @Test
  fun `the week begins on Monday`() {
    assertEquals(3, ReadingDays.weekday(0))
    assertEquals(0, ReadingDays.weekday(today))
    assertEquals(6, ReadingDays.weekday(today - 1))
  }

  @Test
  fun `a streak goes on until the end of the day after`() {
    val read = mapOf(today - 3 to 600, today - 2 to 60, today - 1 to 90)
    ReadingDays(read, today).run {
      assertEquals(3, streak)
      assertFalse(readToday)
    }
    assertEquals(4, ReadingDays(read + (today to 61), today).streak)
    assertEquals(0, ReadingDays(read, today + 1).streak)
  }

  @Test
  fun `less than a minute does not count, and the longest is kept`() {
    val days = ReadingDays(mapOf(today - 9 to 100, today - 8 to 100, today - 7 to 100, today - 1 to 59, today to 100), today)
    assertEquals(1, days.streak)
    assertEquals(3, days.longest)
  }

  @Test
  fun `the week and the year`() {
    val days = ReadingDays(mapOf(today to 10, today - 6 to 20, today - 7 to 40, today - 364 to 80, today - 365 to 160), today)
    assertEquals(listOf(20, 0, 0, 0, 0, 0, 10), days.week.map { it.second })
    assertEquals(150, days.yearSeconds)
    assertEquals(4, days.yearDays)
  }

  @Test
  fun `the heatmap ends today, darker with more`() {
    val weeks = ReadingDays((0..9).associate { today - it to (it + 1) * 100 }, today).weeks(2)
    assertEquals(listOf(4, 3, 3, 2, 2, 1, 1), weeks[0])
    assertEquals(listOf(1, null, null, null, null, null, null), weeks[1])
  }
}
