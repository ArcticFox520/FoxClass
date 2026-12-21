import { ErrorCode, FoxError } from '../domain/errors.js';

const KNOWN_CODES = new Set(Object.values(ErrorCode));
const RETRYABLE_CODES = new Set([
  ErrorCode.NETWORK,
  ErrorCode.TIMEOUT,
  ErrorCode.RATE_LIMITED,
  ErrorCode.SERVER,
]);

export function normalizeBridgeError(error) {
  const rawCode = typeof error?.code === 'string' ? error.code : '';
  const code = KNOWN_CODES.has(rawCode) ? rawCode : ErrorCode.UNKNOWN;
  const data = error?.data && typeof error.data === 'object' ? error.data : {};
  const retryAfterSeconds = Number(data.retryAfterSeconds ?? error?.retryAfterSeconds ?? 0);
  const retryAfterMs =
    Number.isFinite(Number(data.retryAfterMs ?? error?.retryAfterMs)) && (data.retryAfterMs ?? error?.retryAfterMs) !== undefined
      ? Number(data.retryAfterMs ?? error?.retryAfterMs)
      : retryAfterSeconds > 0
        ? retryAfterSeconds * 1000
        : 0;
  return new FoxError(code, error?.message || '操作失败，请稍后重试', {
    retryable: RETRYABLE_CODES.has(code),
    retryAfterMs,
    details: Object.keys(data).length > 0 ? data : undefined,
  });
}

export function createSchoolSourceClient(plugin) {
  if (!plugin || typeof plugin.getCapabilities !== 'function') {
    throw new TypeError('SchoolSourcePlugin is required');
  }
  const invoke = async (method, params = {}) => {
    try {
      return await plugin[method](params);
    } catch (error) {
      throw normalizeBridgeError(error);
    }
  };
  return {
    getCapabilities: () => invoke('getCapabilities', {}),
    loginWithPassword: (params) => invoke('loginWithPassword', params),
    requestLoginCode: (params) => invoke('requestLoginCode', params),
    loginWithSmsCode: (params) => invoke('loginWithSmsCode', params),
    requestLoginCaptcha: (params) => invoke('requestLoginCaptcha', params),
    submitLoginCaptcha: (params) => invoke('submitLoginCaptcha', params),
    checkSession: (params) => invoke('checkSession', params),
    silentRelogin: (params) => invoke('silentRelogin', params),
    fetchCourses: async (params) => {
      const result = await invoke('fetchCourses', params);
      return result?.snapshot ?? null;
    },
    hasStoredPassword: (params) => invoke('hasStoredPassword', params),
    clearSession: (params) => invoke('clearSession', params),
    logout: (params) => invoke('logout', params),
    getLoginDiagnostics: (params) => invoke('getLoginDiagnostics', params),
  };
}
