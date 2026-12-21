package com.foxclass.app.source

import org.json.JSONArray
import org.json.JSONObject

/**
 * Sanitized native error. `code` must be one of the JS ErrorCode values.
 * Messages are user-presentable and must never contain credentials, cookies, tokens or raw bodies.
 */
class SourceException(
    val code: String,
    message: String,
    val retryAfterSeconds: Int? = null,
    val details: Map<String, Any?> = emptyMap(),
) : Exception(message)

data class SourceDescriptor(
    val id: String,
    val displayName: String,
    val loginModes: List<String>,
    val supportsPasswordLogin: Boolean,
    val supportsSmsCodeLogin: Boolean,
    val supportsSilentPasswordRelogin: Boolean,
    val supportsCourseImport: Boolean,
    val loginIdHint: String? = null,
)

data class SourceMeeting(
    val dayOfWeek: Int,
    val startPeriod: Int,
    val span: Int,
    val startWeek: Int,
    val endWeek: Int,
    val weekParity: String,
)

data class SourceCourse(
    val externalId: String,
    val title: String,
    val teacher: String? = null,
    val location: String? = null,
    val colorKey: String = "LAVENDER",
    val notes: String? = null,
    val meetings: List<SourceMeeting> = emptyList(),
    val sourceUpdatedAt: Long? = null,
)

data class SemesterHint(
    val name: String? = null,
    val startDate: String? = null,
    val totalWeeks: Int? = null,
)

data class SourceWeek(
    val viewed: Int? = null,
    val current: Int? = null,
    val max: Int? = null,
)

data class SourceWarning(
    val code: String,
    val count: Int,
    val message: String? = null,
)

data class CodeRequestResult(
    val sent: Boolean = true,
    val retryAfterSeconds: Int? = null,
)

/**
 * Sanitized captcha challenge returned to the WebView. The image is public challenge
 * material; the token, codeVal and validate values stay inside the native adapter.
 */
data class CaptchaChallenge(
    val challengeId: String,
    val kind: String,
    val image: String,
    val context: String? = null,
    val purpose: String = "login",
)

interface SchoolSourceAdapter {
    fun loginWithPassword(username: String, password: String, remember: Boolean = true)
    fun requestLoginCode(username: String): CodeRequestResult
    fun loginWithSmsCode(username: String, code: String)
    fun requestLoginCaptcha(purpose: String): CaptchaChallenge
    fun submitLoginCaptcha(challengeId: String, points: List<Pair<Int, Int>>, text: String?): Boolean
    fun checkSession(): String
    fun silentRelogin()
    fun fetchCourses(targetWeek: Int? = null): SourceSnapshot
    fun clearSession()
    fun logout(forgetCredentials: Boolean)
}

data class SourceSnapshot(
    val sourceId: String,
    val semesterHint: SemesterHint,
    val capturedAt: Long,
    val week: SourceWeek,
    val lessonTimes: List<String>,
    val courses: List<SourceCourse>,
    val warnings: List<SourceWarning>,
) {
    fun toJson(): JSONObject {
        val root = JSONObject()
        root.put("sourceId", sourceId)
        root.put(
            "semesterHint",
            JSONObject()
                .putNullable("name", semesterHint.name)
                .putNullable("startDate", semesterHint.startDate)
                .putNullable("totalWeeks", semesterHint.totalWeeks),
        )
        root.put("capturedAt", capturedAt)
        root.put(
            "week",
            JSONObject()
                .putNullable("viewed", week.viewed)
                .putNullable("current", week.current)
                .putNullable("max", week.max),
        )
        root.put("lessonTimes", JSONArray(lessonTimes))
        val courseArray = JSONArray()
        courses.forEach { course ->
            val meetingArray = JSONArray()
            course.meetings.forEach { meeting ->
                meetingArray.put(
                    JSONObject()
                        .put("dayOfWeek", meeting.dayOfWeek)
                        .put("startPeriod", meeting.startPeriod)
                        .put("span", meeting.span)
                        .put("startWeek", meeting.startWeek)
                        .put("endWeek", meeting.endWeek)
                        .put("weekParity", meeting.weekParity),
                )
            }
            courseArray.put(
                JSONObject()
                    .put("externalId", course.externalId)
                    .put("title", course.title)
                    .putNullable("teacher", course.teacher)
                    .putNullable("location", course.location)
                    .put("colorKey", course.colorKey)
                    .putNullable("notes", course.notes)
                    .put("meetings", meetingArray)
                    .putNullable("sourceUpdatedAt", course.sourceUpdatedAt),
            )
        }
        root.put("courses", courseArray)
        val warningArray = JSONArray()
        warnings.forEach { warning ->
            warningArray.put(
                JSONObject()
                    .put("code", warning.code)
                    .put("count", warning.count)
                    .putNullable("message", warning.message),
            )
        }
        root.put("warnings", warningArray)
        return root
    }
}

fun SourceDescriptor.toJson(): JSONObject = JSONObject()
    .put("id", id)
    .put("displayName", displayName)
    .put("loginModes", JSONArray(loginModes))
    .put("supportsPasswordLogin", supportsPasswordLogin)
    .put("supportsSmsCodeLogin", supportsSmsCodeLogin)
    .put("supportsSilentPasswordRelogin", supportsSilentPasswordRelogin)
    .put("supportsCourseImport", supportsCourseImport)
    .putNullable("loginIdHint", loginIdHint)

private fun JSONObject.putNullable(key: String, value: Any?): JSONObject {
    put(key, value ?: JSONObject.NULL)
    return this
}

object SourceCatalog {
    val descriptors: List<SourceDescriptor> = listOf(
        SourceDescriptor(
            id = "chaoxing",
            displayName = "学习通",
            loginModes = listOf("password", "sms"),
            supportsPasswordLogin = true,
            supportsSmsCodeLogin = true,
            supportsSilentPasswordRelogin = true,
            supportsCourseImport = true,
            loginIdHint = "手机号或账号",
        ),
        SourceDescriptor(
            id = "cquet",
            displayName = "学校教务",
            loginModes = listOf("password"),
            supportsPasswordLogin = true,
            supportsSmsCodeLogin = false,
            supportsSilentPasswordRelogin = true,
            supportsCourseImport = true,
            loginIdHint = "学号",
        ),
    )

    fun descriptor(sourceId: String): SourceDescriptor? =
        descriptors.firstOrNull { it.id == sourceId }
}
