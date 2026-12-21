package com.foxclass.app.source

import com.foxclass.app.security.NativeCredentialStore
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

class ChaoxingSourceAdapterTest {
    private val firstWeekMillis = ZonedDateTime.of(2026, 9, 7, 0, 0, 0, 0, ZoneId.of("Asia/Shanghai"))
        .toInstant().toEpochMilli()

    private fun newAdapter(
        transport: FakeHttpTransport,
        store: InMemorySecretStore = InMemorySecretStore(),
        now: () -> Long = { 1_800_000_000_000L },
    ): Pair<ChaoxingSourceAdapter, NativeCredentialStore> {
        val credentials = NativeCredentialStore(store)
        return ChaoxingSourceAdapter(credentials, transport, clock = now) to credentials
    }

    private fun decryptChaoxing(value: String): String {
        val keyBytes = ChaoxingCrypto.KEY.toByteArray(StandardCharsets.UTF_8)
        val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
        cipher.init(
            Cipher.DECRYPT_MODE,
            SecretKeySpec(keyBytes.copyOfRange(0, 16), "AES"),
            IvParameterSpec(keyBytes.copyOfRange(0, 16)),
        )
        return String(cipher.doFinal(Base64.getDecoder().decode(value)), StandardCharsets.UTF_8)
    }

    private fun lesson(
        courseId: String,
        name: String?,
        day: Int,
        start: Int,
        length: Int,
        week: Int,
        teacher: String = "Synthetic Teacher",
        location: String = "Room 1",
    ): JSONObject = JSONObject()
        .put("courseId", courseId)
        .put("name", name ?: "")
        .put("teacherName", teacher)
        .put("location", location)
        .put("dayOfWeek", day)
        .put("beginNumber", start)
        .put("length", length)
        .put("weeks", week.toString())

    private fun weekPayload(week: Int, lessons: List<JSONObject>): String {
        val curriculum = JSONObject()
            .put("schoolYear", "2026")
            .put("semester", 1)
            .put("currentWeek", 2)
            .put("realCurrentWeek", 2)
            .put("maxWeek", 4)
            .put("firstWeekDate", firstWeekMillis)
            .put("lessonTimeConfigArray", JSONArray(listOf("08:00-08:45", "08:50-09:35")))
        val data = JSONObject()
            .put("curriculum", curriculum)
            .put("lessonArray", JSONArray(lessons))
        return JSONObject()
            .put("result", 1)
            .put("msg", JSONObject.NULL)
            .put("data", data)
            .toString()
    }

    @Test
    fun passwordLoginSavesEncryptedSessionAndRememberedCredential() {
        val store = InMemorySecretStore()
        val transport = FakeHttpTransport { request ->
            when (pathOf(request)) {
                "/fanyalogin" -> {
                    val form = formOf(request)
                    assertEquals("-1", form["fid"])
                    assertEquals("", form["validate"])
                    assertEquals("synthetic-user", decryptChaoxing(form["uname"]!!))
                    assertEquals("synthetic-password", decryptChaoxing(form["password"]!!))
                    assertFalse(request.body!!.contains("synthetic-password"))
                    jsonObjectResponse(
                        JSONObject().put("status", true).put("url", "https://i.chaoxing.com"),
                        cookies = listOf(
                            "UID=synthetic-uid; Domain=.chaoxing.com; Path=/; Max-Age=86400",
                            "vc3=synthetic-session; Domain=.chaoxing.com; Path=/; Max-Age=86400",
                        ),
                    )
                }
                "/base/getToken" -> {
                    assertTrue(request.headers["Cookie"]?.contains("UID=synthetic-uid") == true)
                    jsonObjectResponse(JSONObject().put("status", true).put("data", "synthetic-page-token"))
                }
                else -> error("unexpected path ${pathOf(request)}")
            }
        }
        val (adapter, credentials) = newAdapter(transport, store)
        adapter.loginWithPassword("synthetic-user", "synthetic-password", remember = true)

        assertTrue(credentials.hasStoredPassword("chaoxing"))
        val stored = credentials.readCredential("chaoxing")
        assertEquals("synthetic-user", stored?.username)
        assertEquals("synthetic-password", stored?.password)
        assertNotNull(store.getString("session.chaoxing.v1"))
        assertEquals("VALID", adapter.checkSession())
        assertEquals("synthetic-session", adapter.cookieJarForTest().headerFor("https://kb.chaoxing.com/")?.let { header ->
            header.split(';').map { it.trim() }.first { it.startsWith("vc3=") }.substringAfter('=')
        })
    }

