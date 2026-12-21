import test from 'node:test';
import assert from 'node:assert/strict';
import { createNativeBridge } from '../src/platform/native-bridge.js';

test('native bridge requires a plugin', () => {
  assert.throws(() => createNativeBridge(null), /plugin/i);
});

test('native bridge forwards calls without exposing secrets', async () => {
  const calls = [];
  const plugin = {
    async getBridgeInfo() {
      calls.push(['getBridgeInfo']);
      return { bridgeVersion: 1, appId: 'com.foxclass.app' };
    },
    async ping(args) {
      calls.push(['ping', args]);
      return { echo: args.echo };
    },
    async secureStorageSmokeTest() {
      calls.push(['secureStorageSmokeTest']);
      return { ok: true, roundTrip: true, removed: true };
    },
    async secureStorageWriteProbe(args) {
      calls.push(['secureStorageWriteProbe', args]);
      return { written: true };
    },
    async secureStorageVerifyProbe(args) {
      calls.push(['secureStorageVerifyProbe', args]);
      return { exists: true, matches: true };
    },
    async secureStorageClearProbe() {
      calls.push(['secureStorageClearProbe']);
      return { cleared: true };
    },
  };
  const bridge = createNativeBridge(plugin);
  assert.deepEqual(await bridge.getBridgeInfo(), { bridgeVersion: 1, appId: 'com.foxclass.app' });
  assert.deepEqual(await bridge.ping('hello'), { echo: 'hello' });
  assert.deepEqual(await bridge.secureStorageSmokeTest(), { ok: true, roundTrip: true, removed: true });
  assert.deepEqual(await bridge.secureStorageWriteProbe({ value: 'probe' }), { written: true });
  assert.deepEqual(await bridge.secureStorageVerifyProbe({ value: 'probe' }), { exists: true, matches: true });
  assert.deepEqual(await bridge.secureStorageClearProbe(), { cleared: true });
  assert.deepEqual(calls.find(([name]) => name === 'ping'), ['ping', { echo: 'hello' }]);
  assert.deepEqual(calls.find(([name]) => name === 'secureStorageWriteProbe'), [
    'secureStorageWriteProbe',
    { value: 'probe' },
  ]);
});

test('native bridge rejects only with the underlying bridge error', async () => {
  const plugin = {
    async getBridgeInfo() {
      return {};
    },
    async ping() {
      throw new Error('bridge unavailable');
    },
    async secureStorageSmokeTest() {
      return {};
    },
    async secureStorageWriteProbe() {
      return {};
    },
    async secureStorageVerifyProbe() {
      return {};
    },
    async secureStorageClearProbe() {
      return {};
    },
  };
  const bridge = createNativeBridge(plugin);
  await assert.rejects(() => bridge.ping('x'), /bridge unavailable/);
});
