import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeSqliteDriver } from './helpers/node-sqlite-driver.js';
import { runMigrations } from '../src/data/migrations.js';
import { FoxClassRepository } from '../src/data/repository.js';
import { ErrorCode } from '../src/domain/errors.js';

function meeting(overrides = {}) {
  return {
    dayOfWeek: 1,
    startPeriod: 1,
    span: 2,
    startWeek: 1,
    endWeek: 16,
    weekParity: 'all',
    ...overrides,
  };
}

function incoming(externalId, overrides = {}) {
  return {
    externalId,
    title: '数学',
    teacher: '张老师',
    location: 'A101',
    colorKey: 'LAVENDER',
    notes: null,
    meetings: [meeting()],
    ...overrides,
  };
}

function makeRepo(driver) {
  let idCounter = 0;
  let clock = 1_700_000_000_000;
  return new FoxClassRepository({
    driver,
    now: () => {
      clock += 1;
      return clock;
    },
    idGenerator: () => `id-${++idCounter}`,
  });
}

async function setup() {
  const driver = createNodeSqliteDriver();
  await runMigrations(driver);
  const repo = makeRepo(driver);
  const semester = await repo.createSemester({
    id: 'sem-1',
    name: '2026-2027-1',
    startDate: '2026-09-07',
    totalWeeks: 20,
    periodTimes: ['08:00-08:45', '08:50-09:35'],
    isCurrent: true,
  });
  return { driver, repo, semester };
}

test('semesters keep a single current term and cascade-delete their data', async () => {
  const { driver, repo } = await setup();
  await repo.createSemester({
    id: 'sem-2',
    name: '2026-2027-2',
    startDate: '2027-02-22',
    totalWeeks: 20,
    periodTimes: [],
    isCurrent: true,
  });
  let semesters = await repo.listSemesters();
  assert.equal(semesters.filter((s) => s.isCurrent).length, 1);
  assert.equal(semesters.find((s) => s.isCurrent).id, 'sem-2');

  await repo.setCurrentSemester('sem-1');
  semesters = await repo.listSemesters();
  assert.equal(semesters.find((s) => s.isCurrent).id, 'sem-1');

  const course = await repo.createManualCourse({
    semesterId: 'sem-1',
    title: '数学',
    meetings: [meeting()],
  });
  assert.equal(course.origin, 'manual');
  await repo.deleteSemester('sem-1');
  assert.equal(await repo.getSemester('sem-1'), null);
  assert.equal((await repo.listCourses('sem-1')).length, 0);
  const leftovers = await driver.query('SELECT COUNT(*) AS count FROM course_meetings');
  assert.equal(leftovers[0].count, 0);
  await driver.close();
});

test('manual course CRUD works and manual courses never accept import overrides', async () => {
  const { driver, repo } = await setup();
  const created = await repo.createManualCourse({
    semesterId: 'sem-1',
    title: '手动课',
    teacher: '李老师',
    location: 'C301',
    colorKey: 'MINT',
    meetings: [meeting(), meeting({ dayOfWeek: 3, startPeriod: 3, span: 1 })],
  });
  assert.equal(created.origin, 'manual');
  assert.equal(created.sourceId, 'manual');
  assert.equal(created.meetings.length, 2);
  assert.ok(created.meetings.every((m) => typeof m.id === 'string' && m.id.length > 0));

  const updated = await repo.updateManualCourse(created.id, {
    title: '手动课二',
    meetings: [meeting({ dayOfWeek: 2, startPeriod: 3, span: 2 })],
  });
  assert.equal(updated.title, '手动课二');
  assert.equal(updated.meetings.length, 1);
  assert.equal(updated.meetings[0].dayOfWeek, 2);

  await assert.rejects(
    () => repo.setCourseOverride(created.id, 'title', '不允许'),
    /manual/i,
  );
  assert.equal((await repo.listCourses('sem-1')).length, 1);
  await repo.deleteManualCourse(created.id);
  assert.equal(await repo.getCourse(created.id), null);
  await driver.close();
});

