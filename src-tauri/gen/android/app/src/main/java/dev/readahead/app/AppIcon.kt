package dev.readahead.app

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.webkit.JavascriptInterface

/**
 * The launcher icon picked in Settings (src/lib/appIcon). Each icon is an entry to MainActivity of its own in the
 * manifest, and only the picked one is on. Switching is left until the app is out of sight ([apply]): some Androids
 * close an app whose entry is switched off under it.
 */
class AppIcon(private val context: Context) {
  private val entries = mapOf("default" to "IconDefault", "mono" to "IconMono", "minimal" to "IconMinimal", "red" to "IconRed")
  @Volatile private var picked: String? = null

  @JavascriptInterface
  fun set(name: String) {
    picked = entries[name] ?: return
  }

  fun apply() {
    val wanted = picked ?: return
    picked = null
    val packages = context.packageManager
    // The wanted one first, so there is never a moment with no icon at all.
    for (entry in listOf(wanted) + (entries.values - wanted)) {
      // The class's package, not the app's: the debug build's app ID ends in ".dev".
      val component = ComponentName(context.packageName, "${MainActivity::class.java.`package`!!.name}.$entry")
      val state =
        if (entry == wanted) PackageManager.COMPONENT_ENABLED_STATE_ENABLED
        else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
      packages.setComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP)
    }
  }
}
