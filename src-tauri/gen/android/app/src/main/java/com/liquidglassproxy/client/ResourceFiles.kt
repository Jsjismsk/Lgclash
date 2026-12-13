package com.liquidglassproxy.client

import android.content.Context
import android.os.SystemClock
import android.system.ErrnoException
import android.system.Os
import android.util.AtomicFile
import app.tauri.plugin.JSObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.io.OutputStream
import java.net.URL
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.util.UUID
import java.util.zip.GZIPInputStream
import javax.net.ssl.HttpsURLConnection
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
    private const val MAX_BYTES = 64 * 1024 * 1024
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
            for (name in databases) {
                val asset = if (source == "loyal" && name == "GeoSite.dat") "LoyalGeoSite.dat" else name
                val key = if (name == "GeoIP.dat") "ipUrl" else "siteUrl"
                val url = if (custom) secureUrl(options.getString(key)).toString()
                    else "${releases.getValue(source)}/${name.lowercase()}"
                info.put(key, url)
                val hash = MessageDigest.getInstance("SHA-256")
                File(folder, name).outputStream().use { file ->
                    val out = DigestOutputStream(file, hash)
                    if (online) download(url, out, MAX_BYTES)
                    else GZIPInputStream(context.assets.open("geo/$asset.gzip")).use { it.copyTo(out) }
                    file.fd.sync()
                }
                if (!custom) {
                    val expected = if (online) checksum(url) else bundled.getValue(asset)
                    check(hash.digest().joinToString("") { "%02x".format(it) } == expected)
                }
            }
            if (online) Mobilecore.validateGeoData(folder.absolutePath)
            info.put("date", if (online) System.currentTimeMillis() else 0L)
            File(folder, "source.json").writeText(info.toString())
            return folder
        } catch (_: Exception) {
            folder.deleteRecursively()
            throw ProxyError("资源下载或校验失败，请检查链接和文件格式。")
        }
    }

    private fun checksum(url: String): String {
        val out = ByteArrayOutputStream()
        download("$url.sha256sum", out, 1024)
        return out.toString("UTF-8").trim().take(64).lowercase()
    }

    private fun secureUrl(text: String): URL {
        val url = URL(text.trim())
        require(url.protocol == "https" && url.host.isNotBlank() && url.userInfo == null)
        return url
    }

    private fun download(text: String, out: OutputStream, limit: Int) {
        var url = secureUrl(text)
        val deadline = SystemClock.elapsedRealtime() + 90_000
        repeat(6) {
            check(SystemClock.elapsedRealtime() < deadline)
            val connection = url.openConnection() as HttpsURLConnection
            try {
                connection.connectTimeout = 15_000
                connection.readTimeout = 20_000
                connection.instanceFollowRedirects = false
                connection.useCaches = false
                val status = connection.responseCode
                if (status in setOf(301, 302, 303, 307, 308)) {
                    url = secureUrl(URL(url, checkNotNull(connection.getHeaderField("Location"))).toString())
                    return@repeat
                }
                check(status == 200 && connection.contentLengthLong <= limit)
                connection.inputStream.use { input -> copyBounded(input, out, deadline, limit) }
                return
            } finally {
                connection.disconnect()
            }
        }
        error("Too many redirects")
    }

    private fun copyBounded(input: InputStream, out: OutputStream, deadline: Long, limit: Int) {
        val chunk = ByteArray(65536)
        var total = 0
        while (true) {
            check(SystemClock.elapsedRealtime() < deadline)
            val n = input.read(chunk)
            if (n < 0) break
            total += n
            check(total <= limit)
            out.write(chunk, 0, n)
        }
        check(total > 0)
    }
}
