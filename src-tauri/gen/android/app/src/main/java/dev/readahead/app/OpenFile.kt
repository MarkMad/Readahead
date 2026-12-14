package dev.readahead.app

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * "Open with" and "Share" arrive here and go on to the app's one window. Some apps (Telegram) open a file for a
 * result, and Android then starts MainActivity anew inside their task, despite singleTask: a second copy that hangs,
 * as a Tauri app has one webview. Passed on with a plain start, the window that is there comes forward with the file
 * (MainActivity.onNewIntent), or starts with it.
 */
class OpenFile : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // Only the file and the right to read it go on: not the other app's wish for a result, nor its task.
    val grants = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
      Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
    val onward = Intent(intent)
      .setClass(this, MainActivity::class.java)
      .setFlags((intent.flags and grants) or Intent.FLAG_ACTIVITY_NEW_TASK)
    startActivity(onward)
    finish()
  }
}
