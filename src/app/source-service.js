import { AuthCoordinator, AuthState } from './auth-coordinator.js';
import { ErrorCode, FoxError } from '../domain/errors.js';

export class SourceService {
  constructor({ client, hasLocalData = () => false }) {
    if (!client) throw new TypeError('source client is required');
    this.client = client;
    this.hasLocalData = hasLocalData;
    this.descriptors = new Map();
    this.coordinators = new Map();
  }

  async loadCapabilities() {
    const result = await this.client.getCapabilities();
    const sources = Array.isArray(result?.sources) ? result.sources : [];
    this.descriptors.clear();
    for (const descriptor of sources) {
      if (descriptor && typeof descriptor.id === 'string' && descriptor.id.trim() !== '') {
        this.descriptors.set(descriptor.id, descriptor);
      }
    }
    return sources;
  }

  descriptor(sourceId) {
    return this.descriptors.get(sourceId) ?? null;
  }

  _requireDescriptor(sourceId) {
    const descriptor = this.descriptor(sourceId);
    if (!descriptor) {
      throw new FoxError(ErrorCode.NOT_SUPPORTED, `不支持的数据源: ${sourceId}`);
    }
    return descriptor;
  }

  _coordinator(sourceId) {
    const existing = this.coordinators.get(sourceId);
    if (existing) return existing;
    const descriptor = this._requireDescriptor(sourceId);
    const coordinator = new AuthCoordinator({
      sourceId,
      source: this.client,
      capabilities: {
        supportsPasswordLogin: descriptor.supportsPasswordLogin === true,
        supportsSmsCodeLogin: descriptor.supportsSmsCodeLogin === true,
      },
      hasLocalData: this.hasLocalData,
    });
    this.coordinators.set(sourceId, coordinator);
    return coordinator;
  }

  getAuthState(sourceId) {
    return this.coordinators.get(sourceId)?.state ?? AuthState.UNKNOWN;
  }

  async bootstrap(sourceId) {
    const coordinator = this._coordinator(sourceId);
    const result = await coordinator.bootstrap();
    return { ...result, authState: coordinator.state };
  }

  async loginWithPassword({ sourceId, username, password, remember = true }) {
    const descriptor = this._requireDescriptor(sourceId);
    if (!descriptor.supportsPasswordLogin) {
      throw new FoxError(ErrorCode.NOT_SUPPORTED, '该数据源不支持密码登录');
    }
    return this._coordinator(sourceId).loginWithPassword({ username, password, remember });
  }

  async requestLoginCode({ sourceId, username }) {
    const descriptor = this._requireDescriptor(sourceId);
    if (!descriptor.supportsSmsCodeLogin) {
      throw new FoxError(ErrorCode.NOT_SUPPORTED, '该数据源不支持验证码登录');
    }
    return this._coordinator(sourceId).requestLoginCode({ username });
  }

  async loginWithSmsCode({ sourceId, username, code }) {
    const descriptor = this._requireDescriptor(sourceId);
    if (!descriptor.supportsSmsCodeLogin) {
      throw new FoxError(ErrorCode.NOT_SUPPORTED, '该数据源不支持验证码登录');
    }
    return this._coordinator(sourceId).loginWithSmsCode({ username, code });
  }

  async requestLoginCaptcha({ sourceId, purpose = 'password' }) {
    this._requireDescriptor(sourceId);
    return this.client.requestLoginCaptcha({ sourceId, purpose });
  }

  async submitLoginCaptcha({ sourceId, challengeId, points = [], text = '' }) {
    this._requireDescriptor(sourceId);
    return this.client.submitLoginCaptcha({ sourceId, challengeId, points, text });
  }

  async refreshCourses(sourceId, params = {}) {
    const coordinator = this._coordinator(sourceId);
    const result = await coordinator.fetchCourses(params);
    return { ...result, authState: coordinator.state };
  }

  async fetchSnapshot(sourceId, params = {}) {
    const result = await this.refreshCourses(sourceId, params);
    if (!result.ok) {
      throw result.error ?? new FoxError(ErrorCode.UNKNOWN, '获取课表失败');
    }
    return result;
  }

  async logout(sourceId) {
    const coordinator = this._coordinator(sourceId);
    const result = await coordinator.logout();
    return { ...result, authState: coordinator.state };
  }

  async hasStoredPassword(sourceId) {
    this._requireDescriptor(sourceId);
    return this.client.hasStoredPassword({ sourceId });
  }
}
