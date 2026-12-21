package com.foxclass.app.source

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec

class CquetCryptoTest {
    @Test
    fun passwordEncryptionMatchesDocumentedDoubleBase64Scheme() {
        val password = "synthetic-password"
        val encoded = CquetCrypto.encryptPassword(password)
        val inner = String(Base64.getDecoder().decode(encoded), StandardCharsets.UTF_8)
        val cipher = Cipher.getInstance("AES/ECB/PKCS5Padding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(CquetCrypto.KEY.toByteArray(StandardCharsets.UTF_8), "AES"))
        val plaintext = String(cipher.doFinal(Base64.getDecoder().decode(inner)), StandardCharsets.UTF_8)
        assertEquals(JSONObject.quote(password), plaintext)
    }
}
