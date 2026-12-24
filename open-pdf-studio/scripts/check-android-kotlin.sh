#!/usr/bin/env bash
# Compiles src-tauri/android/*.kt against the Android SDK, without the full
# Android build. Only the release workflow builds the APK, so without this a
# compile error in the bridge would show up during a release. The classes that
# come from Tauri and AndroidX are replaced by small stand-ins with the same
# signatures; keep them in step with what MainActivity.kt uses.
# Needs kotlinc and ANDROID_HOME (both are on the Ubuntu runners of GitHub).
set -euo pipefail
cd "$(dirname "$0")/.."

sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
jar="$(ls -d "$sdk"/platforms/android-*/android.jar | sort -V | tail -1)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

cat > "$out/Tauri.kt" <<'KT'
package org.openaec.openpdfstudio
open class TauriActivity : android.app.Activity() {
  open fun onWebViewCreate(webView: android.webkit.WebView) {}
}
KT
cat > "$out/Activity.kt" <<'KT'
package androidx.activity
fun android.app.Activity.enableEdgeToEdge() {}
KT
cat > "$out/FileProvider.kt" <<'KT'
package androidx.core.content
object FileProvider {
  fun getUriForFile(context: android.content.Context, authority: String, file: java.io.File): android.net.Uri =
    TODO("$context $authority $file")
}
KT
cat > "$out/View.kt" <<'KT'
package androidx.core.view
import android.view.View
class Insets(val left: Int, val top: Int, val right: Int, val bottom: Int)
class WindowInsetsCompat {
  fun getInsets(type: Int) = Insets(type, type, type, type)
  object Type {
    fun systemBars() = 1
    fun displayCutout() = 2
    fun ime() = 4
  }
  companion object { val CONSUMED = WindowInsetsCompat() }
}
object ViewCompat {
  fun setOnApplyWindowInsetsListener(view: View, listener: (View, WindowInsetsCompat) -> WindowInsetsCompat) {
    listener(view, WindowInsetsCompat())
  }
  fun requestApplyInsets(view: View) { view.requestApplyInsets() }
}
KT

echo "compiling against $jar"
kotlinc -nowarn -classpath "$jar" -d "$out/classes" "$out"/*.kt src-tauri/android/*.kt
test -f "$out/classes/org/openaec/openpdfstudio/MainActivity.class"
echo "Android bridge compiles"
