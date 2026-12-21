const SMOKE_DB = 'foxclass_smoke';

export async function runSqliteSmoke(connection) {
  const db = await connection.createConnection(SMOKE_DB, false, 'no-encryption', 1, false);
  try {
    await db.open();
    await db.execute('CREATE TABLE IF NOT EXISTS smoke (id INTEGER PRIMARY KEY, value TEXT NOT NULL);');
    await db.run('DELETE FROM smoke;', []);
    await db.run('INSERT INTO smoke (id, value) VALUES (?, ?);', [1, 'ok']);
    const inserted = await db.query('SELECT value FROM smoke WHERE id = ?;', [1]);
    const valueMatched = inserted?.values?.[0]?.value === 'ok';

    await db.beginTransaction();
    try {
      await db.run('UPDATE smoke SET value = ? WHERE id = ?;', ['should-rollback', 1], false);
    } finally {
      await db.rollbackTransaction();
    }
    const afterRollback = await db.query('SELECT value FROM smoke WHERE id = ?;', [1]);
    const rollbackOk = afterRollback?.values?.[0]?.value === 'ok';

    return { ok: valueMatched && rollbackOk, valueMatched, rollbackOk };
  } finally {
    try {
      await db.close();
    } finally {
      await connection.closeConnection(SMOKE_DB, false);
    }
  }
}
