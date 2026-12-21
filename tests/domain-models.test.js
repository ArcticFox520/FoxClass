import test from 'node:test';
import assert from 'node:assert/strict';
import { ErrorCode, FoxError, toFoxError } from '../src/domain/errors.js';
import {
  COURSE_COLORS,
  createCourse,
  createMeeting,
  createSemester,
  currentWeekInfo,
  formatDateUTC,
  meetingOccursInWeek,
  parsePeriodTimes,
  parseDateUTC,
  weekRange,
} from '../src/domain/models.js';

test('FoxError carries code, retryability and retryAfterMs', () => {
  const error = new FoxError(ErrorCode.RATE_LIMITED, 'slow down', {
    retryable: true,
    retryAfterMs: 30000,
  });
  assert.ok(error instanceof Error);
  assert.equal(error.code, ErrorCode.RATE_LIMITED);
  assert.equal(error.retryable, true);
  assert.equal(error.retryAfterMs, 30000);
  assert.equal(toFoxError(error), error);
  const unknown = toFoxError(new Error('boom'));
  assert.equal(unknown.code, ErrorCode.UNKNOWN);
});

test('semester requires a Monday start date and positive total weeks', () => {
  const semester = createSemester({
    id: 'sem-1',
    name: '2026-2027-1',
    startDate: '2026-09-07',
    totalWeeks: 20,
    periodTimes: ['08:00-08:45', '08:50-09:35'],
  });
  assert.equal(semester.startDate, '2026-09-07');
  assert.equal(semester.totalWeeks, 20);
  assert.throws(
    () => createSemester({ id: 's', name: 'x', startDate: '2026-09-08', totalWeeks: 20 }),
    /Monday/,
  );
  assert.throws(
    () => createSemester({ id: 's', name: 'x', startDate: '2026-09-07', totalWeeks: 0 }),
    /totalWeeks/,
  );
});

test('currentWeekInfo calculates before, current and after boundaries', () => {
  const semester = createSemester({
    id: 'sem-1',
    name: 'term',
    startDate: '2026-09-07',
    totalWeeks: 20,
  });
  assert.deepEqual(
    { ...currentWeekInfo(semester, '2026-09-06') },
    { week: 1, rawWeek: 0, status: 'before', inRange: false },
  );
  assert.deepEqual(
    { ...currentWeekInfo(semester, '2026-09-07') },
    { week: 1, rawWeek: 1, status: 'current', inRange: true },
  );
  assert.deepEqual(
    { ...currentWeekInfo(semester, '2026-09-20') },
    { week: 2, rawWeek: 2, status: 'current', inRange: true },
  );
  assert.deepEqual(
    { ...currentWeekInfo(semester, '2027-01-24') },
    { week: 20, rawWeek: 20, status: 'current', inRange: true },
  );
  assert.deepEqual(
    { ...currentWeekInfo(semester, '2027-01-25') },
    { week: 20, rawWeek: 21, status: 'after', inRange: false },
  );
});

test('weekRange returns Monday-to-Sunday dates and validates range', () => {
  const semester = createSemester({
    id: 'sem-1',
    name: 'term',
    startDate: '2026-09-07',
    totalWeeks: 20,
  });
  assert.deepEqual(weekRange(semester, 2), { startDate: '2026-09-14', endDate: '2026-09-20' });
  assert.throws(() => weekRange(semester, 0), /week/);
  assert.equal(formatDateUTC(parseDateUTC('2026-09-07')), '2026-09-07');
});

test('period times parse valid entries and keep invalid indexes as null', () => {
  const parsed = parsePeriodTimes(['08:00-08:45', '08:50~09:35', '10:00—10:45', 'bad', '25:00-26:00']);
  assert.equal(parsed.length, 5);
  assert.equal(parsed[0].startMinutes, 8 * 60);
  assert.equal(parsed[0].endMinutes, 8 * 60 + 45);
  assert.equal(parsed[2].start, '10:00');
  assert.equal(parsed[3], null);
  assert.equal(parsed[4], null);
});

test('course and meeting validate week parity and range', () => {
  const course = createCourse({
    id: 'c-1',
    semesterId: 'sem-1',
    title: '数学',
    origin: 'manual',
    colorKey: COURSE_COLORS[0],
    meetings: [
      { id: 'm-1', dayOfWeek: 1, startPeriod: 1, span: 2, startWeek: 1, endWeek: 16, weekParity: 'all' },
      { id: 'm-2', dayOfWeek: 3, startPeriod: 3, span: 2, startWeek: 1, endWeek: 16, weekParity: 'odd' },
    ],
  });
  assert.equal(course.meetings.length, 2);
  assert.equal(meetingOccursInWeek(course.meetings[0], 8), true);
  assert.equal(meetingOccursInWeek(course.meetings[1], 8), false);
  assert.equal(meetingOccursInWeek(course.meetings[1], 9), true);
  assert.equal(meetingOccursInWeek(course.meetings[0], 17), false);
  assert.throws(
    () => createMeeting({ id: 'm', dayOfWeek: 8, startPeriod: 1, span: 1, startWeek: 1, endWeek: 1 }),
    /dayOfWeek/,
  );
  assert.throws(
    () => createMeeting({ id: 'm', dayOfWeek: 1, startPeriod: 1, span: 0, startWeek: 1, endWeek: 1 }),
    /span/,
  );
  assert.throws(
    () => createCourse({ id: 'c', semesterId: 's', title: '', origin: 'manual', meetings: [] }),
    /title/,
  );
});
