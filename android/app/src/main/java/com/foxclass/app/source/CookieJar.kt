package com.foxclass.app.source

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Minimal session cookie jar for Chaoxing. Cookies stay native and are persisted
 * encrypted through the source's session namespace by the adapter. Never log values.
 */
class CookieJar(private val now: () -> Long = System::currentTimeMillis) {
    private data class StoredCookie(
        val name: String,
        val value: String,
        val domain: String,
        val path: String,
        val hostOnly: Boolean,
        val expiresAt: Long?,
    )

    private val cookies = mutableListOf<StoredCookie>()

    fun store(url: String, setCookieHeaders: List<String>) {
        if (setCookieHeaders.isEmpty()) return
        val uri = runCatching { URI(url) }.getOrNull() ?: return
        val host = uri.host?.lowercase(Locale.ROOT) ?: return
        val requestPath = uri.path?.ifEmpty { "/" } ?: "/"
        synchronized(cookies) {
            setCookieHeaders.forEach { header ->
                parseCookie(header, host, requestPath)?.let { incoming ->
                    cookies.removeAll {
                        it.name == incoming.name &&
                            it.domain == incoming.domain &&
                            it.path == incoming.path
                    }
                    val expired = incoming.expiresAt != null && incoming.expiresAt <= now()
                    if (!expired) cookies.add(incoming)
                }
            }
            pruneLocked()
        }
    }

    fun headerFor(url: String): String? {
        val uri = runCatching { URI(url) }.getOrNull() ?: return null
        val host = uri.host?.lowercase(Locale.ROOT) ?: return null
        val path = uri.path?.ifEmpty { "/" } ?: "/"
        synchronized(cookies) {
            pruneLocked()
            val matched = cookies.filter { matches(it, host, path) }
            if (matched.isEmpty()) return null
            return matched.joinToString("; ") { "${it.name}=${it.value}" }
        }
    }

    fun hasCookies(): Boolean = synchronized(cookies) {
        pruneLocked()
        cookies.isNotEmpty()
    }

    fun clear() = synchronized(cookies) {
        cookies.clear()
    }

    fun serialize(): String {
        synchronized(cookies) {
            pruneLocked()
            val array = JSONArray()
            cookies.forEach { cookie ->
                array.put(
                    JSONObject()
                        .put("name", cookie.name)
                        .put("value", cookie.value)
                        .put("domain", cookie.domain)
                        .put("path", cookie.path)
                        .put("hostOnly", cookie.hostOnly)
                        .put("expiresAt", cookie.expiresAt ?: JSONObject.NULL),
                )
            }
            return array.toString()
        }
    }

    fun restore(raw: String?) {
        if (raw.isNullOrBlank()) return
        synchronized(cookies) {
            val parsed = runCatching { JSONArray(raw) }.getOrNull() ?: return
            cookies.clear()
            for (i in 0 until parsed.length()) {
                val item = parsed.optJSONObject(i) ?: continue
                val name = item.optString("name").trim()
                val domain = item.optString("domain").trim().lowercase(Locale.ROOT)
                if (name.isEmpty() || domain.isEmpty()) continue
                val expiresAt = if (item.has("expiresAt") && !item.isNull("expiresAt")) {
                    item.optLong("expiresAt")
                } else {
                    null
                }
                cookies.add(
                    StoredCookie(
                        name = name,
                        value = item.optString("value"),
                        domain = domain,
                        path = item.optString("path").ifEmpty { "/" },
                        hostOnly = item.optBoolean("hostOnly", false),
                        expiresAt = expiresAt,
                    ),
                )
            }
            pruneLocked()
        }
    }

    private fun parseCookie(header: String, host: String, requestPath: String): StoredCookie? {
        val parts = header.split(';').map { it.trim() }
        if (parts.isEmpty()) return null
        val first = parts[0]
        val separator = first.indexOf('=')
        if (separator <= 0) return null
        val name = first.substring(0, separator).trim()
        val value = first.substring(separator + 1).trim()
        if (name.isEmpty()) return null

        var domain = host
        var hostOnly = true
        var path = defaultPath(requestPath)
        var maxAgeSeconds: Long? = null
        var expiresAt: Long? = null

        parts.drop(1).forEach { attribute ->
            val eq = attribute.indexOf('=')
            val key = if (eq >= 0) attribute.substring(0, eq).trim().lowercase(Locale.ROOT) else attribute.lowercase(Locale.ROOT)
            val valuePart = if (eq >= 0) attribute.substring(eq + 1).trim() else ""
            when (key) {
                "domain" -> {
                    val candidate = valuePart.trimStart('.').lowercase(Locale.ROOT)
                    if (candidate.isNotEmpty() && domainMatches(host, candidate)) {
                        domain = candidate
                        hostOnly = false
                    } else if (candidate.isNotEmpty()) {
                        return null
                    }
                }
                "path" -> {
                    if (valuePart.startsWith("/")) path = valuePart
                }
                "max-age" -> {
                    valuePart.toLongOrNull()?.let { maxAgeSeconds = it }
                }
                "expires" -> {
                    if (expiresAt == null) expiresAt = parseExpires(valuePart)
                }
            }
        }

        val finalExpiry = when {
            maxAgeSeconds != null -> {
                if (maxAgeSeconds!! <= 0) now() - 1 else now() + maxAgeSeconds!! * 1000
            }
            expiresAt != null -> expiresAt
            else -> null
        }

        return StoredCookie(name, value, domain, path, hostOnly, finalExpiry)
    }

    private fun parseExpires(value: String): Long? = runCatching {
        ZonedDateTime.parse(value, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli()
    }.getOrNull()

    private fun defaultPath(requestPath: String): String {
        val lastSlash = requestPath.lastIndexOf('/')
        return if (lastSlash <= 0) "/" else requestPath.substring(0, lastSlash)
    }

    private fun pruneLocked() {
        val current = now()
        cookies.removeAll { it.expiresAt != null && it.expiresAt <= current }
    }

    private fun matches(cookie: StoredCookie, host: String, path: String): Boolean {
        val domainOk = if (cookie.hostOnly) {
            host == cookie.domain
        } else {
            domainMatches(host, cookie.domain)
        }
        if (!domainOk) return false
        val pathOk = cookie.path == "/" ||
            path == cookie.path ||
            path.startsWith(cookie.path.trimEnd('/') + "/")
        return pathOk
    }

    private fun domainMatches(host: String, domain: String): Boolean =
        host == domain || host.endsWith(".$domain")
}
