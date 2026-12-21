package com.foxclass.app.source

import com.foxclass.app.security.NativeCredentialStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * Optional real-environment contract checks. They are skipped unless the four
 * FOXCLASS_*_TEST_* variables are provided by the test runner. Credentials are
 * never printed, written to files, or included in assertion messages.
 */
class LiveSourceAdaptersTest {
    @Test
    fun chaoxingPasswordLoginAndFetchWhenEnvironmentIsProvided() {
        val user = System.getenv("FOXCLASS_CHAOXING_TEST_USER")
        val password = System.getenv("FOXCLASS_CHAOXING_TEST_PASSWORD")
        assumeTrue(user != null && password != null && user.isNotBlank() && password.isNotBlank())
        val store = InMemorySecretStore()
        val credentials = NativeCredentialStore(store)
        val adapter = ChaoxingSourceAdapter(credentials, UrlConnectionTransport())
        adapter.loginWithPassword(user!!, password!!, remember = true)
        assertTrue(credentials.hasStoredPassword("chaoxing"))
        val snapshot = adapter.fetchCourses()
        assertEquals("chaoxing", snapshot.sourceId)
        assertTrue(snapshot.week.max != null && snapshot.week.max!! > 0)
        adapter.logout(forgetCredentials = true)
    }

    @Test
    fun cquetPasswordLoginAndFetchWhenEnvironmentIsProvided() {
        val user = System.getenv("FOXCLASS_CQUET_TEST_USER")
        val password = System.getenv("FOXCLASS_CQUET_TEST_PASSWORD")
        assumeTrue(user != null && password != null && user.isNotBlank() && password.isNotBlank())
        val store = InMemorySecretStore()
        val credentials = NativeCredentialStore(store)
        val adapter = CquetSourceAdapter(credentials, UrlConnectionTransport())
        adapter.loginWithPassword(user!!, password!!, remember = true)
        assertTrue(credentials.hasStoredPassword("cquet"))
        val snapshot = adapter.fetchCourses()
        assertEquals("cquet", snapshot.sourceId)
        assertTrue(snapshot.week.max != null && snapshot.week.max!! > 0)
        adapter.logout(forgetCredentials = true)
    }
}