    @Test
    fun loginFailuresMapToCredentialOrVerificationErrors() {
        val transport = FakeHttpTransport { request ->
            when (request.body) {
                "captcha" -> jsonObjectResponse(JSONObject().put("status", false).put("msg", "需要图形验证码"))
                else -> jsonObjectResponse(JSONObject().put("status", false).put("msg2", "密码错误"))
            }
        }
        val store = InMemorySecretStore()
        val (adapter, _) = newAdapter(transport, store)
        try {
            adapter.loginWithPassword("u", "p")
            fail("expected failure")
        } catch (error: SourceException) {
            assertEquals("AUTH_INVALID_CREDENTIALS", error.code)
        }
        val captchaTransport = FakeHttpTransport {
            jsonObjectResponse(JSONObject().put("status", false).put("msg", "请完成验证码"))
        }
        try {
            newAdapter(captchaTransport).first.loginWithPassword("u", "p")
            fail("expected failure")
        } catch (error: SourceException) {
            assertEquals("AUTH_REQUIRES_VERIFICATION", error.code)
        }
        assertFalse(store.getString("session.chaoxing.v1")?.isNotEmpty() == true)
    }

    @Test
    fun smsCodeLoginDoesNotStorePasswordAndRejectsGraphicalCaptchaRequirement() {
        val transport = FakeHttpTransport { request ->
            when (pathOf(request)) {
                "/num/booleanCode" -> {
                    assertEquals("POST", request.method)
                    jsonResponse("false")
                }
                "/num/phonecode" -> jsonObjectResponse(JSONObject().put("result", true).put("msg", "sent"))
                "/fanyaloginbycode" -> {
                    val form = formOf(request)
                    assertEquals("18500000000", form["uname"])
                    assertTrue(request.body!!.contains("%25"))
                    assertEquals(
                        "synthetic-code",
                        decryptChaoxing(java.net.URLDecoder.decode(form["verCode"]!!, StandardCharsets.UTF_8)),
                    )
                    jsonObjectResponse(
                        JSONObject().put("status", true).put("url", "https://i.chaoxing.com"),
                        cookies = listOf("UID=synthetic-uid; Domain=.chaoxing.com; Path=/; Max-Age=86400"),
                    )
                }
                else -> error("unexpected path ${pathOf(request)}")
            }
        }
        val store = InMemorySecretStore()
        val credentials = NativeCredentialStore(store)
        val adapter = ChaoxingSourceAdapter(credentials, transport)
        val result = adapter.requestLoginCode("18500000000")
        assertTrue(result.sent)
        assertNotNull(result.retryAfterSeconds)
        adapter.loginWithSmsCode("18500000000", "synthetic-code")
        assertFalse(credentials.hasStoredPassword("chaoxing"))
        val stored = credentials.readCredential("chaoxing")
        assertEquals("18500000000", stored?.username)
        assertEquals("sms", stored?.loginMethod)
        assertTrue(adapter.cookieJarForTest().hasCookies())

        val captchaTransport = FakeHttpTransport { jsonResponse("true") }
        try {
            newAdapter(captchaTransport).first.requestLoginCode("18500000000")
            fail("expected verification requirement")
        } catch (error: SourceException) {
            assertEquals("AUTH_REQUIRES_VERIFICATION", error.code)
        }
    }

    @Test
    fun smsLoginWrongCodeMapsToInvalidCredentialsInsteadOfGraphicalCaptcha() {
        val transport = FakeHttpTransport { request ->
            when (pathOf(request)) {
                "/fanyaloginbycode" -> jsonObjectResponse(
                    JSONObject().put("status", false).put("msg2", "验证码错误"),
                )
                else -> error("unexpected path ${pathOf(request)}")
            }
        }
        val (adapter, _) = newAdapter(transport)
        try {
            adapter.loginWithSmsCode("18500000000", "000000")
            fail("expected failure")
        } catch (error: SourceException) {
            assertEquals("AUTH_INVALID_CREDENTIALS", error.code)
            assertEquals("短信验证码错误，请检查后重试", error.message)
            assertFalse(error.details.containsKey("verification"))
        }
    }

