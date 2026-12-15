package com.liquidglassproxy.client

// Priority for a shared UID keeps proxy suggestions ahead of ambiguous and
// direct suggestions, so conflicting packages do not bypass accidentally.
internal enum class ProxyRecommendation(val wireName: String) {
    PROXY("proxy"),
    UNKNOWN("unknown"),
    DIRECT("direct");

    companion object {
        // Use exact IDs so similarly named apps and regional variants can differ.
        private val proxyApps = setOf(
            "com.android.chrome", "com.android.vending",
            "com.google.android.gms", "com.google.android.gsf", "com.google.android.gsf.login",
            "com.google.android.googlequicksearchbox", "com.google.android.apps.bard",
            "com.google.android.gm", "com.google.android.apps.maps", "com.google.android.apps.photos",
            "com.google.android.apps.docs", "com.google.android.apps.translate",
            "com.google.android.youtube", "com.google.android.apps.youtube.music",
            "com.openai.chatgpt", "com.anthropic.claude", "com.github.android",
            "org.telegram.messenger", "org.telegram.messenger.web", "org.thoughtcrime.securesms",
            "com.whatsapp", "com.whatsapp.w4b", "com.discord", "jp.naver.line.android",
            "com.twitter.android", "com.instagram.android", "com.facebook.katana", "com.facebook.orca",
            "com.reddit.frontpage", "com.zhiliaoapp.musically",
            "com.netflix.mediaclient", "com.spotify.music", "tv.twitch.android.app",
            "org.mozilla.firefox", "com.brave.browser",
        )

        private val directApps = setOf(
            "com.tencent.mm", "com.tencent.mobileqq", "com.tencent.tim",
            "com.tencent.qqlive", "com.tencent.qqmusic",
            "com.eg.android.AlipayGphone", "com.taobao.taobao", "com.tmall.wireless",
            "com.jingdong.app.mall", "com.xunmeng.pinduoduo", "com.sankuai.meituan", "me.ele",
            "com.xingin.xhs", "tv.danmaku.bili", "com.ss.android.ugc.aweme",
            "com.sina.weibo", "com.netease.cloudmusic", "com.zhihu.android",
            "com.baidu.BaiduMap", "com.autonavi.minimap", "com.sdu.didi.psnger",
            "com.alibaba.android.rimet", "com.tencent.wework", "com.ss.android.lark",
        )

        fun forApp(packageName: String, system: Boolean, hasInternet: Boolean?): ProxyRecommendation = when {
            hasInternet == false -> DIRECT
            packageName in proxyApps -> PROXY
            packageName in directApps -> DIRECT
            system && (packageName == "android" || packageName.startsWith("com.android.")) -> DIRECT
            else -> UNKNOWN
        }
    }
}
