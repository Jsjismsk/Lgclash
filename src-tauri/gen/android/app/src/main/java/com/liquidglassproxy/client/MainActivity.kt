package com.liquidglassproxy.client

import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.LayerDrawable
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.doOnAttach
import app.tauri.AppPlugin

class MainActivity : TauriActivity() {
  private companion object {
    // The first Activity registers Tauri's built-in plugins at startup.
    var createdWindow = false
  }

  private val appearancePrefs by lazy { getSharedPreferences("appearance", MODE_PRIVATE) }
  private var appearanceMode = "system"
  private var dark = false
  private var appView: WebView? = null
  private var buttonInsets = Insets.NONE
  private val surfaceColor get() = if (dark) 0xff10141c.toInt() else Color.WHITE

  private fun systemDark(config: Configuration) =
    (config.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

  private fun isDark(config: Configuration): Boolean = when (appearanceMode) {
    "dark" -> true
    "light" -> false
    else -> systemDark(config)
  }

  // An attached WebView reports its real window state, unlike a manifest flag.
  internal val graphicsAccelerated: Boolean?
    get() = appView?.takeIf { it.isAttachedToWindow }?.isHardwareAccelerated

  // Keep Android's configuration tied to the device. A local preference only
  // repaints the existing window and must not recreate the Tauri activity.
  internal fun setAppearance(mode: String): Boolean {
    if (mode != appearanceMode) {
      appearanceMode = mode
      appearancePrefs.edit().putString("mode", mode).apply()
    }
    val resolved = isDark(resources.configuration)
    if (dark != resolved) {
      dark = resolved
      applyAppearance()
    }
    return dark
  }

  // Before Android 8 the navigation buttons are always light.
  private fun barStyle(dark: Boolean) = if (dark) SystemBarStyle.dark(Color.TRANSPARENT)
    else SystemBarStyle.light(Color.TRANSPARENT, Color.DKGRAY)

  private fun applyAppearance() {
    // Android 15's Launcher3 taskbar can override the requested icon tint with
    // system colors. Match it only behind tappable buttons, never the gesture bar.
    val navDark = if (buttonInsets == Insets.NONE) dark else systemDark(resources.configuration)
    enableEdgeToEdge(statusBarStyle = barStyle(dark), navigationBarStyle = barStyle(navDark))
    window.setBackgroundDrawable(ColorDrawable(surfaceColor))
    val surface = ColorDrawable(surfaceColor)
    findViewById<View>(android.R.id.content).background = if (navDark == dark) surface else {
      // Tint the system strip slightly toward the app to soften the seam.
      val strip = ColorUtils.blendARGB(surfaceColor, getColor(R.color.launch_background), 0.75f)
      LayerDrawable(arrayOf(ColorDrawable(strip), surface)).apply {
        setLayerInset(1, buttonInsets.left, 0, buttonInsets.right, buttonInsets.bottom)
      }
    }
    appView?.setBackgroundColor(surfaceColor)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    val previous = dark
    dark = isDark(newConfig)
    applyAppearance()
    if (previous != dark) {
      appView?.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('appearancechange',{detail:{dark:$dark}}))", null
      )
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    // AppPlugin owns the Activity's back dispatcher. Tauri's process-wide
    // plugin setup is not run a second time after a task is dismissed.
    if (createdWindow) {
      getPluginManager().load(webView, "app", AppPlugin(this), "{}")
    }
    createdWindow = true
    appView = webView
    // Keep CSS pixels tied to the current Android window and display density.
    // Do not override the user's system font size or intercept touch events.
    webView.settings.apply {
      setSupportZoom(false)
      builtInZoomControls = false
      displayZoomControls = false
    }
    webView.setBackgroundColor(surfaceColor)
    if (Build.VERSION.SDK_INT >= 35) {
      webView.requestedFrameRate = View.REQUESTED_FRAME_RATE_CATEGORY_HIGH
    } else {
      // Older WebViews can use a window preference. Keep the current resolution.
      webView.doOnAttach { view ->
        val display = view.display ?: return@doOnAttach
        val current = display.mode
        val fastest = display.supportedModes
          .filter { it.physicalWidth == current.physicalWidth && it.physicalHeight == current.physicalHeight }
          .maxOfOrNull { it.refreshRate } ?: return@doOnAttach
        if (fastest > 60f) {
          window.attributes = window.attributes.apply { preferredRefreshRate = fastest }
        }
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    appearanceMode = appearancePrefs.getString("mode", "system") ?: "system"
    dark = isDark(resources.configuration)
    super.onCreate(savedInstanceState)
    applyAppearance()

    // Pulling down Quick Settings does not always pause the WebView. Let
    // an already visible home page pick up native starts and stops as well.
    ProxyRuntime.connection.observe(this) {
      appView?.evaluateJavascript("window.dispatchEvent(new Event('proxychange'))", null)
    }

    // Some Android WebViews expose the cutout but omit three-button navigation
    // from CSS safe-area-inset-bottom. Reserve that inset outside the WebView.
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      if (Build.VERSION.SDK_INT >= 35) {
        val buttons = Insets.min(
          insets.getInsets(WindowInsetsCompat.Type.navigationBars()),
          insets.getInsets(WindowInsetsCompat.Type.tappableElement())
        )
        if (buttonInsets != buttons) {
          buttonInsets = buttons
          if (dark != systemDark(resources.configuration)) applyAppearance()
        }
      }
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      insets.inset(bars.left, bars.top, bars.right, bars.bottom)
    }
    ViewCompat.requestApplyInsets(content)
  }
}
