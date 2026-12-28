package dev.readahead.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.view.View
import android.webkit.JavascriptInterface
import android.widget.RemoteViews
import java.io.File
import kotlin.math.sqrt
import org.json.JSONArray
import org.json.JSONObject

/**
 * A home screen widget of the reader's choice: one of those at the top of the library, or one that a plugin draws. Both
 * are drawn with JavaScript. Android lets no page run in a widget, so the page asks how large each one is (`placed`),
 * draws that, and sends the pictures (`show`; homeScreen.svelte.ts). They are kept in files, so the widget has them while
 * the app is closed. Which one it is, is picked in PluginWidgetPicker.
 */
class PluginWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    for (id in ids) PluginWidgets.draw(context, id)
  }

  /** Placed or resized: the last picture is scaled until the page has a new one. */
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
    PluginWidgets.draw(context, id)
    PluginWidgets.tellPage()
  }

  override fun onDeleted(context: Context, ids: IntArray) = PluginWidgets.forget(context, ids)

  /** What the page calls. */
  class Bridge(private val context: Context) {
    @JavascriptInterface
    fun offer(json: String) = PluginWidgets.offer(context, json)

    @JavascriptInterface
    fun placed(): String = PluginWidgets.placed(context)

    @JavascriptInterface
    fun show(json: String) = PluginWidgets.show(context, json)
  }
}

object PluginWidgets {
  private const val PREFS = "plugin-widgets"
  private const val OFFERED = "offered"
  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  private fun picture(context: Context, id: Int, dark: Boolean) = File(File(context.filesDir, PREFS), "$id-${if (dark) "dark" else "light"}.png")
  private fun ids(context: Context) = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, PluginWidget::class.java))

  /** The ones there are to pick from: [{key, name, from}]. */
  fun offered(context: Context): List<JSONObject> {
    val list = JSONArray(prefs(context).getString(OFFERED, null) ?: return emptyList())
    return (0 until list.length()).map { list.getJSONObject(it) }
  }

  fun offer(context: Context, json: String) {
    prefs(context).edit().putString(OFFERED, json).apply()
    for (id in ids(context)) draw(context, id)
  }

  fun pick(context: Context, id: Int, key: String) {
    for (dark in listOf(false, true)) picture(context, id, dark).delete()
    prefs(context).edit().putString("key-$id", key).apply()
    draw(context, id)
    tellPage()
  }

  fun forget(context: Context, ids: IntArray) {
    prefs(context).edit().apply { for (id in ids) remove("key-$id") }.apply()
    for (id in ids) for (dark in listOf(false, true)) picture(context, id, dark).delete()
  }

  /** If the app is running: a widget needs another picture. */
  fun tellPage() {
    PlayerService.app?.tell("window.dispatchEvent(new Event('readahead-widgets'))")
  }

  /** The ones on the home screen, in dp as it shows them upright: the narrowest width, the tallest height. */
  fun placed(context: Context): String {
    val manager = AppWidgetManager.getInstance(context)
    val screen = context.resources.displayMetrics
    val all = JSONArray()
    for (id in ids(context)) {
      val key = prefs(context).getString("key-$id", null) ?: continue
      val options = manager.getAppWidgetOptions(id)
      val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).takeIf { it > 0 } ?: 250
      val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).takeIf { it > 0 } ?: 110
      // Android refuses pictures of more than one and a half screens in all, and a widget has two: light and dark.
      val most = 0.6 * screen.widthPixels * screen.heightPixels
      val scale = minOf(screen.density.toDouble(), sqrt(most / (width.toDouble() * height)))
      all.put(JSONObject().put("id", id).put("key", key).put("width", width).put("height", height).put("scale", scale))
    }
    return all.toString()
  }

  /** {id, key, light, dark}, the pictures as base64 PNG. Not if another was picked since they were asked for. */
  fun show(context: Context, json: String) {
    val data = JSONObject(json)
    val id = data.getInt("id")
    if (id !in ids(context) || prefs(context).getString("key-$id", null) != data.getString("key")) return
    for (dark in listOf(false, true)) {
      val file = picture(context, id, dark)
      file.parentFile?.mkdirs()
      file.writeBytes(Base64.decode(data.getString(if (dark) "dark" else "light"), Base64.DEFAULT))
    }
    draw(context, id)
  }

  fun draw(context: Context, id: Int) {
    val key = prefs(context).getString("key-$id", null)
    val about = key?.let { offered(context).firstOrNull { it.optString("key") == key } }
    val views = if (about == null) empty(context, R.string.plugin_widget_choose, null, choose(context, id)) else {
      val light = read(context, id, dark = false)
      val dark = read(context, id, dark = true)
      val name = about.optString("name")
      if (light == null || dark == null) empty(context, R.string.plugin_widget_waiting, name, open(context, id, about.getString("key")))
      else RemoteViews(context.packageName, R.layout.widget_picture).apply {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
          setIcon(R.id.picture, "setImageIcon", Icon.createWithBitmap(light), Icon.createWithBitmap(dark))
        else {
          val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
          setImageViewBitmap(R.id.picture, if (night) dark else light)
        }
        setContentDescription(R.id.picture, name)
        setOnClickPendingIntent(R.id.widget_root, open(context, id, about.getString("key")))
      }
    }
    AppWidgetManager.getInstance(context).updateAppWidget(id, views)
  }

  private fun read(context: Context, id: Int, dark: Boolean): Bitmap? =
    picture(context, id, dark).takeIf { it.exists() }?.let { BitmapFactory.decodeFile(it.path) }

  /** Nothing to show yet: what a tap does, under the widget's name if it has one. */
  private fun empty(context: Context, says: Int, name: String?, tap: PendingIntent) =
    RemoteViews(context.packageName, R.layout.widget_empty).apply {
      setTextViewText(R.id.label, name ?: context.getString(says))
      setTextViewText(R.id.hint, context.getString(says))
      setViewVisibility(R.id.hint, if (name == null) View.GONE else View.VISIBLE)
      setOnClickPendingIntent(R.id.widget_root, tap)
    }

  /** Each widget has its own request code, or the last one drawn would decide where every widget's tap goes. */
  private fun open(context: Context, id: Int, key: String): PendingIntent {
    val intent = Intent(context, MainActivity::class.java).setAction(Asks.OPEN_WIDGET).putExtra("widget", key).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun choose(context: Context, id: Int): PendingIntent {
    val intent = Intent(context, PluginWidgetPicker::class.java)
      .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }
}

/** Opens when "A widget" is placed, or tapped while it has none. */
class PluginWidgetPicker : WidgetPicker() {
  override val heading = R.string.plugin_widget_choose
  override val none = R.string.plugin_widget_none
  override fun rows() = PluginWidgets.offered(this).map { Row(it.getString("key"), it.optString("name"), it.optString("from")) }
  override fun pick(key: String) = PluginWidgets.pick(this, widget, key)
}
