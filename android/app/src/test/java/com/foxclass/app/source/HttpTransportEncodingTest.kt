package com.foxclass.app.source

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets

class HttpTransportEncodingTest {
    @Test
    fun urlEncodingUsesUtf8AndFormSemantics() {
        assertEquals("a+b%2B%E7%9F%AD%E4%BF%A1", urlEncode("a b+短信"))
        assertEquals("k=v%26x", formEncode(mapOf("k" to "v&x")))
    }

    @Test
    fun urlEncodingDoesNotReferenceApi33CharsetOverload() {
        // URLEncoder.encode(String, Charset) is API 33+; target device is API 31.
        val classBytes = HttpTransportEncodingTest::class.java
            .getResourceAsStream("/com/foxclass/app/source/HttpTransportKt.class")!!
            .use { it.readBytes() }
        val classText = String(classBytes, StandardCharsets.ISO_8859_1)
        assertTrue(classText.contains("java/net/URLEncoder"))
        assertFalse(
            "URLEncoder.encode(String, Charset) requires API 33 and crashes on API 31",
            classText.contains("(Ljava/lang/String;Ljava/nio/charset/Charset;)Ljava/lang/String;"),
        )
    }
}
