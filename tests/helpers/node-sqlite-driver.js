import { DatabaseSync } from 'node:sqlite';

export function createNodeSqliteDriver(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');

  const driver = {
    async execute(sql) {
      db.exec(sql);
      return { changes: 0 };
    },
    async run(sql, params = []) {
      const result = db.prepare(sql).run(...params);
      return {
        changes: Number(result.changes ?? 0),
        lastId: result.lastInsertRowid === undefined ? null : Number(result.lastInsertRowid),
      };
    },
    async query(sql, params = []) {
      return db
        .prepare(sql)
        .all(...params)
        .map((row) => ({ ...row }));
    },
    async beginTransaction() {
      db.exec('BEGIN IMMEDIATE;');
    },
    async commitTransaction() {
      db.exec('COMMIT;');
    },
    async rollbackTransaction() {
      db.exec('ROLLBACK;');
    },
    async close() {
      db.close();
    },
    raw() {
      return db;
    },
  };
  return driver;
}
