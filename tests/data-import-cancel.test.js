import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeSqliteDriver } from './helpers/node-sqlite-driver.js';
import { runMigrations } from '../src/data/migrations.js';
import { FoxClassRepository } from '../src/data/repository.js';
import { ErrorCode } from '../src/domain/errors.js';

test('cancelling a preview batch prevents later apply and leaves courses unchanged', async () => {
  const driver = createNodeSqliteDriver();
  await runMigrations(driver);
  let sequence = 0;
  const repo = new FoxClassRepository({
    driver,
    now: () => 1000 + sequence++,
    idGenerator: (() => { let n = 0; return () => `id-${++n}`; })(),
  });
  await repo.createSemester({
    id: 'sem-1',
    name: '2026-2027-1',
    startDate: '2026-09-07',
    totalWeeks: 20,
    periodTimes: [],
    isCurrent: true,
  });
  const preview = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: [
      {
        externalId: 'ext-1',
        title: 'Synthetic Course',
        meetings: [
          { dayOfWeek: 1, startPeriod: 1, span: 2, startWeek: 1, endWeek: 20, weekParity: 'all' },
        ],
      },
    ],
  });
  const cancelled = await repo.cancelImportBatch(preview.batch.id);
  assert.equal(cancelled.cancelled, true);
  const rows = await driver.query('SELECT status FROM import_batches WHERE id = ?', [preview.batch.id]);
  assert.equal(rows[0].status, 'cancelled');
  assert.equal((await repo.listCourses('sem-1')).length, 0);
  await assert.rejects(
    () => repo.applyImportBatch({ batchId: preview.batch.id }),
    (error) => error.code === ErrorCode.VALIDATION,
  );
  await driver.close();
});
