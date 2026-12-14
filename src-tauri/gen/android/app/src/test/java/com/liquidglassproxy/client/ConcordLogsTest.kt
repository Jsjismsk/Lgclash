package com.liquidglassproxy.client

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ConcordLogsTest {
    @Test fun measuresTheFailedDialFromAcceptanceToRecordCreation() {
        val acceptedAt = 1_780_000_000_000L
        val recordedAt = acceptedAt + 3_175

        assertEquals(3_175L, connectionAttemptDuration(acceptedAt, recordedAt))
    }

    @Test fun omitsMissingOrInconsistentAttemptTimes() {
        val acceptedAt = 1_780_000_000_000L
        assertNull(connectionAttemptDuration(0, acceptedAt))
        assertNull(connectionAttemptDuration(acceptedAt, 0))
        assertNull(connectionAttemptDuration(acceptedAt, acceptedAt))
        assertNull(connectionAttemptDuration(acceptedAt, acceptedAt - 1))
    }
}
