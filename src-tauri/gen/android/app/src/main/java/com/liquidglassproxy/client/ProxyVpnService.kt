package com.liquidglassproxy.client

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ProxyInfo
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.system.OsConstants
import androidx.core.app.NotificationCompat
import mobilecore.Protector
import org.json.JSONObject

class ProxyVpnService : VpnService() {
    private var tunnel: ParcelFileDescriptor? = null
    internal var plan: JSONObject? = null
        private set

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
        if (prepare(this) != null) throw ProxyError("系统代理授权已失效，请重新授权。")
        if (tunnel != null) throw ProxyError("代理已启动。")
        val network = profiles.networkSettings()
        AppDirectory.install(this)
        profiles.start(network, Protector { fd -> protect(fd.toInt()) }) { effective ->
            val builder = Builder().setSession(getString(R.string.app_name))
            if (network.optBoolean("allowBypass")) builder.allowBypass()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                builder.setMetered(network.optBoolean("metered", true))
            }
            if (effective.getBoolean("tunEnabled")) {
                // A disabled IPv6 family must not fall through outside the TUN.
                builder.setMtu(effective.getInt("mtu"))
                    .addAddress(effective.getString("address"), effective.getInt("prefix"))
                if (effective.getBoolean("ipv6")) {
                    builder.addAddress(effective.getString("address6"), effective.getInt("prefix6"))
                }
                val routes = effective.optJSONArray("routes")
                if (routes == null) {
                    builder.addRoute("0.0.0.0", 0)
                    if (effective.getBoolean("ipv6")) builder.addRoute("::", 0)
                } else {
                    for (i in 0 until routes.length()) {
                        val cidr = routes.getString(i)
                        builder.addRoute(cidr.substringBefore('/'), cidr.substringAfter('/').toInt())
                    }
                }
                if (effective.getBoolean("dnsEnabled")) {
                    builder.addDnsServer(effective.getString("dns"))
                    if (effective.getBoolean("dnsIpv6")) builder.addDnsServer(effective.getString("dns6"))
                }
            } else {
                // Android requires an interface address to publish a VPN proxy.
                // A host address enables IPv4 without capturing a subnet. Leave
                // routes and DNS untouched, and let IPv6 fall through as well.
                builder.addAddress(effective.getString("address"), 32)
                    .allowFamily(OsConstants.AF_INET6)
            }
            if (effective.getBoolean("systemProxy")) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                    throw ProxyError("系统代理需要 Android 10 或更高版本。")
                }
                try {
                    val exclusions = network.optString("proxyExclusions").lineSequence()
                        .map { it.trim() }.filter { it.isNotEmpty() }.toList()
                    builder.setHttpProxy(ProxyInfo.buildDirectProxy("127.0.0.1", effective.getInt("proxyPort"), exclusions))
                } catch (_: Exception) {
                    throw ProxyError("无法设置系统代理，请检查设备的系统代理设置。")
                }
            }
            NetworkSettings.applyAccess(this, builder, network)
            val device = builder.establish() ?: throw ProxyError("无法建立系统代理，请检查是否有其他代理正在运行。")
            tunnel = device
            plan = effective
            device.fd
        }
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
        ProxyRuntime.ended(this, "系统代理授权已撤销，请重新连接。")
    }

    override fun onDestroy() {
        ProxyRuntime.ended(this)
        super.onDestroy()
    }

    internal fun closeTunnel(restarting: Boolean = false) {
        try {
            tunnel?.close()
        } catch (_: java.io.IOException) {
            // Android may have already revoked the underlying interface.
        } finally {
            plan = null
            tunnel = null
            if (!restarting) {
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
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
            .setContentTitle(getString(R.string.app_name))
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
