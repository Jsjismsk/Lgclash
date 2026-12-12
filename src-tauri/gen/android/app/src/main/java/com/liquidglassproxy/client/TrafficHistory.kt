package com.liquidglassproxy.client

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

// Owned by the VPN worker. Only daily byte counters are persisted. No
// domains, apps or destinations ever enter the usage history.
internal class TrafficHistory(context: Context) {
    private val prefs = context.getSharedPreferences("usage", Context.MODE_PRIVATE)
    private val format = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT)
    private var up = 0L
    private var down = 0L

    fun start() {
        up = 0
        down = 0
    }

    fun record(totals: JSONObject) {
        val newUp = totals.optLong("upTotal", 0)
        val newDown = totals.optLong("downTotal", 0)
        val sent = (newUp - up).coerceAtLeast(0)
        val received = (newDown - down).coerceAtLeast(0)
        up = newUp
        down = newDown
        if (sent == 0L && received == 0L) return
        format.timeZone = TimeZone.getDefault()
        val key = format.format(java.util.Date())
        val edit = prefs.edit()
            .putLong("u$key", prefs.getLong("u$key", 0) + sent)
            .putLong("d$key", prefs.getLong("d$key", 0) + received)
        if (!prefs.contains("u$key")) {
            val keep = dates().toSet()
            for (k in prefs.all.keys) if (k.drop(1) !in keep) edit.remove(k)
        }
        edit.apply()
    }

    private fun dates(): List<String> {
        val now = Calendar.getInstance()
        format.timeZone = TimeZone.getDefault()
        now.add(Calendar.DAY_OF_YEAR, -29)
        return List(30) {
            format.format(now.time).also { now.add(Calendar.DAY_OF_YEAR, 1) }
        }
    }

    fun list(clear: Boolean): JSONArray {
        // Keep the live session baseline when clearing so an ongoing
        // connection cannot re-add its earlier bytes at the next sample.
        val days = dates()
        if (clear) prefs.edit().clear().apply()
        else {
            val stale = prefs.all.keys.filter { it.drop(1) !in days }
            if (stale.isNotEmpty()) prefs.edit().also { edit -> stale.forEach { edit.remove(it) } }.apply()
        }
        return JSONArray(days.map { day ->
            JSONObject().put("date", day).put("up", prefs.getLong("u$day", 0))
                .put("down", prefs.getLong("d$day", 0))
        })
    }
}
