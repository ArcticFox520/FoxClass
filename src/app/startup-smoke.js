import { runSqliteSmoke } from '../platform/sqlite-smoke.js';

export const PROBE_MARKER_KEY = 'foxclass.stage3.secureProbe';

function errorLabel(scope, error) {
  return `${scope}:${error?.code || error?.message || 'error'}`;
}

export async function runStartupSmoke({
  bridge,
  sqliteConnection,
  storage,
  probeValue,
  sqliteSmoke = runSqliteSmoke,
}) {
  const result = {
    bridge: null,
    secureStorage: null,
    sqlite: null,
    errors: [],
    ok: false,
  };

  try {
    const info = await bridge.getBridgeInfo();
    const pong = await bridge.ping('foxclass');
    result.bridge = { info, pong: pong?.echo === 'foxclass' };
    if (!result.bridge.pong) result.errors.push('bridge.ping');
  } catch (error) {
    result.errors.push(errorLabel('bridge', error));
  }

  try {
    const immediate = await bridge.secureStorageSmokeTest();
    const immediateResult = {
      ok: immediate?.ok === true,
      roundTrip: immediate?.roundTrip === true,
      removed: immediate?.removed === true,
    };
    if (!immediateResult.ok) result.errors.push('secureStorage.roundTrip');

    if (storage.getItem(PROBE_MARKER_KEY) === '1') {
      const verify = await bridge.secureStorageVerifyProbe({ value: probeValue });
      const clear = await bridge.secureStorageClearProbe();
      result.secureStorage = {
        phase: 'restart-verify',
        exists: verify?.exists === true,
        matches: verify?.matches === true,
        cleared: clear?.cleared === true,
        immediate: immediateResult,
      };
      storage.removeItem(PROBE_MARKER_KEY);
      if (!result.secureStorage.matches) result.errors.push('secureStorage.verify');
      if (!result.secureStorage.cleared) result.errors.push('secureStorage.clear');
    } else {
      const write = await bridge.secureStorageWriteProbe({ value: probeValue });
      result.secureStorage = {
        phase: 'prepare',
        written: write?.written === true,
        immediate: immediateResult,
      };
      if (result.secureStorage.written) storage.setItem(PROBE_MARKER_KEY, '1');
      else result.errors.push('secureStorage.write');
    }
  } catch (error) {
    result.errors.push(errorLabel('secureStorage', error));
  }

  try {
    result.sqlite = await sqliteSmoke(sqliteConnection);
    if (!result.sqlite?.ok) result.errors.push('sqlite');
  } catch (error) {
    result.errors.push(errorLabel('sqlite', error));
  }

  result.ok = result.errors.length === 0;
  return result;
}
