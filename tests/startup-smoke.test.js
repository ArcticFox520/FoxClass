import test from 'node:test';
import assert from 'node:assert/strict';
import { runStartupSmoke } from '../src/app/startup-smoke.js';

function makeStorage() {
  const data = new Map();
  return {
    data,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function makeBridge(overrides = {}) {
  return {
    async getBridgeInfo() {
      return { bridgeVersion: 1, appId: 'com.foxclass.app' };
    },
    async ping(echo) {
      return { echo };
    },
    async secureStorageSmokeTest() {
      return { ok: true, roundTrip: true, removed: true };
    },
    async secureStorageWriteProbe() {
      return { written: true };
    },
    async secureStorageVerifyProbe() {
      return { exists: true, matches: true };
    },
    async secureStorageClearProbe() {
      return { cleared: true };
    },
    ...overrides,
  };
}

function makeSqliteSmoke() {
  return async () => ({ ok: true, valueMatched: true, rollbackOk: true });
}

test('first launch writes secure probe and runs bridge and sqlite checks', async () => {
  const storage = makeStorage();
  const result = await runStartupSmoke({
    bridge: makeBridge(),
    sqliteConnection: {},
    storage,
    sqliteSmoke: makeSqliteSmoke(),
    probeValue: 'probe-value',
  });
  assert.equal(result.ok, true);
  assert.equal(result.bridge.pong, true);
  assert.equal(result.secureStorage.phase, 'prepare');
  assert.equal(result.secureStorage.written, true);
  assert.equal(result.secureStorage.immediate.ok, true);
  assert.equal(result.sqlite.ok, true);
  assert.equal(storage.data.size, 1);
});

test('second launch verifies persisted secure probe and clears it', async () => {
  const storage = makeStorage();
  const first = await runStartupSmoke({
    bridge: makeBridge(),
    sqliteConnection: {},
    storage,
    sqliteSmoke: makeSqliteSmoke(),
    probeValue: 'probe-value',
  });
  assert.equal(first.secureStorage.phase, 'prepare');
  const second = await runStartupSmoke({
    bridge: makeBridge(),
    sqliteConnection: {},
    storage,
    sqliteSmoke: makeSqliteSmoke(),
    probeValue: 'probe-value',
  });
  assert.equal(second.ok, true);
  assert.equal(second.secureStorage.phase, 'restart-verify');
  assert.equal(second.secureStorage.matches, true);
  assert.equal(second.secureStorage.cleared, true);
  assert.equal(storage.data.size, 0);
});

test('probe verification failure is reported and still clears probe marker', async () => {
  const storage = makeStorage();
  await runStartupSmoke({
    bridge: makeBridge(),
    sqliteConnection: {},
    storage,
    sqliteSmoke: makeSqliteSmoke(),
    probeValue: 'probe-value',
  });
  const result = await runStartupSmoke({
    bridge: makeBridge({
      async secureStorageVerifyProbe() {
        return { exists: false, matches: false };
      },
    }),
    sqliteConnection: {},
    storage,
    sqliteSmoke: makeSqliteSmoke(),
    probeValue: 'probe-value',
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('secureStorage.verify'));
  assert.equal(storage.data.size, 0);
});

test('bridge failure is reported but sqlite check still runs', async () => {
  let sqliteRan = false;
  const result = await runStartupSmoke({
    bridge: makeBridge({
      async getBridgeInfo() {
        throw new Error('not available');
      },
    }),
    sqliteConnection: {},
    storage: makeStorage(),
    sqliteSmoke: async () => {
      sqliteRan = true;
      return { ok: true, valueMatched: true, rollbackOk: true };
    },
  });
  assert.equal(result.ok, false);
  assert.equal(sqliteRan, true);
  assert.ok(result.errors.some((e) => e.startsWith('bridge:')));
});
