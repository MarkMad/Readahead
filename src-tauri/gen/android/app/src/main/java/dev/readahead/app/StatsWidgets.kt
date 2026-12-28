package dev.readahead.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.icu.text.MeasureFormat
import android.icu.util.Measure
import android.icu.util.MeasureUnit
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.roundToInt
import org.json.JSONArray

/**
 * The home screen widgets with the reading statistics: Streak, Reading time and Heatmap. The page sends how long was read
 * on each day (`ContinueWidget.Bridge.days`; widget.ts), and all else is worked out and drawn here. So they need the app
 * neither to be resized nor to begin a new day.
 */
abstract class StatsWidget : AppWidgetProvider() {
  protected abstract fun views(context: Context, days: ReadingDays, width: Int, height: Int): RemoteViews

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    for (id in ids) draw(context, manager, id)
    if (ids.isNotEmpty()) StatsWidgets.wakeAtMidnight(context)
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = draw(context, manager, id)

  private fun draw(context: Context, manager: AppWidgetManager, id: Int) {
    val days = StatsWidgets.days(context)
    // In dp, as the home screen shows it upright: the narrowest width, the tallest height.
    val options = manager.getAppWidgetOptions(id)
    val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).takeIf { it > 0 } ?: 250
    val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).takeIf { it > 0 } ?: 110
    val views = if (days.isEmpty) RemoteViews(context.packageName, R.layout.widget_empty) else views(context, days, width, height)
    val intent = Intent(context, MainActivity::class.java).setAction(if (days.isEmpty) Asks.ADD_BOOKS else Asks.STATS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    views.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
    manager.updateAppWidget(id, views)
  }
}

object StatsWidgets {
  private const val PREFS = "stats-widgets"
  private const val DAYS = "days"
  private val KINDS = listOf(StreakWidget::class.java, TimeWidget::class.java, HeatmapWidget::class.java)
  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /** [[day, seconds]], the days as in ReadingDays. */
  fun store(context: Context, json: String) {
    prefs(context).edit().putString(DAYS, json).apply()
    redraw(context)
  }

  fun days(context: Context): ReadingDays {
    val all = JSONArray(prefs(context).getString(DAYS, null) ?: "[]")
    val now = System.currentTimeMillis()
    val today = Math.floorDiv(now + TimeZone.getDefault().getOffset(now), 86_400_000L).toInt()
    return ReadingDays((0 until all.length()).associate { all.getJSONArray(it).run { getInt(0) to getInt(1) } }, today)
  }

  private fun redraw(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    for (kind in KINDS) {
      val ids = manager.getAppWidgetIds(ComponentName(context, kind))
      if (ids.isNotEmpty()) context.sendBroadcast(update(context, kind, ids))
    }
  }

