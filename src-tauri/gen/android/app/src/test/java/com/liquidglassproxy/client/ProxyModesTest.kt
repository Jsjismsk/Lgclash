package com.liquidglassproxy.client

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ProxyModesTest {
    @Test fun legacyPreferencesRemainTunOnly() {
        val modes = ProxyModes({ null }, supported = false)
        assertTrue(modes.tunEnabled)
        assertFalse(modes.systemProxy)
        assertEquals(7890, modes.proxyPort)
    }

    @Test fun acceptsProxyWithAndWithoutTun() {
        for (tun in listOf(false, true)) {
            for (port in listOf(1024, 7890, 65535)) {
                val data = mapOf("tunEnabled" to tun, "systemProxy" to true, "proxyPort" to port)
                val modes = ProxyModes(data::get, supported = true)
                assertEquals(tun, modes.tunEnabled)
                assertTrue(modes.systemProxy)
                assertEquals(port, modes.proxyPort)
            }
        }
    }

    @Test fun rejectsNoCaptureAndUnsupportedDevices() {
        val off = mapOf("tunEnabled" to false, "systemProxy" to false)
        assertThrows(ProxyError::class.java) { ProxyModes(off::get, supported = true) }
        val forged = mapOf("systemProxy" to true, "systemProxySupported" to true)
        assertThrows(ProxyError::class.java) { ProxyModes(forged::get, supported = false) }
    }

    @Test fun rejectsMalformedValuesWithoutCoercion() {
        for (value in listOf(-1, 0, 1023, 65536, 7890L + (1L shl 32), 7890.5, "7890", false)) {
            assertThrows(ProxyError::class.java) {
                ProxyModes(mapOf("proxyPort" to value)::get, supported = true)
            }
        }
        for (key in listOf("systemProxy", "tunEnabled")) {
            assertThrows(ProxyError::class.java) {
                ProxyModes(mapOf(key to "false")::get, supported = true)
            }
        }
    }
}
