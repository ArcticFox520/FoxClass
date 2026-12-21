export const ErrorCode = Object.freeze({
  NETWORK: 'NETWORK',
  TIMEOUT: 'TIMEOUT',
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  AUTH_REQUIRES_VERIFICATION: 'AUTH_REQUIRES_VERIFICATION',
  RATE_LIMITED: 'RATE_LIMITED',
  LOGIN_HANDSHAKE_FAILED: 'LOGIN_HANDSHAKE_FAILED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  COURSE_FETCH_FAILED: 'COURSE_FETCH_FAILED',
  SERVER: 'SERVER',
  VALIDATION: 'VALIDATION',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  NOT_SUPPORTED: 'NOT_SUPPORTED',
  STORAGE: 'STORAGE',
  CANCELLED: 'CANCELLED',
  UNKNOWN: 'UNKNOWN',
});

export class FoxError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'FoxError';
    this.code = code;
    this.retryable = options.retryable === true;
    this.retryAfterMs = options.retryAfterMs ?? 0;
    this.details = options.details;
  }
}

export function toFoxError(error) {
  if (error instanceof FoxError) return error;
  return new FoxError(ErrorCode.UNKNOWN, error?.message || 'Unknown error');
}
