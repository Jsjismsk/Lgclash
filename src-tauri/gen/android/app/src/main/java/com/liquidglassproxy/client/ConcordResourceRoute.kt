package com.liquidglassproxy.client

import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import mobilecore.Mobilecore
import org.json.JSONArray
import org.json.JSONObject

// ProxyRuntime serializes downloads with profile and service restarts.
internal object ConcordResourceRoute {
    private class Route(val port: Int, val group: String, val password: String)

    private var route: Route? = null
    private val proxyTypes = setOf(
        "shadowsocks", "shadowsocksr", "snell", "socks5", "http", "vmess", "vless", "trojan",
        "hysteria", "hysteria2", "wireguard", "masque", "openvpn", "tuic", "ssh", "mieru",
        "anytls", "shadowquic", "naive"
    )

    fun initialize(prepared: String): String {
        route = null
        return runCatching {
            val port = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
            val nonce = randomToken()
            val password = randomToken()
            val yaml = Mobilecore.prepareConcordResourceRoute(prepared, port.toLong(), nonce, password)
            route = Route(port, "lgclash-resource-$nonce", password)
            yaml
        }.getOrDefault(prepared)
    }

    fun reset() {
        route = null
    }

    fun download(folder: File, ipUrl: String, siteUrl: String, verifyHashes: Boolean) {
        val active = route ?: throw unavailable()
        try {
            checkListener(active)
            val mode = ConcordHost.request("config.general").optString("mode")
            if (mode != "global" && mode != "rule") throw unavailable()
            val state = ConcordHost.request("proxy.groups")
            val leaf = selectedProxy(state) ?: throw unavailable()
            val resourceGroup = group(state, active.group) ?: throw unavailable()
            if (!resourceGroup.optBoolean("hidden") || !contains(resourceGroup.optJSONArray("all"), leaf)) {
                throw unavailable()
            }
            select(active, leaf)
            val verified = group(ConcordHost.request("proxy.groups"), active.group)
            if (verified?.optString("now") != leaf) throw unavailable()
        } catch (_: Exception) {
            runCatching { select(active, "") }
            throw unavailable()
        }
        try {
            Mobilecore.downloadConcordGeoData(
                folder.absolutePath, ipUrl, siteUrl, verifyHashes, active.port.toLong(), active.password
            )
        } finally {
            runCatching { select(active, "") }
        }
    }

    // A port reservation is released before Concord binds. Check the core's
    // listener state before sending authentication or a destination to it.
    private fun checkListener(active: Route) {
        val received = CountDownLatch(1)
        var ready = false
        ConcordHost.watch("engine.state") { state ->
            if (received.count != 0L) {
                val faults = state.optJSONArray("faults")
                val failed = (0 until (faults?.length() ?: 0)).any { index ->
                    faults?.optJSONObject(index)?.optString("name") == active.group
                }
                ready = state.optString("state") == "running" && !failed
                received.countDown()
            }
        }.use {
            if (!received.await(5, TimeUnit.SECONDS) || !ready) throw unavailable()
        }
    }

    private fun selectedProxy(state: JSONObject): String? {
        val nodes = state.getJSONArray("nodes")
        val groups = state.getJSONArray("groups")
        var current = "GLOBAL"
        val seen = mutableSetOf<String>()
        while (seen.add(current)) {
            val group = group(state, current)
            if (group == null) {
                for (index in 0 until nodes.length()) {
                    val node = nodes.getJSONObject(index)
                    if (node.optString("name") == current && node.optString("type").lowercase() in proxyTypes) {
                        return current
                    }
                }
                return null
            }
            val next = group.optString("now")
            if (next.isEmpty() || !contains(group.optJSONArray("all"), next)) return null
            current = next
            if (seen.size > groups.length()) return null
        }
        return null
    }

    private fun group(state: JSONObject, name: String): JSONObject? {
        val groups = state.getJSONArray("groups")
        for (index in 0 until groups.length()) {
            val group = groups.getJSONObject(index)
            if (group.optString("name") == name) return group
        }
        return null
    }

    private fun contains(items: JSONArray?, name: String): Boolean =
        items != null && (0 until items.length()).any { items.optString(it) == name }

    private fun select(active: Route, leaf: String) {
        ConcordHost.request("proxy.select", JSONObject().put("group", active.group).put("proxy", leaf))
    }

    private fun randomToken() = UUID.randomUUID().toString().replace("-", "")

    private fun unavailable() = ProxyError(resourceDownloadMessage("geo:proxy"))
}
