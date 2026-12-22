package com.liquidglassproxy.client

import android.util.Base64
import mobilecore.Mobilecore
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.FilterInputStream
import java.io.InputStream
import java.net.IDN
import java.net.URL
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.util.zip.GZIPInputStream
import java.util.zip.InflaterInputStream

internal const val subscriptionSizeLimit = 4 * 1024 * 1024
private const val fileTooLarge = "配置文件超过 4 MB。"
private const val invalidEncoding = "订阅文件编码无效，请从服务商获取 UTF-8 格式的订阅。"
private const val invalidFormat = "订阅未返回可用的 Clash 配置或节点列表，请检查订阅格式。"

internal fun secureSubscriptionUrl(value: String): URL {
    val url = try {
        val parsed = URL(value.trim())
        require(parsed.protocol == "https" && parsed.userInfo == null && parsed.host.isNotBlank())
        require(parsed.port in -1..65535 && parsed.port != 0)
        val host = parsed.host
        val ascii = if (host.any { it.code > 127 }) IDN.toASCII(host) else host
        val authority = if (parsed.port == -1) ascii else "$ascii:${parsed.port}"
        // Keep existing query escaping intact, including signed URLs.
        URL(URL("https://$authority${parsed.file}" + (parsed.ref?.let { "#$it" } ?: "")).toURI().toASCIIString())
    } catch (_: Exception) {
        throw ProxyError("请输入有效的 HTTPS 订阅链接。")
    }
    return url
}

// Compare HTTP endpoints without URL.equals(), which can resolve names.
internal fun subscriptionIdentity(url: URL): String =
    url.host.lowercase() + ":" + (if (url.port < 0) 443 else url.port) +
        url.path.ifEmpty { "/" } + (url.query?.let { "?" + it } ?: "")

internal class SubscriptionValidationError :
    ProxyError("Mihomo 校验失败，请检查 YAML 格式、节点、规则和外部资源。")

internal fun localProfileText(content: String, encoded: Boolean): String {
    val decoded = if (encoded) {
        if (content.length > ((subscriptionSizeLimit + 2) / 3) * 4) throw ProxyError(fileTooLarge)
        try {
            val bytes = Base64.decode(content, Base64.NO_WRAP)
            decodeSubscriptionText(readSubscriptionBytes(bytes.inputStream()), null)
        } catch (error: ProxyError) {
            throw error
        } catch (_: Exception) {
            throw ProxyError("无法读取本地配置，请检查文件格式和编码。")
        }
    } else content
    val yaml = try {
        Mobilecore.normalizeProfile(decoded, false)
    } catch (error: Exception) {
        if (error.message == "subscription:too-large") throw ProxyError(fileTooLarge)
        throw ProxyError("本地配置无效，请检查 YAML、JSON 或节点列表。")
    }
    if (yaml.toByteArray().size > subscriptionSizeLimit) throw ProxyError(fileTooLarge)
    return yaml
}

// Go uses the running core's in-process tunnel, or a direct HTTPS client if
// stopped. Keep responses as bytes until both compression and charset are known.
internal fun <T> fetchSubscription(source: URL, validate: (String, SubscriptionInfo) -> T): T {
    val response = try {
        Mobilecore.downloadSubscription(source.toString())
    } catch (error: Exception) {
        throw ProxyError(subscriptionDownloadMessage(error.message))
    }
    val content = try {
        val bytes = readSubscriptionBytes(response.data.inputStream())
        decodeSubscriptionText(bytes, response.contentType)
    } catch (error: ProxyError) {
        throw error
    } catch (_: CharacterCodingException) {
        throw ProxyError(invalidEncoding)
    } catch (_: IllegalArgumentException) {
        throw ProxyError(invalidEncoding)
    } catch (_: java.io.IOException) {
        throw ProxyError(invalidFormat)
    }
    if (content.isBlank()) throw ProxyError("服务器返回的配置为空。")
    if (content.trimStart().startsWith("<")) throw ProxyError("服务器返回了网页，请检查订阅链接是否有效。")
    val normalized = try {
        Mobilecore.normalizeSubscription(content)
    } catch (error: Exception) {
        throw ProxyError(subscriptionFormatMessage(error.message))
    }
    return validate(normalized, SubscriptionInfo.parse(response.userInfo))
}

