package com.foxclass.app.source

import java.nio.charset.StandardCharsets
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Chaoxing web login obfuscation: AES-128-CBC, key = IV = first 16 bytes of the
 * public web-client key, output standard Base64. The key is a public protocol
 * constant, not a user secret.
 */
object ChaoxingCrypto {
    const val KEY = "u2oh6Vu^HWe4_AES"
    private const val TRANSFORMATION = "AES/CBC/PKCS5Padding"
    private const val KEY_BYTES = 16

    fun encrypt(plainText: String, key: String = KEY): String {
        val keyBytes = key.toByteArray(StandardCharsets.UTF_8)
        require(keyBytes.size >= KEY_BYTES) { "Chaoxing AES key must be at least 16 bytes" }
        val secret = SecretKeySpec(keyBytes.copyOfRange(0, KEY_BYTES), "AES")
        val iv = IvParameterSpec(keyBytes.copyOfRange(0, KEY_BYTES))
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secret, iv)
        val encrypted = cipher.doFinal(plainText.toByteArray(StandardCharsets.UTF_8))
        return Base64.getEncoder().encodeToString(encrypted)
    }
}
