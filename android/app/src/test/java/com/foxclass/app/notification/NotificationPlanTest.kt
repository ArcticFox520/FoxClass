package com.foxclass.app.notification

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

class NotificationPlanTest {
    private fun plan(items: List<JSONObject>, toDate: String = "2026-09-08"): NotificationPlan =
        NotificationPlans.parse(
            JSONObject()
                .put("planVersion", 1)
                .put("semesterId", "sem-1")
                .put("timezoneOffsetMinutes", 480)
                .put("generatedAt", 1L)
                .put("fromDate", "2026-09-07")
                .put("toDate", toDate)
                .put("items", JSONArray(items))
                .toString(),
        )

    private fun item(
        id: String,
        title: String,
        startAt: Long,
        endAt: Long,
        location: String? = "Room 1",
        teacher: String? = "Teacher",
    ): JSONObject = JSONObject()
        .put("id", id)
        .put("title", title)
        .put("location", location)
        .put("teacher", teacher)
        .put("sourceId", "chaoxing")
        .put("colorKey", "LAVENDER")
        .put("startAt", startAt)
        .put("endAt", endAt)

    private fun utc(year: Int, month: Int, day: Int, hour: Int, minute: Int): Long =
        ZonedDateTime.of(year, month, day, hour, minute, 0, 0, ZoneId.of("Asia/Shanghai"))
            .toInstant().toEpochMilli()

    @Test
    fun validatesPlanShapeAndRejectsUnsafePayloads() {
        val valid = plan(
            listOf(item("a", "Math", utc(2026, 9, 7, 8, 0), utc(2026, 9, 7, 9, 35))),
        )
        assertEquals("sem-1", valid.semesterId)
        assertEquals(1, valid.items.size)
        val badVersion = JSONObject()
            .put("planVersion", 2)
            .put("semesterId", "sem-1")
            .put("items", JSONArray())
        try {
            NotificationPlans.parse(badVersion)
            throw AssertionError("expected version rejection")
        } catch (error: NotificationPlanException) {
            assertTrue(error.message!!.contains("version"))
        }
        val expected = JSONObject()
            .put("planVersion", 1)
            .put("semesterId", "sem-1")
            .put("items", JSONArray(listOf(JSONObject().put("id", "a").put("title", "Math")
                .put("startAt", 2000L).put("endAt", 1000L))))
        try {
            NotificationPlans.parse(expected)
            throw AssertionError("expected invalid range rejection")
        } catch (error: NotificationPlanException) {
            assertTrue(error.message!!.contains("time range"))
        }
    }

    @Test
    fun selectsCurrentUpcomingAndNextLocalMidnight() {
        val morning = utc(2026, 9, 7, 8, 0)
        val morningEnd = utc(2026, 9, 7, 9, 35)
        val afternoon = utc(2026, 9, 7, 14, 0)
        val afternoonEnd = utc(2026, 9, 7, 15, 35)
        val tomorrow = utc(2026, 9, 8, 8, 0)
        val parsed = plan(
            listOf(
                item("am", "Math", morning, morningEnd),
                item("pm", "Physics", afternoon, afternoonEnd),
                item("next", "Tomorrow", tomorrow, tomorrow + 90 * 60_000),
            ),
        )
        val before = NotificationPlans.select(parsed, morning - 60_000)
        assertEquals(NotificationKind.UPCOMING, before.kind)
        assertEquals("am", before.item?.id)
        assertEquals(morning, before.nextChangeAt)

        val current = NotificationPlans.select(parsed, morning + 10 * 60_000)
        assertEquals(NotificationKind.CURRENT, current.kind)
        assertEquals("am", current.item?.id)
        assertEquals(morningEnd, current.nextChangeAt)

        val between = NotificationPlans.select(parsed, morningEnd + 60_000)
        assertEquals(NotificationKind.UPCOMING, between.kind)
        assertEquals("pm", between.item?.id)

        val after = NotificationPlans.select(parsed, afternoonEnd + 60_000)
        assertEquals(NotificationKind.NONE, after.kind)
        assertNull(after.item)
        // Next local midnight (Asia/Shanghai) after 2026-09-07.
        assertEquals(utc(2026, 9, 8, 0, 0), after.nextChangeAt)
    }

    @Test
    fun overlapTieBreakIsStartThenLongestThenTitleThenId() {
        val start = utc(2026, 9, 7, 10, 0)
        val parsed = plan(
            listOf(
                item("short", "Z", start + 10 * 60_000, start + 50 * 60_000),
                item("long-b", "A", start + 10 * 60_000, start + 90 * 60_000),
                item("long-a", "A", start + 10 * 60_000, start + 90 * 60_000),
                item("earlier", "Z", start, start + 30 * 60_000),
            ),
        )
        val atStart = NotificationPlans.select(parsed, start + 10 * 60_000)
        assertEquals("earlier", atStart.item?.id)
        val later = NotificationPlans.select(parsed, start + 30 * 60_000)
        assertEquals("long-a", later.item?.id)
    }

    @Test
    fun expiryStopsNotificationsAfterPlanHorizon() {
        val parsed = plan(
            listOf(item("a", "Math", utc(2026, 9, 7, 8, 0), utc(2026, 9, 7, 9, 0))),
            toDate = "2026-09-07",
        )
        assertFalse(NotificationPlans.isExpired(parsed, utc(2026, 9, 7, 23, 59)))
        assertTrue(NotificationPlans.isExpired(parsed, utc(2026, 9, 8, 0, 0)))
    }
}
