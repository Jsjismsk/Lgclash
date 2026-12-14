package com.liquidglassproxy.client

import org.json.JSONArray
import org.json.JSONObject

/** The UI polls these bounded, in-memory views of Concord's live streams. */
internal object ConcordLogs {
    private const val LIMIT = 300
    private data class Log(val rows: LinkedHashMap<Long, JSONObject> = linkedMapOf(), var revision: Long = 1)

    private var reading = false
    private var up = 0L
    private var down = 0L
    private val connections = Log()
    private val dns = Log()
    private val dnsOwners = linkedMapOf<Long, Int>()

    @Synchronized
    fun begin() {
        up = 0L
        down = 0L
        clear("normal")
        clear("dns")
        reading = true
    }

    @Synchronized
    fun end() {
        reading = false
        clear("normal")
        clear("dns")
    }

    @Synchronized
    fun traffic(event: JSONObject) {
        if (!reading) return
        up = event.optLong("totalUp")
        down = event.optLong("totalDown")
    }

    @Synchronized
    fun stats() = JSONObject().put("upTotal", up).put("downTotal", down)

    @Synchronized
    fun clear(kind: String) {
        val log = if (kind == "dns") dns else connections
        if (kind == "dns") dnsOwners.clear()
        log.rows.clear()
        log.revision++
    }

    @Synchronized
    fun snapshot(kind: String, revision: Long): JSONObject {
        val log = if (kind == "dns") dns else connections
        return JSONObject().put("running", reading).put("revision", log.revision)
            .put("normalCount", connections.rows.size).put("dnsCount", dns.rows.size).apply {
                if (revision != log.revision) put("items", JSONArray(log.rows.values.toList().asReversed()))
            }
    }

    private fun put(log: Log, id: Long, entry: JSONObject) {
        if (id <= 0L) return
        log.rows[id] = entry
        if (log.rows.size > LIMIT) log.rows.remove(log.rows.keys.first())
        log.revision++
    }

    private fun each(array: JSONArray?, read: (JSONObject) -> Unit) {
        if (array != null) for (i in 0 until array.length()) array.optJSONObject(i)?.let(read)
    }

    @Synchronized
    fun connection(event: JSONObject) {
        if (!reading) return
        val opened = event.optJSONArray("opened") ?: event.optJSONArray("connections")
        each(opened) {
            val id = it.optLong("id")
            val startedAt = it.optLong("start")
            val host = it.optString("host")
            val destinationIp = it.optString("destinationIp")
            val destinationPort = it.optInt("destinationPort")
            val failure = it.optJSONObject("failure")
            val row = JSONObject().put("id", id.toString()).put("time", startedAt)
                .put("host", host.ifBlank { destinationIp })
                .put("source", socket(it.optString("sourceIp"), it.optInt("sourcePort")))
                .put("destination", socket(destinationIp.ifBlank { host }, destinationPort))
                .put("destinationPort", destinationPort.takeIf { port -> port > 0 })
                .put("remoteDestination", (it.opt("remoteDestination") as? String)?.takeIf(String::isNotBlank))
                .put("network", it.optString("network").uppercase())
                .put("rule", it.optString("rule"))
                .put("ruleDetail", (it.opt("rulePayload") as? String)?.takeIf(String::isNotBlank))
                .put("ruleIndex", it.optInt("ruleIndex", -1).takeIf { index -> index >= 0 })
                .put("chains", it.optJSONArray("chains") ?: JSONArray())
                .put("status", if (failure != null) "failed" else "active")
                .put("upload", it.optLong("upload")).put("download", it.optLong("download"))
            if (failure != null) {
                row.put("failureKind", (failure.opt("kind") as? String)?.takeIf(String::isNotBlank))
                row.put("failureMessage", (failure.opt("message") as? String)?.takeIf(String::isNotBlank))
                // Concord stamps a failed connection after the dial returns.
                val acceptedAt = it.optJSONObject("timing")?.optLong("accepted") ?: 0L
                row.put("attemptDuration", connectionAttemptDuration(acceptedAt, startedAt))
            }
            val uid = it.optInt("uid")
            if (uid > 0) {
                row.put("uid", uid)
                correlateDns(it.optJSONArray("dnsQueries"), uid)
            }
            put(connections, id, row)
        }
        each(event.optJSONArray("counters")) {
            connections.rows[it.optLong("id")]?.apply {
                put("upload", it.optLong("upload"))
                put("download", it.optLong("download"))
                connections.revision++
            }
        }
        each(event.optJSONArray("ended")) {
            connections.rows[it.optLong("id")]?.apply {
                val reason = it.optString("reason")
                put("status", if (reason in failureReasons) "failed" else "closed")
                put("endReason", reason.takeIf(String::isNotBlank))
                put("endMessage", (it.opt("message") as? String)?.takeIf(String::isNotBlank))
                val startedAt = optLong("time")
                val endedAt = it.optLong("endedAt")
                if (reason != "failed" && startedAt > 0 && endedAt >= startedAt) {
                    put("duration", endedAt - startedAt)
                }
                connections.revision++
            }
        }
    }

    @Synchronized
    fun dns(event: JSONObject) {
        val initiator = event.optString("initiator")
        if (!reading || initiator !in observedDns) return
        val id = event.optLong("id")
        val row = JSONObject().put("id", id.toString()).put("time", event.optLong("time"))
            .put("host", event.getString("domain")).put("queryType", event.getString("type"))
            .put("initiator", initiator)
            .put("status", event.optString("rcode").ifBlank { "SERVFAIL" })
            .put("duration", event.optLong("delay")).put("answers", event.optJSONArray("answers") ?: JSONArray())
        dnsOwners[id]?.takeIf { it > 0 }?.let { row.put("uid", it) }
        put(dns, id, row)
    }

    // The core links actual query ids to flows that used their answers.
    // A cached answer may be used by different apps, so clear ambiguous UIDs.
    private fun correlateDns(queries: JSONArray?, uid: Int) {
        if (queries == null) return
        for (index in 0 until queries.length()) {
            val id = queries.optLong(index)
            if (id <= 0) continue
            val existing = dnsOwners[id]
            val next = if (existing == null || existing == uid) uid else 0
            if (next == existing) continue
            dnsOwners[id] = next
            if (dnsOwners.size > LIMIT * 2) dnsOwners.remove(dnsOwners.keys.first())
            dns.rows[id]?.apply {
                if (next == 0) remove("uid") else put("uid", next)
                dns.revision++
            }
        }
    }

    private fun socket(host: String, port: Int): String {
        if (host.isBlank() || port == 0) return host
        return if (':' in host && !host.startsWith('[')) "[$host]:$port" else "$host:$port"
    }

    private val failureReasons = setOf("failed", "timeout", "reset", "error")
    private val observedDns = setOf("app", "rule", "direct")
}

internal fun connectionAttemptDuration(acceptedAt: Long, failedAt: Long): Long? =
    if (acceptedAt > 0 && failedAt > acceptedAt) failedAt - acceptedAt else null
