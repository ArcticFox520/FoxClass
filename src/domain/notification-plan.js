import {
  currentWeekInfo,
  formatDateUTC,
  meetingOccursInWeek,
  parseDateUTC,
  parsePeriodTimes,
} from './models.js';

const DAY_MS = 86400000;

function compareItems(a, b) {
  return (
    a.startAt - b.startAt ||
    b.endAt - a.endAt ||
    String(a.title).localeCompare(String(b.title)) ||
    String(a.id).localeCompare(String(b.id))
  );
}

function dayOfWeekForDate(date) {
  const day = date.getUTCDay();
  return day === 0 ? 7 : day;
}

export function buildNotificationPlan({
  semester,
  courses = [],
  fromDate,
  toDate,
  timezoneOffsetMinutes = 480,
  generatedAt = 0,
}) {
  const start = parseDateUTC(fromDate);
  const end = parseDateUTC(toDate);
  if (start.getTime() > end.getTime()) {
    throw new Error('fromDate must not be after toDate');
  }
  const periodTimes = parsePeriodTimes(semester.periodTimes);
  const items = [];

  for (let cursor = start.getTime(); cursor <= end.getTime(); cursor += DAY_MS) {
    const date = new Date(cursor);
    const dateText = formatDateUTC(date);
    const weekInfo = currentWeekInfo(semester, dateText);
    if (!weekInfo.inRange) continue;
    const dayOfWeek = dayOfWeekForDate(date);
    const localMidnightMs = cursor - timezoneOffsetMinutes * 60000;

    for (const course of courses) {
      if (!course || course.localStatus === 'hidden') continue;
      for (const meeting of course.meetings ?? []) {
        if (!meeting) continue;
        if (meeting.dayOfWeek !== dayOfWeek) continue;
        if (!meetingOccursInWeek(meeting, weekInfo.week)) continue;
        const startTime = periodTimes[meeting.startPeriod - 1];
        const endTime = periodTimes[meeting.startPeriod + meeting.span - 2];
        if (!startTime || !endTime) continue;
        items.push({
          id: `${course.id}:${meeting.id}:${dateText}`,
          courseId: course.id,
          meetingId: meeting.id,
          title: course.title,
          location: course.location ?? null,
          teacher: course.teacher ?? null,
          sourceId: course.sourceId ?? (course.origin === 'manual' ? 'manual' : null),
          colorKey: course.colorKey,
          date: dateText,
          startAt: localMidnightMs + startTime.startMinutes * 60000,
          endAt: localMidnightMs + endTime.endMinutes * 60000,
        });
      }
    }
  }

  items.sort(compareItems);
  return {
    planVersion: 1,
    semesterId: semester.id,
    timezoneOffsetMinutes,
    generatedAt,
    fromDate,
    toDate,
    items,
  };
}

export function selectNotificationState(plan, nowMs) {
  const offset = plan?.timezoneOffsetMinutes ?? 0;
  const localNow = nowMs + offset * 60000;
  const today = Math.floor(localNow / DAY_MS);
  const items = [...(plan?.items ?? [])]
    .filter((item) => Math.floor((item.startAt + offset * 60000) / DAY_MS) === today)
    .sort(compareItems);
  const current = items.find((item) => nowMs >= item.startAt && nowMs < item.endAt);
  if (current) {
    return { kind: 'CURRENT', item: current, nextChangeAt: current.endAt };
  }
  const upcoming = items.find((item) => item.startAt > nowMs);
  if (upcoming) {
    return { kind: 'UPCOMING', item: upcoming, nextChangeAt: upcoming.startAt };
  }
  const nextLocalMidnight = (Math.floor(localNow / DAY_MS) + 1) * DAY_MS;
  return {
    kind: 'NONE',
    item: null,
    nextChangeAt: nextLocalMidnight - offset * 60000,
  };
}
