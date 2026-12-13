package com.liquidglassproxy.client

import org.json.JSONArray
import org.json.JSONObject
import java.io.Closeable
import java.util.UUID

internal object ConcordTests {
    private data class Run(
        val id: String, val count: Int, val results: JSONArray = JSONArray(),
        var finished: Boolean = false, var connection: Closeable? = null
    )

    private var current: Run? = null

    @Synchronized
    fun start(group: String, name: String, timeout: Int): String {
        cancel("")
        val groups = ConcordEngine.groups()
        val match = (0 until groups.length()).map { groups.getJSONObject(it) }
            .firstOrNull { it.optString("name") == group } ?: throw ProxyError("节点不可用，请刷新配置。")
        val options = match.getJSONArray("options")
        val proxies = if (name.isEmpty()) options else {
            if (!options.containsName(name)) throw ProxyError("节点不可用，请刷新配置。")
            JSONArray().put(name)
        }
        if (proxies.length() == 0) throw ProxyError("节点不可用，请刷新配置。")
        val run = Run(UUID.randomUUID().toString(), proxies.length())
        current = run
        val params = JSONObject().put("proxies", proxies).put("timeout", timeout * 1000).put("concurrency", 8)
        run.connection = ConcordHost.watch("delay.run", params) { result ->
            synchronized(this) {
                if (current !== run) return@watch
                when (result.optString("type")) {
                    "done" -> {
                        run.finished = true
                        run.connection?.close()
                        run.connection = null
                    }
                    "result" -> run.results.put(JSONObject().put("name", result.getString("name"))
                        .put("ms", result.getInt("value").coerceAtLeast(0)))
                }
            }
        }
        return run.id
    }

    @Synchronized
    fun progress(id: String): JSONObject {
        val run = current?.takeIf { it.id == id }
        return JSONObject().put("done", run?.finished ?: true).put("total", run?.count ?: 0)
            .put("completed", run?.results?.length() ?: 0).put("results", run?.results ?: JSONArray())
    }

    @Synchronized
    fun cancel(id: String) {
        val run = current ?: return
        if (id.isNotEmpty() && run.id != id) return
        current = null
        run.connection?.let { runCatching { it.close() } }
    }
}