internal fun subscriptionDownloadMessage(code: String?): String {
    val status = code?.removePrefix("subscription:http:")?.toIntOrNull()
    if (status != null && status in 100..599) return "订阅服务器返回 HTTP $status，请检查链接和订阅状态。"
    return when (code) {
        "subscription:too-large" -> fileTooLarge
        "subscription:empty" -> "服务器返回的配置为空。"
        "subscription:timeout" -> "连接订阅服务器超时，请稍后重试或切换网络。"
        "subscription:tls" -> "订阅服务器的 HTTPS 安全连接失败，请检查证书和设备时间。"
        "subscription:dns" -> "无法解析订阅域名，请检查网络和 DNS 设置。"
        "subscription:redirect" -> "重定向地址无效，订阅必须通过 HTTPS 下载。"
        else -> "下载失败，请检查网络和订阅链接。"
    }
}

internal fun readSubscriptionBytes(source: InputStream): ByteArray {
    // Enforce the compressed and expanded size limits independently.
    val buffer = BufferedInputStream(object : FilterInputStream(source) {
        private var total = 0

        private fun count(bytes: Int) {
            if (bytes > 0) total += bytes
            if (total > subscriptionSizeLimit) throw ProxyError(fileTooLarge)
        }

        override fun read(): Int {
            return super.read().also { if (it >= 0) count(1) }
        }

        override fun read(bytes: ByteArray, offset: Int, length: Int): Int {
            return super.read(bytes, offset, length).also(::count)
        }
    })
    buffer.mark(2)
    val first = buffer.read()
    val second = buffer.read()
    buffer.reset()
    val input = when {
        first == 0x1f && second == 0x8b -> GZIPInputStream(buffer)
        first == 0x78 && second >= 0 && ((first shl 8) + second) % 31 == 0 -> InflaterInputStream(buffer)
        else -> buffer
    }
    return input.use {
        val data = ByteArrayOutputStream()
        val chunk = ByteArray(8192)
        while (true) {
            val count = input.read(chunk)
            if (count == -1) break
            if (data.size() + count > subscriptionSizeLimit) throw ProxyError(fileTooLarge)
            data.write(chunk, 0, count)
        }
        data.toByteArray()
    }
}

private val charsetPattern = Regex("""(?:^|;)\s*charset\s*=\s*["']?([^;"'\s]+)""", RegexOption.IGNORE_CASE)

internal fun decodeSubscriptionText(bytes: ByteArray, contentType: String?): String {
    fun startsWith(vararg prefix: Int) =
        bytes.size >= prefix.size && prefix.indices.all { (bytes[it].toInt() and 255) == prefix[it] }

    val bom = when {
        startsWith(0xef, 0xbb, 0xbf) -> "UTF-8" to 3
        startsWith(0xff, 0xfe) -> "UTF-16LE" to 2
        startsWith(0xfe, 0xff) -> "UTF-16BE" to 2
        else -> null
    }
    val charset = charsetPattern.find(contentType.orEmpty())?.groupValues?.get(1) ?: "UTF-8"
    val offset = bom?.second ?: 0
    fun decode(name: String) = Charset.forName(name).newDecoder()
        .decode(ByteBuffer.wrap(bytes, offset, bytes.size - offset)).toString()
    // A BOM wins over the HTTP header. Otherwise a valid UTF-8 body is
    // authoritative, since e.g. Latin-1 accepts any bytes, including UTF-8.
    if (bom != null) return decode(bom.first)
    if (!bytes.contains(0.toByte())) {
        try {
            return decode("UTF-8")
        } catch (_: CharacterCodingException) {
            // Try the declared legacy encoding below.
        }
    }
    return decode(charset).also { if ('\u0000' in it) throw CharacterCodingException() }
}

private fun subscriptionFormatMessage(code: String?) = when (code) {
    "subscription:too-large" -> fileTooLarge
    "subscription:empty" -> "订阅中没有可用的节点或代理提供器。"
    "subscription:invalid", "subscription:unsupported" -> "订阅节点或配置格式有误，请获取 Clash 或 Mihomo 格式的链接。"
    else -> invalidFormat
}
