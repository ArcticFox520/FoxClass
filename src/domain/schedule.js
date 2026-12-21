import { meetingOccursInWeek, parsePeriodTimes } from './models.js';

const MAX_MERGE_GAP_MINUTES = 30;

export function expandWeekOccurrences(courses, week, periodCount = 10) {
  const occurrences = [];
  if (!Array.isArray(courses)) return occurrences;
  for (const course of courses) {
    if (!course || course.localStatus === 'hidden') continue;
    if (!Array.isArray(course.meetings)) continue;
    for (const meeting of course.meetings) {
      if (!meeting || !meetingOccursInWeek(meeting, week)) continue;
      if (
        !Number.isInteger(meeting.dayOfWeek) ||
        meeting.dayOfWeek < 1 ||
        meeting.dayOfWeek > 7 ||
        !Number.isInteger(meeting.startPeriod) ||
        meeting.startPeriod < 1 ||
        meeting.startPeriod > periodCount ||
        !Number.isInteger(meeting.span) ||
        meeting.span < 1
      ) {
        continue;
      }
      occurrences.push({
        id: `${course.id}@${meeting.id}@${week}`,
        courseId: course.id,
        meetingId: meeting.id,
        sourceId: course.sourceId ?? (course.origin === 'manual' ? 'manual' : null),
        origin: course.origin,
        title: course.title,
        teacher: course.teacher ?? null,
        location: course.location ?? null,
        colorKey: course.colorKey,
        dayOfWeek: meeting.dayOfWeek,
        startPeriod: meeting.startPeriod,
        span: meeting.span,
        week,
      });
    }
  }
  return occurrences;
}

export function layoutWeek(courses, week, periodCount = 10) {
  const occurrences = expandWeekOccurrences(courses, week, periodCount);
  const days = new Map();
  for (const occurrence of occurrences) {
    const span = Math.max(
      1,
      Math.min(occurrence.span, periodCount - occurrence.startPeriod + 1),
    );
    const entry = { ...occurrence, span, dayIndex: occurrence.dayOfWeek - 1 };
    if (!days.has(entry.dayIndex)) days.set(entry.dayIndex, []);
    days.get(entry.dayIndex).push(entry);
  }

  const placements = [];
  for (const [dayIndex, dayEntries] of days.entries()) {
    dayEntries.sort(
      (a, b) =>
        a.startPeriod - b.startPeriod ||
        b.span - a.span ||
        String(a.title).localeCompare(String(b.title)) ||
        String(a.id).localeCompare(String(b.id)),
    );

    const clusters = [];
    let current = [];
    let clusterEnd = 0;
    for (const entry of dayEntries) {
      const end = entry.startPeriod + entry.span - 1;
      if (current.length === 0 || entry.startPeriod > clusterEnd) {
        if (current.length > 0) clusters.push(current);
        current = [entry];
        clusterEnd = end;
      } else {
        current.push(entry);
        clusterEnd = Math.max(clusterEnd, end);
      }
    }
    if (current.length > 0) clusters.push(current);

    for (const cluster of clusters) {
      const columns = [];
      for (const entry of cluster) {
        let placed = false;
        for (let columnIndex = 0; columnIndex < columns.length; columnIndex += 1) {
          const overlaps = columns[columnIndex].some((other) => {
            const otherEnd = other.startPeriod + other.span;
            const entryEnd = entry.startPeriod + entry.span;
            return entry.startPeriod < otherEnd && other.startPeriod < entryEnd;
          });
          if (!overlaps) {
            columns[columnIndex].push({ ...entry, columnIndex });
            placed = true;
            break;
          }
        }
        if (!placed) columns.push([{ ...entry, columnIndex: columns.length }]);
      }
      const columnCount = columns.length;
      for (const column of columns) {
        for (const entry of column) {
          placements.push({
            ...entry,
            dayIndex,
            rowIndex: entry.startPeriod - 1,
            rowSpan: entry.span,
            columnIndex: entry.columnIndex,
            columnCount,
          });
        }
      }
    }
  }

  placements.sort(
    (a, b) =>
      a.dayIndex - b.dayIndex ||
      a.rowIndex - b.rowIndex ||
      a.columnIndex - b.columnIndex ||
      String(a.id).localeCompare(String(b.id)),
  );
  return placements;
}

function canMergeOccurrences(previous, next, periodTimes) {
  if (!previous || !next) return false;
  if (previous.dayOfWeek !== next.dayOfWeek) return false;
  if (previous.courseId !== next.courseId) return false;
  if ((previous.sourceId ?? null) !== (next.sourceId ?? null)) return false;
  const previousEnd = previous.startPeriod + previous.span - 1;
  if (next.startPeriod <= previousEnd) return true;
  if (next.startPeriod !== previousEnd + 1) return false;
  const times = parsePeriodTimes(periodTimes);
  const previousEndTime = times[previousEnd - 1];
  const nextStartTime = times[next.startPeriod - 1];
  if (!previousEndTime || !nextStartTime) return true;
  const gap = nextStartTime.startMinutes - previousEndTime.endMinutes;
  return gap < 0 || gap <= MAX_MERGE_GAP_MINUTES;
}

export function mergeDisplayOccurrences(occurrences, periodTimes = []) {
  if (!Array.isArray(occurrences)) return [];
  const sorted = [...occurrences].sort(
    (a, b) =>
      a.dayOfWeek - b.dayOfWeek ||
      a.startPeriod - b.startPeriod ||
      a.span - b.span ||
      String(a.id).localeCompare(String(b.id)),
  );
  const merged = [];
  for (const occurrence of sorted) {
    const previous = merged[merged.length - 1];
    if (!canMergeOccurrences(previous, occurrence, periodTimes)) {
      merged.push({ ...occurrence });
      continue;
    }
    const previousEnd = previous.startPeriod + previous.span - 1;
    const nextEnd = occurrence.startPeriod + occurrence.span - 1;
    previous.span = Math.max(previousEnd, nextEnd) - previous.startPeriod + 1;
    previous.id = `${previous.id}+${occurrence.id}`;
  }
  return merged;
}
