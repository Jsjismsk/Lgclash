package com.liquidglassproxy.client

import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import mobilecore.Mobilecore
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

internal enum class ProxyPhase { STOPPED, STARTING, RUNNING, STOPPING, ERROR }
internal enum class TileResult { DONE, NO_PROFILE, CONSENT, FOREGROUND, FAILED }

// One queue owns the core, profile files and service state. The Activity may be
// recreated independently, or be absent while a notification action is handled.
internal object ProxyRuntime {
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val changes = MutableLiveData(ProxyPhase.STOPPED)
    val connection: LiveData<ProxyPhase> get() = changes
    private lateinit var history: TrafficHistory
    private var sample: ScheduledFuture<*>? = null
    private lateinit var profiles: ProfileStore
    private var pending: String? = null
    private var service: ProxyVpnService? = null
    private var error: String? = null
    private var startedAt = 0L
    private var limitCheck: ScheduledFuture<*>? = null
    private var stoppedBy: String? = null

    // The first command after process death may come from SystemUI. Keep
    // disk access on the same queue as all profile and tunnel mutations.
    private fun initialize(context: Context) {
        if (!::profiles.isInitialized) profiles = ProfileStore(context)
        if (!::history.isInitialized) history = TrafficHistory(context)
    }

    fun execute(context: Context, invoke: Invoke, task: ProxyRuntime.() -> Unit) {
        worker.execute {
            try {
                initialize(context)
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

    fun resources(context: Context): JSObject = ResourceFiles.list(context)

    fun updateResource(context: Context, kind: String, args: JSONObject) {
        if (kind == "Geo") {
            val options = args.getJSONObject("options")
            val online = options.optBoolean("download") || options.optString("source") == "custom"
            if (online && service == null) throw ProxyError(resourceDownloadMessage("geo:stopped"))
            applyChange { restart ->
                ResourceFiles.update(context, options, profiles.resourceHome()) {
                    profiles.validateCurrent(service != null)
                    restart()
                }
            }
        } else {
            if (kind != "DNS") throw ProxyError("未知资源。")
            if (service == null) throw ProxyError("请先启动代理。")
            try {
                Mobilecore.updateResource(kind, args.optString("name"))
            } catch (_: Exception) {
                throw ProxyError("资源更新失败，请检查网络和配置。")
            }
        }
    }

    private fun phase() = when {
        service != null -> ProxyPhase.RUNNING
        pending != null -> ProxyPhase.STARTING
        error != null -> ProxyPhase.ERROR
        else -> ProxyPhase.STOPPED
    }

    fun stats(): JSObject {
        val result = if (service != null) JSObject(Mobilecore.stats()).put("startedAt", startedAt)
            else JSObject().put("upTotal", 0L).put("downTotal", 0L)
        error?.let { result.put("error", it) }
        stoppedBy?.let { result.put("stoppedBy", it) }
        return result.put("phase", phase().name.lowercase())
    }

    fun status(): JSObject {
        val result = stats().put("mode", profiles.mode).put("profiles", profiles.list())
        profiles.profile?.let { result.put("profile", it) }
        service?.plan?.let { result.put("network", it) }
        return result.put("groups", groups())
    }

    private fun groups() = if (service == null) profiles.groups() else JSONArray(Mobilecore.groups())

    // The service worker survives the Activity. Serialize checks with
    // reconnects and edits so an old plan can never close a new tunnel.
    fun sessionLimits(query: JSONObject): JSObject {
        val vpn = service ?: throw ProxyError("请先启动代理。")
        val result = JSObject(Mobilecore.sessionLimits(query.toString()))
        if (query.getString("operation") != "read") {
            limitCheck?.cancel(false)
            limitCheck = null
            if (result.getBoolean("active")) {
                limitCheck = worker.scheduleWithFixedDelay({
                    if (service === vpn) {
                        val due = Mobilecore.dueLimit()
                        if (due == "time" || due == "volume") {
                            stoppedBy = due
                            disconnect()
                        }
                    }
                }, 1L, 1L, TimeUnit.SECONDS)
            }
        }
        return result
    }

    fun inspectRules(query: JSONObject): JSObject {
        val encoded = query.toString()
        return try {
            val result = if (service != null) Mobilecore.ruleDiagnostics(encoded)
                else profiles.inspectOffline(encoded)
            JSObject(result)
        } catch (_: Exception) {
            throw ProxyError("规则检查失败，请检查输入和连接状态。")
        }
    }

    fun profileOverrides(id: String) = profiles.overrides(id)

    fun activeDnsEnabled() = service?.plan?.getBoolean("dnsEnabled") ?: profiles.activeDnsEnabled()

    fun sourceOverrides(id: String) = profiles.sourceOverrides(id)

    fun profileSource(id: String): String = profiles.readSource(id)
    fun subscriptionLink(id: String): String = profiles.subscriptionLink(id)

    fun runningDocument(): JSObject {
        val plan = service?.plan ?: throw ProxyError("代理尚未启动。")
        val yaml = try { Mobilecore.runtimeProfile() }
        catch (_: Exception) { throw ProxyError("无法读取当前运行配置。") }
        return JSObject().put("yaml", yaml).put("startedAt", startedAt).put("mode", profiles.mode)
            .put("tun", plan.getBoolean("tunEnabled")).put("systemProxy", plan.getBoolean("systemProxy"))
            .put("port", if (plan.getBoolean("systemProxy")) plan.getInt("proxyPort") else 0)
    }

    fun organizeProfile(id: String, name: String?, pinned: Boolean?) = profiles.organize(id, name, pinned)

    fun favoriteNode(id: String, name: String, enabled: Boolean) = profiles.favorite(id, name, enabled)

    fun <T> editProfile(action: ProfileStore.() -> T): T =
        applyChange { restart -> profiles.edit(service != null, restart, action) }

    // Downloads and validation happen with the current connection intact.
    // Reuse the foreground service and its existing Android authorization.
    // Both stores roll back their staged state before an exception reaches us.
    private fun <T> applyChange(action: (restart: () -> Unit) -> T): T {
        if (pending != null) throw ProxyError("代理正在启动，请稍后重试。")
        Mobilecore.cancelDelayTest("")
        val vpn = service
        var restarting = false
        try {
            val result = action {
                if (vpn != null && profiles.profile != null) {
                    restarting = true
                    closeSession(vpn, restarting = true)
                    openSession(vpn)
                }
            }
            // Deleting the last profile or restoring an empty backup is final
            // only after the index commit succeeds.
            if (vpn != null && profiles.profile == null) disconnect()
            error = null
            return result
        } catch (failure: Exception) {
            if (!restarting || vpn == null) throw failure
            try {
                closeSession(vpn, restarting = true)
                openSession(vpn)
            } catch (_: Exception) {
                val message = "重启失败，已恢复原配置。请检查网络或系统代理授权后重新连接。"
                disconnect(message)
                throw ProxyError(message)
            }
            if (failure is ProxyError) throw failure
            throw ProxyError("新配置启动失败，已恢复原连接。")
        } finally {
            changes.postValue(phase())
        }
    }

    fun beginDelayTest(group: String, name: String, subset: String): String {
        if (pending != null) throw ProxyError("代理正在启动，请稍后重试。")
        return if (service != null) Mobilecore.startFilteredDelayTest("", "", group, name, "", subset)
            else profiles.testDelay(group, name, subset)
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

    // A click expresses the desired state. Never invert a later state if
    // another click or the notification was processed first.
    fun setFromTile(context: Context, enable: Boolean, completed: (TileResult) -> Unit) {
        val app = context.applicationContext
        worker.execute {
            val result = try {
                initialize(app)
                when {
                    !enable -> {
                        disconnect()
                        TileResult.DONE
                    }
                    service != null || pending != null -> TileResult.DONE
                    profiles.profile == null -> TileResult.NO_PROFILE
                    VpnService.prepare(app) != null -> TileResult.CONSENT
                    else -> try {
                        launch(app)
                        TileResult.DONE
                    } catch (_: ProxyError) {
                        // Some devices require a visible Activity to start a
                        // foreground service, even after a Quick Settings tap.
                        TileResult.FOREGROUND
                    }
                }
            } catch (_: Exception) {
                TileResult.FAILED
            }
            main.post { completed(result) }
        }
    }

    fun launch(context: Context) {
        checkReady()
        Mobilecore.cancelDelayTest("")
        val id = UUID.randomUUID().toString()
        val intent = Intent(context, ProxyVpnService::class.java).putExtra("session", id)
        try {
            checkNotNull(ContextCompat.startForegroundService(context, intent))
        } catch (_: Exception) {
            throw ProxyError("无法启动代理服务，请回到应用前台并检查系统代理权限。")
        }
        pending = id
        error = null
        changes.postValue(ProxyPhase.STARTING)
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
                changes.postValue(ProxyPhase.ERROR)
                vpn.stopSelfResult(startId)
                return@execute
            }
            service = vpn
            try {
                openSession(vpn)
                changes.postValue(ProxyPhase.RUNNING)
            } catch (e: ProxyError) {
                disconnect(e.message)
            } catch (_: Exception) {
                disconnect("内核启动失败，请检查配置、网络及设备的系统代理设置。")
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
        val vpn = service
        service = null
        try {
            if (vpn != null) {
                changes.postValue(ProxyPhase.STOPPING)
                closeSession(vpn, restarting = false)
            }
        } catch (_: Exception) {
            error = "内核停止异常，已关闭系统代理。请重新打开应用。"
        } finally {
            changes.postValue(phase())
        }
    }

    private fun openSession(vpn: ProxyVpnService) {
        vpn.open(profiles)
        stoppedBy = null
        startedAt = System.currentTimeMillis()
        history.start()
        sample = worker.scheduleWithFixedDelay({
            if (service === vpn) runCatching { history.record(JSObject(Mobilecore.stats())) }
        }, 15L, 15L, TimeUnit.SECONDS)
    }

    private fun closeSession(vpn: ProxyVpnService, restarting: Boolean) {
        limitCheck?.cancel(false)
        limitCheck = null
        sample?.cancel(false)
        sample = null
        if (startedAt != 0L) runCatching { history.record(JSObject(Mobilecore.stats())) }
        startedAt = 0L
        // Withdraw the VPN proxy before releasing its loopback port. In TUN
        // mode the core closes its duplicate descriptor during stop as well.
        try {
            vpn.closeTunnel(restarting)
        } finally {
            Mobilecore.stop()
        }
    }
}