  private fun update(context: Context, kind: Class<*>, ids: IntArray) =
    Intent(context, kind).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE).putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)

  /** Today is another day then. It does not wake the phone: it comes when the phone is next used. */
  fun wakeAtMidnight(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    val now = System.currentTimeMillis()
    val offset = TimeZone.getDefault().getOffset(now)
    val midnight = (Math.floorDiv(now + offset, 86_400_000L) + 1) * 86_400_000L - offset
    for (kind in KINDS) {
      val ids = manager.getAppWidgetIds(ComponentName(context, kind))
      if (ids.isEmpty()) continue
      val alarm = PendingIntent.getBroadcast(context, 0, update(context, kind, ids), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      context.getSystemService(AlarmManager::class.java).set(AlarmManager.RTC, midnight + 5_000, alarm)
    }
  }

  // ---- Words

  private fun locale(context: Context): Locale = context.resources.configuration.locales[0]
  fun number(context: Context, n: Int): String = NumberFormat.getIntegerInstance(locale(context)).format(n)

  /** "3 hr 20 min" */
  fun duration(context: Context, seconds: Int): String {
    val format = MeasureFormat.getInstance(locale(context), MeasureFormat.FormatWidth.SHORT, NumberFormatIcu.whole(locale(context)))
    if (seconds in 1..59) return format.format(Measure(seconds, MeasureUnit.SECOND))
    val minutes = (seconds / 60.0).roundToInt()
    val hours = Measure(minutes / 60, MeasureUnit.HOUR)
    val rest = Measure(minutes % 60, MeasureUnit.MINUTE)
    return when {
      minutes < 60 -> format.format(rest)
      minutes % 60 == 0 -> format.format(hours)
      else -> "${format.format(hours)} ${format.format(rest)}"
    }
  }

  private object NumberFormatIcu {
    fun whole(locale: Locale): android.icu.text.NumberFormat = android.icu.text.NumberFormat.getInstance(locale).apply { maximumFractionDigits = 0 }
  }

  // ---- Charts: pictures with see-through greys, so one does for light and for dark

  private const val EMPTY = 0x33888888
  private fun hue(color: Int, part: Double) = (color and 0xFFFFFF) or ((255 * part).roundToInt() shl 24)

  private class Chart(context: Context, val width: Int, val height: Int) {
    val dp = context.resources.displayMetrics.density
    val picture: Bitmap = Bitmap.createBitmap((width * dp).roundToInt().coerceAtLeast(1), (height * dp).roundToInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(picture).apply { scale(dp, dp) }
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    fun box(color: Int, x: Float, y: Float, w: Float, h: Float, r: Float) {
      paint.color = color
      canvas.drawRoundRect(x, y, x + w, y + h, r, r, paint)
    }
  }

  /** The last seven days, with their names under them if there is room. */
  fun bars(context: Context, days: ReadingDays, width: Int, height: Int): Bitmap = Chart(context, width, height).run {
    val step = width / 7f
    val wide = minOf(step * 0.66f, 36f)
    val foot = if (height > 44) height - 15f else height.toFloat()
    val most = maxOf(1, days.week.maxOf { it.second })
    val name = SimpleDateFormat("EEE", locale(context)).apply { timeZone = TimeZone.getTimeZone("UTC") }
    val names = days.week.map { (day, _) -> name.format(Date(day * 86_400_000L)) }
    paint.textSize = 10f
    /** Not all the names fit: their first letters, then. */
    val isShort = names.any { paint.measureText(it) > step - 3 }
    days.week.forEachIndexed { i, (_, seconds) ->
      val tall = maxOf(4f, foot * seconds / most)
      box(if (seconds > 0) TIME else EMPTY, step * i + (step - wide) / 2, foot - tall, wide, tall, minOf(5f, wide / 2))
      if (foot == height.toFloat()) return@forEachIndexed
      val label = if (isShort) names[i].take(1).uppercase(locale(context)) else names[i]
      paint.color = context.getColor(R.color.widget_chart_text)
      canvas.drawText(label, step * i + (step - paint.measureText(label)) / 2, height - 2f, paint)
    }
    picture
  }

  /** As many of the last weeks as there is room for. */
  fun heatmap(context: Context, days: ReadingDays, width: Int, height: Int): Bitmap = Chart(context, width, height).run {
    val step = minOf(height / 7f, 18f)
    val cell = step * 0.84f
    val weeks = days.weeks(((width + step - cell) / step).toInt().coerceIn(1, 53))
    // All across: what is left over goes between the weeks.
    val across = if (weeks.size > 1) minOf((width - cell) / (weeks.size - 1), step * 1.15f) else step
    val left = width - cell - across * (weeks.size - 1)
    val top = (height - (step * 6 + cell)) / 2
    weeks.forEachIndexed { x, week ->
      week.forEachIndexed { y, level ->
        if (level != null) box(if (level == 0) EMPTY else hue(YEAR, SHADES[level - 1]), left + across * x, top + step * y, cell, cell, cell * 0.25f)
      }
    }
    picture
  }

  private const val TIME = 0xFF338CED.toInt()
  private const val YEAR = 0xFF0AAC23.toInt()
  private val SHADES = doubleArrayOf(0.36, 0.55, 0.78, 1.0)

  /** What Reading time and Heatmap have in common: three lines of words, and the chart under them or beside them. */
  fun chart(context: Context, width: Int, height: Int, label: String, title: String, text: String, draw: (width: Int, height: Int) -> Bitmap): RemoteViews {
    val isTall = height >= 120
    val words = context.resources.configuration.fontScale * 62
    val views = RemoteViews(context.packageName, if (isTall) R.layout.widget_chart_tall else R.layout.widget_chart_side)
    views.setTextViewText(R.id.label, label)
    views.setTextViewText(R.id.title, title)
    views.setTextViewText(R.id.text, text)
    val high = if (isTall) (height - 36 - words).toInt() else height - 24
    val wide = if (isTall) width - 28 else minOf(190, (width * 0.45).toInt())
    val hasRoom = if (isTall) high >= 24 else width >= 200
    views.setViewVisibility(R.id.chart, if (hasRoom) View.VISIBLE else View.GONE)
    if (hasRoom) views.setImageViewBitmap(R.id.chart, draw(wide, high))
    return views
  }
}

/** How many days in a row something was read. */
class StreakWidget : StatsWidget() {
  override fun views(context: Context, days: ReadingDays, width: Int, height: Int): RemoteViews {
    val isTall = height >= 120
    val isNarrow = !isTall && width < 200
    val number = StatsWidgets.number(context, days.streak)
    val longest = context.getString(R.string.widget_streak_longest, StatsWidgets.number(context, days.longest))
    return RemoteViews(context.packageName, if (isTall) R.layout.widget_streak_tall else R.layout.widget_streak).apply {
      setTextViewText(R.id.number, number)
      setTextViewText(R.id.title, context.resources.getQuantityString(R.plurals.widget_streak_days, days.streak))
      // The longer words only where they fit.
      setTextViewText(R.id.text, if (days.streak > 0 && !days.readToday && !isNarrow) context.getString(R.string.widget_streak_keep) else longest)
      setViewVisibility(R.id.icon, if (isNarrow) View.GONE else View.VISIBLE)
    }
  }
}

/** The time read today, and on each of the last seven days. */
class TimeWidget : StatsWidget() {
  override fun views(context: Context, days: ReadingDays, width: Int, height: Int): RemoteViews {
    val week = StatsWidgets.duration(context, days.week.sumOf { it.second })
    val today = days.week.last().second
    return StatsWidgets.chart(context, width, height, context.getString(R.string.widget_today), StatsWidgets.duration(context, today), context.getString(R.string.widget_week, week)) { w, h ->
      StatsWidgets.bars(context, days, w, h)
    }
  }
}

/** The last months, a square for each day. */
class HeatmapWidget : StatsWidget() {
  override fun views(context: Context, days: ReadingDays, width: Int, height: Int): RemoteViews {
    val read = context.resources.getQuantityString(R.plurals.widget_days_read, days.yearDays, StatsWidgets.number(context, days.yearDays))
    return StatsWidgets.chart(context, width, height, context.getString(R.string.widget_year), StatsWidgets.duration(context, days.yearSeconds), read) { w, h ->
      StatsWidgets.heatmap(context, days, w, h)
    }
  }
}
