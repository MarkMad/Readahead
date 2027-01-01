package dev.readahead.app

import android.app.Activity
import android.content.ClipData
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.content.res.Configuration
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : TauriActivity() {
  private var page: WebView? = null
  private val speech by lazy { Speech(this) }
  private val icon by lazy { AppIcon(applicationContext) }
  private val folderPicker = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { folders.picked(it) }
  private val folders: Folders by lazy { Folders(contentResolver, { folderPicker.launch(null) }, ::tell) }
  private val homePermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { homeNetwork.answered(it) }
  private val homeNetwork: HomeNetwork by lazy { HomeNetwork(this, { homePermission.launch(HomeNetwork.PERMISSION) }, ::tell) }

  /** The reader wants the volume buttons for turning pages (set by the page, see `Keys`). */
  @Volatile var volumeTurnsPages = false

  override fun onCreate(savedInstanceState: Bundle?) {
    behindBars()
    super.onCreate(savedInstanceState)
    // Not when Android rebuilds the activity or reopens it from the recent apps: that book was opened already.
    if (savedInstanceState == null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
      Opened.take(intent)
      Asks.take(intent)
    }
  }

  /**
   * The page goes behind the status bar and the navigation bar, which the theme makes clear (values/themes.xml). Android 15
   * does this by itself. Androidx's enableEdgeToEdge is not used: it sets the bars' colours with calls Android 15 has
   * deprecated, and Google Play warns of every app that has them.
   */
  private fun behindBars() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility = window.decorView.systemUiVisibility or
        View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
    }
    val light = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK != Configuration.UI_MODE_NIGHT_YES
    WindowCompat.getInsetsController(window, window.decorView).run {
      isAppearanceLightStatusBars = light
      isAppearanceLightNavigationBars = light
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    if (Opened.take(intent)) page?.evaluateJavascript("window.dispatchEvent(new Event('readahead-open'))", null)
    if (Asks.take(intent)) page?.evaluateJavascript("window.dispatchEvent(new Event('readahead-asks'))", null)
  }

  override fun onWebViewCreate(webView: WebView) {
    page = webView
    PlayerService.app = this
    webView.addJavascriptInterface(Browser(this), "ReadaheadBrowser")
    webView.addJavascriptInterface(icon, "ReadaheadIcon")
    webView.addJavascriptInterface(Files(this), "ReadaheadFiles")
    webView.addJavascriptInterface(folders, "ReadaheadFolders")
    webView.addJavascriptInterface(homeNetwork, "ReadaheadHomeNetwork")
    webView.addJavascriptInterface(Share(this), "ReadaheadShare")
    webView.addJavascriptInterface(Reminders(this), "ReadaheadReminder")
    webView.addJavascriptInterface(Keys(this), "ReadaheadKeys")
    webView.addJavascriptInterface(Screen(this), "ReadaheadScreen")
    webView.addJavascriptInterface(speech, "ReadaheadSpeech")
    webView.addJavascriptInterface(Player(this), "ReadaheadPlayer")
    webView.addJavascriptInterface(Shortcuts(this), "ReadaheadShortcuts")
    webView.addJavascriptInterface(ContinueWidget.Bridge(applicationContext), "ReadaheadWidget")
    webView.addJavascriptInterface(Translate(this), "ReadaheadTranslate")
    webView.addJavascriptInterface(Print(this, webView), "ReadaheadPrint")
  }

  /** Run a line of script in the page (from any thread). */
  fun tell(script: String) {
    runOnUiThread { page?.evaluateJavascript(script, null) }
  }

  /** In front, so the page is on screen and Android leaves it alone. */
  private var inFront = false
  private var woken = false
  private val sleepAgain: Runnable = Runnable { pageAwake(false) }

  /**
   * A page out of sight is frozen by the web view after a while: it still answers the voice, but loads nothing, so no
   * next chapter. Shown to it as being in sight, it goes on; and out of sight again, it has as long as before.
   */
  fun pageAwake(on: Boolean) {
    runOnUiThread {
      val web = page ?: return@runOnUiThread
      web.removeCallbacks(sleepAgain)
      if (on && !inFront) {
        woken = true
        web.onResume()
        web.dispatchWindowVisibilityChanged(View.VISIBLE)
        // Should the page never say it is done.
        web.postDelayed(sleepAgain, 30_000)
      } else if (!on && woken) {
        woken = false
        web.dispatchWindowVisibilityChanged(web.windowVisibility)
        web.onPause()
      }
    }
  }

  override fun onPause() {
    inFront = false
    super.onPause()
  }

  override fun onStop() {
    super.onStop()
    icon.apply()
  }

  override fun onDestroy() {
    speech.shutdown()
    // Not when Android has already opened another in its place.
    if (PlayerService.app === this) {
      PlayerService.app = null
      PlayerService.hide(this)
    }
    super.onDestroy()
  }

  /** Volume down is the next page, volume up the one before. Both halves of the press are taken, so no volume bar. */
  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    val step = when (event.keyCode) {
      KeyEvent.KEYCODE_VOLUME_DOWN -> 1
      KeyEvent.KEYCODE_VOLUME_UP -> -1
      else -> 0
    }
    if (step == 0 || !volumeTurnsPages) return super.dispatchKeyEvent(event)
    // One page a press: holding the button does not run through the book.
    if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
      page?.evaluateJavascript("window.dispatchEvent(new CustomEvent('readahead-volume', { detail: $step }))", null)
    }
    return true
  }

  override fun onResume() {
    super.onResume()
    inFront = true
    woken = false
    // Back in front (Google's page sends the browser here when it is done): the sign-in service is not needed now.
    SignInService.stop(this)
  }
}

