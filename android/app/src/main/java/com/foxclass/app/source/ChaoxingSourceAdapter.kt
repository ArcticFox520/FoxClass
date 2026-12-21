package com.foxclass.app.source

import com.foxclass.app.security.NativeCredentialStore
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Chaoxing native adapter implemented from the sanitized external API document.
 *
 * Only normalized SourceSnapshot data leaves this class. Cookies, credentials and raw
 * responses are never returned to JS or written to logs.
 */
class ChaoxingSourceAdapter(
    private val credentials: NativeCredentialStore,
    private val transport: HttpTransport,
    private val clock: () -> Long = System::currentTimeMillis,
    private val cookieJar: CookieJar = CookieJar(clock),
    private val cryptoKey: String = ChaoxingCrypto.KEY,
) : SchoolSourceAdapter {
    init {
        cookieJar.restore(credentials.readSession(SOURCE_ID))
    }

    private val pendingCaptchas = mutableMapOf<String, PendingCaptcha>()
    private val pendingValidates = mutableMapOf<String, String>()

    override fun loginWithPassword(username: String, password: String, remember: Boolean) {
        loginWithPassword(username, password, remember, validate = "")
    }

    fun loginWithPassword(
        username: String,
        password: String,
        remember: Boolean = true,
        validate: String = "",
    ) {
        val normalizedUser = username.trim()
        if (normalizedUser.isEmpty() || password.isEmpty()) {
            throw SourceException("VALIDATION", "请输入账号和密码")
        }
        val effectiveValidate = pendingValidates["password"] ?: validate
        val form = mapOf(
            "fid" to "-1",
            "uname" to ChaoxingCrypto.encrypt(normalizedUser, cryptoKey),
            "password" to ChaoxingCrypto.encrypt(password, cryptoKey),
            "refer" to "https%3A%2F%2Fwww.chaoxing.com%2F",
            "t" to "true",
            "forbidotherlogin" to "0",
            "validate" to effectiveValidate,
            "doubleFactorLogin" to "0",
            "independentId" to "0",
            "independentNameId" to "0",
        )
        val response = execute(
            HttpRequest(
                method = "POST",
                url = "$PASSPORT_BASE/fanyalogin",
                headers = mapOf("Referer" to "https://passport2.chaoxing.com/login?fid=&refer="),
                body = formEncode(form),
                contentType = "application/x-www-form-urlencoded; charset=UTF-8",
            ),
        )
        if (response.statusCode !in 200..299) {
            throw httpError(response.statusCode)
        }
        val root = parseJsonObject(response.body)
            ?: throw SourceException("LOGIN_HANDSHAKE_FAILED", "登录响应异常，请稍后重试")
        if (root.optBoolean("status", false)) {
            pendingValidates.remove("password")
            if (!cookieJar.hasCookies()) {
                throw SourceException("LOGIN_HANDSHAKE_FAILED", "登录成功但未建立会话，请稍后重试")
            }
            if (remember) {
                credentials.saveCredential(SOURCE_ID, normalizedUser, password, "password")
            } else {
                credentials.saveCredential(SOURCE_ID, normalizedUser, null, "password")
            }
            return
        }
        pendingValidates.remove("password")
        throw loginError(errorMessage(root))
    }

    override fun requestLoginCode(username: String): CodeRequestResult {
        val phone = username.trim()
        if (phone.isEmpty()) throw SourceException("VALIDATION", "请输入手机号")
        val booleanCode = execute(
            HttpRequest(
                method = "POST",
                url = "$PASSPORT_BASE/num/booleanCode?${queryEncode(mapOf("key" to phone, "type" to "1"))}",
            ),
        )
        if (booleanCode.statusCode !in 200..299) throw httpError(booleanCode.statusCode)
        val requiresCaptcha = booleanCode.body.trim().equals("true", ignoreCase = true)
        val validate = pendingValidates["sms"]
        if (requiresCaptcha && validate.isNullOrBlank()) {
            throw SourceException(
                "AUTH_REQUIRES_VERIFICATION",
                "发送验证码前需要完成图形验证码",
                details = mapOf(
                    "verification" to "text_click",
                    "purpose" to "sms",
                    "sourceId" to SOURCE_ID,
                ),
            )
        }
        val response = execute(
            HttpRequest(
                method = "GET",
                url = "$PASSPORT_BASE/num/phonecode?${queryEncode(
                    mapOf(
                        "phone" to phone,
                        "code" to "",
                        "type" to "1",
                        "needcode" to "false",
                        "countrycode" to "86",
                        "validate" to validate.orEmpty(),
                        "fid" to "-1",
                    ),
                )}",
            ),
        )
        if (response.statusCode !in 200..299) throw httpError(response.statusCode)
        val root = parseJsonObject(response.body)
            ?: throw SourceException("LOGIN_HANDSHAKE_FAILED", "验证码发送失败，请稍后重试")
        if (root.optBoolean("result", false)) {
            pendingValidates.remove("sms")
            return CodeRequestResult(sent = true, retryAfterSeconds = 60)
        }
        val message = errorMessage(root)
        if (message.contains("频繁") || message.contains("稍后") || message.contains("限制")) {
            throw SourceException("RATE_LIMITED", "操作过于频繁，请稍后再试", retryAfterSeconds = 60)
        }
        throw SourceException("LOGIN_HANDSHAKE_FAILED", "验证码发送失败，请稍后重试")
    }

    override fun loginWithSmsCode(username: String, code: String) {
        val phone = username.trim()
        val smsCode = code.trim()
        if (phone.isEmpty() || smsCode.isEmpty()) {
            throw SourceException("VALIDATION", "请输入手机号和验证码")
        }
        val form = mapOf(
            "fid" to "-1",
            "uname" to phone,
            // The web frontend prepends encodeURIComponent before jQuery form encoding.
            "verCode" to urlEncode(ChaoxingCrypto.encrypt(smsCode, cryptoKey)),
            "refer" to "https%3A%2F%2Fi.chaoxing.com",
            "doubleFactorLogin" to "0",
            "independentNameId" to "0",
            "countrycode" to "86",
        )
        val response = execute(
            HttpRequest(
                method = "POST",
                url = "$PASSPORT_BASE/fanyaloginbycode",
                body = formEncode(form),
                contentType = "application/x-www-form-urlencoded; charset=UTF-8",
            ),
        )
        if (response.statusCode !in 200..299) throw httpError(response.statusCode)
        val root = parseJsonObject(response.body)
            ?: throw SourceException("LOGIN_HANDSHAKE_FAILED", "登录响应异常，请稍后重试")
        if (root.optBoolean("status", false)) {
            if (!cookieJar.hasCookies()) {
                throw SourceException("LOGIN_HANDSHAKE_FAILED", "登录成功但未建立会话，请稍后重试")
            }
            // SMS login never stores the verification code or a password.
            credentials.saveCredential(SOURCE_ID, phone, null, "sms")
            return
        }
        throw loginError(errorMessage(root), purpose = "sms")
    }

    override fun requestLoginCaptcha(purpose: String): CaptchaChallenge {
        val normalizedPurpose = if (purpose == "sms") "sms" else "password"
        val conf = execute(
            HttpRequest(
                method = "GET",
                url = "$CAPTCHA_BASE/captcha/get/conf?${queryEncode(
                    mapOf(
                        "callback" to ChaoxingCaptcha.CALLBACK,
                        "captchaId" to ChaoxingCaptcha.CAPTCHA_ID,
                        "_" to clock().toString(),
                    ),
                )}",
                headers = mapOf("Referer" to ChaoxingCaptcha.REFERER),
            ),
        )
        if (conf.statusCode !in 200..299) throw httpError(conf.statusCode)
        val confRoot = parseJsonpObject(conf.body)
            ?: throw SourceException("LOGIN_HANDSHAKE_FAILED", "验证码服务响应异常，请稍后重试")
        val serverTime = confRoot.optLong("t", 0L)
        if (serverTime <= 0L) {
            throw SourceException("LOGIN_HANDSHAKE_FAILED", "验证码服务响应异常，请稍后重试")
        }
        val captchaKey = ChaoxingCaptcha.captchaKey(serverTime, ChaoxingCaptcha.randomUuid())
        val requestToken = ChaoxingCaptcha.requestToken(
            serverTime,
            ChaoxingCaptcha.CAPTCHA_ID,
            ChaoxingCaptcha.TYPE,
            captchaKey,
        )
        val iv = ChaoxingCaptcha.randomIv()
        val imageResponse = execute(
            HttpRequest(
                method = "GET",
                url = "$CAPTCHA_BASE/captcha/get/verification/image?${queryEncode(
                    mapOf(
                        "callback" to ChaoxingCaptcha.CALLBACK,
                        "captchaId" to ChaoxingCaptcha.CAPTCHA_ID,
                        "type" to ChaoxingCaptcha.TYPE,
                        "version" to ChaoxingCaptcha.VERSION,
                        "captchaKey" to captchaKey,
                        "token" to requestToken,
                        "referer" to ChaoxingCaptcha.REFERER,
                        "iv" to iv,
                        "_" to clock().toString(),
                    ),
                )}",
                headers = mapOf("Referer" to ChaoxingCaptcha.REFERER),
            ),
        )
        if (imageResponse.statusCode !in 200..299) throw httpError(imageResponse.statusCode)
        val imageRoot = parseJsonpObject(imageResponse.body)
            ?: throw SourceException("LOGIN_HANDSHAKE_FAILED", "验证码图片获取失败，请稍后重试")
        val imageToken = imageRoot.stringOrNull("token")
        val verification = imageRoot.optJSONObject("imageVerificationVo")
        val image = verification?.stringOrNull("originImage")
        if (imageToken.isNullOrBlank() || image.isNullOrBlank()) {
            throw SourceException("LOGIN_HANDSHAKE_FAILED", "验证码图片获取失败，请稍后重试")
        }
        val challengeId = java.util.UUID.randomUUID().toString()
        pendingCaptchas[challengeId] = PendingCaptcha(
            purpose = normalizedPurpose,
            imageToken = imageToken,
            iv = iv,
            expiresAt = serverTime + ChaoxingCaptcha.TOKEN_TTL_MS,
        )
        return CaptchaChallenge(
            challengeId = challengeId,
            kind = "text_click",
            image = image,
            context = verification.stringOrNull("context"),
            purpose = normalizedPurpose,
        )
    }

    override fun submitLoginCaptcha(
        challengeId: String,
        points: List<Pair<Int, Int>>,
        text: String?,
    ): Boolean {
        val pending = pendingCaptchas[challengeId]
        if (pending == null || pending.expiresAt <= clock()) {
            pendingCaptchas.remove(challengeId)
            throw SourceException(
                "AUTH_REQUIRES_VERIFICATION",
                "验证码已失效，请重新获取",
                details = mapOf("verification" to "text_click", "sourceId" to SOURCE_ID),
            )
        }
        if (points.isEmpty()) {
            throw SourceException("VALIDATION", "请按提示点击图中的文字")
        }
        val pointArray = JSONArray()
        points.forEach { (x, y) ->
            pointArray.put(JSONObject().put("x", x).put("y", y))
        }
        val response = execute(
            HttpRequest(
                method = "GET",
                url = "$CAPTCHA_BASE/captcha/check/verification/result?${queryEncode(
                    mapOf(
                        "callback" to ChaoxingCaptcha.CALLBACK,
                        "captchaId" to ChaoxingCaptcha.CAPTCHA_ID,
                        "type" to ChaoxingCaptcha.TYPE,
                        "token" to pending.imageToken,
                        "textClickArr" to pointArray.toString(),
                        "coordinate" to "[]",
                        "runEnv" to ChaoxingCaptcha.RUN_ENV,
                        "version" to ChaoxingCaptcha.VERSION,
                        "t" to ChaoxingCaptcha.TRUSTED,
                        "iv" to pending.iv,
                        "_" to clock().toString(),
                    ),
                )}",
                headers = mapOf("Referer" to ChaoxingCaptcha.REFERER),
            ),
        )
        if (response.statusCode !in 200..299) throw httpError(response.statusCode)
        val root = parseJsonpObject(response.body)
            ?: throw SourceException("LOGIN_HANDSHAKE_FAILED", "验证码验证失败，请重试")
        pendingCaptchas.remove(challengeId)
        if (!root.optBoolean("result", false)) {
            throw SourceException(
                "AUTH_REQUIRES_VERIFICATION",
                "验证码验证失败，请重试",
                details = mapOf(
                    "verification" to "text_click",
                    "purpose" to pending.purpose,
                    "sourceId" to SOURCE_ID,
                ),
            )
        }
        val extraData = parseJsonObject(root.stringOrNull("extraData"))
        val validate = extraData?.stringOrNull("validate")
        if (validate.isNullOrBlank()) {
            throw SourceException("LOGIN_HANDSHAKE_FAILED", "验证码验证结果异常，请重试")
        }
        pendingValidates[pending.purpose] = validate
        return true
    }

    override fun checkSession(): String {
        if (!cookieJar.hasCookies()) return "ABSENT"
        return try {
            val response = execute(
                HttpRequest(
                    method = "GET",
                    url = "$I_BASE/base/getToken?id=277890",
                ),
            )
            when {
                response.statusCode == 401 || response.statusCode == 403 -> {
                    clearSession()
                    "INVALID"
                }
                response.statusCode in 300..399 -> {
                    clearSession()
                    "INVALID"
                }
                response.statusCode !in 200..299 -> "UNKNOWN"
                looksLikeHtml(response.body) -> {
                    clearSession()
                    "INVALID"
                }
                else -> {
                    val root = parseJsonObject(response.body)
                    when (root?.booleanOrNull("status")) {
                        true -> "VALID"
                        false -> {
                            if (errorMessage(root).indicatesAuthFailure()) {
                                clearSession()
                                "INVALID"
                            } else {
                                "UNKNOWN"
                            }
                        }
                        null -> "UNKNOWN"
                    }
                }
            }
        } catch (error: SourceException) {
            "UNKNOWN"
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
        if (!cookieJar.hasCookies()) {
            throw SourceException("SESSION_EXPIRED", "登录状态已失效，请重新登录")
        }
        val metadata = fetchWeek(null)
        val meta = metadata.curriculum
        val maxWeek = meta.intOrNull("maxWeek")
            ?: throw SourceException("COURSE_FETCH_FAILED", "课表缺少总周数信息")
        val currentWeek = meta.intOrNull("realCurrentWeek") ?: meta.intOrNull("currentWeek")
        val realCurrentWeek = meta.intOrNull("currentWeek") ?: currentWeek
        val selectedWeek = targetWeek ?: realCurrentWeek
        if (targetWeek != null && (targetWeek < 1 || targetWeek > maxWeek)) {
            throw SourceException("VALIDATION", "目标周次超出学期总周数")
        }

        val weeksToFetch = if (targetWeek != null) {
            listOf(targetWeek)
        } else {
            (1..minOf(maxWeek, MAX_WEEKS)).toList()
        }
        val warnings = mutableListOf<SourceWarning>()
        if (targetWeek == null && maxWeek > MAX_WEEKS) {
            warnings.add(SourceWarning("MAX_WEEK_CAPPED", maxWeek - MAX_WEEKS, "只获取前 $MAX_WEEKS 周"))
        }
        val weekResults = mutableListOf<Pair<Int, List<JSONObject>>>()
        weeksToFetch.forEach { week ->
            val weekData = if (week == realCurrentWeek && targetWeek == null) {
                // The metadata request already fetched the real current week.
                metadata
            } else {
                fetchWeek(week)
            }
            weekResults.add(week to weekData.lessons)
        }

        val accumulators = LinkedHashMap<String, CourseAccumulator>()
        var invalidCount = 0
        var fingerprintCount = 0
        weekResults.forEach { (week, lessons) ->
            lessons.forEach { lesson ->
                val title = lesson.stringOrNull("name")
                val day = lesson.intOrNull("dayOfWeek")
                val start = lesson.intOrNull("beginNumber")
                val span = lesson.intOrNull("length")
                if (title == null || day == null || day !in 1..7 || start == null || start < 1 || span == null || span < 1) {
                    invalidCount += 1
                    return@forEach
                }
                val teacher = lesson.stringOrNull("teacherName")
                val location = lesson.stringOrNull("location")
                val rawCourseId = lesson.stringOrNull("courseId")
                val rawCourseNo = lesson.stringOrNull("courseNo")
                val externalId: String
                if (rawCourseId != null) {
                    externalId = rawCourseId
                } else if (rawCourseNo != null) {
                    externalId = "course-no:$rawCourseNo"
                } else {
                    fingerprintCount += 1
                    externalId = "cx-fp-v1-" + Integer.toHexString(
                        listOf(title, teacher.orEmpty(), location.orEmpty()).joinToString("|").hashCode(),
                    )
                }
                val accumulator = accumulators.getOrPut(externalId) {
                    CourseAccumulator(externalId, title, teacher, location)
                }
                if (title.isNotEmpty()) accumulator.title = title
                if (teacher != null) accumulator.teacher = teacher
                if (location != null) accumulator.location = location
                val key = MeetingKey(day, start, span)
                accumulator.meetings.getOrPut(key) { mutableSetOf() }.add(week)
            }
        }
        if (invalidCount > 0) {
            warnings.add(SourceWarning("INVALID_ENTRY_DROPPED", invalidCount, "无效课程条目已忽略"))
        }
        if (fingerprintCount > 0) {
            warnings.add(SourceWarning("FINGERPRINT_ID_USED", fingerprintCount, "部分课程使用稳定指纹作为外部ID"))
        }

        val courses = accumulators.values.map { accumulator ->
            val meetings = accumulator.meetings.flatMap { (key, weeks) ->
                WeekPatterns.toMeetings(weeks, key.dayOfWeek, key.startPeriod, key.span)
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

        val lessonTimes = meta.optJSONArray("lessonTimeConfigArray")?.let { array ->
            (0 until array.length()).mapNotNull { index ->
                array.optString(index).trim().takeIf { it.isNotEmpty() }
            }
        } ?: emptyList()

        return SourceSnapshot(
            sourceId = SOURCE_ID,
            semesterHint = SemesterHint(
                name = semesterName(meta),
                startDate = startDate(meta),
                totalWeeks = maxWeek,
            ),
            capturedAt = clock(),
            week = SourceWeek(
                viewed = selectedWeek,
                current = realCurrentWeek,
                max = maxWeek,
            ),
            lessonTimes = lessonTimes,
            courses = courses,
            warnings = warnings,
        )
    }

    override fun clearSession() {
        cookieJar.clear()
        credentials.clearSession(SOURCE_ID)
    }

    override fun logout(forgetCredentials: Boolean) {
        clearSession()
        if (forgetCredentials) credentials.clearCredential(SOURCE_ID)
    }

    internal fun cookieJarForTest(): CookieJar = cookieJar

    private fun fetchWeek(week: Int?): ParsedWeek {
        val query = buildString {
            append("currentCampusId=&kd_fidenc=&curTime=${clock()}&onlyJwKb=1")
            if (week != null) append("&week=$week")
        }
        val response = execute(
            HttpRequest(
                method = "GET",
                url = "$KB_BASE/curriculum/getMyLessons?$query",
                headers = mapOf("Referer" to "https://kb.chaoxing.com/"),
            ),
        )
        if (response.statusCode in 300..399 || response.statusCode == 401 || response.statusCode == 403) {
            throw SourceException("SESSION_EXPIRED", "登录状态已失效，请重新登录")
        }
        if (response.statusCode !in 200..299) throw httpError(response.statusCode)
        if (looksLikeHtml(response.body)) {
            throw SourceException("SESSION_EXPIRED", "登录状态已失效，请重新登录")
        }
        val root = parseJsonObject(response.body)
            ?: throw SourceException("COURSE_FETCH_FAILED", "课表数据格式异常")
        val resultValue = root.opt("result")
        val resultOk = when (resultValue) {
            is Number -> resultValue.toInt() == 1
            is Boolean -> resultValue
            is String -> resultValue == "1" || resultValue.equals("true", ignoreCase = true)
            else -> true
        }
        val message = errorMessage(root)
        if (!resultOk) {
            if (message.indicatesAuthFailure()) {
                throw SourceException("SESSION_EXPIRED", "登录状态已失效，请重新登录")
            }
            throw SourceException("COURSE_FETCH_FAILED", "获取课表失败，请稍后重试")
        }
        if (message.indicatesAuthFailure()) {
            throw SourceException("SESSION_EXPIRED", "登录状态已失效，请重新登录")
        }
        val data = root.optJSONObject("data")
            ?: throw SourceException("COURSE_FETCH_FAILED", "课表数据格式异常")
        val curriculum = data.optJSONObject("curriculum")
            ?: throw SourceException("COURSE_FETCH_FAILED", "课表缺少学期信息")
        val lessonArray = data.optJSONArray("lessonArray")
            ?: throw SourceException("COURSE_FETCH_FAILED", "课表缺少课程列表")
        val lessons = (0 until lessonArray.length()).mapNotNull { index ->
            lessonArray.optJSONObject(index)
        }
        return ParsedWeek(curriculum, lessons)
    }

    private fun execute(request: HttpRequest): HttpResponse {
        val headers = mutableMapOf(
            "User-Agent" to USER_AGENT,
            "Accept" to "application/json, text/plain, */*",
            "Accept-Language" to "zh-CN,zh;q=0.9,en;q=0.8",
            "X-Requested-With" to "XMLHttpRequest",
        )
        cookieJar.headerFor(request.url)?.let { headers["Cookie"] = it }
        headers.putAll(request.headers)
        val response = transport.execute(request.copy(headers = headers))
        val setCookies = response.headers.entries
            .firstOrNull { it.key.equals("set-cookie", ignoreCase = true) }
            ?.value
            .orEmpty()
        if (setCookies.isNotEmpty()) {
            cookieJar.store(request.url, setCookies)
            if (cookieJar.hasCookies()) {
                credentials.saveSession(SOURCE_ID, cookieJar.serialize())
            } else {
                credentials.clearSession(SOURCE_ID)
            }
        }
        return response
    }

    private fun httpError(statusCode: Int): SourceException = when {
        statusCode >= 500 -> SourceException("SERVER", "服务暂时不可用，请稍后重试")
        statusCode == 429 -> SourceException("RATE_LIMITED", "操作过于频繁，请稍后再试", retryAfterSeconds = 60)
        else -> SourceException("SERVER", "请求失败，请稍后重试")
    }

    private fun loginError(message: String, purpose: String = "password"): SourceException {
        if (purpose == "sms" && message.contains("验证码") && isCodeRejection(message)) {
            return SourceException("AUTH_INVALID_CREDENTIALS", "短信验证码错误，请检查后重试")
        }
        if (message.contains("验证码") || message.contains("滑块") || message.contains("点选") || message.contains("双因子")) {
            return SourceException(
                "AUTH_REQUIRES_VERIFICATION",
                "该账号需要完成验证码验证",
                details = mapOf(
                    "verification" to "text_click",
                    "purpose" to purpose,
                    "sourceId" to SOURCE_ID,
                ),
            )
        }
        if (message.contains("频繁") || message.contains("稍后") || message.contains("限制")) {
            return SourceException("RATE_LIMITED", "操作过于频繁，请稍后再试", retryAfterSeconds = 60)
        }
        if (message.contains("密码") || message.contains("账号") || message.contains("账户") ||
            message.contains("用户不存在") || message.contains("错误")
        ) {
            return SourceException("AUTH_INVALID_CREDENTIALS", "账号或密码不正确，请检查后重试")
        }
        return SourceException("LOGIN_HANDSHAKE_FAILED", "登录未成功，请稍后重试")
    }

    private fun isCodeRejection(message: String): Boolean =
        listOf("错误", "不正确", "有误", "无效", "过期", "失效", "不匹配", "不一致")
            .any { message.contains(it) }

    private fun errorMessage(root: JSONObject?): String {
        if (root == null) return ""
        return listOf("msg2", "msg", "message", "mes")
            .firstNotNullOfOrNull { key -> root.stringOrNull(key) }
            .orEmpty()
    }

    private fun semesterName(meta: JSONObject): String? {
        val schoolYear = meta.stringOrNull("schoolYear") ?: return null
        val semester = meta.intOrNull("semester") ?: return null
        val startYear = schoolYear.toIntOrNull() ?: return null
        return "$startYear-${startYear + 1}-$semester"
    }

    private fun startDate(meta: JSONObject): String? {
        val millis = meta.optLong("firstWeekDate", 0L)
        if (millis <= 0L) return null
        return Instant.ofEpochMilli(millis)
            .atZone(ZoneId.of("Asia/Shanghai"))
            .toLocalDate()
            .format(DateTimeFormatter.ISO_LOCAL_DATE)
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

    private data class ParsedWeek(
        val curriculum: JSONObject,
        val lessons: List<JSONObject>,
    )

    private data class PendingCaptcha(
        val purpose: String,
        val imageToken: String,
        val iv: String,
        val expiresAt: Long,
    )

    private companion object {
        const val SOURCE_ID = "chaoxing"
        const val PASSPORT_BASE = "https://passport2.chaoxing.com"
        const val KB_BASE = "https://kb.chaoxing.com"
        const val I_BASE = "https://i.chaoxing.com"
        const val CAPTCHA_BASE = "https://captcha.chaoxing.com"
        const val USER_AGENT = "Mozilla/5.0 (Linux; Android 12) FoxClass/3.0"
        const val MAX_WEEKS = 30
        val COLOR_KEYS = listOf("LAVENDER", "MINT", "PEACH", "SKY", "SAND", "ROSE", "TEAL", "OLIVE")
    }
}
