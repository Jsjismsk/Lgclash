package com.liquidglassproxy.client

import android.content.Context
import android.system.ErrnoException
import android.system.Os
import android.util.AtomicFile
import app.tauri.plugin.JSObject
import java.io.File
import java.io.FileNotFoundException
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.util.UUID
import java.util.zip.GZIPInputStream
import mobilecore.Mobilecore
import org.json.JSONArray
import org.json.JSONObject

// ProxyRuntime serializes access. Validate each pair before exposing it to any
// profile. A restart sees the candidate, but the disk pointer advances only
// once the core has accepted it, so crash recovery uses the previous pair.
internal object ResourceFiles {
    private val databases = listOf("GeoIP.dat", "GeoSite.dat")
    private val bundled = mapOf(
        "GeoIP.dat" to "51f2d65dc6427334235b09e1477963c087241d25f0c16bbf9da744d1f4b51013",
        "GeoSite.dat" to "abd006f37ee36c8fb3c3ea0b6ca1c5770a641798c1e38775cf5886942ed43d7f",
        "LoyalGeoSite.dat" to "eebe2743c40a65d3197f272c853bfd48cde5a4b86fb40f0d6c55ec3ad46b23cb"
    )
    private val releases = mapOf(
        "meta" to "https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest",
        "loyal" to "https://github.com/Loyalsoldier/v2ray-rules-dat/releases/latest/download"
    )
    private var pending: File? = null

    private fun directory(context: Context) = File(context.noBackupFilesDir, "routing-data")
    private fun index(context: Context) = AtomicFile(File(directory(context), "active"))

    private fun commit(context: Context, folder: File) {
        val pointer = index(context)
        val out = pointer.startWrite()
        try {
            out.write(folder.name.toByteArray())
            pointer.finishWrite(out)
        } catch (e: Exception) {
            pointer.failWrite(out)
            throw e
        }
    }

    private fun active(context: Context): File {
        pending?.let { return it }
        val id = try {
            index(context).readFully().toString(Charsets.UTF_8)
        } catch (_: FileNotFoundException) {
            val first = prepare(context, JSONObject().put("source", "meta"))
            commit(context, first)
            return first
        }
        require(UUID.fromString(id).toString() == id)
        return File(directory(context), id)
    }

    fun list(context: Context): JSObject {
        val folder = active(context)
        val info = JSObject(File(folder, "source.json").readText())
        return info.put("geo", JSONArray(databases.map { name ->
            val file = File(folder, name)
            JSONObject().put("name", name).put("size", file.length())
        }))
    }

    // All files are in the app's private filesystem. Sharing the immutable
    // inodes avoids copying tens of MB for each imported subscription.
    fun install(context: Context, home: File) {
        val folder = active(context)
        if (!home.isDirectory && !home.mkdirs()) throw ProxyError("无法写入分流数据库。")
        for (name in databases) {
            val source = File(folder, name)
            val dest = File(home, name)
            if (dest.isFile && Os.stat(source.path).st_ino == Os.stat(dest.path).st_ino) continue
            val stage = File(home, ".$name.new")
            stage.delete()
            try {
                try {
                    Os.link(source.path, stage.path)
                } catch (_: ErrnoException) {
                    source.copyTo(stage)
                }
                Os.rename(stage.path, dest.path)
            } finally {
                stage.delete()
            }
        }
        // Old versions supplied a separate country-only database.
        File(home, "Country.mmdb").delete()
    }

    fun update(context: Context, options: JSONObject, home: File?, apply: () -> Unit) {
        val previous = active(context)
        val next = prepare(context, options)
        pending = next
        try {
            if (home != null) install(context, home)
            apply()
            commit(context, next)
        } catch (error: Exception) {
            pending = null
            if (home != null) install(context, home)
            next.deleteRecursively()
            throw error
        } finally {
            pending = null
        }
        previous.deleteRecursively()
    }

    private fun prepare(context: Context, options: JSONObject): File {
        val source = options.getString("source")
        val custom = source == "custom"
        require(custom || source in releases)
        val online = custom || options.optBoolean("download")
        val info = JSONObject().put("source", source).put("download", online)
        val folder = File(directory(context), UUID.randomUUID().toString())
        check(folder.mkdirs())
        try {
            val base = releases[source]
            val ipUrl = if (custom) options.getString("ipUrl").trim() else "$base/geoip.dat"
            val siteUrl = if (custom) options.getString("siteUrl").trim() else "$base/geosite.dat"
            info.put("ipUrl", ipUrl).put("siteUrl", siteUrl)
            if (online) {
                // The app is excluded from its own VPN. Delegate the complete
                // pair, including redirects and checksums, to the live core.
                try {
                    Mobilecore.downloadGeoData(folder.absolutePath, ipUrl, siteUrl, !custom)
                } catch (error: Exception) {
                    throw ProxyError(resourceDownloadMessage(error.message))
                }
            } else {
                for (name in databases) {
                    val asset = if (source == "loyal" && name == "GeoSite.dat") "LoyalGeoSite.dat" else name
                    val hash = MessageDigest.getInstance("SHA-256")
                    File(folder, name).outputStream().use { file ->
                        val out = DigestOutputStream(file, hash)
                        GZIPInputStream(context.assets.open("geo/$asset.gzip")).use { it.copyTo(out) }
                        file.fd.sync()
                    }
                    check(hash.digest().joinToString("") { "%02x".format(it) } == bundled.getValue(asset))
                }
            }
            info.put("date", if (online) System.currentTimeMillis() else 0L)
            File(folder, "source.json").writeText(info.toString())
            return folder
        } catch (error: Exception) {
            folder.deleteRecursively()
            if (error is ProxyError) throw error
            throw ProxyError("资源下载或校验失败，请检查链接和文件格式。")
        }
    }
}

// The underlying network error can include signed URLs or proxy credentials.
internal fun resourceDownloadMessage(code: String?): String = when (code) {
    "geo:stopped" -> "在线更新资源前，请先在主页启动代理。"
    "geo:proxy" -> "当前没有可用的代理出口。请切换到全局模式，在 GLOBAL 组选择代理节点。"
    "geo:url" -> "资源链接或重定向无效，请使用 HTTPS 直链。"
    "geo:timeout" -> "通过代理下载资源超时，请切换节点后重试。"
    "geo:tls" -> "资源服务器证书校验失败，请检查链接和系统时间。"
    "geo:checksum" -> "资源 SHA-256 校验失败，已保留原有资源。"
    "geo:format" -> "资源文件格式无效，请检查 GeoIP 和 GeoSite 的 DAT 文件。"
    "geo:size" -> "资源文件为空或超过大小限制。"
    "geo:file" -> "无法写入分流数据库。"
    else -> {
        val status = Regex("geo:http:([1-5][0-9]{2})").matchEntire(code.orEmpty())?.groupValues?.get(1)
        if (status != null) "资源下载失败，服务器返回 HTTP $status。"
        else "通过代理下载资源失败，请检查节点和链接后重试。"
    }
}