/** Translating selected words with an app on the phone, the way Android's own selection menu does. */
class Translate(private val activity: Activity) {
  private class Target(val id: String, val name: String, val intent: Intent)

  /** The apps that take a piece of text, other than this one. */
  private fun targets(text: String): List<Target> {
    val ask = Intent(Intent.ACTION_PROCESS_TEXT).setType("text/plain")
    return activity.packageManager.queryIntentActivities(ask, 0)
      .filter { it.activityInfo.exported && it.activityInfo.packageName != activity.packageName }
      .map {
        val component = ComponentName(it.activityInfo.packageName, it.activityInfo.name)
        val intent = Intent(ask)
          .setComponent(component)
          .putExtra(Intent.EXTRA_PROCESS_TEXT, text)
          .putExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, true)
        Target(component.flattenToString(), it.loadLabel(activity.packageManager).toString(), intent)
      }
  }

  @JavascriptInterface
  fun apps(): String =
    JSONArray(targets("").map { JSONObject().put("id", it.id).put("name", it.name) }).toString()

  /** With the app picked in the settings; else with the one that is plainly a translator, or the reader picks. */
  @JavascriptInterface
  fun translate(text: String, app: String): Boolean {
    val all = targets(text)
    val translators = all.filter { Regex("translat|перев|traduc", RegexOption.IGNORE_CASE).containsMatchIn(it.name + " " + it.id) }
    val one = all.firstOrNull { it.id == app } ?: translators.singleOrNull()
    val intent = one?.intent ?: run {
      val choices = translators.ifEmpty { all }.map { it.intent }
      if (choices.isEmpty()) return false
      Intent.createChooser(choices.first(), null).putExtra(Intent.EXTRA_INITIAL_INTENTS, choices.drop(1).toTypedArray())
    }
    activity.runOnUiThread {
      try {
        activity.startActivity(intent)
      } catch (e: Exception) {
        Log.w("Readahead", "Could not open the translator", e)
      }
    }
    return true
  }
}

