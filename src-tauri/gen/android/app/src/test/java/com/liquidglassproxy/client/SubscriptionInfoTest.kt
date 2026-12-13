package com.liquidglassproxy.client

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SubscriptionInfoTest {
    @Test fun countsBothDirectionsAndNormalizesTheExpiry() {
        val header = " Download = 22; UPLOAD=1; total=200; ignored=5; ExPiRe=1893456000"
        assertEquals(SubscriptionInfo(88.5, 1_893_456_000_000L), SubscriptionInfo.parse(header))
        assertEquals(SubscriptionInfo(75.0, 1_893_456_000_000L),
            SubscriptionInfo.parse("total=1e3, download=125.0; upload=125; expire=1893456000000"))
    }

    @Test fun missingOrMalformedFieldsNeverImplyAFullAllowance() {
        for (header in listOf(null, "", "total=100", "total=100; download=50", "total=100; upload=25",
            "upload=1; download=2", "upload=-1; download=2; total=100",
            "upload=0; download=NaN; total=100", "upload=0; download=1e999; total=100")) {
            assertEquals(SubscriptionInfo(), SubscriptionInfo.parse(header))
        }
    }

    @Test fun unlimitedOrOutOfRangeTotalsDoNotSuppressARealDate() {
        for (total in listOf("0", "-1", "unlimited", "9223372036854775807", "18446744073709551615")) {
            val info = SubscriptionInfo.parse("total=$total; upload=1; download=2; expire=1577836800")
            assertEquals(SubscriptionInfo(expiresAt = 1_577_836_800_000L), info)
        }
    }

    @Test fun omitsPlaceholderDatesWithoutHidingTraffic() {
        for (expiry in listOf("-1", "0", "1", "31535999", "31535999000", "invalid", "253402300799", "9223372036854775807")) {
            val info = SubscriptionInfo.parse("upload=0; download=0; total=100; expire=$expiry")
            assertEquals(SubscriptionInfo(100.0), info)
        }
    }

    @Test fun clampsExhaustionWithoutOverflow() {
        assertEquals(SubscriptionInfo(0.0), SubscriptionInfo.parse("total=100; upload=40; download=60"))
        val huge = "upload=${Long.MAX_VALUE}; download=${Long.MAX_VALUE}; total=100"
        assertEquals(SubscriptionInfo(0.0), SubscriptionInfo.parse(huge))
        assertEquals(SubscriptionInfo(50.0),
            SubscriptionInfo.parse("upload=0; download=4000000000000000000; total=8000000000000000000"))
    }

    @Test fun readsBothOldAndCurrentBackupOrIndexFieldsWithoutCoercion() {
        val old = emptyMap<String, Any>()
        assertEquals(SubscriptionInfo(), SubscriptionInfo.read(old::get))
        for (percent in listOf(0, 12.75, 100)) {
            val saved = mapOf<String, Any>("remainingPercent" to percent, "expiresAt" to 1_893_456_000_000L)
            assertEquals(SubscriptionInfo(percent.toDouble(), 1_893_456_000_000L), SubscriptionInfo.read(saved::get))
        }
        for (bad in listOf(-1, 101, Double.NaN, "55", true)) {
            val record = mapOf("remainingPercent" to bad, "expiresAt" to 1_000L)
            assertEquals(SubscriptionInfo(), SubscriptionInfo.read(record::get))
        }
        assertNull(SubscriptionInfo.read { "1893456000000" }.expiresAt)
    }
}