    @Test
    fun captchaFlowVerifiesValidateAndAllowsSmsSendWhenServerRequiresVerification() {
        val transport = FakeHttpTransport { request ->
            when (pathOf(request)) {
                "/captcha/get/conf" -> {
                    assertEquals("GET", request.method)
                    jsonResponse(
                        "cx_captcha_function({\"t\":1800000000000,\"captchaId\":\"synthetic-captcha\"})",
                    )
                }
                "/captcha/get/verification/image" -> {
                    val query = queryOf(request)
                    assertEquals("cx_captcha_function", query["callback"])
                    assertEquals("textclick", query["type"])
                    assertEquals("1.1.20", query["version"])
                    assertTrue(query["captchaKey"]!!.matches(Regex("[0-9a-f]{32}")))
                    assertTrue(query["token"]!!.contains(':'))
                    assertTrue(query["iv"]!!.matches(Regex("[0-9a-f]{32}")))
                    jsonResponse(
                        "cx_captcha_function(" +
                            JSONObject()
                                .put("token", "synthetic-image-token")
                                .put(
                                    "imageVerificationVo",
                                    JSONObject()
                                        .put("type", "textclick")
                                        .put("originImage", "https://captcha.example/synthetic.jpg")
                                        .put("context", "synthetic context"),
                                )
                                .toString() +
                            ")",
                    )
                }
                "/captcha/check/verification/result" -> {
                    val query = queryOf(request)
                    assertEquals("synthetic-image-token", query["token"])
                    assertEquals("[]", query["coordinate"])
                    assertEquals("a", query["t"])
                    assertEquals("10", query["runEnv"])
                    val points = JSONArray(query["textClickArr"])
                    assertEquals(2, points.length())
                    assertEquals(10, points.getJSONObject(0).getInt("x"))
                    assertEquals(20, points.getJSONObject(0).getInt("y"))
                    val extra = JSONObject().put("validate", "validate_synthetic")
                    jsonResponse(
                        JSONObject()
                            .put("error", 0)
                            .put("msg", "ok")
                            .put("result", true)
                            .put("extraData", extra.toString())
                            .let { "cx_captcha_function(${it})" },
                    )
                }
                "/num/booleanCode" -> {
                    assertEquals("POST", request.method)
                    jsonResponse("true")
                }
                "/num/phonecode" -> {
                    assertEquals("validate_synthetic", queryOf(request)["validate"])
                    jsonObjectResponse(JSONObject().put("result", true).put("msg", "sent"))
                }
                else -> error("unexpected path ${pathOf(request)}")
            }
        }
        val (adapter, _) = newAdapter(transport)
        val challenge = adapter.requestLoginCaptcha("sms")
        assertEquals("text_click", challenge.kind)
        assertEquals("https://captcha.example/synthetic.jpg", challenge.image)
        assertEquals("synthetic context", challenge.context)
        assertTrue(adapter.submitLoginCaptcha(challenge.challengeId, listOf(10 to 20, 30 to 40), null))
        val code = adapter.requestLoginCode("18500000000")
        assertTrue(code.sent)
    }

