package com.liquidglassproxy.client

import android.Manifest
import android.app.Activity
import android.app.StatusBarManager
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import java.net.Inet4Address
import android.net.VpnService
import android.os.Build
import android.os.Handler
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import mobilecore.Mobilecore
import org.json.JSONArray

@TauriPlugin(permissions = [
    Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS]),
    Permission(alias = "lan", strings = [Manifest.permission.ACCESS_LOCAL_NETWORK])
])
class ProxyPlugin(host: Activity) : Plugin(host) {
    private val app = host.applicationContext
    private val main = Handler(app.mainLooper)

    // The plugin outlives the first activity while the VPN is running.
    // Present dialogs, clipboard operations and settings on the caller's UI.
    private fun withHost(invoke: Invoke, block: (MainActivity) -> Unit) {
        main.post {
            val activity = presentingActivity(invoke) as? MainActivity
            if (activity == null) invoke.reject("应用页面已关闭，请重新打开应用。")
            else block(activity)
        }
    }

    private companion object {
        val appWorker = java.util.concurrent.Executors.newSingleThreadExecutor()
    }

    private fun appQuery(invoke: Invoke, query: () -> JSObject) {
        appWorker.execute {
            try { invoke.resolve(query()) }
            catch (_: Exception) { invoke.reject("无法读取应用信息。") }
        }
    }

    @Command
    fun installedApps(invoke: Invoke) = appQuery(invoke) { AppDirectory.installedApps(app) }

    @Command
    fun appIcons(invoke: Invoke) = appQuery(invoke) {
        AppDirectory.appIcons(app, invoke.getArgs().getJSONArray("packages"))
    }

    @Command
    fun requestApps(invoke: Invoke) = appQuery(invoke) {
        AppDirectory.requestApps(app, invoke.getArgs().getJSONArray("uids"))
    }

    @Command
    fun setLanguage(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        updateLanguage(app, invoke.getArgs().getBoolean("english"))
        invoke.resolve(JSObject())
    }

    private fun currentNetworkSettings() = JSObject(NetworkSettings.read(app).toString())
        .put("systemProxySupported", NetworkSettings.systemProxySupported)
        .apply { ProxyRuntime.activeDnsEnabled()?.let { put("activeDnsEnabled", it) } }

    @Command
    fun networkSettings(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        invoke.resolve(currentNetworkSettings())
    }

