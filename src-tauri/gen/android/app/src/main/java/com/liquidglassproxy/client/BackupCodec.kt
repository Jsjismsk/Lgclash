package com.liquidglassproxy.client

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.security.NoSuchAlgorithmException
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

// Version 1: signature, version, 16-byte salt, 12-byte nonce, ciphertext and
// 16-byte authentication tag. Authenticate the entire fixed-size header.
// The file cannot set the KDF cost or a plaintext allocation size.
internal object BackupCodec {
    const val MAX_PAYLOAD = 16 * 1024 * 1024
    private const val ROUNDS = 600_000
    private const val TAG_BYTES = 16
    private val signature = "LSCLA".toByteArray(Charsets.US_ASCII)
    private const val VERSION: Byte = 1
    private const val SALT = 6
    private const val NONCE = SALT + 16
    private const val HEADER = NONCE + 12
    private const val MAX_FILE = MAX_PAYLOAD + HEADER + TAG_BYTES

    fun encode(data: ByteArray, password: String): ByteArray {
        require(data.size in 1..MAX_PAYLOAD)
        val header = ByteArray(HEADER)
        SecureRandom().nextBytes(header)
        signature.copyInto(header)
        header[signature.size] = VERSION
        val cipher = cipher(Cipher.ENCRYPT_MODE, header, password)
        val encrypted = ByteArray(HEADER + data.size + TAG_BYTES)
        header.copyInto(encrypted)
        cipher.doFinal(data, 0, data.size, encrypted, HEADER)
        return encrypted
    }

    fun decode(input: InputStream, password: String): ByteArray {
        val buffer = ByteArrayOutputStream()
        val chunk = ByteArray(16 * 1024)
        while (true) {
            val read = input.read(chunk)
            if (read < 0) break
            require(read > 0 && buffer.size() + read <= MAX_FILE)
            buffer.write(chunk, 0, read)
        }
        val file = buffer.toByteArray()
        require(file.size > HEADER + TAG_BYTES)
        require(signature.indices.all { signature[it] == file[it] } && file[signature.size] == VERSION)
        return cipher(Cipher.DECRYPT_MODE, file, password).doFinal(file, HEADER, file.size - HEADER)
    }

    private fun cipher(mode: Int, header: ByteArray, password: String): Cipher {
        require(password.length in 8..128 && password.isNotBlank())
        val salt = header.copyOfRange(SALT, NONCE)
        val factory = try {
            SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        } catch (_: NoSuchAlgorithmException) {
            null
        }
        val key = if (factory != null) {
            val chars = password.toCharArray()
            val spec = PBEKeySpec(chars, salt, ROUNDS, 256)
            chars.fill('\u0000')
            try { factory.generateSecret(spec).encoded } finally { spec.clearPassword() }
        } else {
            deriveLegacy(password, salt)
        }
        return try {
            Cipher.getInstance("AES/GCM/NoPadding").apply {
                init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BYTES * 8, header, NONCE, 12))
                updateAAD(header, 0, HEADER)
            }
        } finally {
            key.fill(0)
        }
    }

    // Android 7 lacks the SHA-256 SecretKeyFactory. RFC 8018 PBKDF2 needs
    // exactly one HMAC block for a 256-bit key. Keep the same file format.
    internal fun deriveLegacy(password: String, salt: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        val secret = password.toByteArray(Charsets.UTF_8)
        try { mac.init(SecretKeySpec(secret, "HmacSHA256")) } finally { secret.fill(0) }
        mac.update(salt)
        val block = mac.doFinal(byteArrayOf(0, 0, 0, 1))
        val key = block.copyOf()
        repeat(ROUNDS - 1) {
            mac.update(block)
            mac.doFinal(block, 0)
            for (i in block.indices) key[i] = (key[i].toInt() xor block[i].toInt()).toByte()
        }
        block.fill(0)
        return key
    }
}
