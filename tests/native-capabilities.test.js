import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createExportShareClient,
  createKeepAliveClient,
  createNotificationClient,
} from '../src/platform/native-capabilities.js';

test('notification client forwards plan and permission calls', async () => {
  const calls = [];
  const listeners = [];
  const plugin = {
    async syncPlan(params) {
      calls.push(['syncPlan', params]);
      return { ok: true };
    },
    async clearPlan() {
      calls.push(['clearPlan']);
      return { ok: true };
    },
    async getPermissionStatus() {
      return { notificationsEnabled: true };
    },
    async requestPermission() {
      return { notificationsEnabled: false };
    },
    async openNotificationSettings() {
      return { opened: true };
    },
    async getPendingNavigation() {
      return { pending: false };
    },
    addListener(eventName, handler) {
      listeners.push([eventName, handler]);
      return { remove() {} };
    },
  };
  const client = createNotificationClient(plugin);
  const plan = { planVersion: 1, semesterId: 's', items: [] };
  assert.deepEqual(await client.syncPlan(plan), { ok: true });
  assert.deepEqual(await client.clearPlan(), { ok: true });
  assert.equal((await client.getPermissionStatus()).notificationsEnabled, true);
  await client.requestPermission();
  await client.openNotificationSettings();
  await client.getPendingNavigation();
  await client.addListener('notificationOpened', () => {});
  assert.deepEqual(calls, [['syncPlan', { plan }], ['clearPlan']]);
  assert.equal(listeners[0][0], 'notificationOpened');
});

test('keepalive and export clients forward sanitized parameters', async () => {
  const calls = [];
  const keepAlive = createKeepAliveClient({
    async getStatus() {
      return { enabled: false };
    },
    async setEnabled(params) {
      calls.push(['setEnabled', params]);
      return { enabled: params.enabled };
    },
    async requestOverlayPermission() {
      return { opened: true };
    },
    async requestBatteryOptimizationExemption() {
      return { opened: true };
    },
    async openAutostartSettings() {
      return { opened: true };
    },
  });
  assert.deepEqual(await keepAlive.getStatus(), { enabled: false });
  assert.deepEqual(await keepAlive.setEnabled(true), { enabled: true });
  await keepAlive.requestOverlayPermission();
  await keepAlive.requestBatteryOptimizationExemption();
  await keepAlive.openAutostartSettings();

  const exportClient = createExportShareClient({
    async shareTextFile(params) {
      calls.push(['shareTextFile', params]);
      return { shared: true };
    },
  });
  assert.deepEqual(
    await exportClient.shareTextFile({
      fileName: 'a.json',
      mimeType: 'application/json',
      content: '{}',
    }),
    { shared: true },
  );
  assert.deepEqual(calls, [
    ['setEnabled', { enabled: true }],
    [
      'shareTextFile',
      { fileName: 'a.json', mimeType: 'application/json', content: '{}' },
    ],
  ]);
});
