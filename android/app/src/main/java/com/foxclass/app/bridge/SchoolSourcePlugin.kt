package com.foxclass.app.bridge

import com.foxclass.app.security.NativeCredentialStore
import com.foxclass.app.security.SecureCredentialStore
import com.foxclass.app.source.ChaoxingSourceAdapter
import com.foxclass.app.source.CquetSourceAdapter
import com.foxclass.app.source.HttpTransport
import com.foxclass.app.source.SchoolSourceAdapter
import com.foxclass.app.source.SourceCatalog
import com.foxclass.app.source.SourceException
import com.foxclass.app.source.UrlConnectionTransport
import com.foxclass.app.source.toJson
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Native boundary for Chaoxing and CQUET. Only sanitized status/snapshot data
 * crosses the bridge; credentials, cookies, JWTs and verification codes stay native.
 */
@CapacitorPlugin(name = "SchoolSourcePlugin")
class SchoolSourcePlugin : Plugin() {
    private val secureStore: SecureCredentialStore by lazy {
        SecureCredentialStore(context)
    }
    private val credentialStore: NativeCredentialStore by lazy {
        NativeCredentialStore(secureStore)
    }
    private val transport: HttpTransport by lazy {
        UrlConnectionTransport()
    }
    private val adapters: Map<String, SchoolSourceAdapter> by lazy {
        mapOf(
            "chaoxing" to ChaoxingSourceAdapter(credentialStore, transport),
            "cquet" to CquetSourceAdapter(credentialStore, transport),
        )
    }

    @PluginMethod
    fun getCapabilities(call: PluginCall) {
        val sources = JSArray()
        SourceCatalog.descriptors.forEach { sources.put(it.toJson()) }
        call.resolve(JSObject().put("sources", sources))
    }

    @PluginMethod
    fun loginWithPassword(call: PluginCall) {
        runSource(call) { sourceId, adapter ->
            val username = call.getString("username") ?: ""
            val password = call.getString("password") ?: ""
            val remember = call.getBoolean("remember", true) ?: true
            adapter.loginWithPassword(username, password, remember)
            call.resolve(JSObject().put("state", "AUTHENTICATED"))
        }
    }

    @PluginMethod
    fun requestLoginCode(call: PluginCall) {
        runSource(call) { _, adapter ->
            val username = call.getString("username") ?: ""
            val result = adapter.requestLoginCode(username)
            val payload = JSObject().put("sent", result.sent)
            result.retryAfterSeconds?.let { payload.put("retryAfterSeconds", it) }
            call.resolve(payload)
        }
    }

    @PluginMethod
    fun loginWithSmsCode(call: PluginCall) {
        runSource(call) { _, adapter ->
            val username = call.getString("username") ?: ""
            val code = call.getString("code") ?: ""
            adapter.loginWithSmsCode(username, code)
            call.resolve(JSObject().put("state", "AUTHENTICATED"))
        }
    }

    @PluginMethod
    fun requestLoginCaptcha(call: PluginCall) {
        runSource(call) { _, adapter ->
            val purpose = call.getString("purpose")?.takeIf { it.isNotBlank() } ?: "password"
            val challenge = adapter.requestLoginCaptcha(purpose)
            val payload = JSObject()
                .put("challengeId", challenge.challengeId)
                .put("kind", challenge.kind)
                .put("image", challenge.image)
                .put("purpose", challenge.purpose)
            challenge.context?.let { payload.put("context", it) }
            call.resolve(payload)
        }
    }

    @PluginMethod
    fun submitLoginCaptcha(call: PluginCall) {
        runSource(call) { _, adapter ->
            val challengeId = call.getString("challengeId") ?: ""
            val points = mutableListOf<Pair<Int, Int>>()
            val array = call.getArray("points")
            if (array != null) {
                for (index in 0 until array.length()) {
                    val item = array.optJSONObject(index) ?: continue
                    val x = item.optInt("x", Int.MIN_VALUE)
                    val y = item.optInt("y", Int.MIN_VALUE)
                    if (x != Int.MIN_VALUE && y != Int.MIN_VALUE) {
                        points.add(x to y)
                    }
                }
            }
            adapter.submitLoginCaptcha(challengeId, points, call.getString("text"))
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun checkSession(call: PluginCall) {
        runSource(call) { _, adapter ->
            call.resolve(JSObject().put("status", adapter.checkSession()))
        }
    }

    @PluginMethod
    fun silentRelogin(call: PluginCall) {
        runSource(call) { _, adapter ->
            adapter.silentRelogin()
            call.resolve(JSObject().put("state", "AUTHENTICATED"))
        }
    }

    @PluginMethod
    fun fetchCourses(call: PluginCall) {
        runSource(call) { _, adapter ->
            val targetWeek = call.getInt("targetWeek")
            val snapshot = adapter.fetchCourses(targetWeek)
            call.resolve(JSObject().put("snapshot", snapshot.toJson()))
        }
    }

    @PluginMethod
    fun hasStoredPassword(call: PluginCall) {
        try {
            val sourceId = call.getString("sourceId")?.takeIf { it.isNotBlank() }
            if (sourceId == null || SourceCatalog.descriptor(sourceId) == null) {
                call.reject("数据源不存在", "VALIDATION")
                return
            }
            val stored = credentialStore.readCredential(sourceId)
            val payload = JSObject()
                .put("hasPassword", credentialStore.hasStoredPassword(sourceId))
                .put("loginMethod", stored?.loginMethod ?: "")
                .put("usernameMasked", maskUsername(stored?.username) ?: "")
            call.resolve(payload)
        } catch (error: Exception) {
            call.reject("读取凭据状态失败", "STORAGE")
        }
    }

    @PluginMethod
    fun clearSession(call: PluginCall) {
        runSource(call) { _, adapter ->
            adapter.clearSession()
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun logout(call: PluginCall) {
        runSource(call) { sourceId, adapter ->
            val forget = call.getBoolean("forgetCredentials", true) ?: true
            adapter.logout(forget)
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun getLoginDiagnostics(call: PluginCall) {
        // Kept deliberately empty until sanitized native diagnostics are wired in stage 8.
        call.resolve(JSObject().put("events", JSArray()))
    }

    private fun runSource(call: PluginCall, block: (String, SchoolSourceAdapter) -> Unit) {
        try {
            val sourceId = call.getString("sourceId")?.takeIf { it.isNotBlank() }
            if (sourceId == null) {
                call.reject("sourceId 不能为空", "VALIDATION")
                return
            }
            val adapter = adapters[sourceId]
            if (adapter == null) {
                call.reject("不支持的数据源", "NOT_SUPPORTED")
                return
            }
            block(sourceId, adapter)
        } catch (error: SourceException) {
            val data = JSObject()
            error.retryAfterSeconds?.let { data.put("retryAfterSeconds", it) }
            error.details.forEach { (key, value) -> data.put(key, value) }
            call.reject(error.message ?: "操作失败", error.code, data)
        } catch (error: Exception) {
            call.reject("操作失败，请稍后重试", "UNKNOWN")
        }
    }

    private fun maskUsername(username: String?): String? {
        if (username.isNullOrBlank()) return null
        if (username.all { it.isDigit() } && username.length >= 7) {
            return username.take(3) + "****" + username.takeLast(4)
        }
        return when {
            username.length <= 2 -> "**"
            else -> username.first() + "***" + username.last()
        }
    }
}
