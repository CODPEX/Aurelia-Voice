import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConfig,
  configSecrets,
  DEFAULT_BASE_URL,
  defaultConfig,
  hasSavedConfig,
  maskSecret,
  normalizeBaseURL,
  parseTriggerKeywords,
  publicConfig,
  ValidationError,
  xiaomiCredentialsChanged,
} from '../src/config.js';
import { validInput } from './helpers.js';

test('normalizeBaseURL accepts API roots and strips a chat/completions suffix', () => {
  assert.equal(normalizeBaseURL('https://api.deepseek.com/'), 'https://api.deepseek.com');
  assert.equal(normalizeBaseURL(' https://api.deepseek.com/v1/ '), 'https://api.deepseek.com/v1');
  assert.equal(
    normalizeBaseURL('https://proxy.example.com/openai/v1/chat/completions/'),
    'https://proxy.example.com/openai/v1',
  );
  assert.equal(normalizeBaseURL('http://192.168.1.20:9000/v1'), 'http://192.168.1.20:9000/v1');
});

test('normalizeBaseURL rejects unsafe or malformed endpoints', () => {
  for (const value of ['ftp://example.com', 'not a url', 'https://user:pass@example.com', 'https://example.com/?x=1', 'https://example.com/#x']) {
    assert.throws(() => normalizeBaseURL(value));
  }
});

test('buildConfig returns a normalized configuration and validates integers', () => {
  const input = validInput({
    deepseek: {
      baseURL: 'https://api.deepseek.com/v1/chat/completions',
      apiKey: '  sk-example-key-123456  ',
      triggerKeywords: ' 请, DeepSeek，请\n你好 ',
      historyRounds: '0',
      maxReplyChars: '80',
    },
  });
  const config = buildConfig(input);
  assert.equal(config.deepseek.apiKey, 'sk-example-key-123456');
  assert.equal(config.deepseek.baseURL, 'https://api.deepseek.com/v1');
  assert.deepEqual(config.deepseek.triggerKeywords, ['请', 'DeepSeek', '你好']);
  assert.equal(config.deepseek.historyRounds, 0);
  assert.equal(config.deepseek.maxReplyChars, 80);
  assert.equal(hasSavedConfig(config), true);
});

test('buildConfig reports all missing or invalid fields as ValidationError', () => {
  assert.throws(
    () => buildConfig({ xiaomi: {}, deepseek: {} }),
    (error) => {
      assert.ok(error instanceof ValidationError);
      assert.equal(error.code, 'VALIDATION_ERROR');
      for (const key of [
        'xiaomi.userId',
        'xiaomi.password',
        'xiaomi.did',
        'deepseek.apiKey',
      ]) {
        assert.ok(key in error.fields, `missing field error: ${key}`);
      }
      assert.equal(error.fields['deepseek.model'], undefined);
      return true;
    },
  );
  assert.throws(() => buildConfig(null), ValidationError);
  assert.throws(() => buildConfig({ xiaomi: [], deepseek: {} }), ValidationError);
});

test('buildConfig enforces allowed values and lengths', () => {
  const check = (overrides, key) => {
    assert.throws(
      () => buildConfig(validInput(overrides)),
      (error) => error instanceof ValidationError && Boolean(error.fields[key]),
    );
  };
  check({ xiaomi: { userId: 'abc123' } }, 'xiaomi.userId');
  check({ xiaomi: { authType: 'cookie' } }, 'xiaomi.authType');
  check({ xiaomi: { did: 'x'.repeat(161) } }, 'xiaomi.did');
  check({ deepseek: { apiKey: 'sk-has space' } }, 'deepseek.apiKey');
  check({ deepseek: { model: 'bad model name' } }, 'deepseek.model');
  check({ deepseek: { systemPrompt: ' ' } }, 'deepseek.systemPrompt');
  check({ deepseek: { historyRounds: '1.5' } }, 'deepseek.historyRounds');
  check({ deepseek: { historyRounds: '21' } }, 'deepseek.historyRounds');
  check({ deepseek: { maxReplyChars: '79' } }, 'deepseek.maxReplyChars');
  check({ deepseek: { maxReplyChars: '2001' } }, 'deepseek.maxReplyChars');
  check({ deepseek: { triggerKeywords: Array.from({ length: 21 }, (_, i) => `k${i}`) } }, 'deepseek.triggerKeywords');
  check({ deepseek: { triggerKeywords: ['x'.repeat(33)] } }, 'deepseek.triggerKeywords');
  check({ deepseek: { baseURL: 42 } }, 'deepseek.baseURL');
});

