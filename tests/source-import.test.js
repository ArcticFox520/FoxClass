import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sourceMetaFromSnapshot,
  validateSourceSnapshot,
} from '../src/app/source-import.js';
import { ErrorCode } from '../src/domain/errors.js';

function snapshot(overrides = {}) {
  return {
    sourceId: 'chaoxing',
    semesterHint: { name: '2026-2027-1', startDate: '2026-09-07', totalWeeks: 20 },
    capturedAt: 12345,
    week: { viewed: 15, current: 15, max: 20 },
    lessonTimes: ['08:00-08:45'],
    courses: [
      {
        externalId: 'course-a',
        title: 'Synthetic Course',
        teacher: 'Synthetic Teacher',
        location: 'Room 1',
        colorKey: 'LAVENDER',
        notes: null,
        meetings: [
          { dayOfWeek: 1, startPeriod: 1, span: 2, startWeek: 1, endWeek: 16, weekParity: 'all' },
        ],
      },
    ],
    warnings: [{ code: 'INVALID_ENTRY_DROPPED', count: 1 }],
    password: 'must-not-leak',
    token: 'must-not-leak',
    ...overrides,
  };
}

test('snapshot validation checks source identity and course shape', () => {
  const valid = validateSourceSnapshot(snapshot(), 'chaoxing');
  assert.equal(valid.courses[0].externalId, 'course-a');
  assert.throws(
    () => validateSourceSnapshot(snapshot({ sourceId: 'cquet' }), 'chaoxing'),
    (error) => error.code === ErrorCode.VALIDATION,
  );
  assert.throws(
    () => validateSourceSnapshot(snapshot({ courses: [{ externalId: '', title: 'x' }] })),
    (error) => error.code === ErrorCode.COURSE_FETCH_FAILED,
  );
  assert.throws(
    () => validateSourceSnapshot(snapshot({ courses: null })),
    (error) => error.code === ErrorCode.COURSE_FETCH_FAILED,
  );
});

test('snapshot meta only includes non-sensitive display metadata', () => {
  const meta = sourceMetaFromSnapshot(snapshot());
  assert.deepEqual(meta, {
    semesterHint: { name: '2026-2027-1', startDate: '2026-09-07', totalWeeks: 20 },
    capturedAt: 12345,
    week: { viewed: 15, current: 15, max: 20 },
    lessonTimes: ['08:00-08:45'],
    warnings: [{ code: 'INVALID_ENTRY_DROPPED', count: 1 }],
  });
  const text = JSON.stringify(meta);
  assert.equal(text.includes('must-not-leak'), false);
  assert.equal(text.includes('password'), false);
  assert.equal(text.includes('token'), false);
});
