package com.foxclass.app.bridge

import com.foxclass.app.security.SecureCredentialStore
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "FoxClassBridge")
class FoxClassBridgePlugin : Plugin() {
    private val secureStore: SecureCredentialStore by lazy {
        SecureCredentialStore(context)
    }

    @PluginMethod
    fun getBridgeInfo(call: PluginCall) {
        val payload = JSObject()
        BridgeContract.info().forEach { (key, value) -> payload.put(key, value) }
        call.resolve(payload)
    }

    @PluginMethod
    fun ping(call: PluginCall) {
        val echo = call.getString("echo") ?: ""
        val payload = JSObject()
            .put("echo", echo)
            .put("pong", true)
        call.resolve(payload)
    }

    @PluginMethod
    fun secureStorageSmokeTest(call: PluginCall) {
        try {
            val key = SMOKE_KEY
            val value = "smoke-" + System.nanoTime()
            secureStore.putString(key, value)
            val roundTrip = secureStore.getString(key) == value
            secureStore.remove(key)
            val removed = secureStore.getString(key) == null
            val payload = JSObject()
                .put("ok", roundTrip && removed)
                .put("roundTrip", roundTrip)
                .put("removed", removed)
            call.resolve(payload)
        } catch (error: Exception) {
            call.reject("Secure storage test failed", "SECURE_STORAGE_FAILED")
        }
    }

    @PluginMethod
    fun secureStorageWriteProbe(call: PluginCall) {
        val value = call.getString("value")
        if (value.isNullOrEmpty()) {
            call.reject("Probe value is required", "VALIDATION")
            return
        }
        try {
            secureStore.putString(PROBE_KEY, value)
            call.resolve(JSObject().put("written", true))
        } catch (error: Exception) {
            call.reject("Secure storage write failed", "SECURE_STORAGE_FAILED")
        }
    }

    @PluginMethod
    fun secureStorageVerifyProbe(call: PluginCall) {
        val expected = call.getString("value") ?: ""
        try {
            val stored = secureStore.getString(PROBE_KEY)
            val payload = JSObject()
                .put("exists", stored != null)
                .put("matches", BridgeContract.probeMatches(expected, stored))
            call.resolve(payload)
        } catch (error: Exception) {
            call.reject("Secure storage read failed", "SECURE_STORAGE_FAILED")
        }
    }

    @PluginMethod
    fun secureStorageClearProbe(call: PluginCall) {
        try {
            secureStore.remove(PROBE_KEY)
            val payload = JSObject().put("cleared", secureStore.getString(PROBE_KEY) == null)
            call.resolve(payload)
        } catch (error: Exception) {
            call.reject("Secure storage clear failed", "SECURE_STORAGE_FAILED")
        }
    }

    private companion object {
        const val SMOKE_KEY = "stage3.smoke.ephemeral"
        const val PROBE_KEY = "stage3.smoke.probe"
    }
}
