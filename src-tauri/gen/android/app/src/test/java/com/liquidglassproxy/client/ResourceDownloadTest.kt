package com.liquidglassproxy.client

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ResourceDownloadTest {
    @Test fun explainsProxyAndVerificationFailures() {
        assertTrue(resourceDownloadMessage("geo:stopped").contains("启动代理"))
        assertTrue(resourceDownloadMessage("geo:proxy").contains("GLOBAL"))
        assertTrue(resourceDownloadMessage("geo:checksum").contains("SHA-256"))
        assertTrue(resourceDownloadMessage("geo:tls").contains("证书"))
        assertTrue(resourceDownloadMessage("geo:format").contains("GeoIP"))
        assertTrue(resourceDownloadMessage("geo:http:404").contains("HTTP 404"))
    }

    @Test fun doesNotForwardUntrustedNativeErrors() {
        val generic = resourceDownloadMessage(null)
        for (value in listOf("https://private.invalid/?token=secret", "geo:http:404\nsecret", "geo:http:500 secret")) {
            val message = resourceDownloadMessage(value)
            assertFalse(message.contains("secret"))
            assertEquals(generic, message)
        }
    }
}
