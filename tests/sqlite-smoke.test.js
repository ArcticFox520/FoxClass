import test from 'node:test';
import assert from 'node:assert/strict';
import { runSqliteSmoke } from '../src/platform/sqlite-smoke.js';

function makeFakeConnection() {
  const rows = new Map();
  let inTransaction = false;
  let snapshot = null;
  const calls = { create: [], closeConnection: [], transaction: [] };
  const makeDb = () => ({
    opened: false,
    closed: false,
    async open() {
      this.opened = true;
    },
    async close() {
      this.closed = true;
    },
    async execute(sql) {
      const s = sql.trim().toUpperCase();
      if (s.startsWith('CREATE TABLE')) return { changes: { changes: 0 } };
      return { changes: { changes: 0 } };
    },
    async beginTransaction() {
      calls.transaction.push('begin');
      inTransaction = true;
      snapshot = new Map(rows);
      return { changes: { changes: 0 } };
    },
    async rollbackTransaction() {
      calls.transaction.push('rollback');
      rows.clear();
      for (const [k, v] of snapshot ?? []) rows.set(k, v);
      inTransaction = false;
      snapshot = null;
      return { changes: { changes: 0 } };
    },
    async run(sql, values = []) {
      const s = sql.trim().toUpperCase();
      if (s.startsWith('DELETE FROM SMOKE')) {
        rows.clear();
      } else if (s.startsWith('INSERT INTO SMOKE')) {
        if (!inTransaction) rows.set(values[0], values[1]);
        else rows.set(values[0], values[1]);
      } else if (s.startsWith('UPDATE SMOKE')) {
        rows.set(values[1], values[0]);
      }
      return { changes: { changes: 1 } };
    },
    async query(sql, values = []) {
      const id = values[0];
      const value = rows.get(id);
      return { values: value === undefined ? [] : [{ value }] };
    },
  });
  const connection = {
    db: null,
    async createConnection(...args) {
      calls.create.push(args);
      connection.db = makeDb();
      return connection.db;
    },
    async closeConnection(...args) {
      calls.closeConnection.push(args);
    },
  };
  return { connection, calls };
}

test('sqlite smoke verifies insert/query and transaction rollback', async () => {
  const { connection, calls } = makeFakeConnection();
  const result = await runSqliteSmoke(connection);
  assert.deepEqual(result, { ok: true, valueMatched: true, rollbackOk: true });
  assert.equal(connection.db.opened, true);
  assert.equal(connection.db.closed, true);
  assert.equal(calls.closeConnection.length, 1);
  assert.equal(calls.create.length, 1);
  assert.equal(calls.create[0][0], 'foxclass_smoke');
  assert.deepEqual(calls.transaction, ['begin', 'rollback']);
});

test('sqlite smoke closes database and propagates errors', async () => {
  const { connection, calls } = makeFakeConnection();
  const original = connection.createConnection.bind(connection);
  connection.createConnection = async (...args) => {
    const db = await original(...args);
    db.query = async () => {
      throw new Error('query failed');
    };
    return db;
  };
  await assert.rejects(() => runSqliteSmoke(connection), /query failed/);
  assert.equal(connection.db.closed, true);
  assert.equal(calls.closeConnection.length, 1);
});
