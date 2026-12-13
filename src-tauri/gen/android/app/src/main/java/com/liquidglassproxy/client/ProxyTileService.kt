package com.liquidglassproxy.client

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast
import androidx.lifecycle.Observer

// Use standard listening mode. Opening the panel after a process death must
// reflect the actual in-process VPN state, never a persisted "connected" flag.
class ProxyTileService : TileService() {
    private var handlingClick = false
    private val observer = Observer<ProxyPhase> { phase ->
        val tile = qsTile ?: return@Observer
        val english = englishPrompts()
        val status = when (phase) {
            ProxyPhase.RUNNING -> if (english) "Connected" else "已连接"
            ProxyPhase.STARTING -> if (english) "Connecting…" else "连接中…"
            ProxyPhase.STOPPING -> if (english) "Disconnecting…" else "断开中…"
            ProxyPhase.STOPPED -> if (english) "Disconnected" else "未连接"
            ProxyPhase.ERROR -> if (english) "Tap to retry" else "连接失败，点按重试"
        }
        tile.label = getString(R.string.app_name)
        tile.state = when (phase) {
            ProxyPhase.RUNNING -> Tile.STATE_ACTIVE
            ProxyPhase.STARTING, ProxyPhase.STOPPING -> Tile.STATE_UNAVAILABLE
            else -> Tile.STATE_INACTIVE
        }
        if (Build.VERSION.SDK_INT >= 29) tile.subtitle = status
        if (Build.VERSION.SDK_INT >= 30) tile.stateDescription = status
        tile.contentDescription = "${tile.label} · $status"
        tile.updateTile()
    }

    override fun onStartListening() {
        super.onStartListening()
        ProxyRuntime.connection.observeForever(observer)
    }

    override fun onStopListening() {
        ProxyRuntime.connection.removeObserver(observer)
        super.onStopListening()
    }

    override fun onDestroy() {
        ProxyRuntime.connection.removeObserver(observer)
        super.onDestroy()
    }

    override fun onClick() {
        super.onClick()
        if (handlingClick) return
        val enable = when (qsTile?.state) {
            Tile.STATE_ACTIVE -> false
            Tile.STATE_INACTIVE -> true
            else -> return
        }
        if (isLocked) unlockAndRun { submit(enable) } else submit(enable)
    }

    private fun submit(enable: Boolean) {
        if (handlingClick) return
        handlingClick = true
        ProxyRuntime.setFromTile(this, enable) { result ->
            handlingClick = false
            when (result) {
                TileResult.DONE -> Unit
                TileResult.NO_PROFILE -> {
                    tileToast("请先在配置页添加订阅。", "Add a subscription in Profiles first.")
                    open(MainActivity::class.java)
                }
                TileResult.CONSENT, TileResult.FOREGROUND -> open(TileConsentActivity::class.java)
                TileResult.FAILED -> tileFailure()
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun open(activity: Class<*>) {
        val intent = Intent(this, activity).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                val launch = PendingIntent.getActivity(this, 0, intent,
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                startActivityAndCollapse(launch)
            } else {
                startActivityAndCollapse(intent)
            }
        } catch (_: Exception) {
            tileFailure()
        }
    }
}

private fun Context.englishPrompts() =
    getSharedPreferences("prompts", Context.MODE_PRIVATE).getBoolean("english", false)

internal fun Context.tileToast(zh: String, en: String) =
    Toast.makeText(applicationContext, if (englishPrompts()) en else zh, Toast.LENGTH_SHORT).show()

internal fun Context.tileFailure() =
    tileToast("无法启动代理，请在应用内检查配置和授权。", "Check the profile and VPN permission in the app.")