/** Hardware buttons the page may borrow. */
/** Notes exported as a PDF: the page, laid out for print by its own styles, in Android's print dialog (Save as PDF). */
class Print(private val activity: Activity, private val webView: WebView) {
  @JavascriptInterface
  fun print(title: String) {
    activity.runOnUiThread {
      val printer = activity.getSystemService(Activity.PRINT_SERVICE) as PrintManager
      printer.print(title, webView.createPrintDocumentAdapter(title), PrintAttributes.Builder().build())
    }
  }
}

class Keys(private val activity: MainActivity) {
  @JavascriptInterface
  fun volumeTurnsPages(on: Boolean) {
    activity.volumeTurnsPages = on
  }
}

/**
 * Reading aloud with Android's text to speech (the page's speech.ts): the voices there are, and a paragraph's sentences
 * said one after another. Each sentence's start and end go back to the page as a "readahead-speech" event, so it can
 * mark the sentence and fetch the next paragraph.
 */
class Speech(private val activity: MainActivity) : TextToSpeech.OnInitListener {
  @Volatile private var tts: TextToSpeech = TextToSpeech(activity.applicationContext, this)
  @Volatile private var ready = false
  @Volatile private var selectedEngine = ""
  /** The engine, voice and language set last. Listing the voices takes a tenth of a second, and the page waits for it. */
  private var speaking: Triple<TextToSpeech, String, String>? = null

