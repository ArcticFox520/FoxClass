import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthCoordinator, AuthState } from '../src/app/auth-coordinator.js';
import { ErrorCode, FoxError } from '../src/domain/errors.js';

function makeSource(overrides = {}) {
  const calls = [];
  const state = {
    fetchImpl: async () => ({ courses: [] }),
    hasPassword: true,
    silentReloginImpl: async () => ({ state: 'AUTHENTICATED' }),
  };
  const implementations = {
    fetchCourses: (args) => state.fetchImpl(args),
    clearSession: async () => ({ ok: true }),
    hasStoredPassword: async () => ({ hasPassword: state.hasPassword }),
    silentRelogin: (args) => state.silentReloginImpl(args),
    loginWithPassword: async () => ({ state: 'AUTHENTICATED' }),
    loginWithSmsCode: async () => ({ state: 'AUTHENTICATED' }),
    requestLoginCode: async () => ({ sent: true }),
    logout: async () => ({ ok: true }),
    checkSession: async () => ({ status: 'VALID' }),
    ...overrides,
  };
  const source = {};
  for (const [name, implementation] of Object.entries(implementations)) {
    source[name] = async (args) => {
      calls.push([name, args]);
      return implementation(args);
    };
  }
  return { source, calls, state };
}

function sessionExpired() {
  return new FoxError(ErrorCode.SESSION_EXPIRED, '会话已失效', { retryable: true });
}

test('fetch success authenticates and returns snapshot', async () => {
  const { source, calls } = makeSource();
  const auth = new AuthCoordinator({
    sourceId: 'chaoxing',
    source,
    capabilities: { supportsPasswordLogin: true },
  });
  const result = await auth.fetchCourses({ week: 1 });
  assert.equal(result.ok, true);
  assert.equal(result.recovered, false);
  assert.equal(auth.state, AuthState.AUTHENTICATED);
  assert.deepEqual(calls, [['fetchCourses', { sourceId: 'chaoxing', week: 1 }]]);
});

test('session expiry silently relogins with stored password and retries fetch once', async () => {
  const { source, calls, state } = makeSource();
  let fetchCount = 0;
  state.fetchImpl = async () => {
    fetchCount += 1;
    if (fetchCount === 1) throw sessionExpired();
    return { courses: [{ title: '数学' }] };
  };
  const auth = new AuthCoordinator({
    sourceId: 'chaoxing',
    source,
    capabilities: { supportsPasswordLogin: true },
  });
  const result = await auth.fetchCourses({ week: 2 });
  assert.equal(result.ok, true);
  assert.equal(result.recovered, true);
  assert.equal(auth.state, AuthState.AUTHENTICATED);
  assert.deepEqual(
    calls.map(([name]) => name),
    ['fetchCourses', 'clearSession', 'hasStoredPassword', 'silentRelogin', 'fetchCourses'],
  );
  assert.equal(fetchCount, 2);
});

test('session expiry without password capability needs re-login and never calls silent relogin', async () => {
  const { source, calls } = makeSource({
    async fetchCourses() {
      throw sessionExpired();
    },
  });
  const auth = new AuthCoordinator({
    sourceId: 'cquet',
    source,
    capabilities: { supportsPasswordLogin: false },
    hasLocalData: () => true,
  });
  const result = await auth.fetchCourses({});
  assert.equal(result.ok, false);
  assert.equal(result.error.code, ErrorCode.SESSION_EXPIRED);
  assert.equal(auth.state, AuthState.CACHED_ONLY);
  assert.deepEqual(
    calls.map(([name]) => name),
    ['fetchCourses', 'clearSession'],
  );
});

