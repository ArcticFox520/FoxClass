package com.foxclass.app.notification

import org.json.JSONObject
import java.time.LocalDate

enum class NotificationKind {
    CURRENT,
    UPCOMING,
    NONE,
}

data class NotificationPlanItem(
    val id: String,
    val title: String,
    val location: String?,
    val teacher: String?,
    val sourceId: String?,
    val colorKey: String?,
    val startAt: Long,
    val endAt: Long,
)

data class NotificationPlan(
    val planVersion: Int,
    val semesterId: String,
    val timezoneOffsetMinutes: Int,
    val generatedAt: Long,
    val fromDate: String?,
    val toDate: String?,
    val items: List<NotificationPlanItem>,
)

data class NotificationSelection(
    val kind: NotificationKind,
    val item: NotificationPlanItem?,
    val nextChangeAt: Long?,
)

class NotificationPlanException(message: String) : Exception(message)

/**
 * Pure validation/evaluation of the JS-generated notification plan.
 *
 * The plan contains only display fields and absolute timestamps. Execution is entirely
 * WebView-independent; only today's items may be current or upcoming.
 */
object NotificationPlans {
    const val PLAN_VERSION = 1
    const val MAX_ITEMS = 2000
    const val DAY_MS = 86_400_000L
    private val DATE = Regex("^\\d{4}-\\d{2}-\\d{2}$")

    fun parse(json: String): NotificationPlan {
        val root = try {
            JSONObject(json)
        } catch (_: Exception) {
            throw NotificationPlanException("plan must be valid JSON")
        }
        return parse(root)
    }

    fun parse(root: JSONObject): NotificationPlan {
        val version = root.optInt("planVersion", -1)
        if (version != PLAN_VERSION) throw NotificationPlanException("unsupported notification plan version")
        val semesterId = root.optString("semesterId", "").trim()
        if (semesterId.isEmpty() || semesterId.length > 128) {
            throw NotificationPlanException("semesterId is invalid")
        }
        val offset = root.optInt("timezoneOffsetMinutes", 0)
        if (offset !in -900..900) throw NotificationPlanException("timezoneOffsetMinutes is invalid")
        val generatedAt = root.optLong("generatedAt", 0L)
        val fromDate = root.optString("fromDate", "").takeIf { it.isNotBlank() }?.also { requireDate(it) }
        val toDate = root.optString("toDate", "").takeIf { it.isNotBlank() }?.also { requireDate(it) }
        if (fromDate != null && toDate != null && fromDate > toDate) {
            throw NotificationPlanException("fromDate must not be after toDate")
        }
        val array = root.optJSONArray("items")
            ?: throw NotificationPlanException("items is missing")
        if (array.length() > MAX_ITEMS) throw NotificationPlanException("too many notification items")
        val items = (0 until array.length()).map { index ->
            val item = array.optJSONObject(index)
                ?: throw NotificationPlanException("notification item $index is invalid")
            parseItem(item)
        }
        return NotificationPlan(
            planVersion = version,
            semesterId = semesterId,
            timezoneOffsetMinutes = offset,
            generatedAt = generatedAt,
            fromDate = fromDate,
            toDate = toDate,
            items = items,
        )
    }

    private fun parseItem(item: JSONObject): NotificationPlanItem {
        val id = boundedText(item, "id", required = true, max = 256)
            ?: throw NotificationPlanException("item id is invalid")
        val title = boundedText(item, "title", required = true, max = 256)
            ?: throw NotificationPlanException("item title is invalid")
        val startAt = item.optLong("startAt", Long.MIN_VALUE)
        val endAt = item.optLong("endAt", Long.MIN_VALUE)
        if (startAt == Long.MIN_VALUE || endAt == Long.MIN_VALUE || endAt <= startAt) {
            throw NotificationPlanException("item time range is invalid")
        }
        return NotificationPlanItem(
            id = id,
            title = title,
            location = boundedText(item, "location", required = false, max = 256),
            teacher = boundedText(item, "teacher", required = false, max = 128),
            sourceId = boundedText(item, "sourceId", required = false, max = 64),
            colorKey = boundedText(item, "colorKey", required = false, max = 64),
            startAt = startAt,
            endAt = endAt,
        )
    }

    private fun boundedText(item: JSONObject, key: String, required: Boolean, max: Int): String? {
        if (!item.has(key) || item.isNull(key)) {
            if (required) throw NotificationPlanException("$key is required")
            return null
        }
        val value = item.optString(key, "").trim()
        if (value.length > max) throw NotificationPlanException("$key is too long")
        if (required && value.isEmpty()) throw NotificationPlanException("$key is required")
        return value.takeIf { it.isNotEmpty() }
    }

    private fun requireDate(value: String) {
        if (!DATE.matches(value)) throw NotificationPlanException("date must use YYYY-MM-DD")
        try {
            LocalDate.parse(value)
        } catch (_: Exception) {
            throw NotificationPlanException("invalid date")
        }
    }

    fun isExpired(plan: NotificationPlan, nowMs: Long): Boolean {
        val toDate = plan.toDate ?: return false
        val today = localDay(nowMs, plan.timezoneOffsetMinutes)
        return today > LocalDate.parse(toDate).toEpochDay()
    }

    fun localDay(nowMs: Long, offsetMinutes: Int): Long =
        Math.floorDiv(nowMs + offsetMinutes * 60_000L, DAY_MS)

    fun select(plan: NotificationPlan, nowMs: Long): NotificationSelection {
        val offset = plan.timezoneOffsetMinutes
        val today = localDay(nowMs, offset)
        val todayItems = plan.items
            .filter { localDay(it.startAt, offset) == today }
            .sortedWith(
                compareBy<NotificationPlanItem> { it.startAt }
                    .thenByDescending { it.endAt }
                    .thenBy { it.title }
                    .thenBy { it.id },
            )
        val current = todayItems.firstOrNull { nowMs >= it.startAt && nowMs < it.endAt }
        if (current != null) {
            return NotificationSelection(NotificationKind.CURRENT, current, current.endAt)
        }
        val upcoming = todayItems.firstOrNull { it.startAt > nowMs }
        if (upcoming != null) {
            return NotificationSelection(NotificationKind.UPCOMING, upcoming, upcoming.startAt)
        }
        val nextMidnight = (today + 1) * DAY_MS - offset * 60_000L
        return NotificationSelection(NotificationKind.NONE, null, nextMidnight)
    }
}
