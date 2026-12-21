package com.foxclass.app.source

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ChaoxingCaptchaTest {
    @Test
    fun tokenDerivationMatchesTheArchivedFrontendFormula() {
        val serverTime = 1_800_000_000_000L
        val key = ChaoxingCaptcha.captchaKey(serverTime, "synthetic-uuid")
        assertEquals("c853da83dc03cb3edcf4437dbc70a9f3", key)
        assertEquals(
            "a236f3507b470a2d05d1d772a23b004c:1800000300000",
            ChaoxingCaptcha.requestToken(serverTime, "synthetic-captcha", "textclick", key),
        )
    }

    @Test
    fun randomIvIsThirtyTwoHexChars() {
        val iv = ChaoxingCaptcha.randomIv()
        assertTrue(iv.matches(Regex("[0-9a-f]{32}")))
    }
}
