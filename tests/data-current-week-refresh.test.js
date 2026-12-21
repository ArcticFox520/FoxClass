import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeSqliteDriver } from './helpers/node-sqlite-driver.js';
import { runMigrations } from '../src/data/migrations.js';
import { FoxClassRepository } from '../src/data/repository.js';

const meeting = (overrides = {}) => ({
  dayOfWeek: 1,
  startPeriod: 1,
  span: 2,
  startWeek: 1,
  endWeek: 20,
  weekParity: 'all',
  ...overrides,
});

test('refreshCurrentWeek updates fields without deleting absent or hidden courses and respects overrides', async () => {
  const driver = createNodeSqliteDriver();
  await runMigrations(driver);
  let seq = 0;
  const repo = new FoxClassRepository({
    driver,
    now: () => 1000 + seq++,
    idGenerator: (() => { let n = 0; return () => `id-${++n}`; })(),
  });
  await repo.createSemester({
    id: 'sem-1',
    name: '2026-2027-1',
    startDate: '2026-09-07',
    totalWeeks: 20,
    isCurrent: true,
  });
  const batch = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [
      {
        externalId: 'ext-1',
        title: 'Old Title',
        teacher: 'Old Teacher',
        location: 'Old Room',
        colorKey: 'LAVENDER',
        notes: 'Old note',
        meetings: [meeting()],
      },
      {
        externalId: 'ext-2',
        title: 'Hidden Course',
        meetings: [meeting({ dayOfWeek: 2 })],
      },
      {
        externalId: 'ext-3',
        title: 'Absent This Week',
        meetings: [meeting({ dayOfWeek: 3 })],
      },
    ],
  });
  await repo.applyImportBatch({ batchId: batch.batch.id });
  const before = await repo.listCourses('sem-1');
  const ext1 = before.find((course) => course.title === 'Old Title');
  const ext2 = before.find((course) => course.title === 'Hidden Course');
  const ext3 = before.find((course) => course.title === 'Absent This Week');
  await repo.setCourseOverride(ext1.id, 'title', 'Local Title');
  await repo.setCourseHidden(ext2.id, true);

  const summary = await repo.refreshCurrentWeek({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    targetWeek: 5,
    incomingCourses: [
      {
        externalId: 'ext-1',
        title: 'Source Title',
        teacher: 'New Teacher',
        location: 'New Room',
        colorKey: 'MINT',
        notes: 'New note',
        meetings: [meeting({ startWeek: 5, endWeek: 5 })],
      },
      {
        externalId: 'ext-2',
        title: 'Hidden Course',
        meetings: [meeting({ dayOfWeek: 2, startWeek: 5, endWeek: 5 })],
      },
      {
        externalId: 'ext-new',
        title: 'New Course',
        meetings: [meeting({ dayOfWeek: 4, startWeek: 5, endWeek: 5 })],
      },
    ],
  });
  assert.equal(summary.updated, 1);
  assert.equal(summary.skippedHidden, 1);
  assert.equal(summary.pendingNew, 1);
  assert.equal(summary.pendingFullImport, 0);

  const after = await repo.listCourses('sem-1', { includeHidden: true });
  const afterExt1 = after.find((course) => course.id === ext1.id);
  assert.equal(afterExt1.title, 'Local Title');
  assert.equal(afterExt1.teacher, 'New Teacher');
  assert.equal(afterExt1.location, 'New Room');
  assert.equal(afterExt1.colorKey, 'MINT');
  assert.equal(afterExt1.notes, 'New note');
  assert.equal(afterExt1.meetings[0].startWeek, 1);
  assert.equal(afterExt1.meetings[0].endWeek, 20);
  assert.ok(after.some((course) => course.id === ext2.id));
  assert.ok(after.some((course) => course.id === ext3.id));
  const links = await repo.listSourceLinks('sem-1', 'chaoxing');
  const link1 = links.find((link) => link.externalId === 'ext-1');
  assert.deepEqual(link1.sourceSnapshot.meetings[0], meeting());
  const batches = await driver.query('SELECT COUNT(*) AS count FROM import_batches');
  assert.equal(Number(batches[0].count), 1);
  await driver.close();
});

test('refreshCurrentWeek defers meeting shape changes instead of mutating meetings', async () => {
  const driver = createNodeSqliteDriver();
  await runMigrations(driver);
  let seq = 0;
  const repo = new FoxClassRepository({
    driver,
    now: () => 1000 + seq++,
    idGenerator: (() => { let n = 0; return () => `id-${++n}`; })(),
  });
  await repo.createSemester({
    id: 'sem-1',
    name: '2026-2027-1',
    startDate: '2026-09-07',
    totalWeeks: 20,
    isCurrent: true,
  });
  const batch = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [
      { externalId: 'ext-1', title: 'Synthetic', meetings: [meeting()] },
    ],
  });
  await repo.applyImportBatch({ batchId: batch.batch.id });
  const summary = await repo.refreshCurrentWeek({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    targetWeek: 5,
    incomingCourses: [
      {
        externalId: 'ext-1',
        title: 'Synthetic',
        meetings: [meeting({ dayOfWeek: 2, startPeriod: 2, startWeek: 5, endWeek: 5 })],
      },
    ],
  });
  assert.equal(summary.pendingFullImport, 1);
  assert.equal(summary.updated, 0);
  const course = (await repo.listCourses('sem-1'))[0];
  assert.equal(course.meetings[0].dayOfWeek, 1);
  assert.equal(course.meetings[0].startPeriod, 1);
  assert.equal(course.meetings[0].endWeek, 20);
  await driver.close();
});