  override fun onInit(status: Int) {
    ready = status == TextToSpeech.SUCCESS
    if (!ready) return
    tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(id: String) = send("start", id)
      override fun onDone(id: String) = send("done", id)
      @Deprecated("Deprecated in Java")
      override fun onError(id: String) = send("error", id, activity.getString(R.string.speech_failed))
      override fun onError(id: String, code: Int) = send("error", id, activity.getString(R.string.speech_failed_code, code))
    })
    activity.tell("window.dispatchEvent(new Event('readahead-speech-voices'))")
  }

  private fun send(type: String, id: String, message: String? = null) {
    val detail = JSONObject().put("type", type).put("id", id)
    if (message != null) detail.put("message", message)
    activity.tell("window.dispatchEvent(new CustomEvent('readahead-speech', { detail: $detail }))")
  }

  /** Installed Android TTS engines (Google, Samsung, MultiTTS, RHVoice, etc.), or "null" while starting. */
  @JavascriptInterface
  fun engines(): String {
    if (!ready) return "null"
    val defaultPkg = tts.defaultEngine ?: ""
    val list = JSONArray()
    for (e in tts.engines.orEmpty().sortedBy { it.label }) {
      list.put(
        JSONObject()
          .put("id", e.name)
          .put("name", e.label)
          .put("isDefault", e.name == defaultPkg),
      )
    }
    return list.toString()
  }

  @JavascriptInterface
  fun engine(): String = selectedEngine

  /** Switch to another installed Android TTS engine ("" for the system default). */
  @JavascriptInterface
  @Synchronized
  fun setEngine(pkg: String) {
    val next = pkg.trim()
    if (next == selectedEngine) return
    selectedEngine = next
    ready = false
    val old = tts
    try {
      old.stop()
      old.shutdown()
    } catch (_: Exception) {}
    tts = if (next.isEmpty()) TextToSpeech(activity.applicationContext, this)
    else TextToSpeech(activity.applicationContext, this, next)
  }

  /** Open Android's system Text-to-speech settings so the user can install or pick higher-quality voices. */
  @JavascriptInterface
  fun openSettings() {
    activity.runOnUiThread {
      for (action in listOf("com.android.settings.TTS_SETTINGS", TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA)) {
        try {
          activity.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          return@runOnUiThread
        } catch (_: Exception) {}
      }
    }
  }

  /** The voices, as a JSON list; "null" while the engine is still starting. */
  @JavascriptInterface
  fun voices(): String {
    if (!ready) return "null"
    val engine = tts
    val default = engine.defaultVoice?.name
    val list = JSONArray()
    for (v in engine.voices.orEmpty().sortedWith(compareBy<Voice>({ it.locale.toLanguageTag() }, { -it.quality }, { it.isNetworkConnectionRequired }, { it.name }))) {
      if (v.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) == true) continue
      list.put(
        JSONObject()
          .put("id", v.name)
          .put("name", nameOf(v))
          .put("lang", v.locale.toLanguageTag())
          .put("isDefault", v.name == default)
          .put("online", v.isNetworkConnectionRequired)
          .put("natural", v.quality >= Voice.QUALITY_VERY_HIGH),
      )
    }
    return list.toString()
  }

  /** Google's voice names ("ru-ru-x-ruf-network") as something to read: the language and the voice's letters. */
  private fun nameOf(v: Voice): String {
    val code = Regex("-x-([a-z]+)").find(v.name)?.groupValues?.get(1)?.uppercase()
    val language = v.locale.getDisplayName(Locale.getDefault())
    return if (code != null) "$language $code" else v.name
  }

  /** Say the sentences in `json` ([{id, text}]) in place of what is being said. */
  @JavascriptInterface
  fun speak(json: String, rate: Float, pitch: Float, voice: String, lang: String) =
    say(json, rate, pitch, voice, lang, TextToSpeech.QUEUE_FLUSH)

  /** Say the sentences in `json` after what is being said, so the engine can get them ready meanwhile. */
  @JavascriptInterface
  fun enqueue(json: String, rate: Float, pitch: Float, voice: String, lang: String) =
    say(json, rate, pitch, voice, lang, TextToSpeech.QUEUE_ADD)

  private fun say(json: String, rate: Float, pitch: Float, voice: String, lang: String, first: Int) {
    if (!ready) return send("error", "", activity.getString(R.string.speech_not_ready))
    val engine = tts
    val wanted = Triple(engine, voice, lang)
    if (wanted != speaking) {
      val chosen = engine.voices.orEmpty().firstOrNull { it.name == voice }
      val set =
        if (chosen != null) engine.setVoice(chosen) == TextToSpeech.SUCCESS
        else lang.isNotEmpty() && engine.setLanguage(Locale.forLanguageTag(lang)) >= TextToSpeech.LANG_AVAILABLE
      speaking = if (set) wanted else null
    }
    engine.setSpeechRate(rate)
    engine.setPitch(pitch)
    val lines = JSONArray(json)
    for (i in 0 until lines.length()) {
      val line = lines.getJSONObject(i)
      val id = line.getString("id")
      // A sentence the engine refuses (it is not bound yet, or has gone) reports nothing, and the page would wait on it.
      if (engine.speak(line.getString("text"), if (i == 0) first else TextToSpeech.QUEUE_ADD, null, id) != TextToSpeech.SUCCESS) {
        engine.stop()
        return send("error", id, activity.getString(R.string.speech_failed))
      }
    }
  }

  @JavascriptInterface
  fun stop() {
    if (ready) tts.stop()
  }

  fun shutdown() {
    tts.shutdown()
  }
}

