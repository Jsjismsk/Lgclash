package com.liquidglassproxy.client

import android.content.Context
import android.os.SystemClock
import android.util.AtomicFile
import mobilecore.Mobilecore
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import java.util.UUID
import java.util.zip.GZIPInputStream
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLException

internal class ProxyError(message: String) : Exception(message)

// Each import is staged separately. Only the small, atomically written pointer selects
// a profile, so a failed download or validation never overwrites the active profile.
internal class ProfileStore(context: Context) {
    private val assets = context.assets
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
        } catch (_: UnknownHostException) {
            throw ProxyError("无法解析订阅域名，请检查网络和 DNS 设置。")
        } catch (_: SocketTimeoutException) {
            throw ProxyError("连接订阅服务器超时，请稍后重试或切换网络。")
        } catch (_: SSLException) {
            throw ProxyError("订阅服务器的 HTTPS 安全连接失败，请检查证书和设备时间。")
        } catch (_: ConnectException) {
            throw ProxyError("无法连接订阅服务器，请检查端口和网络。")
        } catch (_: Exception) {
            throw ProxyError("下载失败，请检查网络和订阅链接。")
        }
        val candidate = File(root, UUID.randomUUID().toString())
        val home = File(candidate, "core")
        val previous = active
        try {
            check(home.mkdirs())
            installGeoData(home)
            val groups = try {
                JSONArray(Mobilecore.validate(yaml, home.absolutePath))
            } catch (_: Exception) {
                throw ProxyError("配置已下载，但 Mihomo 校验失败。请检查 YAML 格式、节点、规则和外部资源。")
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

    fun testDelay(group: String, name: String): String {
        val folder = active ?: throw ProxyError("请先导入配置。")
        return Mobilecore.startDelayTest(
            File(folder, "config.yaml").readText(),
            File(folder, "core").absolutePath,
            group, name, selections.toString()
        )
    }

    fun start(fd: Int, protector: mobilecore.Protector) {
        val folder = active ?: throw ProxyError("请先导入配置。")
        val home = File(folder, "core")
        installGeoData(home)
        Mobilecore.start(
            File(folder, "config.yaml").readText(),
            home.absolutePath,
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

    // ParseRawConfig eagerly fetches missing databases, before the VPN can
    // connect. Seed each staged profile before validation and support upgrades.
    private fun installGeoData(home: File) {
        for (name in listOf("GeoSite.dat", "Country.mmdb")) {
            val file = File(home, name)
            if (file.isFile) continue
            if (name == "Country.mmdb" && File(home, "geoip.metadb").isFile) continue
            val target = AtomicFile(file)
            try {
                val out = target.startWrite()
                try {
                    // Android's resource merger strips the .gz suffix and
                    // inflates the data. The .gzip assets stay byte-for-byte intact.
                    assets.open("geo/$name.gzip").use { source ->
                        GZIPInputStream(source).use { it.copyTo(out) }
                    }
                    target.finishWrite(out)
                } catch (error: Exception) {
                    target.failWrite(out)
                    throw error
                }
            } catch (_: IOException) {
                throw ProxyError("无法写入内置分流数据库，请检查可用存储空间。")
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
        // The WebView normalizes the first URL. Refreshes from older app
        // versions and redirect targets may still contain Unicode paths.
        val url = try { URL(URL(value.trim()).toURI().toASCIIString()) } catch (_: Exception) { null }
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
                connection.connectTimeout = 15_000
                connection.readTimeout = 15_000
                connection.instanceFollowRedirects = false
                connection.useCaches = false
                connection.setRequestProperty("User-Agent", "mihomo/1.19.35")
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
                if (yaml.trimStart().startsWith("<")) {
                    throw ProxyError("服务器返回了网页，请检查订阅链接是否有效。")
                }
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