test('invalid credentials stop silent relogin until manual login succeeds', async () => {
  const { source, calls, state } = makeSource();
  state.fetchImpl = async () => {
    throw sessionExpired();
  };
  state.silentReloginImpl = async () => {
    throw new FoxError(ErrorCode.AUTH_INVALID_CREDENTIALS, '账号或密码错误');
  };
  const auth = new AuthCoordinator({
    sourceId: 'chaoxing',
    source,
    capabilities: { supportsPasswordLogin: true },
    hasLocalData: () => true,
  });
  const first = await auth.fetchCourses({});
  assert.equal(first.ok, false);
  assert.equal(auth.state, AuthState.CACHED_ONLY);
  assert.equal(auth.silentReloginBlocked, true);

  await auth.fetchCourses({});
  assert.equal(calls.filter(([name]) => name === 'silentRelogin').length, 1);

  const login = await auth.loginWithPassword({ username: 'u', password: 'p' });
  assert.equal(login.ok, true);
  assert.equal(auth.silentReloginBlocked, false);
  assert.equal(auth.state, AuthState.AUTHENTICATED);

  await auth.fetchCourses({});
  assert.equal(calls.filter(([name]) => name === 'silentRelogin').length, 2);
});

test('transient relogin failure does not block later retry attempts', async () => {
  const { source, calls, state } = makeSource();
  let fetchCount = 0;
  state.fetchImpl = async () => {
    fetchCount += 1;
    if (fetchCount <= 2) throw sessionExpired();
    return { courses: [{ title: '数学' }] };
  };
  let reloginCount = 0;
  state.silentReloginImpl = async () => {
    reloginCount += 1;
    if (reloginCount === 1) throw new FoxError(ErrorCode.NETWORK, '网络不可用', { retryable: true });
    return { state: 'AUTHENTICATED' };
  };
  const auth = new AuthCoordinator({
    sourceId: 'chaoxing',
    source,
    capabilities: { supportsPasswordLogin: true },
    hasLocalData: () => true,
  });
  const first = await auth.fetchCourses({});
  assert.equal(first.ok, false);
  assert.equal(auth.silentReloginBlocked, false);
  assert.equal(auth.state, AuthState.CACHED_ONLY);

  const second = await auth.fetchCourses({});
  assert.equal(second.ok, true);
  assert.equal(second.recovered, true);
  assert.equal(auth.state, AuthState.AUTHENTICATED);
  assert.equal(calls.filter(([name]) => name === 'silentRelogin').length, 2);
});

test('session rejected again after a successful relogin stops automatic retries', async () => {
  const { source, calls } = makeSource({
    async fetchCourses() {
      throw sessionExpired();
    },
  });
  const auth = new AuthCoordinator({
    sourceId: 'chaoxing',
    source,
    capabilities: { supportsPasswordLogin: true },
    hasLocalData: () => true,
  });
  const first = await auth.fetchCourses({});
  assert.equal(first.ok, false);
  assert.equal(auth.state, AuthState.CACHED_ONLY);
  assert.equal(auth.silentReloginBlocked, true);
  assert.equal(calls.filter(([name]) => name === 'fetchCourses').length, 2);

  await auth.fetchCourses({});
  assert.equal(calls.filter(([name]) => name === 'fetchCourses').length, 3);
  assert.equal(calls.filter(([name]) => name === 'silentRelogin').length, 1);
});

test('non-auth network failure keeps auth state and does not clear session', async () => {
  const { source, calls, state } = makeSource();
  state.fetchImpl = async () => {
    throw new FoxError(ErrorCode.NETWORK, '网络不可用', { retryable: true });
  };
  const auth = new AuthCoordinator({
    sourceId: 'chaoxing',
    source,
    capabilities: { supportsPasswordLogin: true },
  });
  auth.state = AuthState.AUTHENTICATED;
  const result = await auth.fetchCourses({});
  assert.equal(result.ok, false);
  assert.equal(auth.state, AuthState.AUTHENTICATED);
  assert.deepEqual(calls.map(([name]) => name), ['fetchCourses']);
});

test('logout forgets credentials and clears blocked flag and state', async () => {
  const { source, calls } = makeSource();
  const auth = new AuthCoordinator({
    sourceId: 'chaoxing',
    source,
    capabilities: { supportsPasswordLogin: true },
  });
  auth.silentReloginBlocked = true;
  auth.state = AuthState.AUTHENTICATED;
  const result = await auth.logout();
  assert.equal(result.ok, true);
  assert.equal(auth.state, AuthState.UNAUTHENTICATED);
  assert.equal(auth.silentReloginBlocked, false);
  assert.deepEqual(calls, [['logout', { sourceId: 'chaoxing', forgetCredentials: true }]]);
});
