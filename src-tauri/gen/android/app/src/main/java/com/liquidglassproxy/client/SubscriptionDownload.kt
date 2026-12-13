package com.liquidglassproxy.client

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
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream
import java.util.zip.InflaterInputStream
import javax.net.ssl.HttpsURLConnection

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

private class ResponseProblem(val detail: String, val retry: Boolean = false) : Exception(detail)
internal class SubscriptionValidationError :
    ProxyError("Concord 校验失败，请检查 YAML 格式、节点、规则和外部资源。")
private data class Response(val text: String, val userInfo: String?)

private fun subscriptionMillis() = TimeUnit.NANOSECONDS.toMillis(System.nanoTime())

internal fun <T> fetchSubscription(source: URL, validate: (String, SubscriptionInfo) -> T): T {
    val deadline = subscriptionMillis() + 30_000
    var bodyFailure: String? = null
    var serverFailure: String? = null
    var coreFailure: SubscriptionValidationError? = null
    // Some panels only serve a Clash export to clients identified as Clash.
    // Apply the same bounded negotiation to initial imports and updates.
    for (agent in listOf("mihomo/1.19.35", "Clash.Meta", "Clash")) {
        val body = try {
            readSubscription(source, agent, deadline)
        } catch (error: ResponseProblem) {
            if (!error.retry) throw ProxyError(error.detail)
            if (error.detail.startsWith("订阅服务器返回 HTTP")) serverFailure = error.detail
            else if (bodyFailure == null) bodyFailure = error.detail
            continue
        }
        val normalized = try {
            Mobilecore.normalizeSubscription(body.text)
        } catch (error: Exception) {
            if (error.message == "subscription:too-large") throw ProxyError(fileTooLarge)
            if (bodyFailure == null) bodyFailure = subscriptionFormatMessage(error.message)
            continue
        }
        try {
            return validate(normalized, SubscriptionInfo.parse(body.userInfo))
        } catch (error: SubscriptionValidationError) {
            if (coreFailure == null) coreFailure = error
        }
    }
    coreFailure?.let { throw it }
    throw ProxyError(bodyFailure ?: serverFailure ?: invalidFormat)
}

private fun readSubscription(source: URL, agent: String, deadline: Long): Response {
    var url = source
    var userInfo: String? = null
    repeat(8) {
        val remaining = (deadline - subscriptionMillis()).coerceAtMost(12_000).toInt()
        if (remaining <= 0) throw ProxyError("下载配置超时。")
        val connection = url.openConnection() as HttpsURLConnection
        try {
            connection.connectTimeout = remaining
            connection.readTimeout = remaining
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.setRequestProperty("User-Agent", agent)
            connection.setRequestProperty("Accept", "application/yaml, text/yaml, text/plain, application/json, */*")
            connection.setRequestProperty("Accept-Encoding", "gzip, deflate")
            val status = connection.responseCode
            val quota = connection.getHeaderField("Subscription-Userinfo")
                ?: connection.getHeaderField("X-Amz-Meta-Subscription-Userinfo")
            if (quota != null) userInfo = quota
            if (status in setOf(301, 302, 303, 307, 308)) {
                val location = connection.getHeaderField("Location")
                url = try {
                    require(!location.isNullOrBlank())
                    secureSubscriptionUrl(URL(url, location).toString())
                } catch (_: Exception) {
                    throw ProxyError("重定向地址无效，订阅必须通过 HTTPS 下载。")
                }
                return@repeat
            }
            if (status !in 200..299) {
                throw ResponseProblem(
                    "订阅服务器返回 HTTP $status，请检查链接和订阅状态。",
                    status in setOf(400, 403, 404, 406, 415, 422)
                )
            }
            if (connection.contentLength > subscriptionSizeLimit) throw ProxyError(fileTooLarge)
            val bytes = connection.inputStream.use { readSubscriptionBytes(it) {
                if (subscriptionMillis() >= deadline) throw ProxyError("下载配置超时。")
            } }
            val content = try {
                decodeSubscriptionText(bytes, connection.contentType)
            } catch (_: IllegalArgumentException) {
                throw ResponseProblem(invalidEncoding, retry = true)
            } catch (_: CharacterCodingException) {
                throw ResponseProblem(invalidEncoding, retry = true)
            }
            if (content.isBlank()) throw ResponseProblem("服务器返回的配置为空。", retry = true)
            if (content.trimStart().startsWith("<")) {
                throw ResponseProblem("服务器返回了网页，请检查订阅链接是否有效。", retry = true)
            }
            return Response(content, userInfo)
        } finally {
            connection.disconnect()
        }
    }
    throw ProxyError("订阅链接重定向次数过多。")
}

internal fun readSubscriptionBytes(source: InputStream, checkDeadline: () -> Unit = {}): ByteArray {
    // Check the wire limit as well as the decompressed size. Empty gzip
    // members alone must not keep the downloader busy beyond its budget.
    val buffer = BufferedInputStream(object : FilterInputStream(source) {
        private var total = 0

        private fun count(bytes: Int) {
            if (bytes > 0) total += bytes
            if (total > subscriptionSizeLimit) throw ProxyError(fileTooLarge)
        }

        override fun read(): Int {
            checkDeadline()
            return super.read().also { if (it >= 0) count(1) }
        }

        override fun read(bytes: ByteArray, offset: Int, length: Int): Int {
            checkDeadline()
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
            checkDeadline()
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
    val charset = bom?.first ?: charsetPattern.find(contentType.orEmpty())?.groupValues?.get(1) ?: "UTF-8"
    val offset = bom?.second ?: 0
    fun decode(name: String) = Charset.forName(name).newDecoder()
        .decode(ByteBuffer.wrap(bytes, offset, bytes.size - offset)).toString()
    // Several providers attach an inaccurate MIME type or charset to raw files.
    return try {
        decode(charset)
    } catch (error: CharacterCodingException) {
        if (bom != null || charset.equals("UTF-8", true)) throw error
        decode("UTF-8")
    } catch (error: IllegalArgumentException) {
        if (bom != null) throw error
        decode("UTF-8")
    }
}

private fun subscriptionFormatMessage(code: String?) = when (code) {
    "subscription:empty" -> "订阅中没有可用的节点或代理提供器。"
    "subscription:invalid", "subscription:unsupported" -> "订阅节点或配置格式有误，请获取 Clash 或 Mihomo 格式的链接。"
    else -> invalidFormat
}
