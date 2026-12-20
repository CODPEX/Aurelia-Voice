import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHttpServer } from '../src/app.js';
import { DeepSeekError } from '../src/deepseek.js';
import { Logger } from '../src/logger.js';
import { createRuntime } from '../src/runtime.js';
import { XiaomiError } from '../src/xiaomi.js';
import {
  createFakes,
  publicDir,
  removeDirectory,
  sleep,
  temporaryDirectory,
  validInput,
  waitFor,
} from './helpers.js';

async function setup(t, { adminPassword = 'admin-pass-123' } = {}) {
  const dataDir = temporaryDirectory();
  const fakes = createFakes();
  const logger = new Logger({ logDir: path.join(dataDir, 'logs'), echo: false });
  const runtime = createRuntime({
    dataDir,
    logger,
    xiaomi: fakes.xiaomi,
    deepseek: fakes.deepseek,
    adminPassword,
    pollIntervalMs: 10,
  });
  const server = createHttpServer({ runtime, publicDir });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await runtime.shutdown();
    await logger.flush();
    removeDirectory(dataDir);
  });
  return { base, dataDir, fakes: fakes.state, logger, runtime };
}

async function request(base, pathname, { method = 'GET', body, cookie, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  if (cookie) finalHeaders.Cookie = cookie;
  let payload;
  if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    payload = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const response = await fetch(base + pathname, { method, headers: finalHeaders, body: payload });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  return { status: response.status, headers: response.headers, text, data };
}

async function login(base, password) {
  const response = await request(base, '/api/login', { method: 'POST', body: { password } });
  assert.equal(response.status, 200);
  const header = response.headers.get('set-cookie');
  assert.ok(header);
  return header.split(';')[0];
}

const conversationRecord = (time, query) => ({
  time,
  requestId: `request-${time}`,
  query,
  answers: [{ type: 'TTS', tts: { text: '小爱内置回答' } }],
});

test('static console assets are served with security headers and no directory traversal', async (t) => {
  const { base } = await setup(t, { adminPassword: '' });
  const home = await request(base, '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /^text\/html/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  assert.equal(home.headers.get('referrer-policy'), 'no-referrer');
  assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  // Emotion (MUI's styling engine) inserts rule tags at runtime; scripts stay strict.
  assert.match(home.headers.get('content-security-policy'), /style-src 'self' 'unsafe-inline'/);
  assert.doesNotMatch(home.headers.get('content-security-policy'), /unsafe-eval/);
  const scriptPath = /src="(\/assets\/index-[^"]+\.js)"/.exec(home.text)?.[1];
  const stylePath = /href="(\/assets\/index-[^"]+\.css)"/.exec(home.text)?.[1];
  assert.ok(scriptPath, 'built index should reference a Vite entry script');
  assert.ok(stylePath, 'built index should reference a Vite stylesheet');

  for (const [file, contentType] of [
    [scriptPath, /javascript/],
    [stylePath, /text\/css/],
    ['/favicon.svg', /image\/svg\+xml/],
  ]) {
    const asset = await request(base, file);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('content-type'), contentType);
    assert.ok(asset.text.length > 100);
  }
  const script = await request(base, scriptPath);
  assert.match(script.headers.get('cache-control'), /immutable/);
  const fontPath = /url\((\/assets\/[^)]+\.woff2)\)/.exec((await request(base, stylePath)).text)?.[1];
  assert.ok(fontPath, 'built stylesheet should reference a bundled font');
  const font = await request(base, fontPath);
  assert.equal(font.status, 200);
  assert.match(font.headers.get('content-type'), /font\/woff2/);

  const head = await request(base, scriptPath, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.text, '');
  assert.ok(Number(head.headers.get('content-length')) > 100);

  const post = await request(base, '/', { method: 'POST', body: {} });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  assert.equal(post.data.error.code, 'METHOD_NOT_ALLOWED');

  // Client-side navigation paths return the shell; missing files stay 404s.
  for (const route of ['/overview', '/conversations', '/logs', '/guide', '/settings/xiaomi']) {
    const deepLink = await request(base, route);
    assert.equal(deepLink.status, 200, route);
    assert.equal(deepLink.text, home.text, route);
    assert.equal(deepLink.headers.get('content-security-policy'), home.headers.get('content-security-policy'));
  }
  for (const pathname of ['/does-not-exist.txt', '/assets/missing.js', '/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json', '/src/server.js']) {
    const missing = await request(base, pathname);
    assert.equal(missing.status, 404, pathname);
    assert.equal(missing.data.error.code, 'NOT_FOUND');
  }
});

