package com.foxclass.app.bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BridgeContractTest {
    @Test
    fun bridgeInfoUsesVersionOneAndFoxClassAppId() {
        val info = BridgeContract.info()
        assertEquals(1, info["bridgeVersion"])
        assertEquals("com.foxclass.app", info["appId"])
        assertEquals("android", info["implementation"])
    }

    @Test
    fun probeMatchesOnlyExactStoredValue() {
        assertTrue(BridgeContract.probeMatches("probe-value", "probe-value"))
        assertFalse(BridgeContract.probeMatches("probe-value", "other"))
        assertFalse(BridgeContract.probeMatches("probe-value", null))
    }
}
