package com.foxclass.app.source

import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec

/**
 * CQUET web login encryption: AES-128-ECB(JSON.stringify(password))
 * then standard Base64, then Base64 of that ASCII string. The key is a
 * public protocol constant from the school's frontend, not a user secret.
 */
object CquetCrypto {
    const val KEY = "qzkj1kjghd=876&*"
    private const val TRANSFORMATION = "AES/ECB/PKCS5Padding"

    fun encryptPassword(password: String): String {
        val plaintext = JSONObject.quote(password)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(
            Cipher.ENCRYPT_MODE,
            SecretKeySpec(KEY.toByteArray(StandardCharsets.UTF_8), "AES"),
        )
        val first = Base64.getEncoder().encodeToString(cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8)))
        return Base64.getEncoder().encodeToString(first.toByteArray(StandardCharsets.UTF_8))
    }
}
