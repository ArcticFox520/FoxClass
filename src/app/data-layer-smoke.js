import { runMigrations } from '../data/migrations.js';
import { FoxClassRepository } from '../data/repository.js';

export async function runDataLayerSmoke(driver, { runId = Date.now().toString() } = {}) {
  const versions = await runMigrations(driver);
  const repo = new FoxClassRepository({ driver });
  const semesterId = `smoke-${runId}`;
  let manualCourseCreated = false;
  let importApplied = false;
  let conflictKeptLocal = false;
  let cleanedUp = false;

  try {
    await repo.createSemester({
      id: semesterId,
      name: 'Smoke Term',
      startDate: '2026-09-07',
      totalWeeks: 2,
      periodTimes: ['08:00-08:45', '08:50-09:35'],
      isCurrent: true,
    });
    const manual = await repo.createManualCourse({
      semesterId,
      title: 'Smoke 手动课',
      meetings: [
        {
          dayOfWeek: 1,
          startPeriod: 1,
          span: 2,
          startWeek: 1,
          endWeek: 2,
          weekParity: 'all',
        },
      ],
    });
    manualCourseCreated = manual?.meetings?.length === 1;
    const incomingBase = {
      externalId: 'smoke-ext-1',
      title: 'Smoke 导入课',
      teacher: null,
      location: 'A101',
      colorKey: 'SKY',
      notes: null,
      meetings: [
        {
          dayOfWeek: 2,
          startPeriod: 3,
          span: 2,
          startWeek: 1,
          endWeek: 2,
          weekParity: 'all',
        },
      ],
    };
    const preview = await repo.previewImport({
      sourceId: 'smoke-source',
      semesterId,
      incomingCourses: [incomingBase],
    });
    const applied = await repo.applyImportBatch({ batchId: preview.batch.id });
    importApplied = applied.applied === true;

    const courses = await repo.listCourses(semesterId);
    const imported = courses.find((course) => course.origin === 'imported');
    await repo.setCourseOverride(imported.id, 'title', 'Smoke 本地标题');
    const conflictPreview = await repo.previewImport({
      sourceId: 'smoke-source',
      semesterId,
      incomingCourses: [{ ...incomingBase, title: 'Smoke 来源标题' }],
    });
    const conflict = conflictPreview.plan.conflicts[0];
    const resolved = await repo.applyImportBatch({
      batchId: conflictPreview.batch.id,
      resolutions: { [conflict.conflictId]: 'keep_local' },
    });
    const after = await repo.getCourse(imported.id);
    conflictKeptLocal = resolved.applied === true && after?.title === 'Smoke 本地标题';

    await repo.deleteSemester(semesterId);
    cleanedUp = (await repo.getSemester(semesterId)) === null;
  } finally {
    if (!cleanedUp) {
      try {
        await repo.deleteSemester(semesterId);
      } catch {
        // Preserve the original smoke failure.
      }
    }
  }

  return {
    ok:
      versions.includes(1) &&
      manualCourseCreated &&
      importApplied &&
      conflictKeptLocal &&
      cleanedUp,
    schemaVersion: Math.max(...versions),
    schemaVersions: versions,
    manualCourseCreated,
    importApplied,
    conflictKeptLocal,
    cleanedUp,
  };
}
