package com.liquidglassproxy.client

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import androidx.core.app.NotificationCompat
import mobilecore.Protector
import mobilecore.Mobilecore

class ProxyVpnService : VpnService() {
    private var tunnel: ParcelFileDescriptor? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            ProxyRuntime.ended(this)
            stopSelfResult(startId)
        } else {
            val foreground = try {
                startForeground(NOTIFICATION, notification(connected = false))
                true
            } catch (_: Exception) {
                false
            }
            ProxyRuntime.connect(this, intent?.getStringExtra("session"), startId, foreground)
        }
        return START_NOT_STICKY
    }

    internal fun open(profiles: ProfileStore) {
        if (prepare(this) != null) throw ProxyError("VPN 授权已失效，请重新授权。")
        // Leaving IPv6 unconfigured keeps it blocked by Android until the
        // core supports a matching route.
        val network = NetworkSettings.read(this)
        Mobilecore.configureNetwork(network.toString())
        AppDirectory.install(this)
        val builder = Builder().setSession("Liquid Glass Proxy")
            .setMtu(network.getInt("mtu"))
            .addAddress("172.19.0.1", 30)
            .addDnsServer("172.19.0.2")
            .addRoute("0.0.0.0", 0)
        NetworkSettings.applyAccess(this, builder, network)
        val device = builder.establish() ?: throw ProxyError("无法建立 VPN，请检查是否有其他 VPN 正在运行。")
        tunnel = device
        // Kotlin owns this descriptor. The core duplicates it and owns its copy.
        profiles.start(device.fd, Protector { fd -> protect(fd.toInt()) })
        startForeground(NOTIFICATION, notification(connected = true))
    }

    // Serialized with open/closeTunnel by ProxyRuntime. Updating the existing
    // notification must never restart the service or affect the VPN session.
    internal fun refreshLanguage() {
        if (tunnel == null) return
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        runCatching {
            getSystemService(NotificationManager::class.java).notify(NOTIFICATION, notification(connected = true))
        }
    }

    override fun onRevoke() {
        ProxyRuntime.ended(this, "VPN 授权已撤销，请重新连接。")
    }

    override fun onDestroy() {
        ProxyRuntime.ended(this)
        super.onDestroy()
    }

    internal fun closeTunnel() {
        try {
            tunnel?.close()
        } catch (_: java.io.IOException) {
            // Android may have already revoked the underlying interface.
        } finally {
            tunnel = null
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    private fun notification(connected: Boolean): Notification {
        val english = getSharedPreferences("prompts", MODE_PRIVATE).getBoolean("english", false)
        val status = if (connected) {
            if (english) "Proxy connected" else "代理已连接"
        } else {
            if (english) "Connecting…" else "正在连接…"
        }
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager::class.java).createNotificationChannel(
                NotificationChannel(CHANNEL, if (english) "Proxy connection" else "代理连接", NotificationManager.IMPORTANCE_LOW)
            )
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val launch = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val stop = Intent(this, ProxyVpnService::class.java).setAction(STOP)
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_vpn_status)
            .setContentTitle("Liquid Glass Proxy")
            .setContentText(status)
            .setContentIntent(PendingIntent.getActivity(this, 0, launch, flags))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, if (english) "Disconnect" else "断开",
                PendingIntent.getService(this, 1, stop, flags))
            .build()
    }

    private companion object {
        const val CHANNEL = "proxy_vpn"
        const val NOTIFICATION = 1001
        const val STOP = "com.liquidglassproxy.client.STOP"
    }
}
