package com.liquidglassproxy.client

import android.content.Context
import android.os.SystemClock
import android.util.AtomicFile
import mobilecore.Mobilecore
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URL
import java.util.UUID
import javax.net.ssl.HttpsURLConnection

internal class ProxyError(message: String) : Exception(message)

// Each import is staged separately. Only the small, atomically written pointer selects
// a profile, so a failed download or validation never overwrites the active profile.
internal class ProfileStore(context: Context) {
    private val root = File(context.noBackupFilesDir, "profiles").apply { mkdirs() }
    private val pointer = AtomicFile(File(root, "current.json"))
    private var settings = try {
        JSONObject(pointer.readFully().toString(Charsets.UTF_8))
    } catch (_: java.io.FileNotFoundException) {
        JSONObject()
    }

    private val active: File?
        get() = settings.optString("id").takeIf { it.isNotEmpty() }?.let { File(root, it) }

    val profile: JSONObject?
        get() = settings.optJSONObject("profile")
    val mode: String
        get() = settings.optString("mode", "rule")
    private val selections: JSONObject
        get() = settings.optJSONObject("selections") ?: JSONObject()

    init {
        root.listFiles()?.filter { it.isDirectory && it != active }?.forEach { it.deleteRecursively() }
    }

    fun refresh() {
        val source = settings.optString("source")
        if (source.isEmpty()) throw ProxyError("请先导入配置。")
        download(source)
    }

    fun download(source: String) {
        val url = secureUrl(source)
        val yaml = try {
            fetchYaml(url)
        } catch (error: ProxyError) {
            throw error
        } catch (_: Exception) {
            throw ProxyError("下载失败，请检查网络和订阅链接。")
        }
        val candidate = File(root, UUID.randomUUID().toString())
        val home = File(candidate, "core")
        val previous = active
        try {
            check(home.mkdirs())
            val groups = try {
                JSONArray(Mobilecore.validate(yaml, home.absolutePath))
            } catch (_: Exception) {
                throw ProxyError("配置校验失败，请使用完整的 Mihomo YAML 配置并检查规则和节点。")
            }
            File(candidate, "config.yaml").writeText(yaml)
            File(candidate, "groups.json").writeText(groups.toString())
            val meta = JSONObject().put("name", url.host).put("updatedAt", System.currentTimeMillis())
            // The source may contain credentials. Only expose meta to the WebView.
            val next = JSONObject().put("mode", mode).put("id", candidate.name)
                .put("source", url.toString()).put("profile", meta)
            if (settings.optString("source") == url.toString()) next.put("selections", selections)
            persist(next)
        } finally {
            if (active != candidate) candidate.deleteRecursively()
        }
        previous?.deleteRecursively()
    }

    fun remove() {
        val previous = active
        persist(JSONObject().put("mode", mode))
        previous?.deleteRecursively()
    }

    fun updateMode(value: String) = persist(JSONObject(settings.toString()).put("mode", value))

    fun select(group: String, name: String) {
        val updated = JSONObject(selections.toString()).put(group, name)
        persist(JSONObject(settings.toString()).put("selections", updated))
    }

    fun groups(): JSONArray {
        val folder = active ?: return JSONArray()
        val items = JSONArray(AtomicFile(File(folder, "groups.json")).readFully().toString(Charsets.UTF_8))
        for (i in 0 until items.length()) {
            val item = items.getJSONObject(i)
            val preferred = selections.optString(item.getString("name"))
            if (preferred.isNotEmpty() && item.getJSONArray("options").containsName(preferred)) {
                item.put("selected", preferred)
            }
        }
        return items
    }

    fun start(fd: Int, protector: mobilecore.Protector) {
        val folder = active ?: throw ProxyError("请先导入配置。")
        Mobilecore.start(
            File(folder, "config.yaml").readText(),
            File(folder, "core").absolutePath,
            fd.toLong(), protector, mode
        )
        // Remote providers populate their options only after the core starts.
        // Keep these choices available on the next offline launch.
        val groups = Mobilecore.groups()
        val cache = AtomicFile(File(folder, "groups.json"))
        try {
            if (cache.readFully().toString(Charsets.UTF_8) != groups) cache.replace(groups)
        } catch (_: java.io.IOException) {
            // A failure to update this optional cache should leave the tunnel usable.
        }
        val saved = selections
        if (saved.length() == 0) return
        val items = JSONArray(groups)
        for (i in 0 until items.length()) {
            val item = items.getJSONObject(i)
            val group = item.getString("name")
            val choice = saved.optString(group)
            if (choice.isNotEmpty() && item.getJSONArray("options").containsName(choice)) {
                Mobilecore.selectProxy(group, choice)
            }
        }
    }

    private fun persist(replacement: JSONObject) {
        pointer.replace(replacement.toString())
        settings = replacement
    }

    private fun AtomicFile.replace(data: String) {
        val out = startWrite()
        try {
            out.write(data.toByteArray())
            finishWrite(out)
        } catch (error: Exception) {
            failWrite(out)
            throw error
        }
    }

    private fun secureUrl(value: String): URL {
        val url = try { URL(value.trim()) } catch (_: Exception) { null }
        if (url == null || url.protocol != "https" || url.host.isBlank() || url.userInfo != null) {
            throw ProxyError("请输入有效的 HTTPS 订阅链接。")
        }
        return url
    }

    private fun fetchYaml(source: URL): String {
        var url = source
        val deadline = SystemClock.elapsedRealtime() + 30_000
        val limit = 4 * 1024 * 1024
        repeat(5) {
            if (SystemClock.elapsedRealtime() >= deadline) throw ProxyError("下载配置超时。")
            val connection = url.openConnection() as HttpsURLConnection
            try {
                connection.connectTimeout = 10_000
                connection.readTimeout = 10_000
                connection.instanceFollowRedirects = false
                connection.useCaches = false
                connection.setRequestProperty("User-Agent", "mihomo/LiquidGlassProxy")
                val status = connection.responseCode
                if (status in setOf(301, 302, 303, 307, 308)) {
                    val location = connection.getHeaderField("Location") ?: throw ProxyError("重定向地址无效。")
                    url = secureUrl(URL(url, location).toString())
                    return@repeat
                }
                if (status !in 200..299) throw ProxyError("下载配置失败，服务器返回 HTTP $status。")
                if (connection.contentLength > limit) throw ProxyError("配置文件超过 4 MB。")
                val data = ByteArrayOutputStream()
                connection.inputStream.use { stream ->
                    val chunk = ByteArray(8192)
                    while (true) {
                        if (SystemClock.elapsedRealtime() >= deadline) throw ProxyError("下载配置超时。")
                        val count = stream.read(chunk)
                        if (count < 0) break
                        if (data.size() + count > limit) throw ProxyError("配置文件超过 4 MB。")
                        data.write(chunk, 0, count)
                    }
                }
                val yaml = data.toString("UTF-8").removePrefix("\uFEFF")
                if (yaml.isBlank()) throw ProxyError("服务器返回的配置为空。")
                return yaml
            } finally {
                connection.disconnect()
            }
        }
        throw ProxyError("订阅链接重定向次数过多。")
    }
}

internal fun JSONArray.containsName(name: String): Boolean =
    (0 until length()).any { getString(it) == name }
