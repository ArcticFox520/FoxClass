import test from 'node:test';
import assert from 'node:assert/strict';
import { createCourse, createSemester } from '../src/domain/models.js';
import { buildNotificationPlan, selectNotificationState } from '../src/domain/notification-plan.js';

function semester(overrides = {}) {
  return createSemester({
    id: 'sem-1',
    name: 'term',
    startDate: '2026-09-07',
    totalWeeks: 3,
    periodTimes: ['08:00-08:45', '08:50-09:35'],
    ...overrides,
  });
}

function course(overrides = {}) {
  return createCourse({
    id: 'c-1',
    semesterId: 'sem-1',
    title: '数学',
    origin: 'imported',
    sourceId: 'chaoxing',
    meetings: [
      { id: 'm-1', dayOfWeek: 1, startPeriod: 1, span: 2, startWeek: 1, endWeek: 3, weekParity: 'all' },
    ],
    ...overrides,
  });
}

test('notification plan builds absolute local times across weeks with timezone offset', () => {
  const plan = buildNotificationPlan({
    semester: semester(),
    courses: [course()],
    fromDate: '2026-09-07',
    toDate: '2026-09-14',
    timezoneOffsetMinutes: 480,
    generatedAt: 123,
  });
  assert.equal(plan.planVersion, 1);
  assert.equal(plan.semesterId, 'sem-1');
  assert.equal(plan.items.length, 2);
  const first = plan.items[0];
  assert.equal(first.startAt, Date.UTC(2026, 8, 7, 0, 0, 0));
  assert.equal(first.endAt, Date.UTC(2026, 8, 7, 1, 35, 0));
  assert.equal(first.title, '数学');
  const second = plan.items[1];
  assert.equal(second.startAt, Date.UTC(2026, 8, 14, 0, 0, 0));
});

test('notification plan filters hidden courses, parity and invalid period times', () => {
  const oddCourse = course({
    id: 'c-odd',
    sourceId: 'cquet',
    meetings: [
      { id: 'm-odd', dayOfWeek: 2, startPeriod: 2, span: 1, startWeek: 1, endWeek: 3, weekParity: 'odd' },
    ],
  });
  const hidden = course({ id: 'c-hidden', localStatus: 'hidden' });
  const invalidTime = course({
    id: 'c-invalid',
    meetings: [
      { id: 'm-bad', dayOfWeek: 3, startPeriod: 4, span: 1, startWeek: 1, endWeek: 3, weekParity: 'all' },
    ],
  });
  const noTimes = buildNotificationPlan({
    semester: semester({ periodTimes: ['08:00-08:45', 'bad'] }),
    courses: [course({ id: 'c-needs-period-2' })],
    fromDate: '2026-09-07',
    toDate: '2026-09-07',
    timezoneOffsetMinutes: 480,
  });
  assert.equal(noTimes.items.length, 0);

  const plan = buildNotificationPlan({
    semester: semester(),
    courses: [oddCourse, hidden, invalidTime],
    fromDate: '2026-09-07',
    toDate: '2026-09-22',
    timezoneOffsetMinutes: 480,
  });
  assert.deepEqual(
    plan.items.map((item) => item.date).sort(),
    ['2026-09-08', '2026-09-22'],
  );
});

test('notification selection handles upcoming, current, end and local midnight', () => {
  const item = {
    id: 'c-1:m-1:2026-09-07',
    title: '数学',
    location: 'A101',
    teacher: '张老师',
    sourceId: 'chaoxing',
    colorKey: 'LAVENDER',
    startAt: Date.UTC(2026, 8, 7, 0, 0, 0),
    endAt: Date.UTC(2026, 8, 7, 1, 35, 0),
  };
  const plan = { timezoneOffsetMinutes: 480, items: [item] };

  const before = selectNotificationState(plan, item.startAt - 60000);
  assert.equal(before.kind, 'UPCOMING');
  assert.equal(before.item.id, item.id);
  assert.equal(before.nextChangeAt, item.startAt);

  const current = selectNotificationState(plan, item.startAt);
  assert.equal(current.kind, 'CURRENT');
  assert.equal(current.item.id, item.id);
  assert.equal(current.nextChangeAt, item.endAt);

  const after = selectNotificationState(plan, item.endAt);
  assert.equal(after.kind, 'NONE');
  assert.equal(after.item, null);
  assert.ok(after.nextChangeAt > item.endAt);
});

test('notification selection is deterministic for overlapping items', () => {
  const base = {
    location: null,
    teacher: null,
    sourceId: 'chaoxing',
    colorKey: 'LAVENDER',
  };
  const plan = {
    timezoneOffsetMinutes: 480,
    items: [
      {
        ...base,
        id: 'short-later',
        title: 'B',
        startAt: Date.UTC(2026, 8, 7, 0, 10, 0),
        endAt: Date.UTC(2026, 8, 7, 0, 50, 0),
      },
      {
        ...base,
        id: 'long-same-start-a',
        title: 'A',
        startAt: Date.UTC(2026, 8, 7, 0, 10, 0),
        endAt: Date.UTC(2026, 8, 7, 1, 30, 0),
      },
      {
        ...base,
        id: 'long-same-start-b',
        title: 'A',
        startAt: Date.UTC(2026, 8, 7, 0, 10, 0),
        endAt: Date.UTC(2026, 8, 7, 1, 30, 0),
      },
      {
        ...base,
        id: 'earlier',
        title: 'Z',
        startAt: Date.UTC(2026, 8, 7, 0, 0, 0),
        endAt: Date.UTC(2026, 8, 7, 0, 30, 0),
      },
    ],
  };
  const state = selectNotificationState(plan, Date.UTC(2026, 8, 7, 0, 10, 0));
  assert.equal(state.kind, 'CURRENT');
  assert.equal(state.item.id, 'earlier');
  const later = selectNotificationState(plan, Date.UTC(2026, 8, 7, 0, 30, 0));
  assert.equal(later.kind, 'CURRENT');
  assert.equal(later.item.id, 'long-same-start-a');
});

test('notification selection only shows today courses and waits for next local midnight', () => {
  const today = {
    id: 'today',
    title: 'Today',
    startAt: Date.UTC(2026, 8, 7, 0, 0, 0),
    endAt: Date.UTC(2026, 8, 7, 1, 0, 0),
  };
  const tomorrow = {
    id: 'tomorrow',
    title: 'Tomorrow',
    startAt: Date.UTC(2026, 8, 8, 0, 0, 0),
    endAt: Date.UTC(2026, 8, 8, 1, 0, 0),
  };
  const plan = { timezoneOffsetMinutes: 480, items: [today, tomorrow] };
  const afterToday = selectNotificationState(plan, today.endAt + 60000);
  assert.equal(afterToday.kind, 'NONE');
  assert.equal(afterToday.item, null);
  assert.equal(afterToday.nextChangeAt, Date.UTC(2026, 8, 7, 16, 0, 0));
  const earlyTomorrow = selectNotificationState(plan, tomorrow.startAt - 60000);
  assert.equal(earlyTomorrow.kind, 'UPCOMING');
  assert.equal(earlyTomorrow.item.id, 'tomorrow');
});
