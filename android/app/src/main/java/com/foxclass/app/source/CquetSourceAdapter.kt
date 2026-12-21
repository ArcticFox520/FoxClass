package com.foxclass.app.source

import com.foxclass.app.security.NativeCredentialStore
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.util.Base64

/**
 * School 教务 adapter for the confirmed jwxtwx JSON/JWT protocol.
 * The legacy jsxsd HTML/SSO implementation is intentionally not used.
 */
class CquetSourceAdapter(
    private val credentials: NativeCredentialStore,
    private val transport: HttpTransport,
    private val clock: () -> Long = System::currentTimeMillis,
) : SchoolSourceAdapter {

    private val pendingCaptchas = mutableMapOf<String, PendingCquetCaptcha>()
    private var pendingCaptchaAnswer: Pair<String, String>? = null

    override fun loginWithPassword(username: String, password: String, remember: Boolean) {
        val user = username.trim()
        if (user.isEmpty() || password.isEmpty()) {
            throw SourceException("VALIDATION", "请输入学号和密码")
        }
        val captchaAnswer = pendingCaptchaAnswer
        pendingCaptchaAnswer = null
        val root = requestJson(
            path = "/login",
            query = mapOf(
                "userNo" to user,
                "pwd" to CquetCrypto.encryptPassword(password),
                "encode" to "1",
                "captchaData" to captchaAnswer?.first.orEmpty(),
                "codeVal" to captchaAnswer?.second.orEmpty(),
            ),
            token = "null",
            failureMessage = "登录失败，请稍后重试",
        )
        if (codeOf(root) == "1") {
            val data = root.optJSONObject("data")
            val token = data?.stringOrNull("token")
            if (token.isNullOrBlank()) {
                throw SourceException("LOGIN_HANDSHAKE_FAILED", "登录响应缺少会话信息")
            }
            credentials.saveSession(SOURCE_ID, token)
            if (remember) {
                credentials.saveCredential(SOURCE_ID, user, password, "password")
            } else {
                credentials.saveCredential(SOURCE_ID, user, null, "password")
            }
            return
        }
        val message = root.stringOrNull("Msg") ?: root.stringOrNull("msg") ?: root.stringOrNull("message").orEmpty()
        if (message.contains("验证码") || message.contains("captcha", ignoreCase = true) ||
            message.contains("校验码")
        ) {
            throw SourceException(
                "AUTH_REQUIRES_VERIFICATION",
                "需要完成图形验证码",
                details = mapOf(
                    "verification" to "image_text",
                    "purpose" to "password",
                    "sourceId" to SOURCE_ID,
                ),
            )
        }
        throw loginError(message)
    }

    override fun requestLoginCode(username: String): CodeRequestResult {
        throw SourceException("NOT_SUPPORTED", "学校教务数据源仅支持账号密码登录")
    }

    override fun loginWithSmsCode(username: String, code: String) {
        throw SourceException("NOT_SUPPORTED", "学校教务数据源仅支持账号密码登录")
    }

    override fun requestLoginCaptcha(purpose: String): CaptchaChallenge {
        val root = requestJson(
            path = "/getVerifyImg",
            query = emptyMap(),
            token = "null",
            failureMessage = "获取图形验证码失败",
        )
        if (codeOf(root) != "1") {
            throw SourceException("LOGIN_HANDSHAKE_FAILED", "获取图形验证码失败，请稍后重试")
        }
        val image = root.stringOrNull("data")
            ?: throw SourceException("LOGIN_HANDSHAKE_FAILED", "图形验证码响应异常，请稍后重试")
        val codeVal = root.stringOrNull("codeval") ?: root.stringOrNull("codeVal")
            ?: throw SourceException("LOGIN_HANDSHAKE_FAILED", "图形验证码响应异常，请稍后重试")
        val challengeId = java.util.UUID.randomUUID().toString()
        pendingCaptchas[challengeId] = PendingCquetCaptcha(codeVal)
        return CaptchaChallenge(
            challengeId = challengeId,
            kind = "image_text",
            image = image,
            context = "请输入图片中的验证码",
            purpose = "password",
        )
    }

    override fun submitLoginCaptcha(
        challengeId: String,
        points: List<Pair<Int, Int>>,
        text: String?,
    ): Boolean {
        val pending = pendingCaptchas.remove(challengeId)
            ?: throw SourceException("AUTH_REQUIRES_VERIFICATION", "验证码已失效，请重新获取")
        val answer = text?.trim().orEmpty()
        if (answer.isEmpty()) throw SourceException("VALIDATION", "请输入图形验证码")
        pendingCaptchaAnswer = answer to pending.codeVal
        return true
    }

    override fun checkSession(): String {
        val token = credentials.readSession(SOURCE_ID)
        if (token.isNullOrBlank()) return "ABSENT"
        val exp = jwtExpMillis(token)
        if (exp != null && exp <= clock()) return "INVALID"
        return try {
            val root = requestJson(
                path = "/teachingWeek",
                query = emptyMap(),
                token = token,
                failureMessage = "会话检查失败",
            )
            if (codeOf(root) == "1") "VALID" else "UNKNOWN"
        } catch (error: SourceException) {
            when (error.code) {
                "SESSION_EXPIRED" -> "INVALID"
                else -> "UNKNOWN"
            }
        }
    }

    override fun silentRelogin() {
        val stored = credentials.readCredential(SOURCE_ID)
        val username = stored?.username
        val password = stored?.password
        if (username.isNullOrBlank() || password.isNullOrBlank()) {
            throw SourceException("AUTH_REQUIRED", "没有可用于静默重登的密码，请重新登录")
        }
        loginWithPassword(username, password, remember = true)
    }

    override fun fetchCourses(targetWeek: Int?): SourceSnapshot {
        val token = credentials.readSession(SOURCE_ID)
        if (token.isNullOrBlank()) {
            throw SourceException("SESSION_EXPIRED", "登录状态已失效，请重新登录")
        }
        val exp = jwtExpMillis(token)
        if (exp != null && exp <= clock()) {
            throw SourceException("SESSION_EXPIRED", "登录状态已失效，请重新登录")
        }

        val warnings = mutableListOf<SourceWarning>()
        var kbjcmsid: String? = null
        try {
            val modes = requestJson("/Get_sjkbms", emptyMap(), token, "获取节次模式失败")
            if (codeOf(modes) == "1") {
                val data = modes.optJSONArray("data")
                val entries = (0 until (data?.length() ?: 0)).mapNotNull { data?.optJSONObject(it) }
                val selected = entries.firstOrNull { it.stringOrNull("mrms") == "1" } ?: entries.firstOrNull()
                kbjcmsid = selected?.stringOrNull("kbjcmsid")
            }
        } catch (error: SourceException) {
            if (error.code == "SESSION_EXPIRED") throw error
            warnings.add(SourceWarning("PERIOD_MODE_FALLBACK", 1, "使用默认节次模式"))
        }
        if (kbjcmsid == null) {
            if (warnings.none { it.code == "PERIOD_MODE_FALLBACK" }) {
                warnings.add(SourceWarning("PERIOD_MODE_FALLBACK", 1, "使用默认节次模式"))
            }
        }

        val weekRoot = requestJson("/teachingWeek", emptyMap(), token, "获取教学周失败")
        if (codeOf(weekRoot) != "1") {
            throw SourceException("COURSE_FETCH_FAILED", "获取教学周失败")
        }
        val weekList = weekRoot.optJSONArray("data")
        val weeks = (0 until (weekList?.length() ?: 0)).mapNotNull { index ->
            weekList?.optJSONObject(index)?.intOrNull("week")
        }.distinct().sorted()
        if (weeks.isEmpty()) {
            throw SourceException("COURSE_FETCH_FAILED", "教学周列表为空")
        }
        var maxWeek = weeks.maxOrNull() ?: 1
        if (targetWeek != null && (targetWeek < 1 || targetWeek > maxWeek)) {
            throw SourceException("VALIDATION", "目标周次超出学期总周数")
        }
        val weeksToFetch = if (targetWeek != null) listOf(targetWeek) else weeks.filter { it <= MAX_WEEKS }
        if (targetWeek == null && maxWeek > MAX_WEEKS) {
            warnings.add(SourceWarning("MAX_WEEK_CAPPED", maxWeek - MAX_WEEKS, "只获取前 $MAX_WEEKS 周"))
        }

        var semesterName: String? = null
        var currentWeek: Int? = null
        var startDate: String? = null
        var lessonTimes: List<String> = emptyList()
        val startTimes = mutableMapOf<Int, String>()
        val endTimes = mutableMapOf<Int, String>()
        var maxPeriod = 0
        val accumulators = LinkedHashMap<String, CourseAccumulator>()
        var invalidCount = 0
        var fingerprintCount = 0

        weeksToFetch.forEach { week ->
            val query = mutableMapOf("week" to week.toString())
            if (!kbjcmsid.isNullOrBlank()) query["kbjcmsid"] = kbjcmsid!!
            val root = requestJson("/student/curriculum", query, token, "获取课表失败")
            if (codeOf(root) != "1") {
                throw SourceException("COURSE_FETCH_FAILED", "获取课表失败")
            }
            val dataArray = root.optJSONArray("data")
            if (dataArray == null || dataArray.length() == 0) return@forEach
            val data = dataArray.optJSONObject(0) ?: return@forEach
            if (week == 1 || startDate == null) {
                val topInfo = data.optJSONArray("topInfo")?.optJSONObject(0)
                if (topInfo != null) {
                    semesterName = semesterName ?: topInfo.stringOrNull("semesterId")
                    currentWeek = currentWeek ?: topInfo.intOrNull("week")
                    topInfo.intOrNull("maxWeek")?.let { if (it > maxWeek) maxWeek = it }
                }
                if (currentWeek == null) currentWeek = data.intOrNull("week")
                if (lessonTimes.isEmpty()) {
                    lessonTimes = parseLessonTimes(data.optJSONArray("nodesLst"))
                }
                val dates = data.optJSONArray("date")
                if (dates != null) {
                    for (i in 0 until dates.length()) {
                        val day = dates.optJSONObject(i) ?: continue
                        if (day.stringOrNull("xqid") == "1" || day.stringOrNull("xqmc") == "一") {
                            startDate = day.stringOrNull("mxrq")
                            break
                        }
                    }
                }
            } else {
                val topInfo = data.optJSONArray("topInfo")?.optJSONObject(0)
                topInfo?.intOrNull("maxWeek")?.let { if (it > maxWeek) maxWeek = it }
            }

            val courseArray = data.optJSONArray("courses") ?: return@forEach
            for (i in 0 until courseArray.length()) {
                val item = courseArray.optJSONObject(i) ?: continue
                val title = item.stringOrNull("courseName")
                val day = item.intOrNull("weekDay")
                val periods = parsePeriods(item)
                if (title == null || day == null || day !in 1..7 || periods.isEmpty()) {
                    invalidCount += 1
                    continue
                }
                val periodGroups = contiguousGroups(periods)
                if (periodGroups.isEmpty()) {
                    invalidCount += 1
                    continue
                }
                val teacher = item.stringOrNull("teacherName")
                val location = item.stringOrNull("location")
                    ?: item.stringOrNull("classroomName")
                    ?: item.stringOrNull("buildingName")
                val rawId = item.stringOrNull("jx0408id") ?: item.stringOrNull("jx0404id")
                val startTime = item.stringOrNull("startTime")?.let { normalizeTime(it) }
                val endTime = (item.stringOrNull("endTIme") ?: item.stringOrNull("endTime"))?.let { normalizeTime(it) }
                periodGroups.firstOrNull()?.let { (start, _) ->
                    if (startTime != null) startTimes.putIfAbsent(start, startTime)
                }
                periodGroups.lastOrNull()?.let { (start, span) ->
                    if (endTime != null) endTimes.putIfAbsent(start + span - 1, endTime)
                    maxPeriod = maxOf(maxPeriod, start + span - 1)
                }
                val externalId: String
                if (rawId != null) {
                    externalId = rawId
                } else {
                    fingerprintCount += 1
                    externalId = "cquet-fp-v1-" + Integer.toHexString(
                        listOf(title, teacher.orEmpty(), location.orEmpty()).joinToString("|").hashCode(),
                    )
                }
                val weeksSet = parseWeeks(item, week)
                val accumulator = accumulators.getOrPut(externalId) {
                    CourseAccumulator(externalId, title, teacher, location)
                }
                if (title.isNotEmpty()) accumulator.title = title
                if (teacher != null) accumulator.teacher = teacher
                if (location != null) accumulator.location = location
                periodGroups.forEach { (start, span) ->
                    val key = MeetingKey(day, start, span)
                    accumulator.meetings.getOrPut(key) { mutableSetOf() }.addAll(weeksSet)
                }
            }
        }

        if (lessonTimes.none { it.isNotBlank() }) {
            lessonTimes = deriveLessonTimes(startTimes, endTimes, maxPeriod)
        }
        if (lessonTimes.isEmpty() || lessonTimes.none { it.isNotBlank() }) {
            lessonTimes = emptyList()
            warnings.add(SourceWarning("LESSON_TIMES_UNAVAILABLE", 1, "未解析到节次时间"))
        }
        if (invalidCount > 0) {
            warnings.add(SourceWarning("INVALID_ENTRY_DROPPED", invalidCount, "无效课程条目已忽略"))
        }
        if (fingerprintCount > 0) {
            warnings.add(SourceWarning("FINGERPRINT_ID_USED", fingerprintCount, "部分课程使用稳定指纹作为外部ID"))
        }

        val courses = accumulators.values.map { accumulator ->
            val meetings = accumulator.meetings.flatMap { (key, weekSet) ->
                WeekPatterns.toMeetings(weekSet, key.dayOfWeek, key.startPeriod, key.span)
            }.sortedWith(
                compareBy({ it.dayOfWeek }, { it.startPeriod }, { it.startWeek }, { it.endWeek }, { it.weekParity }),
            )
            SourceCourse(
                externalId = accumulator.externalId,
                title = accumulator.title,
                teacher = accumulator.teacher,
                location = accumulator.location,
                colorKey = colorFor(accumulator.title),
                meetings = meetings,
            )
        }.sortedWith(compareBy({ it.title }, { it.externalId }))

        return SourceSnapshot(
            sourceId = SOURCE_ID,
            semesterHint = SemesterHint(
                name = semesterName,
                startDate = startDate,
                totalWeeks = maxWeek,
            ),
            capturedAt = clock(),
            week = SourceWeek(
                viewed = targetWeek ?: currentWeek,
                current = currentWeek,
                max = maxWeek,
            ),
            lessonTimes = lessonTimes,
            courses = courses,
            warnings = warnings,
        )
    }

    override fun clearSession() {
        credentials.clearSession(SOURCE_ID)
    }

    override fun logout(forgetCredentials: Boolean) {
        clearSession()
        if (forgetCredentials) credentials.clearCredential(SOURCE_ID)
    }

    private fun requestJson(
        path: String,
        query: Map<String, String>,
        token: String?,
        failureMessage: String,
    ): JSONObject {
        val url = buildString {
            append(BASE_URL)
            append(path)
            if (query.isNotEmpty()) append('?').append(queryEncode(query))
        }
        val headers = mutableMapOf(
            "Accept" to "application/json",
            "Content-Type" to "application/json;charset=UTF-8",
        )
        if (token != null) headers["token"] = token
        val response = transport.execute(
            HttpRequest(
                method = "POST",
                url = url,
                headers = headers,
                body = null,
                contentType = "application/json;charset=UTF-8",
            ),
        )
        if (response.statusCode == 401 || response.statusCode == 403 || response.statusCode in 300..399) {
            throw SourceException("SESSION_EXPIRED", "登录状态已失效，请重新登录")
        }
        if (response.statusCode !in 200..299) {
            throw SourceException(
                if (response.statusCode >= 500) "SERVER" else "COURSE_FETCH_FAILED",
                failureMessage,
            )
        }
        val root = parseJsonObject(response.body)
            ?: throw SourceException("COURSE_FETCH_FAILED", failureMessage)
        if (codeOf(root) == "401") {
            throw SourceException("SESSION_EXPIRED", "登录状态已失效，请重新登录")
        }
        return root
    }

    private fun codeOf(root: JSONObject): String = when (val raw = root.opt("code")) {
        null, JSONObject.NULL -> ""
        is String -> raw.trim()
        is Number -> raw.toInt().toString()
        else -> raw.toString().trim()
    }

    private fun loginError(message: String): SourceException {
        if (message.contains("验证码") || message.contains("滑块")) {
            return SourceException(
                "AUTH_REQUIRES_VERIFICATION",
                "该账号需要完成验证码验证",
                details = mapOf("verification" to "captcha", "sourceId" to SOURCE_ID),
            )
        }
        if (message.contains("频繁") || message.contains("稍后") || message.contains("限制")) {
            return SourceException("RATE_LIMITED", "操作过于频繁，请稍后再试", retryAfterSeconds = 60)
        }
        if (message.contains("密码") || message.contains("账号") || message.contains("学号") ||
            message.contains("用户") || message.contains("错误")
        ) {
            return SourceException("AUTH_INVALID_CREDENTIALS", "学号或密码不正确，请检查后重试")
        }
        return SourceException("LOGIN_HANDSHAKE_FAILED", "登录未成功，请稍后重试")
    }

    private fun parsePeriods(item: JSONObject): List<Int> {
        val detail = item.stringOrNull("weekNoteDetail")
        if (detail != null) {
            val periods = detail.split(',').mapNotNull { raw ->
                val code = raw.trim()
                if (code.length >= 3) code.substring(1).toIntOrNull() else null
            }.filter { it > 0 }.distinct().sorted()
            if (periods.isNotEmpty()) return periods
        }
        val classTime = item.stringOrNull("classTime")
        if (classTime != null) {
            val digits = classTime.trim()
            if (digits.length >= 5 && digits.all { it.isDigit() }) {
                val start = digits.substring(1, 3).toIntOrNull()
                val end = digits.substring(3, 5).toIntOrNull()
                if (start != null && end != null && start > 0 && end >= start) {
                    return (start..end).toList()
                }
            }
        }
        return emptyList()
    }

    private fun contiguousGroups(periods: List<Int>): List<Pair<Int, Int>> {
        val sorted = periods.filter { it > 0 }.distinct().sorted()
        if (sorted.isEmpty()) return emptyList()
        val groups = mutableListOf<Pair<Int, Int>>()
        var start = sorted[0]
        var previous = sorted[0]
        for (index in 1 until sorted.size) {
            val current = sorted[index]
            if (current == previous + 1) {
                previous = current
            } else {
                groups.add(start to (previous - start + 1))
                start = current
                previous = current
            }
        }
        groups.add(start to (previous - start + 1))
        return groups
    }

    private fun parseWeeks(item: JSONObject, fallbackWeek: Int): Set<Int> {
        val details = item.stringOrNull("classWeekDetails")
        if (details != null) {
            val weeks = details.split(',').mapNotNull { it.trim().toIntOrNull() }.filter { it > 0 }.toSet()
            if (weeks.isNotEmpty()) return weeks
        }
        val range = item.stringOrNull("classWeek")
        if (range != null) {
            val weeks = mutableSetOf<Int>()
            range.split(',').forEach { segment ->
                val text = segment.trim()
                if (text.isEmpty()) return@forEach
                val bounds = text.split('-').map { it.trim().toIntOrNull() }
                if (bounds.size == 1) {
                    bounds[0]?.takeIf { it > 0 }?.let { weeks.add(it) }
                } else if (bounds.size == 2) {
                    val start = bounds[0]
                    val end = bounds[1]
                    if (start != null && end != null && start > 0 && end >= start) {
                        weeks.addAll(start..end)
                    }
                }
            }
            if (weeks.isNotEmpty()) return weeks
        }
        return setOf(fallbackWeek)
    }

    private fun deriveLessonTimes(
        startTimes: Map<Int, String>,
        endTimes: Map<Int, String>,
        maxPeriod: Int,
    ): List<String> {
        if (maxPeriod <= 0) return emptyList()
        val result = (1..maxPeriod).map { period ->
            val start = startTimes[period]
            val end = endTimes[period]
            if (start != null && end != null) "$start-$end" else ""
        }
        return if (result.any { it.isNotBlank() }) result else emptyList()
    }

    private fun parseLessonTimes(nodes: JSONArray?): List<String> {
        if (nodes == null) return emptyList()
        val result = mutableListOf<String>()
        for (i in 0 until nodes.length()) {
            when (val node = nodes.opt(i)) {
                is JSONObject -> {
                    val start = firstTimeValue(node, listOf("kssj", "startTime", "start_time", "start", "beginTime"))
                    val end = firstTimeValue(node, listOf("jssj", "endTime", "end_time", "end", "endTime"))
                    if (start != null && end != null) {
                        result.add(normalizeTime(start) + "-" + normalizeTime(end))
                    } else {
                        val text = node.stringOrNull("time") ?: node.stringOrNull("sectionTime")
                        if (text != null && TIME_RANGE.matches(text.trim())) result.add(text.trim())
                    }
                }
                is String -> {
                    val text = node.trim()
                    if (TIME_RANGE.matches(text)) result.add(text)
                }
            }
        }
        return result
    }

    private fun firstTimeValue(node: JSONObject, keys: List<String>): String? {
        for (key in keys) {
            val value = node.stringOrNull(key)
            if (value != null && TIME_VALUE.matches(value)) return value
        }
        return null
    }

    private fun normalizeTime(value: String): String {
        val parts = value.trim().split(':')
        if (parts.size != 2) return value.trim()
        val hour = parts[0].toIntOrNull() ?: return value.trim()
        val minute = parts[1].toIntOrNull() ?: return value.trim()
        return "%02d:%02d".format(hour, minute)
    }

    private fun jwtExpMillis(token: String): Long? {
        val parts = token.split('.')
        if (parts.size < 2) return null
        val encoded = parts[1].padEnd(((parts[1].length + 3) / 4) * 4, '=')
        return runCatching {
            val payload = String(Base64.getUrlDecoder().decode(encoded), StandardCharsets.UTF_8)
            val json = JSONObject(payload)
            val exp = json.optLong("exp", 0L)
            if (exp > 0L) exp * 1000L else null
        }.getOrNull()
    }

    private fun colorFor(title: String): String {
        val index = Math.floorMod(title.hashCode(), COLOR_KEYS.size)
        return COLOR_KEYS[index]
    }

    private data class MeetingKey(val dayOfWeek: Int, val startPeriod: Int, val span: Int)

    private data class CourseAccumulator(
        val externalId: String,
        var title: String,
        var teacher: String?,
        var location: String?,
        val meetings: MutableMap<MeetingKey, MutableSet<Int>> = LinkedHashMap(),
    )

    private data class PendingCquetCaptcha(val codeVal: String)

    private companion object {
        const val SOURCE_ID = "cquet"
        const val BASE_URL = "https://jwxtwx.cquet.edu.cn/cqdzgczyxy"
        const val MAX_WEEKS = 30
        val COLOR_KEYS = listOf("LAVENDER", "MINT", "PEACH", "SKY", "SAND", "ROSE", "TEAL", "OLIVE")
        val TIME_VALUE = Regex("^\\d{1,2}:\\d{2}$")
        val TIME_RANGE = Regex("^\\d{1,2}:\\d{2}-\\d{1,2}:\\d{2}$")
    }
}
