import path from 'node:path';
import { AdminAuth } from './auth.js';
import {
  AUTH_TYPES,
  buildConfig,
  configSecrets,
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  DEFAULTS,
  normalizeBaseURL,
  publicConfig,
  ValidationError,
  xiaomiCredentialsChanged,
} from './config.js';
import { createDeepSeekService } from './deepseek.js';
import { Logger } from './logger.js';
import { ConfigStore } from './store.js';
import { SpeakerWorker } from './worker.js';
import { createXiaomiService } from './xiaomi.js';

export class RuntimeError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'RuntimeError';
    this.code = code;
    this.status = status;
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value) {
  return typeof value === 'string' ? value : '';
}

export function createRuntime({
  dataDir,
  logger = new Logger({ logDir: path.join(dataDir, 'logs') }),
  xiaomi = createXiaomiService(),
  deepseek = createDeepSeekService(),
  adminPassword = process.env.ADMIN_PASSWORD ?? '',
  pollIntervalMs = DEFAULTS.pollIntervalMs,
} = {}) {
  if (!dataDir) throw new Error('dataDir is required');
  const store = new ConfigStore(dataDir);
  let saved = null;
  try {
    saved = store.load();
  } catch {
    logger.error('配置文件无法解析，已忽略旧配置。请在页面中重新保存配置。');
  }
  logger.setSecrets(configSecrets(saved));

  const worker = new SpeakerWorker({ store, logger, xiaomi, deepseek, pollIntervalMs });
  const auth = new AdminAuth(adminPassword);
  let tail = Promise.resolve();

  function serial(operation) {
    const next = tail.then(operation, operation);
    tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function boot() {
    return serial(async () => {
      if (!saved) return worker.snapshot();
      return worker.start();
    });
  }

  function getConfig() {
    return store.publicView();
  }

  function getStatus() {
    return worker.snapshot();
  }

  function getLogs(after, limit) {
    return { logs: logger.list(after, limit) };
  }

  function saveConfig(input) {
    return serial(async () => {
      let existing = null;
      try {
        existing = store.load();
      } catch {
        existing = null;
      }
      const next = buildConfig(input, existing);
      const credentialsChanged = xiaomiCredentialsChanged(existing, next);
      await worker.stop();
      store.save(next);
      if (credentialsChanged) store.clearSdkCache();
      saved = next;
      logger.setSecrets(configSecrets(next));
      logger.info('配置已保存，正在应用并启动服务。');
      const status = await worker.start();
      return { configured: true, config: publicConfig(next), status };
    });
  }

  function control(input) {
    const action = text(input?.action);
    if (!['start', 'stop', 'restart'].includes(action)) {
      return Promise.reject(new ValidationError({ action: '不支持的服务操作' }));
    }
    return serial(async () => {
      if (action === 'stop') return { status: await worker.stop() };
      if (!store.publicView().configured) {
        throw new RuntimeError('NOT_CONFIGURED', '请先填写并保存配置，再启动服务。', 409);
      }
      if (action === 'start') return { status: await worker.start() };
      return { status: await worker.restart() };
    });
  }

  async function testDeepSeek(input = {}) {
    if (!isRecord(input)) throw new ValidationError({ form: '请求内容不完整' });
    const existing = saved?.deepseek ?? {};
    const apiKey = text(input.apiKey).trim() || existing.apiKey || '';
    const baseURLInput = input.baseURL === undefined ? existing.baseURL ?? DEFAULT_BASE_URL : input.baseURL;
    const modelInput = input.model === undefined ? existing.model ?? DEFAULT_MODEL : input.model;
    const fields = {};
    let baseURL = '';
    try {
      baseURL = normalizeBaseURL(baseURLInput || DEFAULT_BASE_URL);
    } catch (error) {
      fields['deepseek.baseURL'] = error.message;
    }
    const model = text(modelInput).trim();
    if (!model) fields['deepseek.model'] = '请输入模型名称，例如 deepseek-chat';
    else if (model.length > 100 || !/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(model)) {
      fields['deepseek.model'] = '模型名称格式不正确';
    }
    if (!apiKey) fields['deepseek.apiKey'] = '请先填写 DeepSeek API Key';
    if (Object.keys(fields).length > 0) throw new ValidationError(fields);

    logger.info(`正在测试 DeepSeek（${model}）…`);
    const result = await deepseek.test({ apiKey, baseURL, model });
    logger.success(`DeepSeek 连接测试成功（${result.latencyMs} ms，模型 ${result.model}）。`);
    return result;
  }

  async function discoverXiaomi(input = {}) {
    if (!isRecord(input)) throw new ValidationError({ form: '请求内容不完整' });
    const existing = saved?.xiaomi ?? {};
    const authType = text(input.authType) || existing.authType || 'password';
    const userId = text(input.userId ?? existing.userId).trim();
    const fields = {};
    if (!AUTH_TYPES.includes(authType)) fields['xiaomi.authType'] = '不支持的登录方式';
    if (!/^\d{4,20}$/.test(userId)) fields['xiaomi.userId'] = '请填写纯数字的小米 ID';
    const canReuse = saved && existing.userId === userId && existing.authType === authType;
    const password = authType === 'password' ? text(input.password) || (canReuse ? existing.password ?? '' : '') : '';
    const passToken = authType === 'passToken' ? text(input.passToken).trim() || (canReuse ? existing.passToken ?? '' : '') : '';
    if (authType === 'password' && !password) fields['xiaomi.password'] = '请输入小米账号密码';
    if (authType === 'passToken' && !passToken) fields['xiaomi.passToken'] = '请输入 PassToken';
    if (Object.keys(fields).length > 0) throw new ValidationError(fields);

    logger.info('正在登录小米账号并识别音箱…');
    const devices = await xiaomi.discover({ userId, authType, password, passToken, did: '' });
    logger.success(`已识别到 ${devices.length} 个候选设备。`);
    return { devices };
  }

  async function shutdown() {
    try {
      await serial(() => worker.stop());
    } catch {
      // Best effort during process shutdown.
    }
  }

  return {
    store,
    worker,
    logger,
    auth,
    boot,
    saveConfig,
    control,
    testDeepSeek,
    discoverXiaomi,
    getConfig,
    getStatus,
    getLogs,
    shutdown,
  };
}
