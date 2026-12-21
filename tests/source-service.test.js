import test from 'node:test';
import assert from 'node:assert/strict';
import { SourceService } from '../src/app/source-service.js';
import { AuthState } from '../src/app/auth-coordinator.js';
import { ErrorCode } from '../src/domain/errors.js';
import { createNodeSqliteDriver } from './helpers/node-sqlite-driver.js';
import { runMigrations } from '../src/data/migrations.js';
import { FoxClassRepository } from '../src/data/repository.js';
import { sourceMetaFromSnapshot, validateSourceSnapshot } from '../src/app/source-import.js';

function descriptor(overrides = {}) {
  return {
    id: 'chaoxing',
    displayName: '学习通',
    loginModes: ['password', 'sms'],
    supportsPasswordLogin: true,
    supportsSmsCodeLogin: true,
    supportsSilentPasswordRelogin: true,
    supportsCourseImport: true,
    ...overrides,
  };
}

function fakeSource(overrides = {}) {
  const calls = [];
  const source = {
    calls,
    hasPassword: true,
    loginWithPassword: async (params) => {
      calls.push(['loginWithPassword', params]);
      source.hasPassword = params.remember !== false;
      return { state: 'AUTHENTICATED' };
    },
    requestLoginCode: async (params) => {
      calls.push(['requestLoginCode', params]);
      return { sent: true, retryAfterSeconds: 60 };
    },
    loginWithSmsCode: async (params) => {
      calls.push(['loginWithSmsCode', params]);
      return { state: 'AUTHENTICATED' };
    },
    checkSession: async (params) => {
      calls.push(['checkSession', params]);
      return { status: 'ABSENT' };
    },
    clearSession: async (params) => {
      calls.push(['clearSession', params]);
      return { ok: true };
    },
    silentRelogin: async (params) => {
      calls.push(['silentRelogin', params]);
      return { state: 'AUTHENTICATED' };
    },
    logout: async (params) => {
      calls.push(['logout', params]);
      source.hasPassword = false;
      return { ok: true };
    },
    hasStoredPassword: async () => ({ hasPassword: source.hasPassword }),
    fetchCourses: async (params) => {
      calls.push(['fetchCourses', params]);
      return snapshot();
    },
    getCapabilities: async () => ({ sources: [descriptor()] }),
    ...overrides,
  };
  return source;
}

function snapshot(overrides = {}) {
  return {
    sourceId: 'chaoxing',
    semesterHint: { name: '2026-2027-1', startDate: '2026-09-07', totalWeeks: 20 },
    capturedAt: 12345,
    week: { viewed: 15, current: 15, max: 20 },
    lessonTimes: ['08:00-08:45'],
    courses: [
      {
        externalId: 'ext-1',
        title: 'Synthetic Course',
        teacher: 'Synthetic Teacher',
        location: 'Room 1',
        colorKey: 'LAVENDER',
        notes: null,
        meetings: [
          { dayOfWeek: 1, startPeriod: 1, span: 2, startWeek: 1, endWeek: 16, weekParity: 'all' },
        ],
      },
    ],
    warnings: [],
    ...overrides,
  };
}

test('source service loads capabilities, logs in and gates sms by descriptor', async () => {
  const source = fakeSource();
  const service = new SourceService({ client: source });
  const sources = await service.loadCapabilities();
  assert.equal(sources[0].id, 'chaoxing');
  const login = await service.loginWithPassword({
    sourceId: 'chaoxing',
    username: 'u',
    password: 'p',
    remember: true,
  });
  assert.equal(login.ok, true);
  assert.equal(service.getAuthState('chaoxing'), AuthState.AUTHENTICATED);

  const sms = await service.requestLoginCode({ sourceId: 'chaoxing', username: '18500000000' });
  assert.equal(sms.ok, true);
  assert.equal(sms.result.retryAfterSeconds, 60);

  const sourceWithoutSms = fakeSource({
    getCapabilities: async () => ({ sources: [descriptor({ supportsSmsCodeLogin: false })] }),
  });
  const service2 = new SourceService({ client: sourceWithoutSms });
  await service2.loadCapabilities();
  await assert.rejects(
    () => service2.requestLoginCode({ sourceId: 'chaoxing', username: '18500000000' }),
    (error) => error.code === ErrorCode.NOT_SUPPORTED,
  );
});

