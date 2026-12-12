package com.liquidglassproxy.client

import android.Manifest
import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@TauriPlugin(permissions = [
    Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])
])
class ProxyPlugin(private val host: Activity) : Plugin(host) {
    private val app = host.applicationContext

    @Command
    fun pinRelayWidget(invoke: Invoke) {
        host.runOnUiThread {
            val manager = AppWidgetManager.getInstance(host)
            val requested = try {
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                    manager.isRequestPinAppWidgetSupported &&
                    manager.requestPinAppWidget(ComponentName(host, RelayWidget::class.java), null, null)
            } catch (_: IllegalStateException) {
                false
            } catch (_: SecurityException) {
                false
            }
            // The launcher owns confirmation. This only reports dispatch.
            invoke.resolve(JSObject().put("requested", requested))
        }
    }

    private fun command(invoke: Invoke, operation: ProxyRuntime.() -> Unit = {}) {
        ProxyRuntime.execute(app, invoke) {
            operation()
            invoke.resolve(status())
        }
    }

    @Command
    fun status(invoke: Invoke) = command(invoke)

    @Command
    fun stats(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        invoke.resolve(stats())
    }

    @Command
    fun importProfile(invoke: Invoke) = command(invoke) {
        editProfile { download(invoke.getArgs().getString("url")) }
    }

    @Command
    fun refreshProfile(invoke: Invoke) = command(invoke) {
        editProfile { refresh() }
    }

    @Command
    fun removeProfile(invoke: Invoke) = command(invoke) {
        editProfile { remove() }
    }

    @Command
    fun setMode(invoke: Invoke) = command(invoke) {
        changeMode(invoke.getArgs().getString("mode"))
    }

    @Command
    fun selectProxy(invoke: Invoke) = command(invoke) {
        val args = invoke.getArgs()
        select(args.getString("group"), args.getString("name"))
    }

    @Command
    fun stop(invoke: Invoke) = command(invoke) {
        disconnect()
    }

    @Command
    fun start(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        checkReady()
        host.runOnUiThread {
            try {
                val consent = VpnService.prepare(host)
                if (consent == null) requestNotifications(invoke)
                else startActivityForResult(invoke, consent, "onVpnConsent")
            } catch (_: Exception) {
                invoke.reject("系统无法请求 VPN 权限，请检查设备的 VPN 设置。")
            }
        }
    }

    @ActivityCallback
    private fun onVpnConsent(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            invoke.reject("未授权 VPN，请允许系统建立 VPN 连接后重试。")
            return
        }
        requestNotifications(invoke)
    }

    // The permission only affects notification visibility on Android 13+.
    // Declining it should not prevent a user-initiated VPN connection.
    private fun requestNotifications(invoke: Invoke) {
        val prefs = app.getSharedPreferences("prompts", Context.MODE_PRIVATE)
        if (Build.VERSION.SDK_INT >= 33 &&
            host.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
            !prefs.getBoolean("askedForNotifications", false)
        ) {
            prefs.edit().putBoolean("askedForNotifications", true).apply()
            requestPermissionForAlias("notifications", invoke, "onNotifications")
        } else {
            onNotifications(invoke)
        }
    }

    @PermissionCallback
    private fun onNotifications(invoke: Invoke) = command(invoke) {
        launch(app)
    }
}
