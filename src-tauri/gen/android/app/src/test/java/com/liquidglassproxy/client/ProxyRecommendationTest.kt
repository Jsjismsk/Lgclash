package com.liquidglassproxy.client

import org.junit.Assert.assertEquals
import org.junit.Test

class ProxyRecommendationTest {
    @Test fun recommendsRegionalVariantsSeparately() {
        assertEquals(ProxyRecommendation.PROXY, ProxyRecommendation.forApp("com.zhiliaoapp.musically", false, true))
        assertEquals(ProxyRecommendation.DIRECT, ProxyRecommendation.forApp("com.ss.android.ugc.aweme", false, true))
        assertEquals(ProxyRecommendation.UNKNOWN, ProxyRecommendation.forApp("com.zhiliaoapp.musically.copy", false, true))
    }

    @Test fun classifiesSystemServicesAndOfflineApps() {
        assertEquals(ProxyRecommendation.PROXY, ProxyRecommendation.forApp("com.android.vending", true, true))
        assertEquals(ProxyRecommendation.PROXY, ProxyRecommendation.forApp("com.google.android.gms", true, null))
        assertEquals(ProxyRecommendation.DIRECT, ProxyRecommendation.forApp("com.android.systemui", true, true))
        assertEquals(ProxyRecommendation.DIRECT, ProxyRecommendation.forApp("example.offline", false, false))
        assertEquals(ProxyRecommendation.UNKNOWN, ProxyRecommendation.forApp("example.unknown", true, null))
    }

    @Test fun sharedUidPrefersProxyAndAvoidsAmbiguousBypass() {
        assertEquals(ProxyRecommendation.PROXY, minOf(ProxyRecommendation.PROXY, ProxyRecommendation.DIRECT))
        assertEquals(ProxyRecommendation.UNKNOWN, minOf(ProxyRecommendation.UNKNOWN, ProxyRecommendation.DIRECT))
    }
}