test('parseTriggerKeywords handles separators, empties and duplicates', () => {
  assert.deepEqual(parseTriggerKeywords('你好，DeepSeek, 请\n\nDeepSeek'), ['你好', 'DeepSeek', '请']);
  assert.deepEqual(parseTriggerKeywords(' , ， '), []);
  assert.deepEqual(parseTriggerKeywords([' 请 ', '', '请']), ['请']);
  assert.equal(parseTriggerKeywords(42), null);
  assert.equal(parseTriggerKeywords(['ok', 2]), null);
  assert.equal(parseTriggerKeywords(Array.from({ length: 21 }, (_, i) => `k${i}`)), null);
});

test('secret inputs inherit only for the same Xiaomi account and auth method', () => {
  const existing = buildConfig(validInput());

  const same = buildConfig(
    { xiaomi: { userId: existing.xiaomi.userId, authType: 'password', password: '', did: '新名字' }, deepseek: { apiKey: '' } },
    existing,
  );
  assert.equal(same.xiaomi.password, existing.xiaomi.password);
  assert.equal(same.deepseek.apiKey, existing.deepseek.apiKey);

  assert.throws(
    () => buildConfig(
      { xiaomi: { userId: '987654321', authType: 'password', password: '' }, deepseek: { apiKey: '' } },
      existing,
    ),
    (error) => error instanceof ValidationError && Boolean(error.fields['xiaomi.password']),
  );
  const changedUser = buildConfig(
    { xiaomi: { userId: '987654321', authType: 'password', password: 'new-password' }, deepseek: { apiKey: '' } },
    existing,
  );
  assert.equal(changedUser.xiaomi.password, 'new-password');
  assert.equal(changedUser.deepseek.apiKey, existing.deepseek.apiKey);

  assert.throws(
    () => buildConfig({ xiaomi: { userId: existing.xiaomi.userId, authType: 'passToken', passToken: '' }, deepseek: {} }, existing),
    (error) => error instanceof ValidationError && Boolean(error.fields['xiaomi.passToken']) && !error.fields['xiaomi.password'],
  );
  const token = buildConfig(
    { xiaomi: { userId: existing.xiaomi.userId, authType: 'passToken', passToken: '  token-value  ', password: 'ignored' }, deepseek: {} },
    existing,
  );
  assert.equal(token.xiaomi.passToken, 'token-value');
  assert.equal(token.xiaomi.password, '');
});

test('publicConfig and helpers never expose raw credentials', () => {
  const config = buildConfig(validInput());
  const view = publicConfig(config);
  const json = JSON.stringify(view);
  assert.ok(!json.includes(config.deepseek.apiKey));
  assert.ok(!json.includes(config.xiaomi.password));
  assert.ok(!('password' in view.xiaomi));
  assert.ok(!('passToken' in view.xiaomi));
  assert.ok(!('apiKey' in view.deepseek));
  assert.equal(view.xiaomi.hasPassword, true);
  assert.equal(view.deepseek.hasApiKey, true);
  assert.equal(view.deepseek.apiKeyHint, '••••••cdef');
  assert.deepEqual(view.deepseek.triggerKeywords, ['请', '你']);
  assert.equal(maskSecret('short'), '••••••');
  assert.equal(maskSecret(''), '');
  assert.deepEqual(configSecrets(config), [config.xiaomi.password, config.deepseek.apiKey]);
  assert.equal(defaultConfig().deepseek.baseURL, DEFAULT_BASE_URL);
});

test('Xiaomi SDK cache is invalidated for DID changes as well as credentials', () => {
  const previous = buildConfig(validInput());
  const promptOnly = buildConfig(validInput({ deepseek: { systemPrompt: '新的提示词' } }), previous);
  const changedDid = buildConfig(validInput({ xiaomi: { did: '卧室音箱' } }), previous);
  const changedAuth = buildConfig(validInput({ xiaomi: { authType: 'passToken', password: '', passToken: 'token' } }), previous);
  assert.equal(xiaomiCredentialsChanged(previous, promptOnly), false);
  assert.equal(xiaomiCredentialsChanged(previous, changedDid), true);
  assert.equal(xiaomiCredentialsChanged(previous, changedAuth), true);
  assert.equal(xiaomiCredentialsChanged(null, previous), true);
});
