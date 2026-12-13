package com.liquidglassproxy.client

import android.net.VpnService
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts

// Only needed for Android's consent UI or a foreground-only device. Keep
// this private task independent from the Tauri activity and its WebView.
class TileConsentActivity : ComponentActivity() {
    private var requestingConsent = false
    private var starting = false
    private val consent = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        requestingConsent = false
        if (result.resultCode == RESULT_OK) startProxy()
        else {
            tileToast("未授权，代理未启动。", "VPN permission denied. Proxy not started.")
            finish()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestingConsent = savedInstanceState?.getBoolean("requestingConsent") == true
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("requestingConsent", requestingConsent)
        super.onSaveInstanceState(outState)
    }

    override fun onPostResume() {
        super.onPostResume()
        if (requestingConsent || starting || isFinishing) return
        try {
            val intent = VpnService.prepare(this)
            if (intent == null) startProxy()
            else {
                requestingConsent = true
                consent.launch(intent)
            }
        } catch (_: Exception) {
            tileFailure()
            finish()
        }
    }

    private fun startProxy() {
        if (starting || isFinishing || isDestroyed) return
        starting = true
        ProxyRuntime.setFromTile(this, true) { result ->
            if (isDestroyed) return@setFromTile
            if (result != TileResult.DONE) tileFailure()
            finish()
        }
    }
}
