import test from 'node:test';
import assert from 'node:assert/strict';
import {
  expandWeekOccurrences,
  layoutWeek,
  mergeDisplayOccurrences,
} from '../src/domain/schedule.js';

function course(overrides = {}) {
  return {
    id: 'c-1',
    semesterId: 'sem-1',
    title: '数学',
    teacher: '张老师',
    location: 'A101',
    colorKey: 'LAVENDER',
    origin: 'imported',
    sourceId: 'chaoxing',
    localStatus: 'visible',
    meetings: [
      { id: 'm-1', dayOfWeek: 1, startPeriod: 1, span: 2, startWeek: 1, endWeek: 16, weekParity: 'all' },
    ],
    ...overrides,
  };
}

test('expandWeekOccurrences filters hidden courses, weeks, parity and invalid slots', () => {
  const courses = [
    course(),
    course({
      id: 'c-hidden',
      localStatus: 'hidden',
    }),
    course({
      id: 'c-odd',
      meetings: [
        { id: 'm-odd', dayOfWeek: 2, startPeriod: 3, span: 2, startWeek: 1, endWeek: 16, weekParity: 'odd' },
      ],
    }),
    course({
      id: 'c-invalid',
      meetings: [
        { id: 'm-bad', dayOfWeek: 1, startPeriod: 11, span: 1, startWeek: 1, endWeek: 16, weekParity: 'all' },
      ],
    }),
  ];
  const even = expandWeekOccurrences(courses, 2, 10);
  assert.deepEqual(even.map((o) => o.courseId), ['c-1']);
  const odd = expandWeekOccurrences(courses, 3, 10);
  assert.deepEqual(odd.map((o) => o.courseId).sort(), ['c-1', 'c-odd']);
});

test('layoutWeek maps days and periods, clamps spans and filters invalid entries', () => {
  const courses = [
    course({
      id: 'c-1',
      meetings: [
        { id: 'm-1', dayOfWeek: 1, startPeriod: 1, span: 2, startWeek: 1, endWeek: 16, weekParity: 'all' },
        { id: 'm-overflow', dayOfWeek: 7, startPeriod: 10, span: 5, startWeek: 1, endWeek: 16, weekParity: 'all' },
      ],
    }),
    course({
      id: 'c-2',
      title: '英语',
      meetings: [
        { id: 'm-bad-day', dayOfWeek: 8, startPeriod: 1, span: 1, startWeek: 1, endWeek: 16, weekParity: 'all' },
        { id: 'm-bad-start', dayOfWeek: 1, startPeriod: 0, span: 1, startWeek: 1, endWeek: 16, weekParity: 'all' },
      ],
    }),
  ];
  const placements = layoutWeek(courses, 1, 10);
  assert.equal(placements.length, 2);
  assert.deepEqual(
    placements.map((p) => ({
      courseId: p.courseId,
      dayIndex: p.dayIndex,
      rowIndex: p.rowIndex,
      rowSpan: p.rowSpan,
      columnIndex: p.columnIndex,
      columnCount: p.columnCount,
    })),
    [
      { courseId: 'c-1', dayIndex: 0, rowIndex: 0, rowSpan: 2, columnIndex: 0, columnCount: 1 },
      { courseId: 'c-1', dayIndex: 6, rowIndex: 9, rowSpan: 1, columnIndex: 0, columnCount: 1 },
    ],
  );
  const wide = layoutWeek(courses, 1, 11);
  assert.equal(wide.length, 2);
  assert.equal(wide.find((p) => p.meetingId === 'm-overflow').rowSpan, 2);
});

test('layoutWeek places overlapping courses in parallel columns', () => {
  const courses = [
    course({
      id: 'a',
      title: 'A',
      meetings: [{ id: 'ma', dayOfWeek: 1, startPeriod: 1, span: 2, startWeek: 1, endWeek: 16, weekParity: 'all' }],
    }),
    course({
      id: 'b',
      title: 'B',
      meetings: [{ id: 'mb', dayOfWeek: 1, startPeriod: 2, span: 2, startWeek: 1, endWeek: 16, weekParity: 'all' }],
    }),
    course({
      id: 'c',
      title: 'C',
      meetings: [{ id: 'mc', dayOfWeek: 1, startPeriod: 1, span: 3, startWeek: 1, endWeek: 16, weekParity: 'all' }],
    }),
  ];
  const placements = layoutWeek(courses, 1, 10);
  assert.equal(placements.length, 3);
  assert.ok(placements.every((p) => p.columnCount === 3));
  assert.deepEqual(
    placements.map((p) => p.columnIndex).sort(),
    [0, 1, 2],
  );
});

test('mergeDisplayOccurrences merges adjacent periods of the same course only', () => {
  const periodTimes = [
    '08:00-08:45',
    '08:50-09:35',
    '09:40-10:25',
    '10:50-11:35',
  ];
  const base = {
    courseId: 'a',
    sourceId: 'chaoxing',
    title: '数学',
    teacher: '张老师',
    location: 'A101',
    colorKey: 'LAVENDER',
    dayOfWeek: 1,
  };
  const adjacent = mergeDisplayOccurrences(
    [
      { ...base, id: '1', startPeriod: 1, span: 2 },
      { ...base, id: '2', startPeriod: 3, span: 1 },
    ],
    periodTimes,
  );
  assert.equal(adjacent.length, 1);
  assert.equal(adjacent[0].span, 3);
  assert.equal(adjacent[0].startPeriod, 1);

  const afterBreak = mergeDisplayOccurrences(
    [
      { ...base, id: '1', startPeriod: 1, span: 2 },
      { ...base, id: '2', startPeriod: 4, span: 1 },
    ],
    periodTimes,
  );
  assert.equal(afterBreak.length, 2);

  const sameTitleDifferentCourse = mergeDisplayOccurrences(
    [
      { ...base, id: '1', startPeriod: 1, span: 2 },
      { ...base, id: '2', courseId: 'b', startPeriod: 3, span: 1 },
    ],
    periodTimes,
  );
  assert.equal(sameTitleDifferentCourse.length, 2);

  const differentSource = mergeDisplayOccurrences(
    [
      { ...base, id: '1', startPeriod: 1, span: 2 },
      { ...base, id: '2', sourceId: 'cquet', startPeriod: 3, span: 1 },
    ],
    periodTimes,
  );
  assert.equal(differentSource.length, 2);
});
