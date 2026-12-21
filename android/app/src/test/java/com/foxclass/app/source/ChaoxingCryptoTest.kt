package com.foxclass.app.source

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

class ChaoxingCryptoTest {
    @Test
    fun encryptUsesAesCbcWithKeyAsIvAndRoundTrips() {
        val plain = "synthetic-account"
        val encrypted = ChaoxingCrypto.encrypt(plain)
        assertEquals(16, ChaoxingCrypto.KEY.toByteArray(StandardCharsets.UTF_8).size)

        val keyBytes = ChaoxingCrypto.KEY.toByteArray(StandardCharsets.UTF_8)
        val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
        cipher.init(
            Cipher.DECRYPT_MODE,
            SecretKeySpec(keyBytes.copyOfRange(0, 16), "AES"),
            IvParameterSpec(keyBytes.copyOfRange(0, 16)),
        )
        val decoded = cipher.doFinal(Base64.getDecoder().decode(encrypted))
        assertEquals(plain, String(decoded, StandardCharsets.UTF_8))
        assertTrue(encrypted.isNotEmpty())
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsShortCustomKey() {
        ChaoxingCrypto.encrypt("x", key = "short")
    }
}
