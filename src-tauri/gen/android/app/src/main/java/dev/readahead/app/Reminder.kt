package dev.readahead.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.util.Calendar

/** The daily reading reminder: an alarm that posts a notification, whether or not the app is running. */
object Reminder {
  const val FIRE = "dev.readahead.app.REMIND"
  private const val CHANNEL = "reading"
  /** How many days ahead the alarm is set. */
  private const val DAYS = 7

  private fun prefs(context: Context) = context.getSharedPreferences("reminder", Context.MODE_PRIVATE)

  fun set(context: Context, minutes: Int) {
    prefs(context).edit().putInt("minutes", minutes).apply()
    arm(context)
  }

  fun clear(context: Context) {
    prefs(context).edit().remove("minutes").apply()
    val alarms = context.getSystemService(AlarmManager::class.java)
    repeat(DAYS) { alarms.cancel(alarm(context, it)) }
  }

  /** The next notification's title; the page keeps it up to date, as it may not be running when the alarm goes off. */
  fun say(context: Context, title: String) {
    prefs(context).edit().putString("title", title).apply()
  }

  /**
   * Sets the alarms for the chosen time on the coming days (nothing, when the reminder is off). A week of them, not
   * only the next: some phones drop one when the app is closed, and a dropped one cannot set the one after it.
   */
  fun arm(context: Context) {
    val minutes = prefs(context).getInt("minutes", -1)
    if (minutes < 0) return
    val day = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, minutes / 60)
      set(Calendar.MINUTE, minutes % 60)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
      if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_MONTH, 1)
    }
    val alarms = context.getSystemService(AlarmManager::class.java)
    // An inexact alarm may come up to an hour late.
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    repeat(DAYS) {
      if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, day.timeInMillis, alarm(context, it))
      else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, day.timeInMillis, alarm(context, it))
      day.add(Calendar.DAY_OF_MONTH, 1)
    }
  }

  private fun alarm(context: Context, day: Int): PendingIntent = PendingIntent.getBroadcast(
    context, day, Intent(context, ReminderReceiver::class.java).setAction(FIRE),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  /** Posts the notification, if Android lets the app send any. */
  @SuppressLint("MissingPermission") // areNotificationsEnabled() is that check
  fun show(context: Context) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      context.getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(CHANNEL, context.getString(R.string.reminder_channel), NotificationManager.IMPORTANCE_HIGH),
      )
    }
    val open = PendingIntent.getActivity(
      context, 0, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE,
    )
    val saved = prefs(context)
    // One of these goes under the book's name, never the same twice in a row.
    val lines = context.resources.getStringArray(R.array.reminder_lines)
    val line = (lines.indices - saved.getInt("line", -1)).random()
    saved.edit().putInt("line", line).apply()
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_reading)
      .setContentTitle(saved.getString("title", null) ?: context.getString(R.string.reminder_title))
      .setContentText(lines[line])
      .setStyle(NotificationCompat.BigTextStyle().bigText(lines[line]))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setContentIntent(open)
      .setAutoCancel(true)
      .build()
    manager.notify(1, notification)
  }
}

/** The alarm going off, and the times it has to be set again: a restart, an update of the app, a new time zone. */
class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Reminder.FIRE) Reminder.show(context)
    Reminder.arm(context)
  }
}

/** The reminder, for the page. */
class Reminders(private val activity: Activity) {
  @JavascriptInterface fun set(minutes: Int) = Reminder.set(activity, minutes)

  @JavascriptInterface fun clear() = Reminder.clear(activity)

  @JavascriptInterface fun say(title: String) = Reminder.say(activity, title)

  @JavascriptInterface fun allowed(): Boolean = NotificationManagerCompat.from(activity).areNotificationsEnabled()

  /** Android 13 and later ask before an app may send notifications. */
  @JavascriptInterface
  fun ask() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    activity.runOnUiThread { ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1) }
  }

  /** For when Android no longer asks (refused twice), or notifications were switched off there. */
  @JavascriptInterface
  fun openSettings() {
    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
    } else {
      Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.packageName, null))
    }
    activity.runOnUiThread { activity.startActivity(intent) }
  }
}
