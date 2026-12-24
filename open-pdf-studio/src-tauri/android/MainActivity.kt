// Android activity of Open PDF Studio (#596).
//
// `tauri android init` generates src-tauri/gen/android (not in git) with a
// bare MainActivity. scripts/android-project.mjs replaces that file with this
// one after init, locally and in the release workflow.
//
// 1. System bars: the activity runs edge-to-edge (enforced from targetSdk 35
//    on Android 15, and switched on by enableEdgeToEdge() below for older
//    versions). The WebView then reaches under the status bar and the
//    navigation bar, and env(safe-area-inset-*) stays 0 in the WebView, so
//    the app's top and bottom bars were drawn under them (tapping zoom-in hit
//    Home). The content view gets the system bar, display cutout and keyboard
//    insets as padding, so the WebView only covers the free area.
// 2. File names: a document opened from another app or the file picker is a
//    content:// URI with an opaque id. window.OpdsAndroid.displayName(uri)
//    returns its display name (OpenableColumns.DISPLAY_NAME), see
//    js/core/bestandsnaam.js.
// 3. Delen (#952): window.OpdsAndroid.share(path, mime, title) zet de
//    verzendkopie uit de cachemap (src-tauri/src/email.rs,
//    verzendkopie_schrijven) in het deelvenster van Android, naar mail,
//    Drive, berichten-apps enz. De FileProvider is die van het gegenereerde
//    project (<applicationId>.fileprovider), dezelfde die de bestandskiezer
//    voor camerafoto's gebruikt. Zie js/pdf/delen.js.
// 4. Printing (#1505): window.OpdsAndroid.print(path, title, pages, landscape)
//    hands a PDF from the same cache folder to the system print dialog, with
//    its preview, the installed printers and "Save as PDF". See
//    js/pdf/android-afdrukken.js.

package org.openaec.openpdfstudio

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import android.provider.OpenableColumns
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import java.io.FileOutputStream

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(OpdsAndroidBridge(this), "OpdsAndroid")
  }
}

class OpdsAndroidBridge(private val activity: Activity) {
  @JavascriptInterface
  fun canWrite(uri: String?): Boolean {
    if (uri == null || !uri.startsWith("content://")) return false
    return activity.checkUriPermission(
      Uri.parse(uri), android.os.Process.myPid(), android.os.Process.myUid(),
      Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    ) == PackageManager.PERMISSION_GRANTED
  }

  @JavascriptInterface
  fun displayName(uri: String?): String? {
    if (uri == null || !uri.startsWith("content://")) return null
    return try {
      activity.contentResolver.query(
        Uri.parse(uri), arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null
      )?.use { cursor ->
        val column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        if (column >= 0 && cursor.moveToFirst() && !cursor.isNull(column)) cursor.getString(column) else null
      }
    } catch (e: Exception) {
      null
    }
  }

  // Lege tekst = het deelvenster is geopend; anders de foutmelding.
  @JavascriptInterface
  fun share(path: String?, mime: String?, title: String?): String {
    if (path.isNullOrEmpty()) return "no file"
    return try {
      val file = File(path).canonicalFile
      val cache = activity.cacheDir.canonicalFile
      // Alleen een kopie uit de eigen cachemap, nooit een willekeurig pad.
      if (!file.path.startsWith(cache.path + File.separator) || !file.isFile) return "not a send copy: $path"
      val uri = deelUri(file)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = if (mime.isNullOrEmpty()) "application/pdf" else mime
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_SUBJECT, file.name)
        clipData = ClipData.newRawUri(file.name, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val chooser = Intent.createChooser(send, title ?: file.name)
      activity.runOnUiThread { activity.startActivity(chooser) }
      ""
    } catch (e: Exception) {
      e.message ?: e.toString()
    }
  }

  // Empty text = the print dialog opens; otherwise the error message.
  @JavascriptInterface
  fun print(path: String?, title: String?, pages: Int, landscape: Boolean): String {
    if (path.isNullOrEmpty()) return "no file"
    return try {
      val file = File(path).canonicalFile
      val cache = activity.cacheDir.canonicalFile
      if (!file.path.startsWith(cache.path + File.separator) || !file.isFile) return "not a print copy: $path"
      val manager = activity.getSystemService(Context.PRINT_SERVICE) as? PrintManager
        ?: return "no print service"
      val name = if (title.isNullOrEmpty()) file.name else title
      val attributes = PrintAttributes.Builder().apply {
        if (landscape) setMediaSize(PrintAttributes.MediaSize.UNKNOWN_LANDSCAPE)
      }.build()
      activity.runOnUiThread { manager.print(name, PdfPrintAdapter(file, name, pages), attributes) }
      ""
    } catch (e: Exception) {
      e.message ?: e.toString()
    }
  }

  private fun deelUri(file: File): Uri {
    val authority = activity.packageName + ".fileprovider"
    return try {
      FileProvider.getUriForFile(activity, authority, file)
    } catch (e: IllegalArgumentException) {
      // De paden van de provider dekken de cachemap niet: via de externe
      // bestandenmap van de app (external-path), die ze wel dekken.
      val map = File(activity.getExternalFilesDir(null), "verzenden").apply { mkdirs() }
      val kopie = File(map, file.name)
      file.copyTo(kopie, overwrite = true)
      FileProvider.getUriForFile(activity, authority, kopie)
    }
  }
}

// Streams a finished PDF to the print framework. The content does not depend on
// the chosen paper: the framework picks the pages and fits them on the sheet.
class PdfPrintAdapter(
  private val file: File,
  private val name: String,
  private val pages: Int
) : PrintDocumentAdapter() {
  override fun onLayout(
    oldAttributes: PrintAttributes?,
    newAttributes: PrintAttributes?,
    cancellationSignal: CancellationSignal?,
    callback: LayoutResultCallback,
    extras: Bundle?
  ) {
    if (cancellationSignal?.isCanceled == true) {
      callback.onLayoutCancelled()
      return
    }
    val info = PrintDocumentInfo.Builder(name)
      .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
      .setPageCount(if (pages > 0) pages else PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
      .build()
    callback.onLayoutFinished(info, oldAttributes != newAttributes)
  }

  override fun onWrite(
    ranges: Array<out PageRange>?,
    destination: ParcelFileDescriptor,
    cancellationSignal: CancellationSignal?,
    callback: WriteResultCallback
  ) {
    // Off the UI thread: a drawing set can be hundreds of megabytes.
    Thread {
      try {
        file.inputStream().use { input ->
          FileOutputStream(destination.fileDescriptor).use { output ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
              if (cancellationSignal?.isCanceled == true) {
                callback.onWriteCancelled()
                return@Thread
              }
              val read = input.read(buffer)
              if (read < 0) break
              output.write(buffer, 0, read)
            }
          }
        }
        callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
      } catch (e: Exception) {
        callback.onWriteFailed(e.message)
      }
    }.start()
  }
}
