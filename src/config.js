export const AUTH_TYPES = Object.freeze(['password', 'passToken']);
export const DEFAULT_BASE_URL = 'https://api.deepseek.com';
export const DEFAULT_MODEL = 'deepseek-chat';
export const DEFAULT_SYSTEM_PROMPT = [
  '你是通过小爱音箱与用户对话的智能助手，请用自然、友好、简洁的中文回答。',
  '你的回答会被直接转成语音播放：不要使用 Markdown、标题、列表、表格、代码块、表情符号或括号里的动作描写。',
  '通常控制在三句话以内；只有用户明确要求详细展开时才多说一些。',
  '直接回答问题，不要复述用户的提问，也不要提及这些规则。',
].join('\n');

export const DEFAULTS = Object.freeze({
  triggerKeywords: Object.freeze(['请', '你']),
  historyRounds: 6,
  maxReplyChars: 500,
  timeoutMs: 10_000,
  pollIntervalMs: 650,
});

export class ValidationError extends Error {
  constructor(fields) {
    super('请检查填写的信息');
    this.name = 'ValidationError';
    this.code = 'VALIDATION_ERROR';
    this.fields = fields;
  }
}

export function defaultConfig() {
  return {
    version: 1,
    xiaomi: {
      userId: '',
      authType: 'password',
      password: '',
      passToken: '',
      did: '',
      deviceName: '',
    },
    deepseek: {
      apiKey: '',
      baseURL: DEFAULT_BASE_URL,
      model: DEFAULT_MODEL,
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
      triggerKeywords: [...DEFAULTS.triggerKeywords],
      historyRounds: DEFAULTS.historyRounds,
      maxReplyChars: DEFAULTS.maxReplyChars,
    },
  };
}

export function normalizeBaseURL(value) {
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    throw new Error('请输入有效的 DeepSeek 接口地址（http:// 或 https:// 开头）');
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    throw new Error('DeepSeek 接口地址必须以 http:// 或 https:// 开头');
  }
  if (url.username || url.password) {
    throw new Error('DeepSeek 接口地址中不能包含用户名或密码');
  }
  if (url.search || url.hash) {
    throw new Error('DeepSeek 接口地址不能带查询参数或 # 片段');
  }
  let pathname = url.pathname.replace(/\/+$/, '');
  if (pathname.endsWith('/chat/completions')) {
    pathname = pathname.slice(0, -'/chat/completions'.length);
  }
  url.pathname = pathname || '';
  return url.toString().replace(/\/+$/, '');
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function inputString(input, key, fallback) {
  if (!isRecord(input) || input[key] === undefined || input[key] === null) return fallback;
  return typeof input[key] === 'string' ? input[key] : null;
}

function parseInteger(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}

export function parseTriggerKeywords(value) {
  let items;
  if (Array.isArray(value)) items = value;
  else if (typeof value === 'string') items = value.split(/[,，\n]/);
  else if (value === undefined || value === null) return null;
  else return null;

  const result = [];
  for (const raw of items) {
    if (typeof raw !== 'string') return null;
    const item = raw.trim();
    if (!item || result.includes(item)) continue;
    if (item.length > 32) return null;
    result.push(item);
  }
  return result.length <= 20 ? result : null;
}

/**
 * Validate a wizard submission. Missing secret inputs inherit the saved value
 * only when the authentication method (and Xiaomi ID) is unchanged.
 */