    @Command
    fun sharing(invoke: Invoke) {
        if (invoke.getArgs().optString("operation") == "start" && Build.VERSION.SDK_INT >= 37 &&
            app.checkSelfPermission(Manifest.permission.ACCESS_LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED
        ) {
            main.post { requestPermissionForAlias("lan", invoke, "onLanPermission") }
        } else onLanPermission(invoke)
    }

    @PermissionCallback
    private fun onLanPermission(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val args = invoke.getArgs()
        val operation = args.getString("operation")
        if (operation == "start" && Build.VERSION.SDK_INT >= 37 &&
            app.checkSelfPermission(Manifest.permission.ACCESS_LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED
        ) throw ProxyError("请在系统设置中允许局域网访问。")
        val links = JSONArray()
        if (operation != "stop") {
            val cm = app.getSystemService(ConnectivityManager::class.java)
            @Suppress("DEPRECATION")
            for (link in cm.allNetworks) {
                val caps = cm.getNetworkCapabilities(link) ?: continue
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ||
                    !(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                        caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) continue
                for (ip in cm.getLinkProperties(link)?.linkAddresses.orEmpty()) {
                    if (ip.address is Inet4Address && ip.address.isSiteLocalAddress) {
                        links.put("${ip.address.hostAddress}/${ip.prefixLength}")
                    }
                }
            }
        }
        try {
            val state = Mobilecore.androidSharing(operation, args.getString("address"), args.getLong("port"), links.toString())
            invoke.resolve(JSObject(state))
        } catch (_: Exception) {
            throw ProxyError("请先启动代理，并检查局域网地址、权限和端口。")
        }
    }

    @Command
    fun setNetworkSettings(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val options = invoke.getArgs().getJSONObject("options")
        editProfile { setNetwork(options) }
        invoke.resolve(currentNetworkSettings())
    }

    @Command
    fun usage(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        invoke.resolve(usage(invoke.getArgs().getBoolean("clear")))
    }

    @Command
    fun sessionLimits(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        invoke.resolve(sessionLimits(invoke.getArgs().getJSONObject("query")))
    }

    @Command
    fun trafficWindow(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val query = invoke.getArgs().getJSONObject("query")
        invoke.resolve(JSObject(Mobilecore.trafficWindow(query.toString())))
    }

    @Command
    fun inspectRules(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        invoke.resolve(inspectRules(invoke.getArgs().getJSONObject("query")))
    }

    @Command
    fun resources(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        invoke.resolve(resources(app))
    }

    @Command
    fun updateResource(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val args = invoke.getArgs()
        val kind = args.getString("kind")
        updateResource(app, kind, args)
        invoke.resolve(if (kind == "DNS") JSObject() else resources(app))
    }

    @Command
    fun exportBackup(invoke: Invoke) = chooseBackup(invoke, true)

    @Command
    fun readBackup(invoke: Invoke) = chooseBackup(invoke, false)

    private fun chooseBackup(invoke: Invoke, export: Boolean) = withHost(invoke) { host ->
        BackupFiles.choose(host, invoke, export) { intent, name -> startActivityForResult(invoke, intent, name) }
    }

    @ActivityCallback
    private fun onBackupFile(invoke: Invoke, result: ActivityResult) = BackupFiles.picked(app, invoke, result)

    @Command
    fun finishRestore(invoke: Invoke) = BackupFiles.finish(app, invoke)

    private fun updateRequest(invoke: Invoke, task: () -> Unit) {
        try {
            AndroidUpdates.execute {
                try {
                    task()
                } catch (error: ProxyError) {
                    invoke.reject(error.message ?: "更新失败，请重试。")
                } catch (_: java.net.SocketTimeoutException) {
                    invoke.reject("更新请求超时，请检查网络后重试。")
                } catch (_: Exception) {
                    invoke.reject("更新失败，请检查网络和存储空间后重试。")
                }
            }
        } catch (_: java.util.concurrent.RejectedExecutionException) {
            invoke.reject("已有更新操作在进行，请稍后重试。")
        }
    }

    @Command
    fun updateCheck(invoke: Invoke) = updateRequest(invoke) {
        invoke.resolve(AndroidUpdates.check(app))
    }

    @Command
    fun updateDownload(invoke: Invoke) = updateRequest(invoke) {
        invoke.resolve(AndroidUpdates.download(app, invoke.getArgs().getString("version")))
    }

    @Command
    fun updateInstall(invoke: Invoke) = updateRequest(invoke) {
        val file = AndroidUpdates.readyToInstall(app, invoke.getArgs().getString("version"))
        withHost(invoke) { host ->
            try {
                invoke.resolve(AndroidUpdates.install(host, file))
            } catch (_: Exception) {
                invoke.reject("无法打开系统安装界面，请检查设备的安装权限。")
            }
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
    fun requestLog(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val args = invoke.getArgs()
        invoke.resolve(JSObject(Mobilecore.requestLog(args.getString("kind"), args.getLong("revision"))))
    }

    @Command
    fun closeRequest(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val args = invoke.getArgs()
        val closed = Mobilecore.closeRequest(args.getString("id"), args.getLong("time"))
        invoke.resolve(JSObject().put("closed", closed))
    }

    @Command
    fun clearRequestLog(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        Mobilecore.clearRequestLog(invoke.getArgs().getString("kind"))
        invoke.resolve(JSObject())
    }

    @Command
    fun addProxyTile(invoke: Invoke) {
        fun respond(result: String) = invoke.resolve(JSObject().put("result", result))
        if (Build.VERSION.SDK_INT < 33) {
            respond("manual")
            return
        }
        withHost(invoke) { host ->
            val manager = host.getSystemService(StatusBarManager::class.java)
            if (manager == null) {
                respond("manual")
                return@withHost
            }
            try {
                manager.requestAddTileService(
                    ComponentName(host, ProxyTileService::class.java),
                    host.getString(R.string.app_name),
                    Icon.createWithResource(host, R.drawable.ic_vpn_status),
                    host.mainExecutor
                ) { status ->
                    respond(when (status) {
                        StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED -> "added"
                        StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED -> "present"
                        StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED -> "cancelled"
                        StatusBarManager.TILE_ADD_REQUEST_ERROR_REQUEST_IN_PROGRESS -> "busy"
                        else -> "failed"
                    })
                }
            } catch (_: Exception) {
                respond("failed")
            }
        }
    }

    @Command
    fun readClipboard(invoke: Invoke) {
        // Called only from the paste button. Avoid coercing URIs, reading a
        // content provider or returning clipboard details in errors.
        withHost(invoke) { host ->
            try {
                check(host.hasWindowFocus())
                val clip = host.getSystemService(ClipboardManager::class.java)?.primaryClip
                val item = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)
                val text = item?.text ?: item?.uri?.takeIf {
                    it.scheme in setOf("https", "clash", "clashmeta", "flclash")
                }?.toString().orEmpty()
                require(text.length <= 16_384)
                invoke.resolve(JSObject().put("text", text.toString()))
            } catch (_: Exception) {
                invoke.reject("无法读取剪贴板，请手动粘贴。")
            }
        }
    }

    @Command
    fun importProfile(invoke: Invoke) = command(invoke) {
        val args = invoke.getArgs()
        editProfile { download(args.getString("url"), args.optString("name")) }
    }

    @Command
    fun importLocalProfile(invoke: Invoke) = command(invoke) {
        val args = invoke.getArgs()
        editProfile { importLocal(args.getString("content"), args.getBoolean("encoded"), args.optString("name")) }
    }

    @Command
    fun organizeProfile(invoke: Invoke) = command(invoke) {
        val args = invoke.getArgs()
        organizeProfile(args.getString("id"), args.opt("name") as? String, args.opt("pinned") as? Boolean)
    }

    @Command
    fun favoriteNode(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val args = invoke.getArgs()
        favoriteNode(args.getString("id"), args.getString("name"), args.getBoolean("enabled"))
        invoke.resolve(JSObject())
    }

    @Command
    fun selectProfile(invoke: Invoke) = command(invoke) {
        editProfile { activate(invoke.getArgs().getString("id")) }
    }

    @Command
    fun subscriptionLink(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        invoke.resolve(JSObject().put("url", subscriptionLink(invoke.getArgs().getString("id"))))
    }

    @Command
    fun changeSubscription(invoke: Invoke) = command(invoke) {
        val args = invoke.getArgs()
        editProfile { changeSubscription(args.getString("id"), args.getString("url")) }
    }

    @Command
    fun runtimeProfile(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        invoke.resolve(runningDocument())
    }

    @Command
    fun refreshProfile(invoke: Invoke) = command(invoke) {
        editProfile { refresh(invoke.getArgs().getString("id")) }
    }

    @Command
    fun refreshAllProfiles(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val failed = editProfile { refreshAll() }
        val result = status()
        if (failed.isNotEmpty()) {
            val items = result.getJSONArray("profiles")
            val updated = (0 until items.length()).count { !items.getJSONObject(it).optBoolean("local") } - failed.size
            result.put("failedProfileIds", JSONArray(failed))
            result.put("warning", "已更新 $updated 份配置，${failed.size} 份更新失败，已保留原配置。")
        }
        invoke.resolve(result)
    }

    @Command
    fun removeProfile(invoke: Invoke) = command(invoke) {
        editProfile { remove(invoke.getArgs().getString("id")) }
    }

    @Command
    fun profileOverrides(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        invoke.resolve(JSObject(profileOverrides(invoke.getArgs().getString("id")).toString()))
    }

    @Command
    fun setProfileOverrides(invoke: Invoke) = command(invoke) {
        val args = invoke.getArgs()
        editProfile { setOverrides(args.getString("id"), args.getJSONObject("options")) }
    }

    @Command
    fun profileSource(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val id = invoke.getArgs().getString("id")
        val yaml = profileSource(id)
        val reply = JSObject().put("yaml", yaml)
        // Source viewing still works if a legacy patch cannot be previewed.
        runCatching {
            sourceOverrides(id)?.let { options ->
                val merged = Mobilecore.mergeProfileOverrides(yaml, options)
                if (merged.toByteArray().size <= 4 * 1024 * 1024) reply.put("merged", merged)
            }
        }
        invoke.resolve(reply)
    }

    @Command
    fun openRepository(invoke: Invoke) {
        withHost(invoke) { host ->
            try {
                val path = invoke.getArgs().getString("repository")
                val uri = Uri.parse("https://github.com").buildUpon().appendEncodedPath(path).build()
                host.startActivity(Intent(Intent.ACTION_VIEW, uri))
                invoke.resolve(JSObject())
            } catch (_: Exception) {
                invoke.reject("无法打开项目地址，请检查是否已安装浏览器。")
            }
        }
    }

    @Command
    fun setAppearance(invoke: Invoke) {
        val mode = invoke.getArgs().optString("mode")
        if (mode != "system" && mode != "light" && mode != "dark") {
            invoke.reject("不支持的主题模式。")
            return
        }
        withHost(invoke) { host ->
            try {
                val dark = host.setAppearance(mode)
                invoke.resolve(JSObject().put("dark", dark).put("hardwareAccelerated", host.graphicsAccelerated))
            } catch (_: Exception) {
                invoke.reject("无法调整系统栏颜色。")
            }
        }
    }

    @Command
    fun setMode(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val args = invoke.getArgs()
        val mode = args.getString("mode")
        changeMode(mode)
        invoke.resolve(if (args.optBoolean("compact")) JSObject().put("mode", mode) else status())
    }

    @Command
    fun selectProxy(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val args = invoke.getArgs()
        select(args.getString("group"), args.getString("name"))
        invoke.resolve(stats())
    }

    @Command
    fun startDelayTest(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val args = invoke.getArgs()
        Mobilecore.setDelayTimeout(NetworkSettings.read(app).getInt("timeout").toLong())
        val subset = args.optJSONArray("subset")?.toString().orEmpty()
        val id = beginDelayTest(args.getString("group"), args.getString("name"), subset)
        invoke.resolve(JSObject().put("id", id))
    }

    @Command
    fun delayResults(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        invoke.resolve(JSObject(Mobilecore.delayResults(invoke.getArgs().getString("id"))))
    }

    @Command
    fun cancelDelayTest(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        val id = invoke.getArgs().getString("id")
        if (id.isNotEmpty()) Mobilecore.cancelDelayTest(id)
        invoke.resolve(JSObject())
    }

    @Command
    fun stop(invoke: Invoke) = command(invoke) {
        disconnect()
    }

    @Command
    fun start(invoke: Invoke) = ProxyRuntime.execute(app, invoke) {
        checkReady()
        withHost(invoke) { host ->
            try {
                val consent = VpnService.prepare(host)
                if (consent == null) requestNotifications(invoke)
                else startActivityForResult(invoke, consent, "onVpnConsent")
            } catch (_: Exception) {
                invoke.reject("系统无法请求代理权限，请检查设备的系统代理设置。")
            }
        }
    }

    @ActivityCallback
    private fun onVpnConsent(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            invoke.reject("未授权系统代理，请允许系统建立代理连接后重试。")
            return
        }
        requestNotifications(invoke)
    }

    // The permission only affects notification visibility on Android 13+.
    // Declining it should not prevent a user-initiated VPN connection.
    private fun requestNotifications(invoke: Invoke) {
        val prefs = app.getSharedPreferences("prompts", Context.MODE_PRIVATE)
        if (Build.VERSION.SDK_INT >= 33 &&
            app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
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
