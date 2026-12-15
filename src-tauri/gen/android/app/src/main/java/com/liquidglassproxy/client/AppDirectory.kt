package com.liquidglassproxy.client

import android.Manifest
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
                // The socket can belong to Android's DNS resolver. Preserve
                // the observed UID even when no individual app can be named.
                connectivity.getConnectionOwnerUid(protocol.toInt(), local, remote).toLong()
            } catch (_: Exception) {
                // The VPN may be starting, revoked, or no longer own this socket.
                -1L
            }
        })
    }

    private fun ApplicationInfo.visible(context: Context): Boolean =
        enabled && packageName != context.packageName && UserHandle.getUserHandleForUid(uid) == Process.myUserHandle()

    private val ApplicationInfo.system: Boolean
        get() = flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0

    private fun ApplicationInfo.displayName(pm: PackageManager): String = try {
        loadLabel(pm).toString().lineSequence().first().trim().take(128).ifBlank { packageName }
    } catch (_: RuntimeException) {
        packageName
    }

    @Suppress("DEPRECATION")
    fun installedApps(context: Context): JSObject {
        val pm = context.packageManager
        val installed = pm.getInstalledApplications(0).filter { it.visible(context) }
        // A bulk permission query keeps directory loading off the per-app binder path.
        val internetPackages = try {
            pm.getPackagesHoldingPermissions(arrayOf(Manifest.permission.INTERNET), 0)
                .mapTo(HashSet()) { it.packageName }
                .takeIf { context.packageName in it }
        } catch (_: RuntimeException) {
            null
        }
        // Android applies access control to UIDs. Keep suggestions consistent
        // when multiple visible packages share the same UID.
        val recommendations = installed.groupingBy { it.uid }.fold(ProxyRecommendation.DIRECT) { current, app ->
            val candidate = ProxyRecommendation.forApp(app.packageName, app.system, internetPackages?.contains(app.packageName))
            minOf(current, candidate)
        }
        val apps = JSONArray()
        for (app in installed) {
            apps.put(JSObject().put("uid", app.uid).put("packageName", app.packageName)
                .put("name", app.displayName(pm)).put("system", app.system)
                .put("proxyRecommendation", recommendations.getValue(app.uid).wireName))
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

    fun requestApps(context: Context, uids: JSONArray): JSObject {
        val pm = context.packageManager
        val result = JSObject()
        for (i in 0 until minOf(uids.length(), batch)) {
            val uid = uids.optInt(i, -1)
            if (uid <= 0 || result.has(uid.toString())) continue
            result.put(uid.toString(), requestApp(context, pm, uid))
        }
        return JSObject().put("apps", result)
    }

    @Suppress("DEPRECATION")
    private fun requestApp(context: Context, pm: PackageManager, uid: Int): JSObject {
        fun fallback(reason: String) = JSObject().put("reason", reason)
        if (uid < Process.FIRST_APPLICATION_UID) return fallback("system")
        if (!Process.isApplicationUid(uid) || UserHandle.getUserHandleForUid(uid) != Process.myUserHandle()) {
            return fallback("unavailable")
        }
        val names = try {
            pm.getPackagesForUid(uid)
        } catch (_: RuntimeException) {
            null
        }
        if (names.isNullOrEmpty()) return fallback("unavailable")
        val name = names.singleOrNull() ?: return fallback("shared")
        val pkg = info(pm, name) ?: return fallback("unavailable")
        val app = pkg.applicationInfo ?: return fallback("unavailable")
        if (app.uid != uid || !app.visible(context)) return fallback("unavailable")
        // An invisible package can share a UID with the only visible package.
        if (pkg.sharedUserId != null) return fallback("shared")
        val owner = JSObject().put("name", app.displayName(pm)).put("packageName", name)
        icon(pm, pkg, app)?.let { owner.put("icon", it) }
        return owner
    }
}
