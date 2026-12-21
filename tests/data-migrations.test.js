import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeSqliteDriver } from './helpers/node-sqlite-driver.js';
import { MIGRATIONS } from '../src/data/schema.js';
import { runMigrations } from '../src/data/migrations.js';
import { ErrorCode } from '../src/domain/errors.js';

test('fresh database applies schema v1 and creates required tables', async () => {
  const driver = createNodeSqliteDriver();
  const versions = await runMigrations(driver);
  assert.deepEqual(versions, [1]);
  const rows = await driver.query(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  );
  const names = rows.map((row) => row.name);
  for (const expected of [
    'schema_migrations',
    'semesters',
    'courses',
    'course_meetings',
    'source_links',
    'course_overrides',
    'import_batches',
    'import_conflicts',
    'settings',
  ]) {
    assert.ok(names.includes(expected), `missing table ${expected}`);
  }
  const migrationRows = await driver.query('SELECT version, name FROM schema_migrations');
  assert.deepEqual(migrationRows, [{ version: 1, name: 'initial_schema' }]);

  const columns = await driver.query("PRAGMA table_info('source_links')");
  const columnNames = columns.map((col) => col.name);
  for (const forbidden of ['password', 'cookie', 'token', 'secret']) {
    assert.ok(
      !columnNames.some((name) => name.toLowerCase().includes(forbidden)),
      `unexpected sensitive column ${forbidden}`,
    );
  }
  await driver.close();
});

test('migration runner is idempotent', async () => {
  const driver = createNodeSqliteDriver();
  await runMigrations(driver);
  const again = await runMigrations(driver);
  assert.deepEqual(again, [1]);
  const rows = await driver.query('SELECT COUNT(*) AS count FROM schema_migrations');
  assert.equal(rows[0].count, 1);
  await driver.close();
});

test('future migrations apply in order', async () => {
  const driver = createNodeSqliteDriver();
  const versions = await runMigrations(driver, [
    ...MIGRATIONS,
    {
      version: 2,
      name: 'add_note_to_settings',
      statements: ['ALTER TABLE settings ADD COLUMN note TEXT;'],
    },
  ]);
  assert.deepEqual(versions, [1, 2]);
  const columns = await driver.query("PRAGMA table_info('settings')");
  assert.ok(columns.some((col) => col.name === 'note'));
  await driver.close();
});

test('failed migration rolls back all statements and is not recorded', async () => {
  const driver = createNodeSqliteDriver();
  await runMigrations(driver);
  await assert.rejects(
    () =>
      runMigrations(driver, [
        ...MIGRATIONS,
        {
          version: 2,
          name: 'broken',
          statements: ['CREATE TABLE should_rollback (id TEXT);', 'NOT VALID SQL;'],
        },
      ]),
    (error) => error.code === ErrorCode.STORAGE && /Migration 2 failed/.test(error.message),
  );
  const tables = await driver.query(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'should_rollback'",
  );
  assert.equal(tables.length, 0);
  const rows = await driver.query('SELECT version FROM schema_migrations');
  assert.deepEqual(rows, [{ version: 1 }]);
  await driver.close();
});
