package com.liquidglassproxy.client

// Keep only the display values. The raw header and byte counters never enter
// status responses, the profile index or backups.
internal data class SubscriptionInfo(
    val remainingPercent: Double? = null,
    val expiresAt: Long? = null
) {
    companion object {
        // Discard epoch placeholders and distant "never expires" dates. Keep
        // real dates in the past, so expired subscriptions are still visible.
        private val seconds = 946_684_800L until 4_102_444_800L // 2000–2099 UTC
        private val millis = 946_684_800_000L until 4_102_444_800_000L
        private val numeric = Regex("""[+]?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?""")

        // Some providers send decimal or scientific notation. Prefer integer
        // parsing so large byte counters don't lose precision.
        private fun counter(value: String): Long? {
            value.toLongOrNull()?.let { return it.takeIf { n -> n >= 0 } }
            if (value.length > 48 || !numeric.matches(value)) return null
            return value.toDoubleOrNull()?.takeIf { it < Long.MAX_VALUE.toDouble() }?.toLong()
        }

        fun parse(header: String?): SubscriptionInfo {
            if (header.isNullOrBlank()) return SubscriptionInfo()
            val fields = mutableMapOf<String, Long?>()
            for (part in header.splitToSequence(';', ',')) {
                val key = part.substringBefore('=').trim().lowercase()
                when (key) {
                    "upload", "download", "total", "expire" ->
                        fields[key] = counter(part.substringAfter('=', "").trim())
                }
            }
            val upload = fields["upload"]
            val download = fields["download"]
            val total = fields["total"]
            val percent = if (upload != null && download != null && total != null && total in 1 until Long.MAX_VALUE) {
                // Don't sum the two counters — they can overflow even when
                // each individually fits in a signed 64-bit value.
                val remaining = ((total - upload).coerceAtLeast(0) - download).coerceAtLeast(0)
                (remaining.toDouble() / total) * 100
            } else null
            val expiry = when (val value = fields["expire"]) {
                null -> null
                in seconds -> value * 1000
                in millis -> value
                else -> null
            }
            return SubscriptionInfo(percent, expiry)
        }

        // The private index and encrypted backups share this schema. Old
        // versions omit both fields, and malformed hints must not block restore.
        fun read(opt: (String) -> Any?) = SubscriptionInfo(
            (opt("remainingPercent") as? Number)?.toDouble()?.takeIf { it in 0.0..100.0 },
            (opt("expiresAt") as? Long)?.takeIf { it in millis }
        )
    }
}
