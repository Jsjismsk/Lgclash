package com.liquidglassproxy.client

import android.content.Context
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import java.net.InetAddress
import org.json.JSONArray
import org.json.JSONObject

internal object NetworkSettings {
    val systemProxySupported get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
    private const val KEY = "network"
    private val default = JSONObject()
        .put("access", "all").put("packages", JSONArray())
        .put("mtu", 0).put("concurrent", "profile").put("bypassLan", false)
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
            // v0.1.21 persisted a hard-coded 1500 even when editing app access only.
            val mtu = if (!data.has("ipv6") && data.getInt("mtu") == 1500) 0 else data.getInt("mtu")
            val timeout = data.getInt("timeout")
            require(timeout in setOf(3, 5, 10, 15))
            val modes = ProxyModes(data::opt, systemProxySupported)
            return fields(data, mtu).put("access", access).put("packages", JSONArray(packages))
                .put("timeout", timeout).put("bypassLan", data.getBoolean("bypassLan"))
                .put("tunEnabled", modes.tunEnabled).put("systemProxy", modes.systemProxy)
                .put("proxyPort", modes.proxyPort)
        } catch (e: ProxyError) {
            throw e
        } catch (_: Exception) {
            throw ProxyError("网络设置无效。")
        }
    }

    private fun choice(data: JSONObject, key: String) =
        (if (data.has(key)) data.get(key) as String else "profile").also {
            require(it in setOf("profile", "on", "off"))
        }

    private fun fields(data: JSONObject, mtu: Int): JSONObject {
        if (mtu != 0 && mtu !in 1280..9000) throw ProxyError("MTU 需在 1280 到 9000 之间。")
        val dns = (data.get("dns") as String).trim()
        if (dns.isNotEmpty()) {
            // Only numeric literals, never resolve untrusted input as a hostname.
            val valid = if (':' in dns) {
                dns.length <= 45 && dns.matches(Regex("[a-fA-F0-9:]+")) && runCatching {
                    val ip = InetAddress.getByName(dns)
                    ip.address.size == 16 && !ip.isAnyLocalAddress && !ip.isMulticastAddress &&
                        ip != InetAddress.getByName("fdfe:dcba:9876::1") && ip != InetAddress.getByName("fdfe:dcba:9876::2")
                }.getOrDefault(false)
            } else {
                val parts = dns.split('.')
                parts.size == 4 && parts.all { it.toIntOrNull() in 0..255 && it.toInt().toString() == it } &&
                    parts.first().toInt() in 1..223 && dns != "172.19.0.2" && dns != "172.19.0.1"
            }
            if (!valid) throw ProxyError("请输入有效的 IPv4 或 IPv6 DNS 地址。")
        }
        return JSONObject().put("mtu", mtu).put("dns", dns)
            .put("concurrent", choice(data, "concurrent"))
            .put("ipv6", choice(data, "ipv6")).put("dnsIpv6", choice(data, "dnsIpv6"))
            .put("dnsEnabled", choice(data, "dnsEnabled"))
    }

    fun overrides(data: JSONObject? = null): JSONObject {
        val input = data ?: JSONObject().put("mtu", 0).put("dns", "").put("dnsMode", "profile").put("yaml", "")
        val mode = input.get("dnsMode") as String
        require(mode in setOf("profile", "redir-host", "fake-ip"))
        val yaml = input.get("yaml") as String
        if (yaml.toByteArray().size > 128 * 1024) throw ProxyError("覆写内容不能超过 128 KB。")
        return fields(input, input.getInt("mtu")).put("sniffer", choice(input, "sniffer"))
            .put("dnsMode", mode).put("yaml", yaml.ifBlank { "" })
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

// Both preferences and imported backups pass through the same checks. Old
// versions omitted all three fields and captured traffic through TUN only.
internal class ProxyModes(read: (String) -> Any?, supported: Boolean) {
    val tunEnabled = (read("tunEnabled") ?: true) as? Boolean ?: throw ProxyError("网络设置无效。")
    val systemProxy = (read("systemProxy") ?: false) as? Boolean ?: throw ProxyError("网络设置无效。")
    val proxyPort: Int

    init {
        if (!tunEnabled && !systemProxy) throw ProxyError("请至少开启 TUN 或系统代理。")
        if (systemProxy && !supported) throw ProxyError("系统代理需要 Android 10 或更高版本。")
        // JSONObject.getInt coerces strings and silently truncates fractions.
        val port = read("proxyPort") ?: 7890
        if (port !is Int || port !in 1024..65535) {
            throw ProxyError("系统代理端口需在 1024 到 65535 之间。")
        }
        proxyPort = port
    }
}
