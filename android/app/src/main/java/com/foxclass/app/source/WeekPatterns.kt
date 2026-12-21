package com.foxclass.app.source

/**
 * Compresses a set of teaching weeks into FoxClass meeting ranges.
 * All/odd/even ranges are lossless for the week sets used by both source APIs.
 */
object WeekPatterns {
    fun toMeetings(
        weeks: Collection<Int>,
        dayOfWeek: Int,
        startPeriod: Int,
        span: Int,
    ): List<SourceMeeting> {
        val sorted = weeks.filter { it > 0 }.distinct().sorted()
        if (sorted.isEmpty()) return emptyList()

        val result = mutableListOf<SourceMeeting>()
        val leftovers = mutableListOf<Int>()
        var index = 0
        while (index < sorted.size) {
            var end = index
            while (end + 1 < sorted.size && sorted[end + 1] == sorted[end] + 1) {
                end += 1
            }
            if (end > index) {
                result.add(SourceMeeting(dayOfWeek, startPeriod, span, sorted[index], sorted[end], "all"))
            } else {
                leftovers.add(sorted[index])
            }
            index = end + 1
        }

        for (parity in listOf(1, 0)) {
            val group = leftovers.filter { it % 2 == parity }.sorted()
            var cursor = 0
            while (cursor < group.size) {
                var end = cursor
                while (end + 1 < group.size && group[end + 1] == group[end] + 2) {
                    end += 1
                }
                if (end > cursor) {
                    result.add(
                        SourceMeeting(
                            dayOfWeek,
                            startPeriod,
                            span,
                            group[cursor],
                            group[end],
                            if (parity == 1) "odd" else "even",
                        ),
                    )
                } else {
                    val week = group[cursor]
                    result.add(SourceMeeting(dayOfWeek, startPeriod, span, week, week, "all"))
                }
                cursor = end + 1
            }
        }

        return result.sortedWith(
            compareBy({ it.startWeek }, { it.endWeek }, { it.weekParity }),
        )
    }
}
