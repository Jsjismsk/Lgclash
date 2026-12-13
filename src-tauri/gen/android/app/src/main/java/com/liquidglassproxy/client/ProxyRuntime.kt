package com.liquidglassproxy.client

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import mobilecore.Mobilecore
import org.json.JSONArray
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

// One queue owns the core, profile files and service state. The Activity may be
// recreated independently, or be absent while a notification action is handled.
internal object ProxyRuntime {
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private lateinit var history: TrafficHistory
    private var sample: ScheduledFuture<*>? = null
    private lateinit var profiles: ProfileStore
    private var pending: String? = null
    private var service: ProxyVpnService? = null
    private var error: String? = null
    private var startedAt = 0L

    fun execute(context: Context, invoke: Invoke, task: ProxyRuntime.() -> Unit) {
        worker.execute {
            try {
                if (!::profiles.isInitialized) profiles = ProfileStore(context)
                if (!::history.isInitialized) history = TrafficHistory(context)
                task()
            } catch (e: ProxyError) {
                invoke.reject(e.message)
            } catch (_: Exception) {
                // Messages from the core or HTTP stack may contain credentials.
                invoke.reject("操作失败，请检查本地存储和代理配置后重试。")
            }
        }
    }

    fun updateLanguage(context: Context, english: Boolean) {
        val prefs = context.getSharedPreferences("prompts", Context.MODE_PRIVATE)
        if (prefs.getBoolean("english", false) == english) return
        prefs.edit().putBoolean("english", english).apply()
        service?.refreshLanguage()
    }

    fun backupProfiles() = profiles.backup()

    fun usage(clear: Boolean): JSObject {
        if (service != null) history.record(JSObject(Mobilecore.stats()))
        return JSObject().put("days", history.list(clear))
    }

    fun resources(): JSObject = JSObject()
        .put("geo", ResourceFiles.list(profiles.resourceHome()))
        .put("providers", JSONArray(Mobilecore.resources()))

    fun updateResource(context: Context, kind: String, name: String) {
        if (kind == "Geo") {
            editProfile { ResourceFiles.restore(context, resourceHome(), name) }
        } else {
            if (service == null) throw ProxyError("请先启动代理。")
            try {
                Mobilecore.updateResource(kind, name)
            } catch (_: Exception) {
                throw ProxyError("资源更新失败，请检查网络和配置。")
            }
        }
    }

    fun stats(): JSObject {
        val phase = when {
            service != null -> "running"
            pending != null -> "starting"
            error != null -> "error"
            else -> "stopped"
        }
        val result = if (service != null) JSObject(Mobilecore.stats()).put("startedAt", startedAt)
            else JSObject().put("upTotal", 0L).put("downTotal", 0L)
        error?.let { result.put("error", it) }
        return result.put("phase", phase)
    }

    fun status(): JSObject {
        val result = stats().put("mode", profiles.mode).put("profiles", profiles.list())
        profiles.profile?.let { result.put("profile", it) }
        service?.plan?.let { result.put("network", it) }
        return result.put("groups", groups())
    }

    private fun groups() = if (service == null) profiles.groups() else JSONArray(Mobilecore.groups())

    fun profileOverrides(id: String) = profiles.overrides(id)

    fun profileSource(id: String): String = profiles.readSource(id)

    fun <T> editProfile(action: ProfileStore.() -> T): T {
        if (service != null || pending != null) throw ProxyError("请先断开代理再修改配置。")
        Mobilecore.cancelDelayTest("")
        val result = profiles.action()
        error = null
        return result
    }

    fun beginDelayTest(group: String, name: String): String {
        if (pending != null) throw ProxyError("代理正在启动，请稍后重试。")
        return if (service != null) Mobilecore.startDelayTest("", "", group, name, "")
            else profiles.testDelay(group, name)
    }

    fun changeMode(mode: String) {
        if (mode !in setOf("rule", "global", "direct")) throw ProxyError("未知的代理模式。")
        if (service != null) Mobilecore.setMode(mode)
        profiles.updateMode(mode)
    }

    fun select(group: String, name: String) {
        // The live selector already validates membership. Re-serializing every
        // option and then parsing it again on Kotlin makes large lists stutter.
        if (service != null) {
            try {
                Mobilecore.selectProxy(group, name)
            } catch (_: Exception) {
                throw ProxyError("节点不可用，请刷新配置。")
            }
            profiles.select(group, name)
            return
        }
        val items = groups()
        val valid = (0 until items.length()).any { index ->
            val item = items.getJSONObject(index)
            item.getString("name") == group && item.optBoolean("selectable", true) &&
                item.getJSONArray("options").containsName(name)
        }
        if (!valid) throw ProxyError("节点不可用，请刷新配置。")
        profiles.select(group, name)
    }

    fun checkReady() {
        if (profiles.profile == null) throw ProxyError("请先导入配置。")
        if (service != null || pending != null) throw ProxyError("代理已启动。")
    }

    fun launch(context: Context) {
        checkReady()
        Mobilecore.cancelDelayTest("")
        val id = UUID.randomUUID().toString()
        val intent = Intent(context, ProxyVpnService::class.java).putExtra("session", id)
        try {
            checkNotNull(ContextCompat.startForegroundService(context, intent))
        } catch (_: Exception) {
            throw ProxyError("无法启动代理服务，请回到应用前台并检查 VPN 权限。")
        }
        pending = id
        error = null
    }

    fun connect(vpn: ProxyVpnService, session: String?, startId: Int, foreground: Boolean) {
        worker.execute {
            // An earlier start request may have been cancelled before Android bound the service.
            if (session == null || session != pending) {
                if (service !== vpn) vpn.stopSelfResult(startId)
                return@execute
            }
            pending = null
            if (!foreground) {
                error = "无法启动前台服务，请检查系统设置后重试。"
                vpn.stopSelfResult(startId)
                return@execute
            }
            service = vpn
            try {
                vpn.open(profiles)
                startedAt = System.currentTimeMillis()
                history.start()
                sample = worker.scheduleWithFixedDelay({
                    if (service === vpn) runCatching { history.record(JSObject(Mobilecore.stats())) }
                }, 15L, 15L, TimeUnit.SECONDS)
            } catch (e: ProxyError) {
                disconnect(e.message)
            } catch (_: Exception) {
                disconnect("内核启动失败，请检查配置、网络及设备的 VPN 设置。")
            }
        }
    }

    fun ended(vpn: ProxyVpnService, reason: String? = null) {
        worker.execute {
            if (service === vpn) disconnect(reason)
        }
    }

    fun disconnect(reason: String? = null) {
        pending = null
        error = reason
        val vpn = service ?: return
        sample?.cancel(false)
        sample = null
        if (startedAt != 0L) runCatching { history.record(JSObject(Mobilecore.stats())) }
        startedAt = 0L
        service = null
        // Withdraw the VPN proxy before releasing its loopback port. In TUN
        // mode the core closes its duplicate descriptor during stop as well.
        try {
            vpn.closeTunnel()
        } finally {
            try {
                Mobilecore.stop()
            } catch (_: Exception) {
                error = "内核停止异常，已关闭 VPN。请重新打开应用。"
            }
        }
    }
}
