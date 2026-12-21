package com.foxclass.app.source

import com.foxclass.app.security.SecretStore
import org.json.JSONObject
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.Base64

class InMemorySecretStore : SecretStore {
    private val values = mutableMapOf<String, String>()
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

class FakeHttpTransport(
    private val handler: (HttpRequest) -> HttpResponse,
) : HttpTransport {
    val requests = mutableListOf<HttpRequest>()
    override fun execute(request: HttpRequest): HttpResponse {
        requests.add(request)
        return handler(request)
    }
}

fun jsonResponse(
    body: String,
    status: Int = 200,
    cookies: List<String> = emptyList(),
    headers: Map<String, List<String>> = emptyMap(),
): HttpResponse {
    val merged = headers.toMutableMap()
    if (cookies.isNotEmpty()) {
        merged["set-cookie"] = cookies
    }
    return HttpResponse(status, merged, body, "")
}

fun jsonObjectResponse(
    body: JSONObject,
    status: Int = 200,
    cookies: List<String> = emptyList(),
): HttpResponse = jsonResponse(body.toString(), status, cookies)

fun pathOf(request: HttpRequest): String = URI(request.url).path

fun queryOf(request: HttpRequest): Map<String, String> {
    val query = URI(request.url).rawQuery ?: return emptyMap()
    return query.split('&').filter { it.isNotBlank() }.associate { pair ->
        val index = pair.indexOf('=')
        val key = if (index >= 0) pair.substring(0, index) else pair
        val value = if (index >= 0) pair.substring(index + 1) else ""
        URLDecoder.decode(key, StandardCharsets.UTF_8) to URLDecoder.decode(value, StandardCharsets.UTF_8)
    }
}

fun formOf(request: HttpRequest): Map<String, String> {
    val body = request.body ?: return emptyMap()
    return body.split('&').filter { it.isNotBlank() }.associate { pair ->
        val index = pair.indexOf('=')
        val key = if (index >= 0) pair.substring(0, index) else pair
        val value = if (index >= 0) pair.substring(index + 1) else ""
        URLDecoder.decode(key, StandardCharsets.UTF_8) to URLDecoder.decode(value, StandardCharsets.UTF_8)
    }
}

fun encodeForm(values: Map<String, String>): String = values.entries.joinToString("&") { (key, value) ->
    URLEncoder.encode(key, StandardCharsets.UTF_8) + "=" + URLEncoder.encode(value, StandardCharsets.UTF_8)
}

fun base64Url(value: String): String = Base64.getUrlEncoder()
    .withoutPadding()
    .encodeToString(value.toByteArray(StandardCharsets.UTF_8))

fun syntheticJwt(expSeconds: Long): String {
    val header = base64Url("{\"alg\":\"HS512\"}")
    val payload = base64Url("{\"aud\":\"synthetic-user\",\"exp\":$expSeconds,\"iat\":${expSeconds - 14400}}")
    return "$header.$payload.synthetic-signature"
}
