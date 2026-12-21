import {
  currentWeekInfo,
  formatDateUTC,
  parseDateUTC,
  parsePeriodTimes,
  weekRange,
} from '../domain/models.js';
import { layoutWeek } from '../domain/schedule.js';

const DAY_MS = 86400000;
const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export const SOURCE_LABELS = Object.freeze({
  all: '全部',
  manual: '手动',
  chaoxing: '学习通',
  cquet: '学校教务',
});

export function sourceLabel(sourceId) {
  return SOURCE_LABELS[sourceId] ?? sourceId ?? '未知来源';
}

export function formatDateDot(isoDate) {
  return String(isoDate).replaceAll('-', '.');
}

export function formatMonthDay(isoDate) {
  return String(isoDate).slice(5).replace('-', '.');
}

export function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function localTimeString(date = new Date()) {
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${hour}:${minute}`;
}

export function weekDatesFor(semester, week, today = null) {
  const { startDate } = weekRange(semester, week);
  const start = parseDateUTC(startDate);
  return WEEKDAYS.map((weekday, index) => {
    const date = new Date(start.getTime() + index * DAY_MS);
    const iso = formatDateUTC(date);
    return {
      date: iso,
      weekday,
      day: String(date.getUTCDate()).padStart(2, '0'),
      monthDay: formatMonthDay(iso),
      isToday: today === iso,
    };
  });
}

export function courseSourceId(course) {
  return course.sourceId ?? (course.origin === 'manual' ? 'manual' : null);
}

export function buildSourceFilters(courses = []) {
  const counts = new Map();
  for (const course of courses ?? []) {
    const sourceId = courseSourceId(course);
    if (!sourceId) continue;
    counts.set(sourceId, (counts.get(sourceId) ?? 0) + 1);
  }
  const order = ['manual', 'chaoxing', 'cquet'];
  const rank = (id) => {
    const index = order.indexOf(id);
    return index < 0 ? 99 : index;
  };
  const sourceIds = [...counts.keys()].sort(
    (a, b) => rank(a) - rank(b) || String(a).localeCompare(String(b)),
  );
  return [
    { id: 'all', label: '全部', count: (courses ?? []).length },
    ...sourceIds.map((id) => ({ id, label: sourceLabel(id), count: counts.get(id) })),
  ];
}

export function computeScheduleView({
  semester,
  courses = [],
  selectedWeek,
  today,
  sourceFilter = 'all',
}) {
  const todayDate = today ?? localDateString();
  const weekInfo = currentWeekInfo(semester, todayDate);
  const currentWeek = weekInfo.week;
  const requestedWeek = Number.isInteger(selectedWeek) ? selectedWeek : currentWeek;
  const week = Math.min(Math.max(requestedWeek, 1), semester.totalWeeks);
  const weekDates = weekDatesFor(semester, week, todayDate);
  const periodTimes = parsePeriodTimes(semester.periodTimes);
  const periodCount = Math.max(10, periodTimes.length);
  const filteredCourses = (courses ?? []).filter(
    (course) => sourceFilter === 'all' || courseSourceId(course) === sourceFilter,
  );
  const placements = layoutWeek(filteredCourses, week, periodCount);
  const byDay = Array.from({ length: 7 }, () => []);
  for (const placement of placements) {
    if (placement.dayIndex >= 0 && placement.dayIndex < 7) {
      byDay[placement.dayIndex].push(placement);
    }
  }
  const isCurrentWeek = week === currentWeek;
  const todayIndex = isCurrentWeek ? weekDates.findIndex((date) => date.isToday) : -1;
  return {
    week,
    weekInfo,
    currentWeek,
    weekDates,
    periodTimes,
    periodCount,
    placements,
    byDay,
    filteredCourses,
    isCurrentWeek,
    todayIndex,
    canPrev: week > 1,
    canNext: week < semester.totalWeeks,
  };
}
