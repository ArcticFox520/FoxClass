import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeSqliteDriver } from './helpers/node-sqlite-driver.js';
import { runDataLayerSmoke } from '../src/app/data-layer-smoke.js';

test('data layer smoke exercises migrations, manual course, import conflict resolution and cleanup', async () => {
  const driver = createNodeSqliteDriver();
  const result = await runDataLayerSmoke(driver, { runId: 'test' });
  assert.equal(result.ok, true);
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.manualCourseCreated, true);
  assert.equal(result.importApplied, true);
  assert.equal(result.conflictKeptLocal, true);
  assert.equal(result.cleanedUp, true);
  const remaining = await driver.query("SELECT COUNT(*) AS count FROM semesters WHERE id LIKE 'smoke-%'");
  assert.equal(remaining[0].count, 0);
  await driver.close();
});
