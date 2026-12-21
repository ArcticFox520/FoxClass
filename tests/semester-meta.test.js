import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mondayForCurrentWeek,
  newSemesterFromSource,
  semesterPatchFromSource,
  sourceSemesterInfo,
} from '../src/app/semester-meta.js';

test('source semester info uses API startDate/totalWeeks and does not require manual input', () => {
  const info = sourceSemesterInfo({
    semesterHint: { name: '2026-2027-1', startDate: '2026-09-07', totalWeeks: 20 },
    week: { current: 16, max: 20 },
    lessonTimes: ['08:00-08:45', 'invalid', '08:50-09:35'],
  });
  assert.deepEqual(info, {
    name: '2026-2027-1',
    startDate: '2026-09-07',
    totalWeeks: 20,
    lessonTimes: ['08:00-08:45', '', '08:50-09:35'],
  });
  assert.deepEqual(newSemesterFromSource(info), {
    name: '2026-2027-1',
    startDate: '2026-09-07',
    totalWeeks: 20,
    periodTimes: ['08:00-08:45', '', '08:50-09:35'],
    isCurrent: true,
  });
});

test('source semester info derives week-1 Monday when only current week is returned', () => {
  const info = sourceSemesterInfo(
    {
      semesterHint: { name: '2026-2027-1' },
      week: { current: 2, max: 20 },
      lessonTimes: [],
    },
    { today: '2026-09-14' },
  );
  assert.equal(info.startDate, '2026-09-07');
  assert.equal(info.totalWeeks, 20);
  assert.equal(mondayForCurrentWeek('2026-09-14', 2), '2026-09-07');
});

test('existing semester gets source start/total weeks and only fills empty period times', () => {
  const info = {
    startDate: '2026-09-07',
    totalWeeks: 20,
    lessonTimes: ['08:00-08:45'],
  };
  assert.deepEqual(
    semesterPatchFromSource(info, {
      startDate: '2026-09-01',
      totalWeeks: 18,
      periodTimes: [],
    }),
    { startDate: '2026-09-07', totalWeeks: 20, periodTimes: ['08:00-08:45'] },
  );
  assert.deepEqual(
    semesterPatchFromSource(info, {
      startDate: '2026-09-07',
      totalWeeks: 20,
      periodTimes: ['09:00-09:45'],
    }),
    {},
  );
});