test('source service forwards captcha challenge and verification', async () => {
  const calls = [];
  const source = fakeSource({
    requestLoginCaptcha: async (params) => {
      calls.push(['requestLoginCaptcha', params]);
      return { challengeId: 'challenge-1', kind: 'image_text', image: 'data:image/png;base64,AAAA' };
    },
    submitLoginCaptcha: async (params) => {
      calls.push(['submitLoginCaptcha', params]);
      return { ok: true };
    },
  });
  const service = new SourceService({ client: source });
  await service.loadCapabilities();
  const challenge = await service.requestLoginCaptcha({ sourceId: 'chaoxing', purpose: 'password' });
  assert.equal(challenge.kind, 'image_text');
  assert.deepEqual(
    await service.submitLoginCaptcha({
      sourceId: 'chaoxing',
      challengeId: 'challenge-1',
      text: '1234',
    }),
    { ok: true },
  );
  assert.deepEqual(calls, [
    ['requestLoginCaptcha', { sourceId: 'chaoxing', purpose: 'password' }],
    ['submitLoginCaptcha', { sourceId: 'chaoxing', challengeId: 'challenge-1', points: [], text: '1234' }],
  ]);
});

test('source service recovers an expired session with exactly one silent relogin and retry', async () => {
  let fetchCount = 0;
  const source = fakeSource({
    fetchCourses: async (params) => {
      source.calls.push(['fetchCourses', params]);
      fetchCount += 1;
      if (fetchCount === 1) {
        const error = new Error('expired');
        error.code = ErrorCode.SESSION_EXPIRED;
        throw error;
      }
      return snapshot();
    },
  });
  const service = new SourceService({ client: source });
  await service.loadCapabilities();
  const result = await service.fetchSnapshot('chaoxing', { semesterId: 'sem-1' });
  assert.equal(result.recovered, true);
  assert.equal(fetchCount, 2);
  assert.equal(source.calls.filter(([name]) => name === 'silentRelogin').length, 1);
  assert.equal(source.calls.filter(([name]) => name === 'clearSession').length, 1);
  assert.equal(service.getAuthState('chaoxing'), AuthState.AUTHENTICATED);
});

test('source service logout clears credentials while keeping local data isolated', async () => {
  const source = fakeSource();
  const service = new SourceService({ client: source });
  await service.loadCapabilities();
  await service.loginWithPassword({ sourceId: 'chaoxing', username: 'u', password: 'p' });
  await service.logout('chaoxing');
  assert.equal(source.hasPassword, false);
  assert.equal(service.getAuthState('chaoxing'), AuthState.UNAUTHENTICATED);
  const logoutCall = source.calls.find(([name]) => name === 'logout');
  assert.deepEqual(logoutCall[1], { sourceId: 'chaoxing', forgetCredentials: true });
});

test('source snapshot flows through validation and repository preview/apply', async () => {
  const driver = createNodeSqliteDriver();
  await runMigrations(driver);
  const repo = new FoxClassRepository({ driver, now: () => 1000, idGenerator: (() => { let n = 0; return () => `id-${++n}`; })() });
  await repo.createSemester({
    id: 'sem-1',
    name: '2026-2027-1',
    startDate: '2026-09-07',
    totalWeeks: 20,
    periodTimes: ['08:00-08:45', '08:50-09:35'],
    isCurrent: true,
  });
  const source = fakeSource();
  const service = new SourceService({ client: source });
  await service.loadCapabilities();
  const result = await service.fetchSnapshot('chaoxing', { semesterId: 'sem-1' });
  const valid = validateSourceSnapshot(result.snapshot, 'chaoxing');
  const preview = await repo.previewImport({
    sourceId: 'chaoxing',
    semesterId: 'sem-1',
    incomingCourses: valid.courses,
    sourceMeta: sourceMetaFromSnapshot(result.snapshot),
  });
  const applied = await repo.applyImportBatch({ batchId: preview.batch.id });
  assert.equal(applied.applied, true);
  const courses = await repo.listCourses('sem-1');
  assert.equal(courses.length, 1);
  assert.equal(courses[0].title, 'Synthetic Course');
  assert.equal(courses[0].sourceId, 'chaoxing');
  await driver.close();
});
