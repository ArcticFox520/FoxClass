import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSchoolSourceClient,
  normalizeBridgeError,
} from '../src/platform/school-source.js';
import { ErrorCode } from '../src/domain/errors.js';

test('source client forwards sanitized parameters and maps bridge errors', async () => {
  const calls = [];
  const plugin = {
    async getCapabilities() {
      return { sources: [{ id: 'chaoxing', displayName: '学习通' }] };
    },
    async loginWithPassword(params) {
      calls.push(params);
      return { state: 'AUTHENTICATED' };
    },
    async fetchCourses() {
      const error = new Error('登录状态已失效，请重新登录');
      error.code = ErrorCode.SESSION_EXPIRED;
      error.data = { retryAfterSeconds: 12, verification: 'sms' };
      throw error;
    },
  };
  const client = createSchoolSourceClient(plugin);
  assert.equal((await client.getCapabilities()).sources[0].id, 'chaoxing');
  assert.equal(
    (await client.loginWithPassword({ sourceId: 'chaoxing', username: 'u', password: 'p', remember: true })).state,
    'AUTHENTICATED',
  );
  assert.deepEqual(calls, [{ sourceId: 'chaoxing', username: 'u', password: 'p', remember: true }]);
  await assert.rejects(
    () => client.fetchCourses({ sourceId: 'chaoxing' }),
    (error) =>
      error.code === ErrorCode.SESSION_EXPIRED &&
      error.retryAfterMs === 12000 &&
      error.details?.verification === 'sms',
  );
});

test('unknown bridge error code is normalized to UNKNOWN', () => {
  const error = normalizeBridgeError({ message: 'weird', code: 'NOT_A_CODE', data: { retryAfterSeconds: 3 } });
  assert.equal(error.code, ErrorCode.UNKNOWN);
  assert.equal(error.retryAfterMs, 3000);
});

test('source client forwards captcha challenge and submission without leaking native tokens', async () => {
  const calls = [];
  const plugin = {
    async getCapabilities() {
      return { sources: [] };
    },
    async requestLoginCaptcha(params) {
      calls.push(['request', params]);
      return {
        challengeId: 'challenge-1',
        kind: 'text_click',
        image: 'https://captcha.example/image.jpg',
        context: 'synthetic context',
      };
    },
    async submitLoginCaptcha(params) {
      calls.push(['submit', params]);
      return { ok: true };
    },
  };
  const client = createSchoolSourceClient(plugin);
  const challenge = await client.requestLoginCaptcha({ sourceId: 'chaoxing', purpose: 'sms' });
  assert.equal(challenge.kind, 'text_click');
  assert.equal(challenge.token, undefined);
  assert.deepEqual(await client.submitLoginCaptcha({
    sourceId: 'chaoxing',
    challengeId: 'challenge-1',
    points: [{ x: 1, y: 2 }],
    text: '',
  }), { ok: true });
  assert.deepEqual(calls, [
    ['request', { sourceId: 'chaoxing', purpose: 'sms' }],
    ['submit', { sourceId: 'chaoxing', challengeId: 'challenge-1', points: [{ x: 1, y: 2 }], text: '' }],
  ]);
});
