package com.liquidglassproxy.client

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidUpdatesTest {
    @Test fun releaseVersionsCompareNumerically() {
        val earlier = AndroidUpdates.parseVersion("0.9.99")
        val latest = AndroidUpdates.parseVersion("0.10.0")
        assertTrue(latest > earlier)
        assertEquals("0.10.0", latest.toString())
    }

    @Test fun rejectsVersionStringsThatCouldAlterAnAssetPath() {
        for (invalid in listOf("v1.0.0", "1.0.0-beta", "../1.0.0", "1.0.0\n", "01.0.0", "1.0.9999999999")) {
            assertThrows(ProxyError::class.java) { AndroidUpdates.parseVersion(invalid) }
        }
    }
}
