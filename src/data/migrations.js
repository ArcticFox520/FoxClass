import { ErrorCode, FoxError } from '../domain/errors.js';
import { MIGRATIONS } from './schema.js';

export async function runMigrations(driver, migrations = MIGRATIONS, now = () => Date.now()) {
  await driver.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at INTEGER NOT NULL
  );`);

  const appliedRows = await driver.query('SELECT version FROM schema_migrations ORDER BY version');
  const applied = new Set(appliedRows.map((row) => Number(row.version)));
  const ordered = [...migrations].sort((a, b) => a.version - b.version);

  for (const migration of ordered) {
    if (!Number.isInteger(migration.version) || migration.version < 1) {
      throw new FoxError(ErrorCode.STORAGE, 'Invalid migration version');
    }
    if (applied.has(migration.version)) continue;
    await driver.beginTransaction();
    try {
      for (const statement of migration.statements) {
        await driver.execute(statement);
      }
      await driver.run(
        'INSERT INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)',
        [migration.version, migration.name, now()],
      );
      await driver.commitTransaction();
      applied.add(migration.version);
    } catch (error) {
      try {
        await driver.rollbackTransaction();
      } catch {
        // Preserve the original migration error.
      }
      throw new FoxError(
        ErrorCode.STORAGE,
        `Migration ${migration.version} failed: ${error?.message ?? error}`,
      );
    }
  }

  return [...applied].sort((a, b) => a - b);
}
