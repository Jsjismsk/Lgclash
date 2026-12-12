package com.liquidglassproxy.client

import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.doOnAttach

class MainActivity : TauriActivity() {
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.setBackgroundColor(Color.WHITE)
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
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.DKGRAY),
      navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.DKGRAY)
    )
    super.onCreate(savedInstanceState)

    // Some Android WebViews expose the cutout but omit three-button navigation
    // from CSS safe-area-inset-bottom. Reserve that inset outside the WebView.
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(Color.WHITE)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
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
