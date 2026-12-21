import { ErrorCode, FoxError, toFoxError } from '../domain/errors.js';

export const AuthState = Object.freeze({
  UNKNOWN: 'UNKNOWN',
  AUTHENTICATED: 'AUTHENTICATED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  CACHED_ONLY: 'CACHED_ONLY',
  EXPIRED: 'EXPIRED',
  REAUTHENTICATING: 'REAUTHENTICATING',
});

const TERMINAL_RELOGIN_CODES = new Set([
  ErrorCode.AUTH_INVALID_CREDENTIALS,
  ErrorCode.AUTH_REQUIRES_VERIFICATION,
  ErrorCode.AUTH_REQUIRED,
  ErrorCode.SESSION_EXPIRED,
]);

function normalizeError(error) {
  if (error instanceof FoxError) return error;
  if (error && typeof error.code === 'string' && Object.values(ErrorCode).includes(error.code)) {
    return new FoxError(error.code, error.message || error.code, {
      retryable: error.retryable === true,
      retryAfterMs: error.retryAfterMs,
      details: error.details,
    });
  }
  return toFoxError(error);
}

export class AuthCoordinator {
  constructor({ sourceId, source, capabilities = {}, hasLocalData = () => false }) {
    if (!sourceId) throw new TypeError('sourceId is required');
    if (!source) throw new TypeError('source is required');
    this.sourceId = sourceId;
    this.source = source;
    this.capabilities = { supportsPasswordLogin: false, ...capabilities };
    this.hasLocalData = hasLocalData;
    this.state = AuthState.UNKNOWN;
    this.lastError = null;
    this.silentReloginBlocked = false;
  }

  fallbackState() {
    return this.hasLocalData() ? AuthState.CACHED_ONLY : AuthState.AUTH_REQUIRED;
  }

  async fetchCourses(params = {}) {
    const args = { sourceId: this.sourceId, ...params };
    try {
      const snapshot = await this.source.fetchCourses(args);
      this.state = AuthState.AUTHENTICATED;
      this.lastError = null;
      return { ok: true, snapshot, recovered: false, state: this.state };
    } catch (rawError) {
      const error = normalizeError(rawError);
      this.lastError = error;
      return this.handleFetchError(error, args);
    }
  }

  async handleFetchError(error, args) {
    if (error.code !== ErrorCode.SESSION_EXPIRED) {
      return { ok: false, error, recovered: false, state: this.state };
    }

    this.state = AuthState.EXPIRED;
    try {
      await this.source.clearSession({ sourceId: this.sourceId });
    } catch {
      // Clearing an already-invalid session must not block recovery or data access.
    }

    if (this.silentReloginBlocked || !this.capabilities.supportsPasswordLogin) {
      this.state = this.fallbackState();
      return { ok: false, error, recovered: false, state: this.state };
    }

    let hasPassword = false;
    try {
      const stored = await this.source.hasStoredPassword({ sourceId: this.sourceId });
      hasPassword = stored?.hasPassword === true;
    } catch {
      hasPassword = false;
    }
    if (!hasPassword) {
      this.state = this.fallbackState();
      return { ok: false, error, recovered: false, state: this.state };
    }

    this.state = AuthState.REAUTHENTICATING;
    try {
      await this.source.silentRelogin({ sourceId: this.sourceId });
    } catch (rawError) {
      const reloginError = normalizeError(rawError);
      this.lastError = reloginError;
      if (TERMINAL_RELOGIN_CODES.has(reloginError.code)) {
        this.silentReloginBlocked = true;
      }
      this.state = this.fallbackState();
      return { ok: false, error: reloginError, recovered: false, state: this.state };
    }

    try {
      const snapshot = await this.source.fetchCourses(args);
      this.state = AuthState.AUTHENTICATED;
      this.lastError = null;
      return { ok: true, snapshot, recovered: true, state: this.state };
    } catch (rawError) {
      const retryError = normalizeError(rawError);
      this.lastError = retryError;
      if (retryError.code === ErrorCode.SESSION_EXPIRED) {
        this.silentReloginBlocked = true;
        this.state = this.fallbackState();
      } else {
        this.state = AuthState.AUTHENTICATED;
      }
      return { ok: false, error: retryError, recovered: true, state: this.state };
    }
  }

  async loginWithPassword({ username, password, remember = true } = {}) {
    try {
      const result = await this.source.loginWithPassword({
        sourceId: this.sourceId,
        username,
        password,
        remember,
      });
      this.state = AuthState.AUTHENTICATED;
      this.silentReloginBlocked = false;
      this.lastError = null;
      return { ok: true, state: this.state, result };
    } catch (rawError) {
      const error = normalizeError(rawError);
      this.lastError = error;
      this.state = AuthState.UNAUTHENTICATED;
      return { ok: false, error, state: this.state };
    }
  }

  async requestLoginCode({ username } = {}) {
    try {
      const result = await this.source.requestLoginCode({ sourceId: this.sourceId, username });
      return { ok: true, result };
    } catch (rawError) {
      const error = normalizeError(rawError);
      this.lastError = error;
      return { ok: false, error };
    }
  }

  async loginWithSmsCode({ username, code } = {}) {
    try {
      const result = await this.source.loginWithSmsCode({
        sourceId: this.sourceId,
        username,
        code,
      });
      this.state = AuthState.AUTHENTICATED;
      this.silentReloginBlocked = false;
      this.lastError = null;
      return { ok: true, state: this.state, result };
    } catch (rawError) {
      const error = normalizeError(rawError);
      this.lastError = error;
      this.state = AuthState.UNAUTHENTICATED;
      return { ok: false, error, state: this.state };
    }
  }

  async bootstrap() {
    try {
      const result = await this.source.checkSession({ sourceId: this.sourceId });
      const status = result?.status;
      if (status === 'VALID') {
        this.state = AuthState.AUTHENTICATED;
        return { ok: true, state: this.state };
      }
      if (status === 'UNKNOWN') {
        this.state = this.fallbackState();
        return { ok: true, state: this.state };
      }
      if (
        !this.silentReloginBlocked &&
        this.capabilities.supportsPasswordLogin &&
        (status === 'INVALID' || status === 'ABSENT')
      ) {
        const stored = await this.source
          .hasStoredPassword({ sourceId: this.sourceId })
          .catch(() => ({ hasPassword: false }));
        if (stored?.hasPassword === true) {
          this.state = AuthState.REAUTHENTICATING;
          await this.source.silentRelogin({ sourceId: this.sourceId });
          this.state = AuthState.AUTHENTICATED;
          return { ok: true, state: this.state };
        }
      }
      this.state = this.fallbackState();
      return { ok: true, state: this.state };
    } catch (rawError) {
      const error = normalizeError(rawError);
      this.lastError = error;
      this.state = this.fallbackState();
      return { ok: false, error, state: this.state };
    }
  }

  async logout() {
    try {
      await this.source.logout({ sourceId: this.sourceId, forgetCredentials: true });
      this.state = AuthState.UNAUTHENTICATED;
      this.silentReloginBlocked = false;
      this.lastError = null;
      return { ok: true, state: this.state };
    } catch (rawError) {
      const error = normalizeError(rawError);
      this.lastError = error;
      return { ok: false, error, state: this.state };
    }
  }
}
