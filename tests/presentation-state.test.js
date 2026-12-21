import test from 'node:test';
import assert from 'node:assert/strict';
import { createCourse, createSemester } from '../src/domain/models.js';
import {
  buildSourceFilters,
  computeScheduleView,
  formatDateDot,
  localDateString,
  weekDatesFor,
} from '../src/presentation/view-state.js';
import { resolveTheme } from '../src/presentation/theme.js';

function semester(overrides = {}) {
  return createSemester({
    id: 'sem-1',
    name: '2026-2027-1',
    startDate: '2026-09-07',
    totalWeeks: 20,
    periodTimes: [
      '08:00-08:45',
      '08:50-09:35',
      '09:40-10:25',
      '10:50-11:35',
      '14:00-14:45',
      '14:50-15:35',
    ],
    ...overrides,
  });
}

function course(overrides = {}) {
  return createCourse({
    id: 'c-1',
    semesterId: 'sem-1',
    title: '数学',
    origin: 'manual',
    meetings: [
      { id: 'm-1', dayOfWeek: 1, startPeriod: 1, span: 2, startWeek: 1, endWeek: 20, weekParity: 'all' },
    ],
    ...overrides,
  });
}

test('week dates and date formatting use real semester anchors', () => {
  const sem = semester();
  const dates = weekDatesFor(sem, 2, '2026-09-15');
  assert.equal(dates.length, 7);
  assert.equal(dates[0].date, '2026-09-14');
  assert.equal(dates[0].weekday, '周一');
  assert.equal(dates[1].isToday, true);
  assert.equal(dates[6].date, '2026-09-20');
  assert.equal(formatDateDot('2026-09-14'), '2026.09.14');
  assert.equal(localDateString(new Date(2026, 8, 14, 12, 0, 0)), '2026-09-14');
});

test('source filters count courses in stable order and support filters', () => {
  const courses = [
    course({ id: 'c-1', origin: 'manual', sourceId: undefined }),
    course({ id: 'c-2', origin: 'imported', sourceId: 'chaoxing' }),
    course({ id: 'c-3', origin: 'imported', sourceId: 'chaoxing' }),
    course({ id: 'c-4', origin: 'imported', sourceId: 'cquet' }),
  ];
  const filters = buildSourceFilters(courses);
  assert.deepEqual(
    filters.map((f) => [f.id, f.count]),
    [
      ['all', 4],
      ['manual', 1],
      ['chaoxing', 2],
      ['cquet', 1],
    ],
  );
});

test('schedule view calculates week dates, today column, filters and period count', () => {
  const sem = semester({ periodTimes: Array.from({ length: 11 }, () => '08:00-08:45') });
  const courses = [
    course({ id: 'c-manual', title: '手动课' }),
    course({ id: 'c-imported', title: '导入课', origin: 'imported', sourceId: 'chaoxing' }),
    course({ id: 'c-hidden', title: '隐藏课', localStatus: 'hidden' }),
  ];
  const view = computeScheduleView({
    semester: sem,
    courses,
    selectedWeek: 2,
    today: '2026-09-14',
    sourceFilter: 'all',
  });
  assert.equal(view.week, 2);
  assert.equal(view.periodCount, 11);
  assert.equal(view.isCurrentWeek, true);
  assert.equal(view.todayIndex, 0);
  assert.equal(view.placements.length, 2);
  assert.equal(view.placements.every((p) => p.week === 2), true);
  assert.deepEqual(view.byDay.map((day) => day.length), [2, 0, 0, 0, 0, 0, 0]);

  const filtered = computeScheduleView({
    semester: sem,
    courses,
    selectedWeek: 2,
    today: '2026-09-14',
    sourceFilter: 'manual',
  });
  assert.equal(filtered.placements.length, 1);
  assert.equal(filtered.placements[0].courseId, 'c-manual');

  const past = computeScheduleView({
    semester: sem,
    courses,
    selectedWeek: 1,
    today: '2026-09-14',
  });
  assert.equal(past.isCurrentWeek, false);
  assert.equal(past.todayIndex, -1);
  assert.equal(past.canPrev, false);
  assert.equal(past.canNext, true);
});

test('theme resolves auto by hour and explicit modes ignore time', () => {
  assert.equal(resolveTheme('auto', new Date(2026, 8, 14, 7, 59)), 'dark');
  assert.equal(resolveTheme('auto', new Date(2026, 8, 14, 8, 0)), 'light');
  assert.equal(resolveTheme('auto', new Date(2026, 8, 14, 21, 59)), 'light');
  assert.equal(resolveTheme('auto', new Date(2026, 8, 14, 22, 0)), 'dark');
  assert.equal(resolveTheme('light', new Date(2026, 8, 14, 23, 0)), 'light');
  assert.equal(resolveTheme('dark', new Date(2026, 8, 14, 12, 0)), 'dark');
});
