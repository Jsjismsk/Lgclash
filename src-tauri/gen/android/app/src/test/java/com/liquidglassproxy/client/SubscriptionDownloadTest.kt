package com.liquidglassproxy.client

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.util.zip.GZIPOutputStream
import java.util.zip.DeflaterOutputStream

class SubscriptionDownloadTest {
    private val sample = "proxies:\n  - name: 测试节点\n"

    @Test
    fun normalizesUnicodeLinkWithoutChangingTokens() {
        val url = secureSubscriptionUrl("https://订阅.example:2096/clash/🇺🇳?token=a%2Fb%2B%3D&label=星河")
        assertEquals("https://xn--xc3ao8r.example:2096/clash/%F0%9F%87%BA%F0%9F%87%B3?token=a%2Fb%2B%3D&label=%E6%98%9F%E6%B2%B3", url.toString())
    }

    @Test
    fun rejectsInsecureAndCredentialedEndpoints() {
        for (value in listOf("http://fixture.invalid/profile", "https://user:pass@fixture.invalid/", "https://", "https://fixture.invalid:65536/")) {
            assertThrows(ProxyError::class.java) { secureSubscriptionUrl(value) }
        }
    }

    @Test
    fun readsUnicodeBomAndDeclaredLegacyCharset() {
        val utf8 = byteArrayOf(0xef.toByte(), 0xbb.toByte(), 0xbf.toByte()) + sample.toByteArray()
        val utf16 = byteArrayOf(0xff.toByte(), 0xfe.toByte()) + sample.toByteArray(Charsets.UTF_16LE)
        val gb = sample.toByteArray(Charset.forName("GB18030"))
        assertEquals(sample, decodeSubscriptionText(utf8, "application/octet-stream"))
        assertEquals(sample, decodeSubscriptionText(utf16, "text/html; charset=utf-8"))
        assertEquals(sample, decodeSubscriptionText(gb, "text/plain; Charset=\"GB18030\""))
        assertEquals(sample, decodeSubscriptionText(sample.toByteArray(), "text/plain; charset=unknown"))
    }

    @Test
    fun detectsRawGzipAndAppliesLimitAfterInflation() {
        val raw = sample.toByteArray()
        assertArrayEquals(raw, readSubscriptionBytes(ByteArrayInputStream(raw)))
        assertArrayEquals(raw, readSubscriptionBytes(ByteArrayInputStream(gzip(raw))))
        val zlib = ByteArrayOutputStream()
        DeflaterOutputStream(zlib).use { it.write(raw) }
        assertArrayEquals(raw, readSubscriptionBytes(ByteArrayInputStream(zlib.toByteArray())))
        assertThrows(ProxyError::class.java) {
            readSubscriptionBytes(ByteArrayInputStream(gzip(ByteArray(subscriptionSizeLimit + 1))))
        }
    }

    @Test
    fun rejectsDamagedText() {
        assertThrows(CharacterCodingException::class.java) {
            decodeSubscriptionText(byteArrayOf(0xc3.toByte(), 0x00), "text/plain; charset=utf-8")
        }
    }

    private fun gzip(bytes: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        GZIPOutputStream(out).use { it.write(bytes) }
        return out.toByteArray()
    }
}