test('import preview/apply is idempotent, updates sources and deletes confirmed removals', async () => {
  const { driver, repo } = await setup();
  const manual = await repo.createManualCourse({
    semesterId: 'sem-1',
    title: '手动课',
    meetings: [meeting()],
  });
  const batch1 = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming('ext-1'), incoming('ext-2', { title: '英语' })],
  });
  assert.equal(batch1.batch.status, 'previewed');
  assert.equal(batch1.plan.adds.length, 2);
  assert.equal((await repo.listCourses('sem-1')).length, 1);

  const applied1 = await repo.applyImportBatch({ batchId: batch1.batch.id });
  assert.equal(applied1.applied, true);
  let courses = await repo.listCourses('sem-1');
  assert.equal(courses.length, 3);
  assert.equal(courses.find((c) => c.id === manual.id).title, '手动课');
  const imported1 = courses.find((c) => c.sourceId === 'chaoxing' && c.title === '数学');
  assert.ok(imported1);
  assert.equal(imported1.origin, 'imported');

  const repeated = await repo.applyImportBatch({ batchId: batch1.batch.id });
  assert.equal(repeated.alreadyApplied, true);
  assert.equal((await repo.listCourses('sem-1')).length, 3);

  const noop = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming('ext-1'), incoming('ext-2', { title: '英语' })],
  });
  assert.equal(noop.plan.adds.length, 0);
  assert.equal(noop.plan.updates.length, 0);
  assert.equal(noop.plan.noops.length, 2);
  await repo.applyImportBatch({ batchId: noop.batch.id });

  const update = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming('ext-1', { location: 'B202' }), incoming('ext-2', { title: '英语' })],
  });
  assert.equal(update.plan.updates.length, 1);
  assert.deepEqual(update.plan.updates[0].fieldChanges, { location: 'B202' });
  await repo.applyImportBatch({ batchId: update.batch.id });
  courses = await repo.listCourses('sem-1');
  assert.equal(courses.find((c) => c.sourceId === 'chaoxing' && c.title === '数学').location, 'B202');

  const removal = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [],
  });
  assert.equal(removal.plan.removals.length, 2);
  await repo.applyImportBatch({ batchId: removal.batch.id });
  courses = await repo.listCourses('sem-1');
  assert.equal(courses.length, 1);
  assert.equal(courses[0].id, manual.id);
  await driver.close();
});

test('import conflicts require resolution and preserve local overrides or accept source values', async () => {
  const { driver, repo } = await setup();
  const batch = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming('ext-1')],
  });
  await repo.applyImportBatch({ batchId: batch.batch.id });
  let course = (await repo.listCourses('sem-1')).find((c) => c.sourceId === 'chaoxing');

  await repo.setCourseOverride(course.id, 'title', '本地数学');
  let preview = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming('ext-1', { title: '来源数学', location: 'B202' })],
  });
  assert.equal(preview.plan.conflicts.length, 1);
  assert.equal(preview.plan.conflicts[0].type, 'field_changed_both');
  assert.equal(preview.plan.conflicts[0].fieldKey, 'title');
  assert.equal(preview.plan.updates.length, 1);
  assert.equal(preview.plan.updates[0].sourceSnapshotAfter, null);

  await assert.rejects(
    () => repo.applyImportBatch({ batchId: preview.batch.id }),
    (error) => error.code === ErrorCode.VALIDATION && /resolution/i.test(error.message),
  );
  const conflictId = preview.plan.conflicts[0].conflictId;
  await repo.applyImportBatch({
    batchId: preview.batch.id,
    resolutions: { [conflictId]: 'keep_local' },
  });
  course = await repo.getCourse(course.id);
  assert.equal(course.title, '本地数学');
  assert.equal(course.location, 'B202');
  assert.ok((await repo.listOverrides(course.id)).some((o) => o.fieldKey === 'title' && o.value === '本地数学'));

  const stable = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming('ext-1', { title: '来源数学', location: 'B202' })],
  });
  assert.equal(stable.plan.conflicts.length, 0);
  assert.equal(stable.plan.updates.length, 0);
  await repo.applyImportBatch({ batchId: stable.batch.id });

  await repo.setCourseOverride(course.id, 'location', '本地地点');
  preview = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming('ext-1', { title: '来源数学', location: '来源地点' })],
  });
  assert.equal(preview.plan.conflicts.length, 1);
  assert.equal(preview.plan.conflicts[0].fieldKey, 'location');
  await repo.applyImportBatch({
    batchId: preview.batch.id,
    resolutions: { [preview.plan.conflicts[0].conflictId]: 'accept_source' },
  });
  course = await repo.getCourse(course.id);
  assert.equal(course.location, '来源地点');
  const overrides = await repo.listOverrides(course.id);
  assert.ok(!overrides.some((o) => o.fieldKey === 'location'));

  const removed = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [],
  });
  assert.equal(removed.plan.conflicts.length, 1);
  assert.equal(removed.plan.conflicts[0].type, 'source_removed_local_modified');
  assert.equal(removed.plan.removals.length, 0);
  await repo.applyImportBatch({
    batchId: removed.batch.id,
    resolutions: { [removed.plan.conflicts[0].conflictId]: 'keep_local' },
  });
  course = await repo.getCourse(course.id);
  assert.equal(course.title, '本地数学');
  await driver.close();
});

