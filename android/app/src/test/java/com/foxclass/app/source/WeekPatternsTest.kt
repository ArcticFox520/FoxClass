package com.foxclass.app.source

import org.junit.Assert.assertEquals
import org.junit.Test

class WeekPatternsTest {
    private fun weeks(values: Collection<Int>) = WeekPatterns.toMeetings(values, dayOfWeek = 1, startPeriod = 1, span = 2)

    @Test
    fun contiguousWeeksBecomeOneAllWeeksMeeting() {
        assertEquals(
            listOf(SourceMeeting(1, 1, 2, 1, 4, "all")),
            weeks(listOf(4, 2, 1, 3)),
        )
    }

    @Test
    fun oddAndEvenPatternsBecomeParityMeetings() {
        assertEquals(
            listOf(SourceMeeting(1, 1, 2, 1, 7, "odd")),
            weeks(listOf(1, 3, 5, 7)),
        )
        assertEquals(
            listOf(SourceMeeting(1, 1, 2, 2, 6, "even")),
            weeks(listOf(2, 4, 6)),
        )
    }

    @Test
    fun mixedPatternsSplitIntoAllAndParityRanges() {
        assertEquals(
            listOf(
                SourceMeeting(1, 1, 2, 1, 2, "all"),
                SourceMeeting(1, 1, 2, 4, 6, "even"),
            ),
            weeks(listOf(1, 2, 4, 6)),
        )
        assertEquals(
            listOf(
                SourceMeeting(1, 1, 2, 1, 5, "odd"),
                SourceMeeting(1, 1, 2, 8, 10, "even"),
            ),
            weeks(listOf(1, 3, 5, 8, 10)),
        )
        assertEquals(
            listOf(
                SourceMeeting(1, 1, 2, 1, 3, "odd"),
                SourceMeeting(1, 1, 2, 6, 6, "all"),
            ),
            weeks(listOf(1, 3, 6)),
        )
    }

    @Test
    fun emptyAndNonPositiveWeeksAreIgnored() {
        assertEquals(emptyList<SourceMeeting>(), weeks(emptyList()))
        assertEquals(emptyList<SourceMeeting>(), weeks(listOf(0, -1)))
    }
}
