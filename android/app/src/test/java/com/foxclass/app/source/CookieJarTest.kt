package com.foxclass.app.source

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CookieJarTest {
    @Test
    fun domainCookiesAreScopedToSubdomainsAndHostOnlyCookiesStayOnHost() {
        val jar = CookieJar(now = { 1_000L })
        jar.store(
            "https://passport2.chaoxing.com/fanyalogin",
            listOf(
                "UID=synthetic-uid; Domain=.chaoxing.com; Path=/; Max-Age=600",
                "hostonly=synthetic-host; Path=/",
                "passportPath=synthetic-path; Path=/login",
            ),
        )
        val kb = jar.headerFor("https://kb.chaoxing.com/curriculum/getMyLessons")
        assertTrue(kb != null && kb.contains("UID=synthetic-uid"))
        assertFalse(kb!!.contains("hostonly"))
        assertFalse(kb.contains("passportPath"))

        val passport = jar.headerFor("https://passport2.chaoxing.com/login")
        assertTrue(passport != null && passport.contains("hostonly=synthetic-host"))
        assertTrue(passport != null && passport.contains("passportPath=synthetic-path"))
    }

    @Test
    fun expireReplaceClearAndSerializeRoundTrip() {
        var now = 1_000L
        val jar = CookieJar(now = { now })
        jar.store("https://passport2.chaoxing.com/", listOf("A=old; Domain=.chaoxing.com; Path=/"))
        jar.store("https://kb.chaoxing.com/", listOf("A=new; Domain=.chaoxing.com; Path=/"))
        assertEquals("A=new", jar.headerFor("https://kb.chaoxing.com/"))

        now = 2_000L
        val encoded = jar.serialize()
        assertTrue(encoded.isNotBlank())

        val restored = CookieJar(now = { 2_000L })
        restored.restore(encoded)
        assertEquals("A=new", restored.headerFor("https://kb.chaoxing.com/"))

        jar.store("https://kb.chaoxing.com/", listOf("A=gone; Domain=.chaoxing.com; Path=/; Max-Age=0"))
        assertNull(jar.headerFor("https://kb.chaoxing.com/"))
        assertFalse(jar.hasCookies())

        restored.clear()
        assertFalse(restored.hasCookies())
    }

    @Test
    fun invalidSerializedSessionIsIgnored() {
        val jar = CookieJar()
        jar.restore("not-json")
        assertFalse(jar.hasCookies())
    }
}
