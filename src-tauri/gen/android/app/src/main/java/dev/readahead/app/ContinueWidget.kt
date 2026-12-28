package dev.readahead.app

import android.app.Activity
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Bundle
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.widget.BaseAdapter
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.RemoteViews
import android.widget.TextView
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * The home screen widgets. Continue reading shows the book read last; A book shows one picked when it is placed
 * (BookPicker), and can be changed later. Both show the cover and how far you are, one tap from the page, and their
 * size picks the layout: 4 x 2, 2 x 2, a 4 x 1 strip, or the cover alone when one cell wide. A book has no play button,
 * and in one row it is only the title and the author.
 *
 * The page sends the book read last with its cover (`set`) and the whole library without covers (`books`), whenever
 * the library changes (widget.ts, through `ReadaheadWidget`). The widgets keep both, so they draw while the app is
 * closed; A book reads its cover from the library's own file.
 */
open class ContinueWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    for (id in ids) Widgets.draw(context, manager, id)
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
    Widgets.draw(context, manager, id)
  }

  override fun onDeleted(context: Context, ids: IntArray) = Widgets.forget(context, ids)

  /** What the page calls. */
  class Bridge(private val context: Context) {
    @JavascriptInterface
    fun set(json: String) = Widgets.storeLast(context, json)

    @JavascriptInterface
    fun books(json: String) = Widgets.storeBooks(context, json)

    /** How long was read on each day (StatsWidgets.kt). */
    @JavascriptInterface
    fun days(json: String) = StatsWidgets.store(context, json)
  }
}

/** A book of your choice, picked when the widget is placed. */
class BookWidget : ContinueWidget()

object Widgets {
  private const val PREFS = "continue-widget"
  private const val LAST = "book"
  private const val BOOKS = "books"
  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  private fun lastCover(context: Context) = File(context.filesDir, "widget-cover.png")

  /** The book read last ({id, title, author, progress, status, cover as base64 PNG}, or {} for none). */
  fun storeLast(context: Context, json: String) {
    val data = JSONObject(json)
    val cover = data.optString("cover")
    data.remove("cover")
    val file = lastCover(context)
    if (cover.isNotEmpty()) file.writeBytes(Base64.decode(cover, Base64.DEFAULT)) else file.delete()
    prefs(context).edit().putString(LAST, data.toString()).apply()
    redraw(context, ContinueWidget::class.java)
  }

  /** Every book, newest first: [{id, title, author, progress, status, cover as a file path}]. */
  fun storeBooks(context: Context, json: String) {
    prefs(context).edit().putString(BOOKS, json).apply()
    redraw(context, BookWidget::class.java)
  }

  fun books(context: Context): List<JSONObject> {
    val list = JSONArray(prefs(context).getString(BOOKS, null) ?: return emptyList())
    return (0 until list.length()).map { list.getJSONObject(it) }
  }

  fun pick(context: Context, id: Int, book: String) {
    prefs(context).edit().putString("pick-$id", book).apply()
    draw(context, AppWidgetManager.getInstance(context), id)
  }

  fun forget(context: Context, ids: IntArray) {
    prefs(context).edit().apply { for (id in ids) remove("pick-$id") }.apply()
  }

  private fun redraw(context: Context, kind: Class<*>) {
    val manager = AppWidgetManager.getInstance(context)
    for (id in manager.getAppWidgetIds(ComponentName(context, kind))) draw(context, manager, id)
  }

  fun draw(context: Context, manager: AppWidgetManager, id: Int) {
    val picked = manager.getAppWidgetInfo(id)?.provider?.className == BookWidget::class.java.name
    val views = if (picked) {
      val want = prefs(context).getString("pick-$id", null)
      val book = want?.let { w -> books(context).firstOrNull { it.optString("id") == w } }
      if (book == null) empty(context, id, picked = true)
      else reading(context, manager, id, book, fileCover(book.optString("cover"), book.optString("title")), picked = true)
    } else {
      val book = prefs(context).getString(LAST, null)?.let { JSONObject(it) }?.takeIf { it.optString("id").isNotEmpty() }
      if (book == null) empty(context, id, picked = false)
      else reading(context, manager, id, book, lastCover(context).takeIf { it.exists() }?.let { BitmapFactory.decodeFile(it.path) }, picked = false)
    }
    manager.updateAppWidget(id, views)
  }