/** The screen while a book is read, as the page wants it: kept on (keepAwake.ts), its brightness, and without bars (fullscreen.svelte.ts). */
class Screen(private val activity: Activity) {
  @JavascriptInterface
  fun keepOn(on: Boolean) {
    activity.runOnUiThread {
      if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }

  /** This window's brightness, 0..1, while a book is open; below 0 gives it back to the system. */
  @JavascriptInterface
  fun brightness(level: Float) {
    activity.runOnUiThread {
      val attrs = activity.window.attributes
      attrs.screenBrightness = if (level < 0f) WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE else level.coerceIn(0.01f, 1f)
      activity.window.attributes = attrs
    }
  }

  /** The status bar and the navigation bar. Hidden, a swipe from the edge has them over the page for a moment. */
  @JavascriptInterface
  fun bars(show: Boolean) {
    activity.runOnUiThread {
      val bars = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
      bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      if (show) bars.show(WindowInsetsCompat.Type.systemBars()) else bars.hide(WindowInsetsCompat.Type.systemBars())
    }
  }

  /** What the bars take of each side, up or not, and the camera, in pixels of the page. Empty before the window is up. */
  @JavascriptInterface
  fun room(): String {
    val insets = ViewCompat.getRootWindowInsets(activity.window.decorView) ?: return ""
    val density = activity.resources.displayMetrics.density.toDouble()
    val bars = insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.systemBars())
    val cutout = insets.displayCutout
    val hole = cutout?.boundingRects?.firstOrNull { it.top == 0 && it.bottom <= cutout.safeInsetTop }
    return JSONObject()
      .put("top", maxOf(bars.top, cutout?.safeInsetTop ?: 0) / density)
      .put("right", maxOf(bars.right, cutout?.safeInsetRight ?: 0) / density)
      .put("bottom", maxOf(bars.bottom, cutout?.safeInsetBottom ?: 0) / density)
      .put("left", maxOf(bars.left, cutout?.safeInsetLeft ?: 0) / density)
      .put("cutLeft", (cutout?.safeInsetLeft ?: 0) / density)
      .put("cutRight", (cutout?.safeInsetRight ?: 0) / density)
      .put(
        "hole",
        if (hole == null) JSONObject.NULL
        else JSONObject().put("from", hole.left / density).put("to", hole.right / density).put("height", hole.bottom / density),
      )
      .toString()
  }
}

/** What the app icon's shortcuts asked for ("book:<id>" or "add"), until the page takes it (jumpList.ts). */
object Asks {
  const val OPEN_BOOK = "dev.readahead.app.OPEN_BOOK"
  const val ADD_BOOKS = "dev.readahead.app.ADD_BOOKS"
  const val STATS = "dev.readahead.app.STATS"
  private val waiting = mutableListOf<String>()

  @Synchronized
  fun take(intent: Intent?): Boolean {
    val ask = when (intent?.action) {
      OPEN_BOOK -> intent.getStringExtra("book")?.let { "book:$it" }
      ADD_BOOKS -> "add"
      STATS -> "stats"
      else -> null
    } ?: return false
    waiting.add(ask)
    return true
  }

  @Synchronized
  fun drain(): List<String> = waiting.toList().also { waiting.clear() }
}

/**
 * Holding the app's icon on the home screen: the books read last, with their covers, and "Open a book". The page sends
 * the list whenever it changes (jumpList.ts); a shortcut opens the app with an action that `Asks` takes.
 */
class Shortcuts(private val activity: Activity) {
  @JavascriptInterface
  fun set(json: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = activity.getSystemService(ShortcutManager::class.java) ?: return
    val data = JSONObject(json)
    val icon = { base64: String? ->
      base64?.let { Base64.decode(it, Base64.DEFAULT) }
        ?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
        ?.let { Icon.createWithAdaptiveBitmap(it) }
    }
    val open = { action: String -> Intent(activity, MainActivity::class.java).setAction(action) }
    val list = mutableListOf<ShortcutInfo>()
    val books = data.optJSONArray("books") ?: JSONArray()
    val room = (manager.maxShortcutCountPerActivity - 1).coerceAtLeast(0)
    for (i in 0 until minOf(books.length(), room)) {
      val book = books.getJSONObject(i)
      val title = book.getString("title").ifBlank { activity.getString(R.string.shortcut_book) }
      list += ShortcutInfo.Builder(activity, "book-" + book.getString("id"))
        .setShortLabel(if (title.length > 24) title.take(23) + "…" else title)
        .setLongLabel(if (title.length > 40) title.take(39) + "…" else title)
        .setIcon(icon(book.optString("icon").ifEmpty { null }) ?: Icon.createWithResource(activity, R.mipmap.ic_launcher))
        .setIntent(open(Asks.OPEN_BOOK).putExtra("book", book.getString("id")))
        .setRank(i + 1)
        .build()
    }
    list += ShortcutInfo.Builder(activity, "add")
      .setShortLabel(data.optString("open").removeSuffix("…").ifEmpty { activity.getString(R.string.shortcut_open) })
      .setLongLabel(data.optString("open").ifEmpty { activity.getString(R.string.shortcut_open_long) })
      .setIcon(icon(data.optString("add").ifEmpty { null }) ?: Icon.createWithResource(activity, R.mipmap.ic_launcher))
      .setIntent(open(Asks.ADD_BOOKS))
      .setRank(0)
      .build()
    try {
      manager.setDynamicShortcuts(list)
    } catch (e: Exception) {
      // Android limits how often an app in the background may change them; the next change tries again.
    }
  }

