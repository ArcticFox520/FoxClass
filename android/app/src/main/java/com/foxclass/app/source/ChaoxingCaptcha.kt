package com.foxclass.app.source

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Locale

/**
 * Public protocol helper for Chaoxing's web captcha widget (captcha.chaoxing.com).
 * The token derivation was verified against the archived frontend SDK and capture:
 *   captchaKey = md5(serverTime + uuid)
 *   token = md5(serverTime + captchaId + type + captchaKey) + ":" + (serverTime + 300000)
 */
object ChaoxingCaptcha {
    const val CAPTCHA_ID = "GcXX5vewqE7DezKGlyvleKCnkTglvGpL"
    const val TYPE = "textclick"
    const val VERSION = "1.1.20"
    const val CALLBACK = "cx_captcha_function"
    const val RUN_ENV = "10"
    const val TRUSTED = "a"
    const val TOKEN_TTL_MS = 300_000L
    const val REFERER =
        "https://passport2.chaoxing.com/login?loginType=2&newversion=true&fid=-1&hidecompletephone=0&ebook=0&allowSkip=0&forbidotherlogin=0&refer=https%3A%2F%2Fi.chaoxing.com&accounttip=&pwdtip=&quick=0&doubleFactorLogin=0&independentId=0&independentNameId=0&retainlogin=2&showForgetPwd=3"

    fun md5Hex(value: String): String =
        MessageDigest.getInstance("MD5")
            .digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(Locale.ROOT, it) }

    fun captchaKey(serverTime: Long, uuid: String): String = md5Hex("$serverTime$uuid")

    fun requestToken(serverTime: Long, captchaId: String, type: String, captchaKey: String): String =
        md5Hex("$serverTime$captchaId$type$captchaKey") + ":" + (serverTime + TOKEN_TTL_MS)

    fun randomUuid(): String = java.util.UUID.randomUUID().toString()

    fun randomIv(): String {
        val bytes = ByteArray(16)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(Locale.ROOT, it) }
    }
}
