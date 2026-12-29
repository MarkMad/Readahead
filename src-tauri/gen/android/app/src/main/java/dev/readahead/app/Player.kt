package dev.readahead.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.webkit.JavascriptInterface
import androidx.core.content.ContextCompat
import java.io.File
import org.json.JSONObject

/**
 * What is being read aloud. `about` is the line under the title; `recorded` is a narrator's recording, not a voice.
 * `at` is how far into the chapter it is and `of` how long the chapter takes, in milliseconds; 0 when not known. With
 * `book` they are of the whole book.
 */
class Playing(
  val title: String,
  val about: String,
  val cover: String,
  val playing: Boolean,
  val recorded: Boolean,
  val book: Boolean,
  val at: Long,
  val of: Long,
)

/** What the page says of its player (phonePlayer.ts): what it reads aloud and whether it is paused, or that it is closed. */
class Player(private val activity: MainActivity) {
  @JavascriptInterface
  fun show(json: String) {
    val data = JSONObject(json)
    val now = Playing(
      data.getString("title").ifBlank { activity.getString(R.string.shortcut_book) },
      data.optString("about"),
      data.optString("cover"),
      data.getBoolean("playing"),
      data.optBoolean("recorded"),
      data.optBoolean("book"),
      data.optLong("at"),
      data.optLong("of"),
    )
    activity.runOnUiThread { PlayerService.show(activity, now) }
  }

  @JavascriptInterface
  fun hide() {
    activity.runOnUiThread { PlayerService.hide(activity) }
  }

  /** The page has a chapter to load, or is done with it: with the screen off it may be frozen (MainActivity.kt). */
  @JavascriptInterface
  fun awake(on: Boolean) {
    activity.pageAwake(on)
  }
}

/**
 * Runs while a book is read aloud. It puts the player on the lock screen and in the notifications, takes the buttons
 * there and on a headset, a car or a watch back to the page, and pauses for a call or when the headphones are pulled
 * out. It is also what lets the reading go on with the screen off: without a foreground service Android soon stops the
 * app, and the page is what hands the voice its next paragraph.
 */