  /** Each widget gets its own request code, or the last one drawn would decide where every widget's tap goes. */
  private fun open(context: Context, id: Int, action: String, book: String? = null): PendingIntent {
    val intent = Intent(context, MainActivity::class.java).setAction(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (book != null) intent.putExtra("book", book)
    return PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun choose(context: Context, id: Int): PendingIntent {
    val intent = Intent(context, BookPicker::class.java)
      .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, 100_000 + id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun empty(context: Context, id: Int, picked: Boolean) = nothing(context, id).apply {
    if (picked) {
      setTextViewText(R.id.label, context.getString(R.string.widget_choose))
      setTextViewText(R.id.hint, context.getString(R.string.widget_choose_hint))
      setOnClickPendingIntent(R.id.widget_root, choose(context, id))
    } else setOnClickPendingIntent(R.id.widget_root, open(context, id, Asks.ADD_BOOKS))
  }

  /** Before there is anything to show. One row has no room for the plus. */
  fun nothing(context: Context, id: Int) = RemoteViews(context.packageName, R.layout.widget_empty).apply {
    val height = AppWidgetManager.getInstance(context).getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
    setViewVisibility(R.id.add, if (height in 1 until 100) View.GONE else View.VISIBLE)
  }

  private fun reading(context: Context, manager: AppWidgetManager, id: Int, book: JSONObject, cover: Bitmap?, picked: Boolean): RemoteViews {
    // In dp, as the home screen shows it upright: the narrowest width, the tallest height.
    val options = manager.getAppWidgetOptions(id)
    val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
    val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
    val layout = when {
      width in 1 until 110 -> R.layout.widget_cover
      height in 1 until 100 -> if (picked) R.layout.widget_title else R.layout.widget_slim
      width in 1 until 200 -> R.layout.widget_small
      else -> R.layout.widget_large
    }
    val progress = book.optDouble("progress", 0.0).coerceIn(0.0, 1.0)
    val percent = "${Math.round(progress * 100)}%"
    val tap = open(context, id, Asks.OPEN_BOOK, book.getString("id"))
    return RemoteViews(context.packageName, layout).apply {
      setOnClickPendingIntent(R.id.widget_root, tap)
      if (layout == R.layout.widget_title) {
        setTextViewText(R.id.title, book.optString("title"))
        setTextViewText(R.id.author, book.optString("author"))
        setViewVisibility(R.id.author, if (book.optString("author").isEmpty()) View.GONE else View.VISIBLE)
        return@apply
      }
      setImageViewBitmap(R.id.cover, cover ?: fileCover("", book.optString("title")))
      if (layout == R.layout.widget_cover) return@apply
      setProgressBar(R.id.progress, 1000, (progress * 1000).toInt(), false)
      when (layout) {
        R.layout.widget_large -> {
          setTextViewText(R.id.title, book.optString("title"))
          setTextViewText(R.id.author, book.optString("author"))
          setTextViewText(R.id.status, book.optString("status").ifEmpty { percent })
          setViewVisibility(R.id.play, if (picked) View.GONE else View.VISIBLE)
          setOnClickPendingIntent(R.id.play, tap)
        }
        R.layout.widget_slim -> {
          setTextViewText(R.id.title, book.optString("title"))
          setTextViewText(R.id.percent, percent)
          setOnClickPendingIntent(R.id.play, tap)
        }
        else -> setTextViewText(R.id.percent, percent)
      }
    }
  }

  private const val HEIGHT = 360
  private const val RADIUS = 14f
  private val PLAIN = intArrayOf(0xFF2F4A5E.toInt(), 0xFF5B3A52.toInt(), 0xFF3F5A3C.toInt(), 0xFF6A4A2C.toInt(), 0xFF3D3F66.toInt())

  /** A book's cover from the library's file, with rounded corners; a plain one with its title when it has none. */
  fun fileCover(path: String, title: String, height: Int = HEIGHT): Bitmap {
    val image = path.takeIf { it.isNotEmpty() && File(it).exists() }?.let { decode(it, height) }
    val width = if (image != null) (height * image.width / image.height).coerceAtMost(height) else height * 2 / 3
    val out = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    val box = RectF(0f, 0f, width.toFloat(), height.toFloat())
    val radius = RADIUS * height / HEIGHT
    if (image != null) {
      val scaled = Bitmap.createScaledBitmap(image, width, height, true)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = BitmapShader(scaled, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) }
      canvas.drawRoundRect(box, radius, radius, paint)
    } else {
      canvas.drawRoundRect(box, radius, radius, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = PLAIN[Math.floorMod(title.hashCode(), PLAIN.size)] })
      val text = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFF1EAD8.toInt()
        textSize = 30f * height / HEIGHT
        typeface = Typeface.create(Typeface.SERIF, Typeface.BOLD)
      }
      val pad = (20 * height / HEIGHT)
      val lines = StaticLayout.Builder.obtain(title, 0, title.length, text, width - 2 * pad)
        .setAlignment(Layout.Alignment.ALIGN_NORMAL).setMaxLines(6).setEllipsize(TextUtils.TruncateAt.END).build()
      canvas.save()
      canvas.translate(pad.toFloat(), pad * 1.5f)
      lines.draw(canvas)
      canvas.restore()
    }
    return out
  }

