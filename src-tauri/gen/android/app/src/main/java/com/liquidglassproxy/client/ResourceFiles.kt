package com.liquidglassproxy.client

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.InputStream
import java.security.MessageDigest
import java.util.zip.GZIPInputStream
import org.json.JSONArray
import org.json.JSONObject

internal object ResourceFiles {
    private val bundled = mapOf(
        "Country.mmdb" to "83d74f5ddede7aa8a842e4025318f5428e06db969593a9210b92c80b17c09c1d",
        "GeoSite.dat" to "abd006f37ee36c8fb3c3ea0b6ca1c5770a641798c1e38775cf5886942ed43d7f"
    )

    private fun digest(input: InputStream): String {
        val hash = MessageDigest.getInstance("SHA-256")
        val bytes = ByteArray(65536)
        while (true) {
            val size = input.read(bytes)
            if (size < 0) break
            hash.update(bytes, 0, size)
        }
        return hash.digest().joinToString("") { "%02x".format(it) }
    }

    fun list(home: File?): JSONArray = JSONArray(bundled.map { (name, expected) ->
        val file = home?.let { File(it, name) }
        val installed = file?.isFile == true
        val matches = installed && runCatching { file!!.inputStream().use(::digest) == expected }.getOrDefault(false)
        JSONObject().put("name", name).put("installed", installed)
            .put("matches", matches).put("size", file?.length() ?: 0)
            .put("date", file?.lastModified() ?: 0)
    })

    fun restore(context: Context, home: File?, name: String) {
        val expected = bundled[name] ?: throw ProxyError("未知资源。")
        if (home == null) throw ProxyError("请先导入配置。")
        val dest = AtomicFile(File(home, name))
        val stream = dest.startWrite()
        try {
            val hash = MessageDigest.getInstance("SHA-256")
            GZIPInputStream(context.assets.open("geo/$name.gzip")).use { source ->
                java.security.DigestInputStream(source, hash).copyTo(stream)
            }
            check(hash.digest().joinToString("") { "%02x".format(it) } == expected)
            dest.finishWrite(stream)
        } catch (_: Exception) {
            dest.failWrite(stream)
            throw ProxyError("无法恢复内置资源。")
        }
    }
}
