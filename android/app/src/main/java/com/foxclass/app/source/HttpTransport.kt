package com.foxclass.app.source

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

data class HttpRequest(
    val method: String,
    val url: String,
    val headers: Map<String, String> = emptyMap(),
    val body: String? = null,
    val contentType: String? = null,
)

data class HttpResponse(
    val statusCode: Int,
    val headers: Map<String, List<String>> = emptyMap(),
    val body: String = "",
    val finalUrl: String = "",
)

interface HttpTransport {
    fun execute(request: HttpRequest): HttpResponse
}

/**
 * Dependency-free HTTP transport. Plugin methods run on Capacitor's plugin thread,
 * so blocking calls here never block the WebView main thread.
 */
class UrlConnectionTransport(
    private val connectTimeoutMs: Int = 12_000,
    private val readTimeoutMs: Int = 25_000,
    private val followRedirects: Boolean = false,
) : HttpTransport {
    override fun execute(request: HttpRequest): HttpResponse {
        var connection: HttpURLConnection? = null
        try {
            connection = (URL(request.url).openConnection() as HttpURLConnection).apply {
                requestMethod = request.method
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                instanceFollowRedirects = followRedirects
                useCaches = false
            }
            request.headers.forEach { (key, value) -> connection.setRequestProperty(key, value) }
            request.contentType?.let { connection.setRequestProperty("Content-Type", it) }
            val bodyBytes = request.body?.toByteArray(StandardCharsets.UTF_8)
            if (bodyBytes != null) {
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(bodyBytes.size)
                connection.outputStream.use { it.write(bodyBytes) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() } ?: ""
            val headers = connection.headerFields
                .entries
                .filter { it.key != null }
                .associate { entry ->
                    entry.key.lowercase() to (entry.value ?: emptyList())
                }
            return HttpResponse(status, headers, text, connection.url.toString())
        } catch (error: SocketTimeoutException) {
            throw SourceException("TIMEOUT", "请求超时，请稍后重试")
        } catch (error: IOException) {
            throw SourceException("NETWORK", "网络连接失败，请检查网络后重试")
        } catch (error: Exception) {
            throw SourceException("NETWORK", "网络请求失败")
        } finally {
            connection?.disconnect()
        }
    }
}

// URLEncoder.encode(String, Charset) is API 33+; the String overload works on the minSdk 26+.
internal fun urlEncode(value: String): String =
    URLEncoder.encode(value, StandardCharsets.UTF_8.name())

internal fun formEncode(values: Map<String, String>): String =
    values.entries.joinToString("&") { (key, value) -> "${urlEncode(key)}=${urlEncode(value)}" }

internal fun queryEncode(values: Map<String, String>): String =
    values.entries.joinToString("&") { (key, value) -> "${urlEncode(key)}=${urlEncode(value)}" }

internal fun parseJsonObject(text: String?): JSONObject? {
    if (text.isNullOrBlank()) return null
    return runCatching { JSONObject(text) }.getOrNull()
}

internal fun parseJsonpObject(text: String?): JSONObject? {
    if (text.isNullOrBlank()) return null
    val trimmed = text.trim()
    parseJsonObject(trimmed)?.let { return it }
    val start = trimmed.indexOf('(')
    val end = trimmed.lastIndexOf(')')
    if (start < 0 || end <= start) return null
    return parseJsonObject(trimmed.substring(start + 1, end))
}

internal fun looksLikeHtml(text: String?): Boolean {
    if (text == null) return false
    val trimmed = text.trimStart()
    return trimmed.startsWith("<") ||
        trimmed.contains("<html", ignoreCase = true) ||
        trimmed.contains("<!doctype", ignoreCase = true)
}

internal fun String?.indicatesAuthFailure(): Boolean {
    if (this.isNullOrBlank()) return false
    val markers = listOf(
        "登录",
        "登入",
        "重新登",
        "会话",
        "失效",
        "过期",
        "未授权",
        "not login",
        "session expired",
    )
    return markers.any { contains(it, ignoreCase = true) }
}

internal fun JSONObject.stringOrNull(key: String): String? {
    if (!has(key) || isNull(key)) return null
    val value = optString(key).trim()
    return value.takeIf { it.isNotEmpty() && it != "null" }
}

internal fun JSONObject.intOrNull(key: String): Int? {
    if (!has(key) || isNull(key)) return null
    return when (val raw = opt(key)) {
        is Number -> raw.toInt()
        is String -> raw.trim().toIntOrNull()
        else -> null
    }
}

internal fun JSONObject.booleanOrNull(key: String): Boolean? {
    if (!has(key) || isNull(key)) return null
    return when (val raw = opt(key)) {
        is Boolean -> raw
        is Number -> raw.toInt() != 0
        is String -> when (raw.trim().lowercase()) {
            "true", "1" -> true
            "false", "0" -> false
            else -> null
        }
        else -> null
    }
}
