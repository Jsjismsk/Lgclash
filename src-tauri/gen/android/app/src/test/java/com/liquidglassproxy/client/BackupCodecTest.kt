package com.liquidglassproxy.client

import java.util.Base64
import javax.crypto.AEADBadTagException
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Test

class BackupCodecTest {
    // V1 fixture generated independently with Node crypto. Salt bytes 0..15, nonce 16..27.
    private val password = "雪山🔒钥匙-café"
    private val v1 = Base64.getDecoder().decode(
        "TFNDTEEBAAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGycmiecvQPRZnHMV510kF2+wJat83XLSwmJ2GCmpTaSVcKZWkLk="
    )

    @Test fun roundTripsBinaryAcrossReadBoundariesWithFreshRandomness() {
        val data = ByteArray(32_769) { it.toByte() }
        val first = BackupCodec.encode(data, password)
        assertFalse(first.contentEquals(BackupCodec.encode(data, password)))
        assertArrayEquals(data, BackupCodec.decode(first.inputStream(), password))
    }

    @Test fun readsUnicodeV1AndMatchesLegacyKeyDerivation() {
        assertArrayEquals("""{"name":"星河 ✨"}""".toByteArray(), BackupCodec.decode(v1.inputStream(), password))
        val key = Base64.getDecoder().decode("dnN4sqbN3KXAmb64Kk30Q/bDBeIAbq3BitUYIIlFXcs=")
        assertArrayEquals(key, BackupCodec.deriveLegacy(password, ByteArray(16) { it.toByte() }))
    }

    @Test fun rejectsIncorrectPassword() {
        assertThrows(AEADBadTagException::class.java) { BackupCodec.decode(v1.inputStream(), password + "!") }
    }

    @Test fun rejectsChangedNonceCiphertextOrTag() {
        for (index in listOf(22, 34, v1.lastIndex)) {
            val changed = v1.copyOf()
            changed[index] = (changed[index].toInt() xor 1).toByte()
            assertThrows(AEADBadTagException::class.java) { BackupCodec.decode(changed.inputStream(), password) }
        }
    }

    @Test fun rejectsUnsupportedVersionAndTruncatedFiles() {
        val future = v1.copyOf().apply { this[5] = 2 }
        assertThrows(IllegalArgumentException::class.java) { BackupCodec.decode(future.inputStream(), password) }
        assertThrows(IllegalArgumentException::class.java) { BackupCodec.decode(v1.copyOf(12).inputStream(), password) }
        assertThrows(AEADBadTagException::class.java) {
            BackupCodec.decode(v1.copyOf(v1.size - 1).inputStream(), password)
        }
    }

    @Test fun rejectsEmptyDataAndInvalidPasswords() {
        assertThrows(IllegalArgumentException::class.java) { BackupCodec.encode(byteArrayOf(), password) }
        for (invalid in listOf("1234567", "        ", "x".repeat(129))) {
            assertThrows(IllegalArgumentException::class.java) { BackupCodec.encode(byteArrayOf(1), invalid) }
        }
    }
}
