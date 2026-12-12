package com.liquidglassproxy.client

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.ConnectivityManager
import android.os.Build
import android.os.Process
import android.os.UserHandle
import android.util.Base64
import android.util.LruCache
import app.tauri.plugin.JSObject
import mobilecore.ConnectionOwner
import mobilecore.Mobilecore
import org.json.JSONArray
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.InetSocketAddress

// Only the socket lookup runs in the VPN callback. Package queries, icon
// decoding and serialization run on demand for the local UI.
internal object AppDirectory {
    private const val batch = 32
    private const val size = 64
    private val icons = object : LruCache<String, String>(2 * 1024 * 1024) {
        override fun sizeOf(key: String, value: String) = value.length * 2
    }

    fun install(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        val connectivity = context.applicationContext.getSystemService(ConnectivityManager::class.java) ?: return
        Mobilecore.setConnectionOwner(ConnectionOwner { protocol, localIP, localPort, remoteIP, remotePort ->
            try {
                val local = InetSocketAddress(InetAddress.getByAddress(localIP), localPort.toInt())
                val remote = InetSocketAddress(InetAddress.getByAddress(remoteIP), remotePort.toInt())
                val uid = connectivity.getConnectionOwnerUid(protocol.toInt(), local, remote)
                if (uid > 0 && Process.isApplicationUid(uid)) uid.toLong() else -1L
            } catch (_: Exception) {
                // The VPN may be starting, revoked, or no longer own this socket.
                -1L
            }
        })
    }

    private fun ApplicationInfo.visible(context: Context): Boolean =
        enabled && packageName != context.packageName && UserHandle.getUserHandleForUid(uid) == Process.myUserHandle()

    private fun ApplicationInfo.displayName(pm: PackageManager): String = try {
        loadLabel(pm).toString().lineSequence().first().trim().take(128).ifBlank { packageName }
    } catch (_: RuntimeException) {
        packageName
    }

    @Suppress("DEPRECATION")
    fun installedApps(context: Context): JSObject {
        val pm = context.packageManager
        val apps = JSONArray()
        for (info in pm.getInstalledApplications(0)) {
            if (!info.visible(context)) continue
            val system = info.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
            apps.put(JSObject().put("uid", info.uid).put("packageName", info.packageName)
                .put("name", info.displayName(pm)).put("system", system))
        }
        return JSObject().put("apps", apps)
    }

    @Suppress("DEPRECATION")
    private fun info(pm: PackageManager, name: String): PackageInfo? = try {
        pm.getPackageInfo(name, 0)
    } catch (_: PackageManager.NameNotFoundException) {
        null
    } catch (_: RuntimeException) {
        null
    }

    private fun icon(pm: PackageManager, pkg: PackageInfo, app: ApplicationInfo): String? {
        val key = "${pkg.packageName}:${pkg.lastUpdateTime}:${app.uid}"
        icons.get(key)?.let { return it }
        return try {
            val drawable = app.loadIcon(pm)
            val image = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            try {
                drawable.setBounds(0, 0, size, size)
                drawable.draw(Canvas(image))
                val bytes = ByteArrayOutputStream()
                if (!image.compress(Bitmap.CompressFormat.PNG, 100, bytes)) return null
                val data = "data:image/png;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
                icons.put(key, data)
                data
            } finally {
                image.recycle()
            }
        } catch (_: RuntimeException) {
            null
        }
    }

    fun appIcons(context: Context, packages: JSONArray): JSObject {
        val pm = context.packageManager
        val result = JSObject()
        for (i in 0 until minOf(packages.length(), batch)) {
            val name = packages.optString(i)
            if (name.isBlank() || result.has(name)) continue
            val pkg = info(pm, name) ?: continue
            val app = pkg.applicationInfo ?: continue
            if (app.visible(context)) icon(pm, pkg, app)?.let { result.put(name, it) }
        }
        return JSObject().put("icons", result)
    }

    @Suppress("DEPRECATION")
    fun requestApps(context: Context, uids: JSONArray): JSObject {
        val pm = context.packageManager
        val result = JSObject()
        for (i in 0 until minOf(uids.length(), batch)) {
            val uid = uids.optInt(i, -1)
            if (uid <= 0 || !Process.isApplicationUid(uid) || result.has(uid.toString())) continue
            // Visibility filters may hide some packages sharing this UID.
            // Reject a declared shared UID even when only one package is visible.
            val name = try {
                pm.getPackagesForUid(uid)?.singleOrNull()
            } catch (_: RuntimeException) {
                null
            } ?: continue
            val pkg = info(pm, name) ?: continue
            val app = pkg.applicationInfo ?: continue
            if (app.uid != uid || pkg.sharedUserId != null || !app.visible(context)) continue
            val owner = JSObject().put("name", app.displayName(pm)).put("packageName", name)
            icon(pm, pkg, app)?.let { owner.put("icon", it) }
            result.put(uid.toString(), owner)
        }
        return JSObject().put("apps", result)
    }
}