  /** Read a picture no bigger than needed for `height`. */
  private fun decode(path: String, height: Int): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, bounds)
    if (bounds.outHeight <= 0) return null
    var sample = 1
    while (bounds.outHeight / (sample * 2) >= height) sample *= 2
    return BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample })
  }
}

/** Opens when an "A book" widget is placed, or tapped while it has none: the library to pick its book from. */
class BookPicker : Activity() {
  private var widget = AppWidgetManager.INVALID_APPWIDGET_ID

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    // Backing out leaves no widget behind (when it is being placed).
    setResult(RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget))
    if (widget == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()

    val books = Widgets.books(this)
    // The widget's own paper and ink colours (light or dark with the phone), set here rather than left to the theme.
    val ink = getColor(R.color.widget_text)
    val muted = getColor(R.color.widget_muted)
    window.setBackgroundDrawableResource(R.drawable.widget_bg)
    val dp = { v: Int -> TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt() }
    val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, dp(20), 0, dp(8)) }
    root.addView(TextView(this).apply {
      text = getString(R.string.widget_choose)
      setTextColor(ink)
      textSize = 20f
      setTypeface(typeface, Typeface.BOLD)
      setPadding(dp(24), 0, dp(24), dp(12))
    })
    if (books.isEmpty()) {
      root.addView(TextView(this).apply { text = getString(R.string.widget_no_books); setTextColor(muted); setPadding(dp(24), 0, dp(24), dp(20)) })
      setContentView(root)
      return
    }
    val thumbs = HashMap<Int, Bitmap>()
    val list = ListView(this).apply {
      divider = null
      adapter = object : BaseAdapter() {
        override fun getCount() = books.size
        override fun getItem(i: Int) = books[i]
        override fun getItemId(i: Int) = i.toLong()
        override fun getView(i: Int, old: View?, parent: ViewGroup): View {
          val row = (old as? LinearLayout) ?: LinearLayout(this@BookPicker).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(24), dp(8), dp(24), dp(8))
            addView(ImageView(this@BookPicker), LinearLayout.LayoutParams(dp(40), dp(60)).apply { marginEnd = dp(14) })
            addView(LinearLayout(this@BookPicker).apply {
              orientation = LinearLayout.VERTICAL
              addView(TextView(this@BookPicker).apply { setTextColor(ink); textSize = 16f; maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
              addView(TextView(this@BookPicker).apply { setTextColor(muted); textSize = 13f; maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
            }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
          }
          val book = books[i]
          (row.getChildAt(0) as ImageView).setImageBitmap(
            thumbs.getOrPut(i) { Widgets.fileCover(book.optString("cover"), book.optString("title"), dp(60)) },
          )
          val text = row.getChildAt(1) as LinearLayout
          (text.getChildAt(0) as TextView).text = book.optString("title")
          (text.getChildAt(1) as TextView).text = book.optString("author")
          return row
        }
      }
      setOnItemClickListener { _, _, i, _ ->
        Widgets.pick(this@BookPicker, widget, books[i].optString("id"))
        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget))
        finish()
      }
    }
    root.addView(list, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(440)))
    setContentView(root)
    // A dialog is as wide as its content otherwise, which leaves the titles no room.
    window.setLayout((resources.displayMetrics.widthPixels * 0.9).toInt(), ViewGroup.LayoutParams.WRAP_CONTENT)
  }
}