test('health is public; admin APIs require login when a password is configured', async (t) => {
  const { base, fakes, runtime } = await setup(t);
  const health = await request(base, '/healthz');
  assert.equal(health.status, 200);
  assert.deepEqual(health.data, { ok: true, service: 'aurelia-voice', state: 'setup_required' });
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');

  const before = await request(base, '/api/session');
  assert.deepEqual(before.data, { authenticated: false, authRequired: true, appName: 'AURELIA Voice' });
  for (const [method, pathname] of [
    ['GET', '/api/config'],
    ['PUT', '/api/config'],
    ['GET', '/api/status'],
    ['POST', '/api/control'],
    ['GET', '/api/logs'],
    ['POST', '/api/deepseek/test'],
    ['POST', '/api/xiaomi/discover'],
  ]) {
    const denied = await request(base, pathname, {
      method,
      body: method === 'PUT' || method === 'POST' ? validInput() : undefined,
    });
    assert.equal(denied.status, 401, `${method} ${pathname}`);
    assert.equal(denied.data.error.code, 'UNAUTHORIZED');
  }
  assert.equal(fakes.connectCalls.length, 0);
  assert.equal(fakes.chats.length, 0);
  assert.equal(fakes.tests.length, 0);

  const wrong = await request(base, '/api/login', { method: 'POST', body: { password: 'not-the-password' } });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.error.code, 'LOGIN_FAILED');
  assert.equal(wrong.headers.get('set-cookie'), null);

  const cookie = await login(base, 'admin-pass-123');
  assert.match(cookie, /^aurelia_voice_session=[0-9a-f]{64}$/);
  const after = await request(base, '/api/session', { cookie });
  assert.equal(after.data.authenticated, true);
  assert.equal(after.data.authRequired, true);
  assert.equal(runtime.auth.enabled, true);

  const config = await request(base, '/api/config', { cookie });
  assert.equal(config.status, 200);
  assert.deepEqual(config.data, { configured: false, config: null });
});

test('login rate limiting returns 429 and Retry-After over HTTP', async (t) => {
  const { base } = await setup(t);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const wrong = await request(base, '/api/login', { method: 'POST', body: { password: `wrong-${attempt}` } });
    assert.equal(wrong.status, 401);
  }
  const blocked = await request(base, '/api/login', { method: 'POST', body: { password: 'admin-pass-123' } });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.error.code, 'LOGIN_RATE_LIMITED');
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal(blocked.headers.get('set-cookie'), null);
});

test('without ADMIN_PASSWORD the console APIs are open on the LAN', async (t) => {
  const { base } = await setup(t, { adminPassword: '' });
  const session = await request(base, '/api/session');
  assert.deepEqual(session.data, { authenticated: true, authRequired: false, appName: 'AURELIA Voice' });
  const config = await request(base, '/api/config');
  assert.equal(config.status, 200);
  assert.equal(config.data.configured, false);
  const loginResult = await request(base, '/api/login', { method: 'POST', body: { password: '' } });
  assert.equal(loginResult.status, 200);
});

