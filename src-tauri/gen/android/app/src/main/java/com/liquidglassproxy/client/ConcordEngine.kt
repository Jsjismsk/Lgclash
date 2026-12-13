package com.liquidglassproxy.client

import android.content.Context
import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.util.AtomicFile
import mobilecore.Mobilecore
import org.json.JSONArray
import org.json.JSONObject
import java.io.Closeable
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream

// Concord owns the live network session. The existing profile helper only
// converts subscription text and calculates the app's Android network policy.
internal object ConcordEngine {
    private lateinit var home: File
    private var running = false
    private var configured = false
    private var resourceRevision: String? = null
    private val streams = mutableListOf<Closeable>()
    val resourceHome: File get() = home

    fun initialize(context: Context) {
        if (::home.isInitialized) return
        val directory = File(context.noBackupFilesDir, "concord")
        check(directory.isDirectory || directory.mkdirs())
        ConcordHost.initialize(directory)
        home = directory
    }

    private inline fun <T> withProfile(yaml: String, run: (JSONObject) -> T): T {
        val file = File.createTempFile("profile-", ".yaml", home)
        try {
            file.writeText(yaml)
            return run(JSONObject().put("path", file.absolutePath))
        } finally {
            file.delete()
        }
    }

    private fun prepared(yaml: String, options: String, mode: String): String =
        Mobilecore.prepareConcordProfile(yaml, options, mode)

    fun validate(yaml: String, options: String?): String =
        withProfile(prepared(yaml, options ?: "{}", "rule")) { profile ->
            val params = JSONObject().put("profile", profile)
            val result = ConcordHost.request("config.validate", params)
            if (result.optJSONArray("issues")?.length() != 0) throw SubscriptionValidationError()
            val config = ConcordHost.request("config.read", params).getJSONObject("config")
            val proxies = config.optJSONArray("proxies")
            if (proxies != null && proxies.length() > 0 && (config.optJSONObject("proxy-providers")?.length() ?: 0) == 0) {
                val nodes = ConcordHost.request("validate.proxies", JSONObject().put("proxies", proxies))
                if (nodes.getJSONArray("issues").length() == proxies.length()) throw SubscriptionValidationError()
            }
            profileGroups(config).toString()
        }

    fun start(
        context: Context,
        service: VpnService,
        yaml: String,
        options: String,
        network: JSONObject,
        mode: String,
        selection: JSONObject,
        plan: JSONObject,
        establish: () -> ParcelFileDescriptor
    ) {
        initialize(context)
        try {
            installGeoData(context)
            val profileYaml = ConcordResourceRoute.initialize(prepared(yaml, options, mode))
            val descriptor = establish()
            ConcordHost.setVpnService(service)
            apply(profileYaml, selection, network.getInt("timeout"))
            ConcordHost.request("traffic.reset")
            ConcordLogs.begin()
            beginStreams()
            if (plan.getBoolean("tunEnabled")) {
                val addresses = JSONArray().put("${plan.getString("address")}/${plan.getInt("prefix")}")
                val servers = JSONArray()
                if (plan.getBoolean("ipv6")) addresses.put("${plan.getString("address6")}/${plan.getInt("prefix6")}")
                if (plan.getBoolean("dnsEnabled")) servers.put(plan.getString("dns"))
                if (plan.getBoolean("dnsEnabled") && plan.getBoolean("dnsIpv6")) servers.put(plan.getString("dns6"))
                if (plan.getBoolean("dnsEnabled") && network.optBoolean("dnsHijack")) servers.put("0.0.0.0")
                val params = JSONObject().put("mtu", plan.getInt("mtu")).put("address", addresses).put("dns", servers)
                val congestion = network.optString("congestionControl")
                if (congestion.isNotEmpty()) params.put("congestionController", congestion)
                val handle = ConcordHost.adoptTun(descriptor)
                params.put("source", JSONObject().put("kind", "inherited").put("handle", handle))
                ConcordHost.request("tun.start", params)
            } else {
                ConcordHost.request("engine.start")
            }
            requireStarted(plan.getBoolean("systemProxy"))
            running = true
        } catch (error: Exception) {
            stop()
            if (error is ProxyError) throw error
            throw ProxyError("Concord 启动失败，请检查配置和系统 VPN 权限。")
        }
    }

    private fun apply(yaml: String, selection: JSONObject, timeout: Int) {
        // With no profile parameter, Concord reads the full file from home.
        // Its selective profile overlay only imports the proxies and rules.
        val file = AtomicFile(File(home, "config.yaml"))
        val output = file.startWrite()
        try {
            output.write(yaml.toByteArray())
            file.finishWrite(output)
        } catch (error: Exception) {
            file.failWrite(output)
            throw error
        }
        ConcordHost.request("config.apply", JSONObject().put("selection", selection)
            .put("options", JSONObject().put("mitmCapture", false)
                .put("delayTestTimeout", timeout * 1000).put("testUrl", TEST_URL)))
        configured = true
    }