class PlayerService : Service(), AudioManager.OnAudioFocusChangeListener {
  private lateinit var session: MediaSession
  private val audio by lazy { getSystemService(AUDIO_SERVICE) as AudioManager }
  private val awake by lazy {
    (getSystemService(POWER_SERVICE) as PowerManager)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "readahead:aloud")
      .apply { setReferenceCounted(false) }
  }
  private val later = Handler(Looper.getMainLooper())
  private val leave = Runnable { stopSelf() }
  private var focus: AudioFocusRequest? = null
  private var playing = false
  /** Paused by a call or by another app's sound, and to go on after it. */
  private var interrupted = false
  private var cover = ""
  private var art: Bitmap? = null

  private val unplugged = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = ask(PAUSE)
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    session = MediaSession(this, "reading aloud").apply {
      setPlaybackToLocal(SPEECH)
      setSessionActivity(openApp())
      setCallback(object : MediaSession.Callback() {
        override fun onPlay() = ask(PLAY)
        override fun onPause() = ask(PAUSE)
        override fun onSkipToNext() = ask(NEXT)
        override fun onSkipToPrevious() = ask(PREVIOUS)
        override fun onStop() = ask(STOP)
        override fun onCustomAction(action: String, extras: Bundle?) = ask(action)
      })
    }
    running = this
  }

  /** Started by `show`, or by a button of the notification, which is then the action. */
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val button = intent?.action
    if (button != null) ask(button) else update()
    return START_NOT_STICKY
  }

  private fun update() {
    val now = now ?: return stopSelf()
    if (now.playing != playing) {
      playing = now.playing
      if (playing) started(now) else paused()
    }
    // Only for so long, should the page fail: it says every minute that it is still reading.
    if (playing) awake.acquire(AWAKE_MS)
    if (now.cover != cover) {
      cover = now.cover
      art = picture(cover)
    }
    session.setMetadata(
      MediaMetadata.Builder()
        .putString(MediaMetadata.METADATA_KEY_TITLE, now.title)
        .putString(MediaMetadata.METADATA_KEY_ARTIST, now.about)
        .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art)
        .apply { if (now.of > 0) putLong(MediaMetadata.METADATA_KEY_DURATION, now.of) }
        .build(),
    )
    session.setPlaybackState(
      PlaybackState.Builder()
        .setActions(
          PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_STOP,
        )
        .setState(
          if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
          // From here Android counts on by itself.
          if (now.of > 0) now.at else PlaybackState.PLAYBACK_POSITION_UNKNOWN,
          if (playing) 1f else 0f,
        )
        // Android 13 and later draw the player from this, not from the notification's buttons.
        .addCustomAction(TIME, getString(timeName(now)), timeIcon(now))
        .addCustomAction(STOP, getString(R.string.player_stop), R.drawable.ic_player_stop)
        .build(),
    )
    session.isActive = true
    try {
      val notification = notification(now)
      if (Build.VERSION.SDK_INT >= 29) {
        startForeground(NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
      } else {
        startForeground(NOTIFICATION, notification)
      }
    } catch (e: Exception) {
      // Android refused: the reading goes on without it, as long as the app is in front.
      Log.w("Readahead", "No player on the lock screen", e)
      stopSelf()
    }
  }

  private fun started(now: Playing) {
    later.removeCallbacks(leave)
    interrupted = false
    ContextCompat.registerReceiver(
      this, unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED,
    )
    // The web view asks for a recording itself, and would take a second asking for another app's.
    if (now.recorded) return
    if (!takeFocus()) return ask(PAUSE)
    claimButtons()
  }

  private fun paused() {
    unregisterReceiver(unplugged)
    awake.release()
    if (!interrupted) dropFocus()
    later.postDelayed(leave, PAUSED_MS)
  }

  /** Tell the other apps that this one speaks now, so that music stops. False during a call. */
  @Suppress("DEPRECATION")
  private fun takeFocus(): Boolean {
    val answer = if (Build.VERSION.SDK_INT >= 26) {
      val request = focus ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(SPEECH)
        // Not read on quietly under a navigation app's voice: words would be missed.
        .setWillPauseWhenDucked(true)
        .setOnAudioFocusChangeListener(this, later)
        .build()
        .also { focus = it }
      audio.requestAudioFocus(request)
    } else {
      audio.requestAudioFocus(this, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
    }
    return answer == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
  }

  @Suppress("DEPRECATION")
  private fun dropFocus() {
    if (Build.VERSION.SDK_INT >= 26) focus?.let { audio.abandonAudioFocusRequest(it) } else audio.abandonAudioFocus(this)
  }

  override fun onAudioFocusChange(change: Int) {
    when (change) {
      AudioManager.AUDIOFOCUS_LOSS -> {
        interrupted = false
        if (playing) ask(PAUSE)
      }
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> if (playing) {
        interrupted = true
        ask(PAUSE)
      }
      AudioManager.AUDIOFOCUS_GAIN -> if (interrupted) {
        interrupted = false
        ask(PLAY)
      }
    }
  }

  /**
   * A headset's buttons go to the app that made a sound last, and the voice is another app's (Android's speech engine).
   * So this one makes a sound too: a tenth of a second of silence.
   */
  private fun claimButtons() {
    try {
      val silence = ShortArray(RATE / 10)
      val track = AudioTrack.Builder()
        .setAudioAttributes(SPEECH)
        .setAudioFormat(
          AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(RATE)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build(),
        )
        .setBufferSizeInBytes(silence.size * 2)
        .setTransferMode(AudioTrack.MODE_STATIC)
        .build()
      track.write(silence, 0, silence.size)
      track.play()
      later.postDelayed({ track.release() }, 1000)
    } catch (e: Exception) {
      Log.w("Readahead", "The headset's buttons may go elsewhere", e)
    }
  }

  /** The book's cover, no bigger than a lock screen shows it. Only from the library's own files. */
  private fun picture(path: String): Bitmap? {
    if (path.isEmpty()) return null
    return try {
      val file = File(path).canonicalFile
      if (!file.path.startsWith(File(applicationInfo.dataDir).canonicalPath + File.separator)) return null
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(file.path, bounds)
      var sample = 1
      while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= COVER) sample *= 2
      BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
    } catch (e: Exception) {
      null
    }
  }

  private fun openApp(): PendingIntent = PendingIntent.getActivity(
    this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE,
  )

  /** The button that changes the time from the chapter's to the book's, or back: it shows what it changes to. */
  private fun timeName(now: Playing) = if (now.book) R.string.player_time_chapter else R.string.player_time_book

  private fun timeIcon(now: Playing) = if (now.book) R.drawable.ic_player_chapter else R.drawable.ic_player_book

  private fun button(what: String, name: Int, icon: Int): Notification.Action {
    val press = PendingIntent.getService(
      this, 0, Intent(this, PlayerService::class.java).setAction(what), PendingIntent.FLAG_IMMUTABLE,
    )
    return Notification.Action.Builder(Icon.createWithResource(this, icon), getString(name), press).build()
  }

  @Suppress("DEPRECATION")
  private fun notification(now: Playing): Notification {
    val builder = if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(CHANNEL, getString(R.string.player_channel), NotificationManager.IMPORTANCE_LOW)
      channel.setShowBadge(false)
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
      Notification.Builder(this, CHANNEL)
    } else {
      Notification.Builder(this).setPriority(Notification.PRIORITY_LOW)
    }
    if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    return builder
      .setSmallIcon(R.drawable.ic_stat_reading)
      .setContentTitle(now.title)
      .setContentText(now.about)
      .setLargeIcon(art)
      .setContentIntent(openApp())
      .setCategory(Notification.CATEGORY_TRANSPORT)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setShowWhen(false)
      .setOnlyAlertOnce(true)
      .setOngoing(now.playing)
      .addAction(button(PREVIOUS, R.string.player_previous, R.drawable.ic_player_previous))
      .addAction(
        if (now.playing) button(PAUSE, R.string.player_pause, R.drawable.ic_player_pause)
        else button(PLAY, R.string.player_play, R.drawable.ic_player_play),
      )
      .addAction(button(NEXT, R.string.player_next, R.drawable.ic_player_next))
      .addAction(button(TIME, timeName(now), timeIcon(now)))
      .addAction(button(STOP, R.string.player_stop, R.drawable.ic_player_stop))
      .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2))
      .build()
  }

  override fun onDestroy() {
    running = null
    later.removeCallbacksAndMessages(null)
    if (playing) unregisterReceiver(unplugged)
    awake.release()
    dropFocus()
    session.release()
    super.onDestroy()
  }

  companion object {
    private const val NOTIFICATION = 2
    private const val CHANNEL = "aloud"
    private const val PLAY = "play"
    private const val PAUSE = "pause"
    private const val NEXT = "next"
    private const val PREVIOUS = "previous"
    private const val STOP = "stop"
    private const val TIME = "time"
    private const val RATE = 22050
    private const val COVER = 512
    private const val AWAKE_MS = 10 * 60_000L
    /** Paused for this long, the player leaves the lock screen. In the book it stays where it is. */
    private const val PAUSED_MS = 30 * 60_000L
    private val SPEECH = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()

    /** The app's window, which has the page. */
    var app: MainActivity? = null
    private var now: Playing? = null
    private var running: PlayerService? = null

    /** The page does it, and answers with `show` or `hide`. */
    private fun ask(what: String) {
      app?.tell("window.dispatchEvent(new CustomEvent('readahead-player', { detail: '$what' }))")
    }

    fun show(context: Context, playing: Playing) {
      now = playing
      running?.let { return it.update() }
      if (!playing.playing) return
      try {
        // Reading starts from a button in the app, so it is in front, which is when Android allows this.
        context.startService(Intent(context, PlayerService::class.java))
      } catch (e: Exception) {
        Log.w("Readahead", "No player on the lock screen", e)
      }
    }

    fun hide(context: Context) {
      now = null
      context.stopService(Intent(context, PlayerService::class.java))
    }
  }
}
