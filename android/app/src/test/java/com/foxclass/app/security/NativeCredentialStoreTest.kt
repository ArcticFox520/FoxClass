package com.foxclass.app.security

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private class FakeSecretStore : SecretStore {
    val values = mutableMapOf<String, String>()
    override fun getString(key: String): String? = values[key]
    override fun putString(key: String, value: String) {
        values[key] = value
    }
    override fun remove(key: String) {
        values.remove(key)
    }
    override fun clear() {
        values.clear()
    }
}

class NativeCredentialStoreTest {
    @Test
    fun credentialsAreIsolatedPerSourceAndSupportPasswordLookup() {
        val secret = FakeSecretStore()
        val store = NativeCredentialStore(secret)
        store.saveCredential("chaoxing", "userA", "passA", "password")
        store.saveCredential("cquet", "userB", null, "sms")

        assertEquals("userA", store.readCredential("chaoxing")?.username)
        assertEquals("passA", store.readCredential("chaoxing")?.password)
        assertTrue(store.hasStoredPassword("chaoxing"))
        assertEquals("userB", store.readCredential("cquet")?.username)
        assertFalse(store.hasStoredPassword("cquet"))

        store.clearCredential("chaoxing")
        assertNull(store.readCredential("chaoxing"))
        assertEquals("userB", store.readCredential("cquet")?.username)
    }

    @Test
    fun sessionsAreIsolatedPerSource() {
        val secret = FakeSecretStore()
        val store = NativeCredentialStore(secret)
        store.saveSession("chaoxing", "cookie-a")
        store.saveSession("cquet", "token-b")
        assertEquals("cookie-a", store.readSession("chaoxing"))
        assertEquals("token-b", store.readSession("cquet"))
        store.clearSession("chaoxing")
        assertNull(store.readSession("chaoxing"))
        assertEquals("token-b", store.readSession("cquet"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun sourceIdMustBeSafeKeySegment() {
        NativeCredentialStore(FakeSecretStore()).readCredential("bad/source")
    }
}
