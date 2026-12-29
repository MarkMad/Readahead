package dev.readahead.app

import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.webkit.JavascriptInterface
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONObject

/**
 * Importing a whole folder (folderSource.ts). Android's own picker lets the app into one folder and what is inside it;
 * the app asks for no access to the rest of the storage. An answer can be megabytes long, so the page is only told that
 * it is there, and takes it.
 */
class Folders(private val files: ContentResolver, private val openPicker: () -> Unit, private val tell: (String) -> Unit) {
  private val answers = ConcurrentHashMap<String, String>()
  /** The page's call that the open picker is for. */
  @Volatile private var picking: String? = null

  @JavascriptInterface
  fun pick(id: String) {
    // A picker that never answered: that call ends without a folder.
    picking?.let { answer(it, JSONObject().put("ok", JSONObject.NULL)) }
    picking = id
    try {
      openPicker()
    } catch (e: Exception) {
      picking = null
      fail(id, e)
    }
  }

  /** What was picked, or null when the picker was closed. */
  fun picked(folder: Uri?) {
    val id = picking ?: return
    picking = null
    answer(id, JSONObject().put("ok", folder?.toString() ?: JSONObject.NULL))
  }

  /** The files with one of these endings (a JSON list), in the folder and the folders inside it. */
  @JavascriptInterface
  fun look(id: String, root: String, extensions: String) {
    thread {
      try {
        val wanted = JSONArray(extensions).let { list -> (0 until list.length()).map { list.getString(it) }.toSet() }
        answer(id, JSONObject().put("ok", lookIn(Uri.parse(root), wanted)))
      } catch (e: Exception) {
        fail(id, e)
      }
    }
  }

  @JavascriptInterface
  fun take(id: String): String = answers.remove(id) ?: """{"error":"No answer"}"""

  /** Stay allowed into the folder after the phone restarts, to look for new books in it. */
  @JavascriptInterface
  fun keep(root: String) {
    try {
      files.takePersistableUriPermission(Uri.parse(root), Intent.FLAG_GRANT_READ_URI_PERMISSION)
    } catch (e: SecurityException) {
      // Not every app that has folders offers that: the folder works until the restart.
    }
  }

  @JavascriptInterface
  fun forget(root: String) {
    try {
      files.releasePersistableUriPermission(Uri.parse(root), Intent.FLAG_GRANT_READ_URI_PERMISSION)
    } catch (e: SecurityException) {
      // It was not kept.
    }
  }

  private class Folder(val id: String, val dirs: List<String>)

  private fun lookIn(tree: Uri, wanted: Set<String>): JSONObject {
    val top = DocumentsContract.getTreeDocumentId(tree)
    val name = files.query(DocumentsContract.buildDocumentUriUsingTree(tree, top), arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null)
      ?.use { if (it.moveToFirst()) it.getString(0) else null }
    val found = JSONArray()
    var more = false
    val waiting = ArrayDeque(listOf(Folder(top, emptyList())))
    // A provider may show a folder in several places, even inside itself.
    val seen = mutableSetOf(top)
    val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE)
    while (waiting.isNotEmpty() && !more) {
      val folder = waiting.removeFirst()
      val inside = try {
        files.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, folder.id), columns, null, null, null)
      } catch (e: Exception) {
        // The picked one has to open; one inside it that does not is passed by.
        if (folder.dirs.isEmpty()) throw e
        null
      }
      inside?.use {
        while (it.moveToNext()) {
          val id = it.getString(0) ?: continue
          val file = it.getString(1) ?: continue
          if (file.startsWith(".")) continue
          if (it.getString(2) == Document.MIME_TYPE_DIR) {
            if (folder.dirs.size < MAX_LEVELS && seen.add(id)) waiting.addLast(Folder(id, folder.dirs + file))
            continue
          }
          if (file.substringAfterLast('.', "").lowercase() !in wanted) continue
          if (found.length() == MAX_FILES) {
            more = true
            break
          }
          found.put(
            JSONObject()
              .put("path", DocumentsContract.buildDocumentUriUsingTree(tree, id).toString())
              .put("name", file)
              .put("dirs", JSONArray(folder.dirs))
              .put("size", if (it.isNull(3)) 0L else it.getLong(3)),
          )
        }
      }
    }
    return JSONObject().put("root", tree.toString()).put("name", name ?: "").put("files", found).put("more", more)
  }

  private fun fail(id: String, e: Exception) = answer(id, JSONObject().put("error", "Could not open the folder: ${e.message ?: e}"))

  private fun answer(id: String, answer: JSONObject) {
    answers[id] = answer.toString()
    tell("window.dispatchEvent(new CustomEvent('readahead-folder', { detail: ${JSONObject.quote(id)} }))")
  }

  companion object {
    // The same as on a computer (library/scan.rs).
    const val MAX_FILES = 20_000
    const val MAX_LEVELS = 20
  }
}