    @Test
    fun fullSemesterFetchMergesWeekPatternsAndReportsInvalidEntries() {
        val week2Lessons = listOf(
            lesson("course-a", "Synthetic Math", 1, 1, 2, 2),
            lesson("course-c", "Synthetic Physics", 2, 5, 2, 2),
            lesson("course-invalid", "", 1, 1, 2, 2),
        )
        val transport = FakeHttpTransport { request ->
            if (pathOf(request) == "/fanyalogin") {
                return@FakeHttpTransport jsonObjectResponse(
                    JSONObject().put("status", true),
                    cookies = listOf("UID=synthetic-uid; Domain=.chaoxing.com; Path=/; Max-Age=86400"),
                )
            }
            assertEquals("/curriculum/getMyLessons", pathOf(request))
            val week = queryOf(request)["week"]?.toIntOrNull()
            when (week) {
                null -> jsonResponse(weekPayload(2, week2Lessons))
                1 -> jsonResponse(
                    weekPayload(
                        1,
                        listOf(
                            lesson("course-a", "Synthetic Math", 1, 1, 2, 1),
                            lesson("course-b", "Synthetic Lab", 3, 3, 2, 1),
                        ),
                    ),
                )
                2 -> jsonResponse(weekPayload(2, week2Lessons))
                3 -> jsonResponse(
                    weekPayload(
                        3,
                        listOf(
                            lesson("course-a", "Synthetic Math", 1, 1, 2, 3),
                            lesson("course-b", "Synthetic Lab", 3, 3, 2, 3),
                        ),
                    ),
                )
                4 -> jsonResponse(
                    weekPayload(
                        4,
                        listOf(
                            lesson("course-a", "Synthetic Math", 1, 1, 2, 4),
                            lesson("course-c", "Synthetic Physics", 2, 5, 2, 4),
                        ),
                    ),
                )
                else -> error("unexpected week $week")
            }
        }
        val (adapter, _) = newAdapter(transport)
        adapter.loginWithPassword("synthetic-user", "synthetic-password")
        val snapshot = adapter.fetchCourses()
        assertEquals("chaoxing", snapshot.sourceId)
        assertEquals("2026-2027-1", snapshot.semesterHint.name)
        assertEquals("2026-09-07", snapshot.semesterHint.startDate)
        assertEquals(4, snapshot.semesterHint.totalWeeks)
        assertEquals(2, snapshot.week.current)
        assertEquals(4, snapshot.week.max)
        assertEquals(listOf("08:00-08:45", "08:50-09:35"), snapshot.lessonTimes)
        assertEquals(3, snapshot.courses.size)
        val math = snapshot.courses.first { it.externalId == "course-a" }
        assertEquals("Synthetic Math", math.title)
        assertEquals(listOf(SourceMeeting(1, 1, 2, 1, 4, "all")), math.meetings)
        val lab = snapshot.courses.first { it.externalId == "course-b" }
        assertEquals(listOf(SourceMeeting(3, 3, 2, 1, 3, "odd")), lab.meetings)
        val physics = snapshot.courses.first { it.externalId == "course-c" }
        assertEquals(listOf(SourceMeeting(2, 5, 2, 2, 4, "even")), physics.meetings)
        val dropped = snapshot.warnings.firstOrNull { it.code == "INVALID_ENTRY_DROPPED" }
        assertEquals(1, dropped?.count)
    }

    @Test
    fun fetchWithoutSessionReturnsSessionExpiredAndLogoutClearsCredential() {
        val emptyTransport = FakeHttpTransport { error("network must not be called without a session") }
        val empty = newAdapter(emptyTransport).first
        try {
            empty.fetchCourses()
            fail("expected session expired")
        } catch (error: SourceException) {
            assertEquals("SESSION_EXPIRED", error.code)
        }

        val store = InMemorySecretStore()
        val transport = FakeHttpTransport { request ->
            when (pathOf(request)) {
                "/fanyalogin" -> jsonObjectResponse(
                    JSONObject().put("status", true),
                    cookies = listOf("UID=synthetic-uid; Domain=.chaoxing.com; Path=/; Max-Age=86400"),
                )
                else -> error("unexpected path ${pathOf(request)}")
            }
        }
        val (adapter, credentials) = newAdapter(transport, store)
        adapter.loginWithPassword("synthetic-user", "synthetic-password")
        adapter.clearSession()
        assertFalse(adapter.cookieJarForTest().hasCookies())
        assertTrue(credentials.hasStoredPassword("chaoxing"))
        adapter.silentRelogin()
        assertTrue(adapter.cookieJarForTest().hasCookies())
        adapter.logout(forgetCredentials = true)
        assertFalse(credentials.hasStoredPassword("chaoxing"))
        assertNull(credentials.readCredential("chaoxing"))
        assertFalse(adapter.cookieJarForTest().hasCookies())
    }
}
