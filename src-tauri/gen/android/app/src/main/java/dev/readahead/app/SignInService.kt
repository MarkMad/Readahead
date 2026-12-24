package dev.readahead.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

/**
 * Runs while Google's sign-in page is shown over the app. Behind the browser tab the app counts as in the background,
 * and Android (16, at least on Xiaomi phones) then cuts it off the network, so the browser could not reach it on
 * 127.0.0.1 when Google sends it back ("could not connect"). A foreground service keeps it in front for Android.
 *
 * It is a short service: Android ends it after about 3 minutes, as long as a sign-in may take (SIGN_IN_TIMEOUT in
 * src-tauri/src/sync/gdrive.rs). The app stops it as soon as it is back in front.
 */
class SignInService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      val notification = NotificationCompat.Builder(this, channel())
        .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
        .setContentTitle(getString(R.string.signin_title))
        .setContentText(getString(R.string.signin_text))
        .setOngoing(true)
        .build()
      if (Build.VERSION.SDK_INT >= 34) {
        startForeground(NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE)
      } else {
        startForeground(NOTIFICATION, notification)
      }
    } catch (e: Exception) {
      // Android refused: the sign-in goes on without it, as it did before there was one.
      stopSelf()
    }
    return START_NOT_STICKY
  }

  // A short service's time is up (Android 14 calls the first, later versions the second): it must stop now.
  override fun onTimeout(startId: Int) = stopSelf()

  override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

  private fun channel(): String {
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(CHANNEL, getString(R.string.signin_channel), NotificationManager.IMPORTANCE_LOW)
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
    return CHANNEL
  }

  companion object {
    // Not 1: that is the reading reminder's (Reminder.kt), which would take this one's place, and go with it.
    private const val NOTIFICATION = 2
    private const val CHANNEL = "sign-in"

    /** From the app while it is in front, which is when Android allows a foreground service to start. */
    fun start(context: Context) {
      try {
        context.startService(Intent(context, SignInService::class.java))
      } catch (e: Exception) {
        // Not allowed now: sign in without it.
      }
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, SignInService::class.java))
    }
  }
}
