package com.foxclass.app.source

import com.foxclass.app.security.NativeCredentialStore
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec

class CquetSourceAdapterTest {
    private fun decryptCquetPassword(encoded: String): String {
        val inner = String(Base64.getDecoder().decode(encoded), StandardCharsets.UTF_8)
        val cipher = Cipher.getInstance("AES/ECB/PKCS5Padding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(CquetCrypto.KEY.toByteArray(StandardCharsets.UTF_8), "AES"))
        return String(cipher.doFinal(Base64.getDecoder().decode(inner)), StandardCharsets.UTF_8)
    }

    private fun weekData(
        week: Int,
        courses: List<JSONObject>,
        includeDate: Boolean = false,
    ): String {
        val container = JSONObject()
            .put("topInfo", JSONArray().put(
                JSONObject()
                    .put("semesterId", "2026-2027-1")
                    .put("week", "2")
                    .put("today", "2026-09-08")
                    .put("maxWeek", "4"),
            ))
            .put("week", week)
            .put("courses", JSONArray(courses))
            .put(
                "nodesLst",
                JSONArray(listOf(
                    JSONObject().put("kssj", "08:00").put("jssj", "08:45"),
                    JSONObject().put("kssj", "08:50").put("jssj", "09:35"),
                )),
            )
        if (includeDate) {
            container.put(
                "date",
                JSONArray().put(
                    JSONObject()
                        .put("xqmc", "一")
                        .put("xqid", "1")
                        .put("rq", "7")
                        .put("mxrq", "2026-09-07")
                        .put("zc", "1"),
                ),
            )
        }
        return JSONObject()
            .put("code", "1")
            .put("Msg", "success")
            .put("data", JSONArray().put(container))
            .toString()
    }

    private fun course(
        planId: String,
        name: String?,
        day: Int,
        weekNote: String,
        weekDetails: String,
        classWeek: String,
        location: String = "Room 1",
    ): JSONObject = JSONObject()
        .put("jx0408id", planId)
        .put("jx0404id", "course-$planId")
        .put("courseName", name ?: "")
        .put("teacherName", "Synthetic Teacher")
        .put("location", location)
        .put("weekDay", day.toString())
        .put("weekNoteDetail", weekNote)
        .put("classWeek", classWeek)
        .put("classWeekDetails", weekDetails)

    private fun newAdapter(
        transport: FakeHttpTransport,
        store: InMemorySecretStore = InMemorySecretStore(),
        now: () -> Long = { 1_800_000_000_000L },
    ): Pair<CquetSourceAdapter, NativeCredentialStore> {
        val credentials = NativeCredentialStore(store)
        return CquetSourceAdapter(credentials, transport, clock = now) to credentials
    }

    @Test
    fun loginEncryptsPasswordStoresTokenAndRemembersCredential() {
        val futureExp = 1_900_000_000L
        val token = syntheticJwt(futureExp)
        val transport = FakeHttpTransport { request ->
            when (pathOf(request)) {
                "/cqdzgczyxy/login" -> {
                    val query = queryOf(request)
                    assertEquals("synthetic-student", query["userNo"])
                    assertEquals("1", query["encode"])
                    assertEquals("", query["captchaData"])
                    assertEquals("", query["codeVal"])
                    val decrypted = decryptCquetPassword(query["pwd"]!!)
                    assertEquals(JSONObject.quote("synthetic-password"), decrypted)
                    jsonObjectResponse(
                        JSONObject()
                            .put("code", "1")
                            .put("Msg", "synthetic ok")
                            .put("data", JSONObject().put("token", token)),
                    )
                }
                "/cqdzgczyxy/teachingWeek" -> jsonResponse(
                    JSONObject().put("code", "1").put("data", JSONArray().put(JSONObject().put("week", "1"))).toString(),
                )
                else -> error("unexpected path ${pathOf(request)}")
            }
        }
        val store = InMemorySecretStore()
        val (adapter, credentials) = newAdapter(transport, store)
        adapter.loginWithPassword("synthetic-student", "synthetic-password", remember = true)
        assertEquals(token, store.getString("session.cquet.v1"))
        assertTrue(credentials.hasStoredPassword("cquet"))
        val stored = credentials.readCredential("cquet")
        assertEquals("synthetic-student", stored?.username)
        assertEquals("synthetic-password", stored?.password)
        assertEquals("VALID", adapter.checkSession())

        adapter.clearSession()
        assertFalse(credentials.readCredential("cquet")?.password.isNullOrEmpty())
        assertTrue(adapter.checkSession() == "ABSENT")
        adapter.silentRelogin()
        assertEquals(token, store.getString("session.cquet.v1"))
        adapter.logout(forgetCredentials = true)
        assertFalse(credentials.hasStoredPassword("cquet"))
        assertTrue(store.getString("session.cquet.v1") == null)
    }

    @Test
    fun loginFailureMapsCaptchaAndInvalidCredentials() {
        val captchaTransport = FakeHttpTransport {
            jsonObjectResponse(JSONObject().put("code", "0").put("Msg", "需要验证码"))
        }
        try {
            newAdapter(captchaTransport).first.loginWithPassword("u", "p")
            fail("expected verification requirement")
        } catch (error: SourceException) {
            assertEquals("AUTH_REQUIRES_VERIFICATION", error.code)
        }
        val invalidTransport = FakeHttpTransport {
            jsonObjectResponse(JSONObject().put("code", "0").put("Msg", "密码错误"))
        }
        try {
            newAdapter(invalidTransport).first.loginWithPassword("u", "p")
            fail("expected invalid credentials")
        } catch (error: SourceException) {
            assertEquals("AUTH_INVALID_CREDENTIALS", error.code)
        }
    }

    @Test
    fun graphicalCaptchaRetrievesImageAndSubmitsCodeValWithLogin() {
        val transport = FakeHttpTransport { request ->
            when (pathOf(request)) {
                "/cqdzgczyxy/getVerifyImg" -> {
                    assertEquals("POST", request.method)
                    jsonObjectResponse(
                        JSONObject()
                            .put("code", "1")
                            .put("data", "data:image/png;base64,AAAA")
                            .put("codeval", "synthetic-codeval"),
                    )
                }
                "/cqdzgczyxy/login" -> {
                    val query = queryOf(request)
                    assertEquals("synthetic-answer", query["captchaData"])
                    assertEquals("synthetic-codeval", query["codeVal"])
                    jsonObjectResponse(
                        JSONObject()
                            .put("code", "1")
                            .put("data", JSONObject().put("token", syntheticJwt(1_900_000_000L))),
                    )
                }
                else -> error("unexpected path ${pathOf(request)}")
            }
        }
        val store = InMemorySecretStore()
        val credentials = NativeCredentialStore(store)
        val adapter = CquetSourceAdapter(credentials, transport, clock = { 1_800_000_000_000L })
        val challenge = adapter.requestLoginCaptcha("password")
        assertEquals("image_text", challenge.kind)
        assertEquals("data:image/png;base64,AAAA", challenge.image)
        assertTrue(adapter.submitLoginCaptcha(challenge.challengeId, emptyList(), "synthetic-answer"))
        adapter.loginWithPassword("synthetic-student", "synthetic-password", remember = false)
        assertNotNull(store.getString("session.cquet.v1"))
    }

    @Test
    fun actualNodesShapeAndStartEndTimesDeriveLessonTimesAndMultiRangeClassWeek() {
        val store = InMemorySecretStore()
        val credentials = NativeCredentialStore(store)
        credentials.saveSession("cquet", syntheticJwt(1_900_000_000L))
        val transport = FakeHttpTransport { request ->
            when (pathOf(request)) {
                "/cqdzgczyxy/Get_sjkbms" -> jsonResponse(
                    JSONObject()
                        .put("code", 1)
                        .put("data", JSONArray().put(JSONObject().put("mrms", "1").put("kbjcmsid", "mode-1")))
                        .toString(),
                )
                "/cqdzgczyxy/teachingWeek" -> jsonResponse(
                    JSONObject()
                        .put("code", "1")
                        .put("data", JSONArray(listOf("1", "2", "3", "4").map { JSONObject().put("week", it) }))
                        .toString(),
                )
                "/cqdzgczyxy/student/curriculum" -> {
                    val week = queryOf(request)["week"]?.toIntOrNull()
                    val courses = if (week == 1) {
                        listOf(
                            course("plan-z", "Synthetic Single", 2, "101", "", "1-2,4")
                                .put("startTime", "08:30")
                                .put("endTIme", "09:15"),
                        )
                    } else emptyList()
                    val container = JSONObject()
                        .put("topInfo", JSONArray().put(
                            JSONObject()
                                .put("semesterId", "2026-2027-1")
                                .put("week", "2")
                                .put("today", "2026-09-08")
                                .put("maxWeek", "4"),
                        ))
                        .put("week", week ?: 0)
                        .put("courses", JSONArray(courses))
                        .put(
                            "nodesLst",
                            JSONArray(listOf(
                                JSONObject().put("nodeName", "第一节").put("nodeNumber", "01"),
                                JSONObject().put("nodeName", "第二节").put("nodeNumber", "02"),
                            )),
                        )
                    if (week == 1) {
                        container.put(
                            "date",
                            JSONArray().put(
                                JSONObject()
                                    .put("xqmc", "一")
                                    .put("xqid", "1")
                                    .put("mxrq", "2026-09-07")
                                    .put("zc", "1"),
                            ),
                        )
                    }
                    jsonResponse(JSONObject().put("code", "1").put("data", JSONArray().put(container)).toString())
                }
                else -> error("unexpected path ${pathOf(request)}")
            }
        }
        val adapter = CquetSourceAdapter(credentials, transport, clock = { 1_800_000_000_000L })
        val snapshot = adapter.fetchCourses()
        assertEquals(listOf("08:30-09:15"), snapshot.lessonTimes)
        val single = snapshot.courses.first { it.externalId == "plan-z" }
        assertEquals(
            listOf(
                SourceMeeting(2, 1, 1, 1, 2, "all"),
                SourceMeeting(2, 1, 1, 4, 4, "all"),
            ),
            single.meetings,
        )
        assertTrue(snapshot.warnings.none { it.code == "LESSON_TIMES_UNAVAILABLE" })
    }

    @Test
    fun fullSemesterFetchMapsCoursesWeeksPeriodsAndWarnings() {
        val transport = FakeHttpTransport { request ->
            when (pathOf(request)) {
                "/cqdzgczyxy/login" -> jsonObjectResponse(
                    JSONObject().put("code", "1").put("data", JSONObject().put("token", syntheticJwt(1_900_000_000L))),
                )
                "/cqdzgczyxy/Get_sjkbms" -> jsonResponse(
                    JSONObject()
                        .put("code", 1)
                        .put("data", JSONArray().put(JSONObject().put("mrms", "1").put("kbjcmsid", "mode-1")))
                        .toString(),
                )
                "/cqdzgczyxy/teachingWeek" -> jsonResponse(
                    JSONObject()
                        .put("code", "1")
                        .put("data", JSONArray(listOf("1", "2", "3", "4").map { JSONObject().put("week", it) }))
                        .toString(),
                )
                "/cqdzgczyxy/student/curriculum" -> {
                    assertEquals("mode-1", queryOf(request)["kbjcmsid"])
                    val week = queryOf(request)["week"]?.toIntOrNull()
                    val courses = when (week) {
                        1 -> listOf(
                            course("plan-x", "Synthetic Physics", 1, "101,102", ",1,2,3,4,", "1-4"),
                            course("plan-y", "Synthetic Lab", 3, "305,306", ",1,3,", "1-3"),
                        )
                        2 -> listOf(
                            course("plan-x", "Synthetic Physics", 1, "101,102", ",1,2,3,4,", "1-4"),
                            course("plan-invalid", "", 1, "101,102", ",2,", "2"),
                        )
                        3 -> listOf(
                            course("plan-x", "Synthetic Physics", 1, "101,102", ",1,2,3,4,", "1-4"),
                            course("plan-y", "Synthetic Lab", 3, "305,306", ",1,3,", "1-3"),
                        )
                        4 -> listOf(
                            course("plan-x", "Synthetic Physics", 1, "101,102", ",1,2,3,4,", "1-4"),
                        )
                        else -> error("unexpected week $week")
                    }
                    jsonResponse(weekData(week ?: 0, courses, includeDate = week == 1))
                }
                else -> error("unexpected path ${pathOf(request)}")
            }
        }
        val (adapter, _) = newAdapter(transport)
        adapter.loginWithPassword("synthetic-student", "synthetic-password")
        val snapshot = adapter.fetchCourses()
        assertEquals("cquet", snapshot.sourceId)
        assertEquals("2026-2027-1", snapshot.semesterHint.name)
        assertEquals("2026-09-07", snapshot.semesterHint.startDate)
        assertEquals(4, snapshot.semesterHint.totalWeeks)
        assertEquals(2, snapshot.week.current)
        assertEquals(4, snapshot.week.max)
        assertEquals(listOf("08:00-08:45", "08:50-09:35"), snapshot.lessonTimes)
        assertEquals(2, snapshot.courses.size)
        val physics = snapshot.courses.first { it.externalId == "plan-x" }
        assertEquals("Synthetic Physics", physics.title)
        assertEquals("Synthetic Teacher", physics.teacher)
        assertEquals("Room 1", physics.location)
        assertEquals(listOf(SourceMeeting(1, 1, 2, 1, 4, "all")), physics.meetings)
        val lab = snapshot.courses.first { it.externalId == "plan-y" }
        assertEquals(listOf(SourceMeeting(3, 5, 2, 1, 3, "odd")), lab.meetings)
        assertEquals(1, snapshot.warnings.firstOrNull { it.code == "INVALID_ENTRY_DROPPED" }?.count)
    }

    @Test
    fun sessionExpiryAndLocalJwtExpiryAreHandled() {
        val empty = newAdapter(FakeHttpTransport { error("network must not be called") }).first
        try {
            empty.fetchCourses()
            fail("expected session expired")
        } catch (error: SourceException) {
            assertEquals("SESSION_EXPIRED", error.code)
        }
        assertEquals("ABSENT", empty.checkSession())

        val pastExp = 1_600_000_000L
        val store = InMemorySecretStore()
        val credentials = NativeCredentialStore(store)
        credentials.saveSession("cquet", syntheticJwt(pastExp))
        val expired = CquetSourceAdapter(credentials, FakeHttpTransport { error("network must not be called") }, clock = { 1_800_000_000_000L })
        assertEquals("INVALID", expired.checkSession())

        val unauthorized = FakeHttpTransport {
            jsonResponse(JSONObject().put("code", "401").put("Msg", "登录失效").toString())
        }
        val activeStore = InMemorySecretStore()
        val activeCredentials = NativeCredentialStore(activeStore)
        activeCredentials.saveSession("cquet", syntheticJwt(1_900_000_000L))
        val active = CquetSourceAdapter(activeCredentials, unauthorized, clock = { 1_800_000_000_000L })
        try {
            active.fetchCourses()
            fail("expected session expired")
        } catch (error: SourceException) {
            assertEquals("SESSION_EXPIRED", error.code)
        }
        assertNotNull(activeStore.getString("session.cquet.v1"))
    }
}
