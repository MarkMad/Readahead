package dev.readahead.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface

/**
 * Android 17 lets an app reach the devices of the network it is on, such as a Calibre server or a NAS, only with the
 * reader's permission. The page asks before it connects to one (homeNetwork.ts), and is told the answer.
 */
class HomeNetwork(private val activity: Activity, private val launch: () -> Unit, private val tell: (String) -> Unit) {
  @JavascriptInterface
  fun allowed(): Boolean =
    Build.VERSION.SDK_INT < FIRST || activity.checkSelfPermission(PERMISSION) == PackageManager.PERMISSION_GRANTED

  /** Refused twice, Android no longer shows its question and answers no at once. */
  @JavascriptInterface
  fun ask() = activity.runOnUiThread { launch() }

  fun answered(allowed: Boolean) =
    tell("window.dispatchEvent(new CustomEvent('readahead-home-network', { detail: $allowed }))")

  /** The app's page in Android's settings, where its permissions are. */
  @JavascriptInterface
  fun openSettings() = activity.runOnUiThread {
    activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.packageName, null)))
  }

  companion object {
    /** Android 17. */
    private const val FIRST = 37
    const val PERMISSION = Manifest.permission.ACCESS_LOCAL_NETWORK
  }
}