test('device discovery and DeepSeek testing validate input and map upstream errors', async (t) => {
  const { base, fakes } = await setup(t);
  const cookie = await login(base, 'admin-pass-123');

  const notConfigured = await request(base, '/api/control', {
    method: 'POST',
    cookie,
    body: { action: 'start' },
  });
  assert.equal(notConfigured.status, 409);
  assert.equal(notConfigured.data.error.code, 'NOT_CONFIGURED');

  const invalidDiscover = await request(base, '/api/xiaomi/discover', {
    method: 'POST',
    cookie,
    body: { userId: 'not-digits', authType: 'password' },
  });
  assert.equal(invalidDiscover.status, 400);
  assert.equal(invalidDiscover.data.error.code, 'VALIDATION_ERROR');
  assert.ok(invalidDiscover.data.error.fields['xiaomi.userId']);
  assert.ok(invalidDiscover.data.error.fields['xiaomi.password']);
  assert.equal(fakes.discoverCalls.length, 0);

  const units = await request(base, '/api/xiaomi/discover', {
    method: 'POST',
    cookie,
    body: { userId: '123456789', authType: 'password', password: 'xiaomi-password' },
  });
  assert.equal(units.status, 200);
  assert.equal(units.data.devices.length, 2);
  assert.equal('password' in units.data.devices[0], false);
  assert.ok(!units.text.includes('xiaomi-password'));

  fakes.discoverError = new XiaomiError('MI_NO_DEVICES', '这个小米账号下没有找到小爱音箱。');
  const noDevices = await request(base, '/api/xiaomi/discover', {
    method: 'POST',
    cookie,
    body: { userId: '123456789', authType: 'password', password: 'xiaomi-password' },
  });
  assert.equal(noDevices.status, 422);
  assert.deepEqual(noDevices.data, {
    error: { code: 'MI_NO_DEVICES', message: '这个小米账号下没有找到小爱音箱。' },
  });
  fakes.discoverError = null;

  const noKey = await request(base, '/api/deepseek/test', {
    method: 'POST',
    cookie,
    body: { model: 'deepseek-chat' },
  });
  assert.equal(noKey.status, 400);
  assert.ok(noKey.data.error.fields['deepseek.apiKey']);

  fakes.testError = new DeepSeekError('DeepSeek API Key 无效，请检查 Key 是否正确。', {
    status: 401,
    code: 'DEEPSEEK_HTTP_ERROR',
  });
  const rejected = await request(base, '/api/deepseek/test', {
    method: 'POST',
    cookie,
    body: { apiKey: 'sk-one-two-three-four-five', model: 'deepseek-chat' },
  });
  assert.equal(rejected.status, 422);
  assert.equal(rejected.data.error.code, 'DEEPSEEK_HTTP_ERROR');
  assert.ok(!rejected.text.includes('sk-one-two-three-four-five'));

  fakes.testError = new DeepSeekError('连接 DeepSeek 超时，请检查网络后重试。', {
    code: 'DEEPSEEK_TIMEOUT',
  });
  const timeout = await request(base, '/api/deepseek/test', {
    method: 'POST',
    cookie,
    body: { apiKey: 'sk-one-two-three-four-five', model: 'deepseek-chat' },
  });
  assert.equal(timeout.status, 502);
  assert.equal(timeout.data.error.code, 'DEEPSEEK_TIMEOUT');
  fakes.testError = null;

  const ok = await request(base, '/api/deepseek/test', {
    method: 'POST',
    cookie,
    body: { apiKey: 'sk-one-two-three-four-five', model: 'deepseek-chat' },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.ok, true);
  assert.equal(ok.data.model, 'deepseek-chat');
  assert.ok(ok.data.latencyMs >= 0);

  fakes.discoverError = new Error('an internal detail that must stay private');
  const internal = await request(base, '/api/xiaomi/discover', {
    method: 'POST',
    cookie,
    body: { userId: '123456789', authType: 'password', password: 'xiaomi-password' },
  });
  assert.equal(internal.status, 500);
  assert.deepEqual(internal.data, {
    error: { code: 'INTERNAL_ERROR', message: '服务内部错误，请稍后重试' },
  });
  assert.ok(!internal.text.includes('internal detail'));
});

test('the full HTTP lifecycle saves config, talks through the fake speaker, and keeps secrets private', async (t) => {
  const { base, dataDir, fakes } = await setup(t);
  const cookie = await login(base, 'admin-pass-123');
  const input = validInput();

  const invalid = await request(base, '/api/config', {
    method: 'PUT',
    cookie,
    body: { xiaomi: {}, deepseek: {} },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.error.code, 'VALIDATION_ERROR');
  assert.ok(invalid.data.error.fields['xiaomi.userId']);
  assert.ok(invalid.data.error.fields['deepseek.apiKey']);
  assert.equal(fs.existsSync(path.join(dataDir, 'config.json')), false);
  assert.equal(fakes.connectCalls.length, 0);

  const saved = await request(base, '/api/config', { method: 'PUT', cookie, body: input });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.configured, true);
  assert.equal(saved.data.status.state, 'running');
  assert.ok(!saved.text.includes(input.xiaomi.password));
  assert.ok(!saved.text.includes(input.deepseek.apiKey));
  assert.equal(fs.existsSync(path.join(dataDir, 'config.json')), true);
  await waitFor(() => fakes.pollCalls.length >= 1);

  const statusReady = await request(base, '/api/status', { cookie });
  assert.equal(statusReady.status, 200);
  assert.equal(statusReady.data.status.state, 'running');
  assert.equal(statusReady.data.status.device.did, input.xiaomi.did);

  fakes.records = [conversationRecord(10001, '请用一句话介绍你自己'), ...fakes.records];
  await waitFor(async () => {
    const response = await request(base, '/api/status', { cookie });
    return response.data.status.stats.repliesDelivered === 1;
  });
  assert.equal(fakes.chats.length, 1);
  assert.equal(fakes.plays.length, 1);
  assert.equal(fakes.plays[0], '好的，这是 DeepSeek 的回答。');

  const configView = await request(base, '/api/config', { cookie });
  assert.equal(configView.data.configured, true);
  assert.equal(configView.data.config.xiaomi.hasPassword, true);
  assert.equal(configView.data.config.deepseek.hasApiKey, true);
  assert.ok(!configView.text.includes(input.xiaomi.password));
  assert.ok(!configView.text.includes(input.deepseek.apiKey));

  const logs = await request(base, '/api/logs?after=0&limit=250', { cookie });
  assert.equal(logs.status, 200);
  assert.ok(logs.data.logs.length > 0);
  const logText = logs.text;
  assert.ok(logText.includes('收到语音指令'));
  assert.ok(logText.includes('回复已发送到小爱音箱播放'));
  assert.ok(!logText.includes(input.xiaomi.password));
  assert.ok(!logText.includes(input.deepseek.apiKey));
  const lastId = logs.data.logs.at(-1).id;
  const incremental = await request(base, `/api/logs?after=${lastId}&limit=250`, { cookie });
  assert.ok(incremental.data.logs.every((entry) => entry.id > lastId));

  const stopped = await request(base, '/api/control', { method: 'POST', cookie, body: { action: 'stop' } });
  assert.equal(stopped.status, 200);
  assert.equal(stopped.data.status.state, 'stopped');
  const invalidAction = await request(base, '/api/control', {
    method: 'POST',
    cookie,
    body: { action: 'explode' },
  });
  assert.equal(invalidAction.status, 400);
  assert.ok(invalidAction.data.error.fields.action);
  const restarted = await request(base, '/api/control', { method: 'POST', cookie, body: { action: 'restart' } });
  assert.equal(restarted.status, 200);
  assert.equal(restarted.data.status.state, 'running');
  assert.equal(fakes.connectCalls.length, 2);

  const unknown = await request(base, '/api/not-a-route', { cookie });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.data.error.code, 'NOT_FOUND');
  const malformed = await request(base, '/api/deepseek/test', { method: 'POST', cookie, body: '{bad json' });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.data.error.code, 'INVALID_JSON');
  const arrayBody = await request(base, '/api/control', { method: 'POST', cookie, body: '[]' });
  assert.equal(arrayBody.status, 400);
  assert.equal(arrayBody.data.error.code, 'INVALID_JSON');

  const logout = await request(base, '/api/logout', { method: 'POST', cookie });
  assert.equal(logout.status, 200);
  assert.ok(logout.headers.get('set-cookie').includes('Max-Age=0'));
  const deniedAfterLogout = await request(base, '/api/config', { cookie });
  assert.equal(deniedAfterLogout.status, 401);
});

test('oversized JSON request bodies are rejected before parsing', async (t) => {
  const { base } = await setup(t, { adminPassword: '' });
  const response = await request(base, '/api/control', {
    method: 'POST',
    body: JSON.stringify({ action: 'stop', padding: 'x'.repeat(130 * 1024) }),
  });
  assert.equal(response.status, 413);
  assert.equal(response.data.error.code, 'BODY_TOO_LARGE');
});

test('API responses are never cached by browsers or intermediaries', async (t) => {
  const { base } = await setup(t, { adminPassword: '' });
  const response = await request(base, '/api/status');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  await sleep(1);
});
