import test from 'node:test';
import assert from 'node:assert/strict';
import { planImport } from '../src/domain/conflict.js';

function meetings() {
  return [
    {
      dayOfWeek: 1,
      startPeriod: 1,
      span: 2,
      startWeek: 1,
      endWeek: 16,
      weekParity: 'all',
    },
  ];
}

function snapshot(overrides = {}) {
  return {
    title: '数学',
    teacher: '张老师',
    location: 'A101',
    colorKey: 'LAVENDER',
    notes: null,
    meetings: meetings(),
    ...overrides,
  };
}

function link(overrides = {}) {
  return {
    id: 'link-1',
    courseId: 'course-1',
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    externalId: 'ext-1',
    sourceSnapshot: snapshot(),
    sourceStatus: 'active',
    localStatus: 'visible',
    ...overrides,
  };
}

function incoming(overrides = {}) {
  return {
    externalId: 'ext-1',
    ...snapshot(),
    ...overrides,
  };
}

test('import plan adds new courses, noops unchanged links and ignores other sources', () => {
  const plan = planImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [
      incoming({ externalId: 'ext-new', title: '新课程' }),
      incoming(),
    ],
    sourceLinks: [
      link(),
      link({
        id: 'link-other-source',
        courseId: 'course-2',
        sourceId: 'cquet',
        externalId: 'ext-new',
        sourceSnapshot: snapshot({ title: '教务课程' }),
      }),
    ],
    overrides: [],
  });
  assert.equal(plan.adds.length, 1);
  assert.equal(plan.adds[0].externalId, 'ext-new');
  assert.equal(plan.noops.length, 1);
  assert.equal(plan.noops[0].sourceLinkId, 'link-1');
  assert.equal(plan.updates.length, 0);
  assert.equal(plan.removals.length, 0);
  assert.equal(plan.conflicts.length, 0);
});

test('import plan auto-updates changed fields when no local override exists', () => {
  const plan = planImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming({ location: 'B202' })],
    sourceLinks: [link()],
    overrides: [],
  });
  assert.equal(plan.updates.length, 1);
  assert.deepEqual(plan.updates[0].fieldChanges, { location: 'B202' });
  assert.equal(plan.updates[0].sourceSnapshotAfter.location, 'B202');
  assert.equal(plan.conflicts.length, 0);
});

test('import plan reports field conflict and still proposes unrelated field updates', () => {
  const plan = planImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming({ title: '来源数学', location: 'B202' })],
    sourceLinks: [link()],
    overrides: [{ courseId: 'course-1', fieldKey: 'title', value: '本地数学' }],
  });
  assert.equal(plan.conflicts.length, 1);
  assert.equal(plan.conflicts[0].type, 'field_changed_both');
  assert.equal(plan.conflicts[0].fieldKey, 'title');
  assert.equal(plan.conflicts[0].localValue, '本地数学');
  assert.equal(plan.conflicts[0].incomingValue, '来源数学');
  assert.equal(plan.updates.length, 1);
  assert.deepEqual(plan.updates[0].fieldChanges, { location: 'B202' });
  assert.equal(plan.updates[0].sourceSnapshotAfter, null);
});

test('import plan keeps local override when source did not change that field', () => {
  const plan = planImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming()],
    sourceLinks: [link()],
    overrides: [{ courseId: 'course-1', fieldKey: 'title', value: '本地数学' }],
  });
  assert.equal(plan.conflicts.length, 0);
  assert.equal(plan.updates.length, 0);
  assert.equal(plan.noops.length, 1);
});

test('import plan clears override when source catches up to local value', () => {
  const plan = planImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming({ title: '本地数学' })],
    sourceLinks: [link()],
    overrides: [{ courseId: 'course-1', fieldKey: 'title', value: '本地数学' }],
  });
  assert.equal(plan.conflicts.length, 0);
  assert.equal(plan.updates.length, 0);
  assert.equal(plan.clearedOverrides.length, 1);
  assert.equal(plan.clearedOverrides[0].fieldKey, 'title');
});

test('import plan distinguishes removal candidates from locally modified removals', () => {
  const unmodified = link({ id: 'link-1', courseId: 'course-1', externalId: 'ext-1' });
  const modified = link({ id: 'link-2', courseId: 'course-2', externalId: 'ext-2' });
  const hidden = link({
    id: 'link-3',
    courseId: 'course-3',
    externalId: 'ext-3',
    localStatus: 'hidden',
  });
  const plan = planImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [],
    sourceLinks: [unmodified, modified, hidden],
    overrides: [{ courseId: 'course-2', fieldKey: 'location', value: '本地地点' }],
  });
  assert.deepEqual(plan.removals.map((r) => r.sourceLinkId), ['link-1']);
  assert.equal(plan.conflicts.length, 1);
  assert.equal(plan.conflicts[0].type, 'source_removed_local_modified');
  assert.equal(plan.conflicts[0].sourceLinkId, 'link-2');
  assert.equal(plan.skippedHidden.length, 1);
  assert.equal(plan.skippedHidden[0].sourceLinkId, 'link-3');
});

test('import plan never touches hidden links during incoming updates', () => {
  const plan = planImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming({ title: '新标题' })],
    sourceLinks: [link({ localStatus: 'hidden' })],
    overrides: [],
  });
  assert.equal(plan.updates.length, 0);
  assert.equal(plan.conflicts.length, 0);
  assert.equal(plan.skippedHidden.length, 1);
});