  @JavascriptInterface
  fun asks(): String = JSONArray(Asks.drain()).toString()
}

/** Books other apps asked this one to open, until the page takes them. */
object Opened {
  private val waiting = mutableListOf<String>()

  /** From "Open with" or "Share"; false when the intent brings no file. */
  @Synchronized
  @Suppress("DEPRECATION")
  fun take(intent: Intent?): Boolean {
    val sent: List<Uri> = when (intent?.action) {
      Intent.ACTION_VIEW -> listOfNotNull(intent.data)
      Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
      Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
      else -> emptyList()
    }
    // Not file:// links: the app reads a link with its own rights, so one from another app could name this app's
    // private files. Apps share files as content:// links, which carry only what the sender may read.
    val files = sent.filter { it.scheme == "content" }
    waiting.addAll(files.map { it.toString() })
    return files.isNotEmpty()
  }

  @Synchronized
  fun drain(): List<String> = waiting.toList().also { waiting.clear() }
}

/** What the file picker's content:// links often leave out: the file's name ("" when Android does not say). */
class Files(private val activity: Activity) {
  /** The books asked to be opened since the last time, as a JSON list of links. */
  @JavascriptInterface
  fun opened(): String = JSONArray(Opened.drain()).toString()

  @JavascriptInterface
  fun name(uri: String): String =
    try {
      activity.contentResolver.query(Uri.parse(uri), arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) ?: "" else ""
      } ?: ""
    } catch (e: Exception) {
      ""
    }
}

/** Android's share sheet, for sending a book to a messenger: the file, with a line of text. */
class Share(private val activity: Activity) {
  @JavascriptInterface
  fun file(path: String, text: String): Boolean {
    val file = File(path).canonicalFile
    // Only what was copied there to be shared (the library's share_copy).
    if (!file.isFile || !file.path.startsWith(File(activity.cacheDir, "share").canonicalPath + File.separator)) return false
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
    val send = Intent(Intent.ACTION_SEND).apply {
      type = when (file.extension.lowercase()) {
        "epub" -> "application/epub+zip"
        "pdf" -> "application/pdf"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        else -> "application/octet-stream"
      }
      putExtra(Intent.EXTRA_STREAM, uri)
      if (text.isNotEmpty()) putExtra(Intent.EXTRA_TEXT, text)
      clipData = ClipData.newRawUri(file.name, uri)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    activity.runOnUiThread { activity.startActivity(Intent.createChooser(send, null)) }
    return true
  }
}

/** Opens a web page as a Custom Tab on top of the app, so the app stays alive while it is shown. */
class Browser(private val activity: Activity) {
  @JavascriptInterface
  fun open(url: String) {
    if (!url.startsWith("https://")) return
    activity.runOnUiThread {
      // Only Google's sign-in page opens here, and the app must stay reachable behind it (see SignInService).
      SignInService.start(activity)
      CustomTabsIntent.Builder().build().launchUrl(activity, Uri.parse(url))
    }
  }
}