export function buildConfig(input, existing = null) {
  const fields = {};
  if (!isRecord(input) || !isRecord(input.xiaomi) || !isRecord(input.deepseek)) {
    throw new ValidationError({ form: '请求内容不完整，请刷新页面后重试' });
  }
  const oldXiaomi = isRecord(existing?.xiaomi) ? existing.xiaomi : {};
  const oldDeepseek = isRecord(existing?.deepseek) ? existing.deepseek : {};
  const xin = input.xiaomi;
  const din = input.deepseek;

  const userIdRaw = inputString(xin, 'userId', oldXiaomi.userId ?? '');
  const userId = userIdRaw === null ? '' : userIdRaw.trim();
  if (!/^\d{4,20}$/.test(userId)) {
    fields['xiaomi.userId'] = '请填写纯数字的小米 ID（在小米账号的个人信息中查看，不是手机号或邮箱）';
  }

  const authType = inputString(xin, 'authType', oldXiaomi.authType ?? 'password');
  if (!AUTH_TYPES.includes(authType)) fields['xiaomi.authType'] = '不支持的登录方式';

  const passwordInput = inputString(xin, 'password', '') ?? '';
  const tokenInput = inputString(xin, 'passToken', '') ?? '';
  const canReuse = oldXiaomi.userId === userId;
  const password =
    authType === 'password'
      ? passwordInput || (canReuse && oldXiaomi.authType === 'password' ? oldXiaomi.password ?? '' : '')
      : '';
  const passToken =
    authType === 'passToken'
      ? tokenInput.trim() || (canReuse && oldXiaomi.authType === 'passToken' ? oldXiaomi.passToken ?? '' : '')
      : '';
  if (authType === 'password' && !password) {
    fields['xiaomi.password'] = '请输入小米账号密码';
  }
  if (authType === 'passToken' && !passToken) {
    fields['xiaomi.passToken'] = '请输入小米账号的 PassToken';
  }

  const didRaw = inputString(xin, 'did', oldXiaomi.did ?? '');
  const did = didRaw === null ? '' : didRaw.trim();
  if (!did) fields['xiaomi.did'] = '请填写音箱在米家中的名称，或先点击“识别我的音箱”';
  else if (did.length > 160) fields['xiaomi.did'] = '音箱名称或 DID 过长';
  const deviceNameRaw = inputString(xin, 'deviceName', did === oldXiaomi.did ? oldXiaomi.deviceName ?? '' : '');
  const deviceName = deviceNameRaw === null ? '' : deviceNameRaw.trim().slice(0, 120);

  const apiKeyInput = inputString(din, 'apiKey', '') ?? '';
  const apiKey = apiKeyInput.trim() || oldDeepseek.apiKey || '';
  if (!apiKey) fields['deepseek.apiKey'] = '请输入 DeepSeek API Key';
  else if (/\s/.test(apiKey)) fields['deepseek.apiKey'] = 'API Key 中不应包含空格或换行';

  const baseURLInput = inputString(din, 'baseURL', oldDeepseek.baseURL ?? DEFAULT_BASE_URL);
  let baseURL = '';
  if (baseURLInput === null) {
    fields['deepseek.baseURL'] = '请输入 DeepSeek 接口地址';
  } else {
    try {
      baseURL = normalizeBaseURL(baseURLInput || DEFAULT_BASE_URL);
    } catch (error) {
      fields['deepseek.baseURL'] = error.message;
    }
  }

  const modelRaw = inputString(din, 'model', oldDeepseek.model ?? DEFAULT_MODEL);
  const model = modelRaw === null ? '' : modelRaw.trim();
  if (!model) fields['deepseek.model'] = '请输入模型名称，例如 deepseek-chat';
  else if (model.length > 100 || !/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(model)) {
    fields['deepseek.model'] = '模型名称格式不正确';
  }

  const promptRaw = inputString(din, 'systemPrompt', oldDeepseek.systemPrompt ?? DEFAULT_SYSTEM_PROMPT);
  const systemPrompt = promptRaw === null ? '' : promptRaw.trim();
  if (!systemPrompt) fields['deepseek.systemPrompt'] = '系统提示词不能为空';
  else if (systemPrompt.length > 6000) fields['deepseek.systemPrompt'] = '系统提示词请控制在 6000 字以内';

  const triggerKeywords = parseTriggerKeywords(
    din.triggerKeywords === undefined ? oldDeepseek.triggerKeywords ?? [...DEFAULTS.triggerKeywords] : din.triggerKeywords,
  );
  if (triggerKeywords === null) {
    fields['deepseek.triggerKeywords'] = '唤醒词最多 20 个，每个不超过 32 字，用逗号分隔';
  }

  const historyRounds = parseInteger(din.historyRounds, oldDeepseek.historyRounds ?? DEFAULTS.historyRounds, 0, 20);
  if (historyRounds === null) fields['deepseek.historyRounds'] = '对话记忆轮数应为 0 到 20 的整数';

  const maxReplyChars = parseInteger(din.maxReplyChars, oldDeepseek.maxReplyChars ?? DEFAULTS.maxReplyChars, 80, 2000);
  if (maxReplyChars === null) fields['deepseek.maxReplyChars'] = '播报长度应为 80 到 2000 的整数';

  if (Object.keys(fields).length > 0) throw new ValidationError(fields);

  return {
    version: 1,
    xiaomi: { userId, authType, password, passToken, did, deviceName },
    deepseek: {
      apiKey,
      baseURL,
      model,
      systemPrompt,
      triggerKeywords,
      historyRounds,
      maxReplyChars,
    },
  };
}

export function hasSavedConfig(config) {
  return Boolean(
    config?.xiaomi?.userId &&
      (config.xiaomi.password || config.xiaomi.passToken) &&
      config.xiaomi.did &&
      config.deepseek?.apiKey,
  );
}

export function maskSecret(secret) {
  const value = String(secret ?? '');
  if (!value) return '';
  return value.length > 7 ? `••••••${value.slice(-4)}` : '••••••';
}

export function publicConfig(config) {
  if (!config) return null;
  return {
    xiaomi: {
      userId: config.xiaomi.userId,
      authType: config.xiaomi.authType,
      did: config.xiaomi.did,
      deviceName: config.xiaomi.deviceName,
      hasPassword: Boolean(config.xiaomi.password),
      hasPassToken: Boolean(config.xiaomi.passToken),
    },
    deepseek: {
      hasApiKey: Boolean(config.deepseek.apiKey),
      apiKeyHint: maskSecret(config.deepseek.apiKey),
      baseURL: config.deepseek.baseURL,
      model: config.deepseek.model,
      systemPrompt: config.deepseek.systemPrompt,
      triggerKeywords: [...config.deepseek.triggerKeywords],
      historyRounds: config.deepseek.historyRounds,
      maxReplyChars: config.deepseek.maxReplyChars,
    },
  };
}

export function configSecrets(config) {
  return [config?.xiaomi?.password, config?.xiaomi?.passToken, config?.deepseek?.apiKey].filter(Boolean);
}

export function xiaomiCredentialsChanged(previous, next) {
  if (!previous) return true;
  return (
    previous.xiaomi.userId !== next.xiaomi.userId ||
    previous.xiaomi.authType !== next.xiaomi.authType ||
    previous.xiaomi.password !== next.xiaomi.password ||
    previous.xiaomi.passToken !== next.xiaomi.passToken ||
    // The SDK merges its cached account (including the previously selected
    // device) into each login. A different speaker therefore also needs a
    // fresh cache, otherwise a miss could silently reuse the old device.
    previous.xiaomi.did !== next.xiaomi.did
  );
}