    private fun requireStarted(systemProxy: Boolean) {
        val received = CountDownLatch(1)
        var accepted = false
        ConcordHost.watch("engine.state") { state ->
            if (received.count == 0L) return@watch
            val faults = (state.optJSONArray("faults") ?: JSONArray()).objects()
            accepted = state.optString("state") == "running" && faults.none {
                val service = it.optString("service")
                service == "tun" || service == "dns" || (systemProxy && service == "mixed")
            }
            received.countDown()
        }.use {
            if (!received.await(5, TimeUnit.SECONDS) || !accepted) {
                throw ProxyError("Concord 接管失败，请检查 TUN 参数、系统代理端口和 DNS 设置。")
            }
        }
    }

    private fun installGeoData(context: Context) {
        val nextRevision = ResourceFiles.install(context, home)
        if (resourceRevision != null && resourceRevision != nextRevision) {
            // A stopped Concord runtime still owns its GeoSite matchers. An
            // empty ruleset lets the next configuration read the new database.
            apply("dns: {enable: false}\nrules:\n  - MATCH,REJECT\n", JSONObject(), 5)
        }
        resourceRevision = nextRevision
        val country = File(home, "Country.mmdb")
        if (!country.isFile) {
            val file = AtomicFile(country)
            val output = file.startWrite()
            try {
                GZIPInputStream(context.assets.open("geo/Country.mmdb.gzip")).use { it.copyTo(output) }
                file.finishWrite(output)
            } catch (error: Exception) {
                file.failWrite(output)
                throw error
            }
        }
    }

    fun applyForDelay(context: Context, yaml: String, options: String, selection: JSONObject, timeout: Int) {
        check(!running)
        initialize(context)
        installGeoData(context)
        val offlineOptions = JSONObject(options).put("systemProxy", false).put("tunEnabled", true)
        apply(prepared(yaml, offlineOptions.toString(), "rule"), selection, timeout)
    }

    private fun beginStreams() {
        streams += ConcordHost.watch("traffic.watch", JSONObject().put("intervalMs", 500)) { ConcordLogs.traffic(it) }
        streams += ConcordHost.watch("connection.watch") { ConcordLogs.connection(it) }
        streams += ConcordHost.watch("dns.watch") { ConcordLogs.dns(it) }
    }

    fun stop() {
        if (!::home.isInitialized) return
        ConcordTests.cancel("")
        for (stream in streams) runCatching { stream.close() }
        streams.clear()
        if (configured) {
            runCatching { ConcordHost.request("tun.stop") }
            runCatching { ConcordHost.request("engine.stop") }
            configured = false
        }
        ConcordResourceRoute.reset()
        ConcordHost.setVpnService(null)
        ConcordLogs.end()
        running = false
    }

    fun groups(): JSONArray {
        if (!configured) return JSONArray()
        val state = ConcordHost.request("proxy.groups")
        val nodes = state.getJSONArray("nodes").objects().associate { it.getString("name") to it.getString("type") }
        val groups = state.getJSONArray("groups").objects().filterNot { it.optBoolean("hidden") }
        val types = nodes + groups.associate { it.getString("name") to it.getString("type") }
        return JSONArray(groups.map { group ->
            val name = group.getString("name")
            val kind = group.getString("type")
            val items = group.optJSONArray("all") ?: JSONArray()
            groupSummary(name, kind, items, group.optString("now"), group.optString("icon"), types)
        })
    }

    fun select(group: String, name: String) {
        ConcordHost.request("proxy.select", JSONObject().put("group", group).put("proxy", name))
    }

    fun changeMode(mode: String) {
        ConcordHost.request("config.patch", JSONObject().put("mode", mode))
    }
}

private const val TEST_URL = "https://www.gstatic.com/generate_204"

private fun JSONArray.objects(): List<JSONObject> = List(length()) { getJSONObject(it) }

private fun groupSummary(
    name: String, type: String, options: JSONArray, selected: String, icon: String,
    types: Map<String, String>
): JSONObject {
    val byName = JSONObject()
    for (index in 0 until options.length()) {
        val node = options.optString(index)
        types[node]?.let { byName.put(node, it) }
    }
    val manual = type.equals("Selector", true) || type.equals("select", true)
    return JSONObject().put("name", name).put("options", options).put("selected", selected)
        .put("type", if (manual) "Selector" else type).put("selectable", manual)
        .put("icon", icon).put("types", byName)
}

private fun profileGroups(config: JSONObject): JSONArray {
    val nodes = (config.optJSONArray("proxies") ?: JSONArray()).objects()
    val groups = (config.optJSONArray("proxy-groups") ?: JSONArray()).objects()
    val types = (nodes + groups).associate { it.getString("name") to it.getString("type") }
    val summaries = groups.map { group ->
        val items = group.optJSONArray("proxies") ?: JSONArray()
        groupSummary(
            group.getString("name"), group.getString("type"), items,
            items.optString(0), group.optString("icon"), types
        )
    }.toMutableList()
    if (groups.none { it.optString("name") == "GLOBAL" }) {
        val names = JSONArray(types.keys.toList())
        summaries.add(groupSummary("GLOBAL", "select", names, names.optString(0), "", types).put("implicit", true))
    }
    return JSONArray(summaries)
}
