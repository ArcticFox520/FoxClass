package com.foxclass.app.bridge

object BridgeContract {
    const val BRIDGE_VERSION = 1
    const val APP_ID = "com.foxclass.app"
    const val IMPLEMENTATION = "android"
    const val PLUGIN_VERSION = "0.1.0"

    fun info(): Map<String, Any> = mapOf(
        "bridgeVersion" to BRIDGE_VERSION,
        "appId" to APP_ID,
        "implementation" to IMPLEMENTATION,
        "pluginVersion" to PLUGIN_VERSION,
    )

    fun probeMatches(expected: String, stored: String?): Boolean =
        expected.isNotEmpty() && stored == expected
}
