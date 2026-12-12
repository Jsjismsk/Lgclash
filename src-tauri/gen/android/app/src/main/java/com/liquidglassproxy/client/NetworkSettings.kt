package com.liquidglassproxy.client

import android.content.Context
import android.content.pm.PackageManager
import android.net.VpnService
import org.json.JSONArray
import org.json.JSONObject

internal object NetworkSettings {
    private const val KEY = "network"
    private val default = JSONObject()
        .put("access", "all").put("packages", JSONArray())
        .put("mtu", 1500).put("concurrent", "profile").put("bypassLan", false)
        .put("dns", "").put("timeout", 5)

    private fun prefs(context: Context) = context.getSharedPreferences("vpn", Context.MODE_PRIVATE)

    fun read(context: Context): JSONObject = try {
        validate(JSONObject(prefs(context).getString(KEY, null) ?: default.toString()))
    } catch (_: Exception) {
        // A broken allowlist must never silently become an unrestricted VPN.
        throw ProxyError("无法读取网络设置，请恢复有效备份。")
    }

    fun validate(data: JSONObject): JSONObject {
        try {
            val access = data.getString("access")
            require(access in setOf("all", "only", "except"))
            val apps = data.getJSONArray("packages")
            require(apps.length() <= 4096)
            val packages = linkedSetOf<String>()
            for (i in 0 until apps.length()) {
                val pkg = apps.get(i) as String
                require(pkg.length in 1..255 && pkg.matches(Regex("[A-Za-z0-9_.]+")))
                require(pkg != BuildConfig.APPLICATION_ID)
                packages.add(pkg)
            }
            if (access == "only" && packages.isEmpty()) throw ProxyError("请至少选择一个应用。")
            val dns = data.getString("dns").trim()
            if (dns.isNotEmpty()) {
                val parts = dns.split('.')
                if (parts.size != 4 || parts.any { it.toIntOrNull() !in 0..255 || it.toInt().toString() != it }
                    || parts.first().toInt() !in 1..223 || dns == "172.19.0.2") {
                    throw ProxyError("请输入有效的 IPv4 DNS 地址。")
                }
            }
            val mtu = data.getInt("mtu")
            if (mtu !in 1280..9000) throw ProxyError("MTU 需在 1280 到 9000 之间。")
            val concurrent = data.getString("concurrent")
            require(concurrent in setOf("on", "off", "profile"))
            val timeout = data.getInt("timeout")
            require(timeout in setOf(3, 5, 10, 15))
            return JSONObject().put("access", access).put("packages", JSONArray(packages))
                .put("mtu", mtu).put("dns", dns).put("timeout", timeout)
                .put("concurrent", concurrent).put("bypassLan", data.getBoolean("bypassLan"))
        } catch (e: ProxyError) {
            throw e
        } catch (_: Exception) {
            throw ProxyError("网络设置无效。")
        }
    }

    fun write(context: Context, data: JSONObject) {
        if (!prefs(context).edit().putString(KEY, validate(data).toString()).commit()) {
            throw ProxyError("无法保存网络设置。")
        }
    }

    fun replaceForRestore(context: Context, data: JSONObject, commit: () -> Unit) {
        val before = prefs(context).getString(KEY, null)
        try {
            write(context, data)
            commit()
        } catch (e: Exception) {
            check(prefs(context).edit().putString(KEY, before).commit())
            throw e
        }
    }

    fun applyAccess(context: Context, builder: VpnService.Builder, data: JSONObject) {
        val mode = data.getString("access")
        if (mode != "only") builder.addDisallowedApplication(context.packageName)
        if (mode == "all") return
        val apps = data.getJSONArray("packages")
        var applied = 0
        for (i in 0 until apps.length()) {
            val name = apps.getString(i)
            try {
                if (mode == "only") builder.addAllowedApplication(name)
                else builder.addDisallowedApplication(name)
                applied++
            } catch (_: PackageManager.NameNotFoundException) {
                // A selected app can have been uninstalled since the last edit.
            }
        }
        if (mode == "only" && applied == 0) throw ProxyError("所选应用均不可用，请检查访问控制。")
    }
}
