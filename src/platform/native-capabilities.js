import { normalizeBridgeError } from './school-source.js';

async function invoke(plugin, method, params = {}) {
  if (!plugin || typeof plugin[method] !== 'function') {
    throw new Error(`Plugin method unavailable: ${method}`);
  }
  try {
    return await plugin[method](params);
  } catch (error) {
    throw normalizeBridgeError(error);
  }
}

export function createNotificationClient(plugin) {
  if (!plugin) throw new TypeError('NotificationPlanPlugin is required');
  return {
    syncPlan: (plan) => invoke(plugin, 'syncPlan', { plan }),
    clearPlan: () => invoke(plugin, 'clearPlan', {}),
    getPermissionStatus: () => invoke(plugin, 'getPermissionStatus', {}),
    getStatus: () => invoke(plugin, 'getStatus', {}),
    requestPermission: () => invoke(plugin, 'requestPermission', {}),
    openNotificationSettings: () => invoke(plugin, 'openNotificationSettings', {}),
    getPendingNavigation: () => invoke(plugin, 'getPendingNavigation', {}),
    addListener(eventName, handler) {
      if (typeof plugin.addListener !== 'function') {
        return Promise.resolve({ remove: () => {} });
      }
      return plugin.addListener(eventName, handler);
    },
  };
}

export function createKeepAliveClient(plugin) {
  if (!plugin) throw new TypeError('KeepAlivePlugin is required');
  return {
    getStatus: () => invoke(plugin, 'getStatus', {}),
    setEnabled: (enabled) => invoke(plugin, 'setEnabled', { enabled }),
    requestOverlayPermission: () => invoke(plugin, 'requestOverlayPermission', {}),
    requestBatteryOptimizationExemption: () =>
      invoke(plugin, 'requestBatteryOptimizationExemption', {}),
    openAutostartSettings: () => invoke(plugin, 'openAutostartSettings', {}),
  };
}

export function createExportShareClient(plugin) {
  if (!plugin) throw new TypeError('ExportSharePlugin is required');
  return {
    shareTextFile: (params) => invoke(plugin, 'shareTextFile', params),
  };
}