test('hidden imported courses are not resurrected by later imports', async () => {
  const { driver, repo } = await setup();
  const batch = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming('ext-1')],
  });
  await repo.applyImportBatch({ batchId: batch.batch.id });
  const course = (await repo.listCourses('sem-1'))[0];
  await repo.setCourseHidden(course.id, true);
  assert.equal((await repo.listCourses('sem-1')).length, 0);
  assert.equal((await repo.listCourses('sem-1', { includeHidden: true })).length, 1);

  const preview = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [incoming('ext-1', { title: '改标题' })],
  });
  assert.equal(preview.plan.updates.length, 0);
  assert.equal(preview.plan.skippedHidden.length, 1);
  await repo.applyImportBatch({ batchId: preview.batch.id });
  assert.equal((await repo.listCourses('sem-1')).length, 0);
  assert.equal((await repo.listCourses('sem-1', { includeHidden: true }))[0].title, '数学');

  await repo.setCourseHidden(course.id, false);
  assert.equal((await repo.listCourses('sem-1')).length, 1);
  await driver.close();
});

test('transaction rolls back all writes on failure', async () => {
  const { driver, repo } = await setup();
  await assert.rejects(
    () =>
      repo.transaction(async () => {
        await repo.createManualCourse({
          semesterId: 'sem-1',
          title: '临时课',
          meetings: [meeting()],
        });
        throw new Error('boom');
      }),
    /boom/,
  );
  assert.equal((await repo.listCourses('sem-1')).length, 0);
  await driver.close();
});

test('data and settings persist after closing and reopening the database', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'foxclass-data-'));
  const file = join(dir, 'foxclass.db');
  try {
    const driver1 = createNodeSqliteDriver(file);
    await runMigrations(driver1);
    const repo1 = makeRepo(driver1);
    await repo1.createSemester({
      id: 'sem-1',
      name: 'term',
      startDate: '2026-09-07',
      totalWeeks: 20,
      periodTimes: ['08:00-08:45'],
      isCurrent: true,
    });
    await repo1.createManualCourse({
      semesterId: 'sem-1',
      title: '持久化课程',
      meetings: [meeting()],
    });
    await repo1.setSetting('theme', 'dark');
    await driver1.close();

    const driver2 = createNodeSqliteDriver(file);
    const versions = await runMigrations(driver2);
    assert.deepEqual(versions, [1]);
    const repo2 = makeRepo(driver2);
    assert.equal((await repo2.listCourses('sem-1')).length, 1);
    assert.equal((await repo2.listCourses('sem-1'))[0].title, '持久化课程');
    assert.equal(await repo2.getSetting('theme', 'auto'), 'dark');
    await driver2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
