import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DeepSeekError } from '../src/deepseek.js';
import { Logger } from '../src/logger.js';
import { createRuntime } from '../src/runtime.js';
import { XiaomiError } from '../src/xiaomi.js';
import {
  createFakes,
  removeDirectory,
  sleep,
  temporaryDirectory,
  validInput,
  waitFor,
} from './helpers.js';

function setup(t, { adminPassword = '' } = {}) {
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
  t.after(async () => {
    await runtime.shutdown();
    await logger.flush();
    removeDirectory(dataDir);
  });
  return { dataDir, logger, runtime, ...fakes };
}

const conversationRecord = (time, query, requestId = `req-${time}`) => ({
  time,
  requestId,
  query,
  answers: [{ type: 'TTS', tts: { text: '内置回答' } }],
});

test('new installation starts in setup_required and control rejects start', async (t) => {
  const { runtime } = setup(t);
  assert.equal(runtime.getConfig().configured, false);
  assert.equal(runtime.getConfig().config, null);
  const initial = runtime.getStatus();
  assert.equal(initial.state, 'setup_required');
  assert.deepEqual(initial.stats, {
    messagesReceived: 0,
    repliesDelivered: 0,
    errors: 0,
    lastPollAt: null,
    lastQueryAt: null,
    lastReplyAt: null,
  });
  await assert.rejects(
    () => runtime.control({ action: 'start' }),
    (error) => error.code === 'NOT_CONFIGURED' && error.status === 409,
  );
  await assert.rejects(
    () => runtime.control({ action: 'launch' }),
    (error) => error.code === 'VALIDATION_ERROR' && Boolean(error.fields?.action),
  );
  assert.equal((await runtime.control({ action: 'stop' })).status.state, 'setup_required');
});

test('saveConfig persists credentials, clears the SDK cache and starts the worker', async (t) => {
  const { runtime, dataDir, state } = setup(t);
  fs.writeFileSync(path.join(dataDir, '.mi.json'), '{"stale":true}');
  const saved = await runtime.saveConfig(validInput());
  assert.equal(saved.configured, true);
  assert.equal(saved.status.state, 'running');
  assert.equal(saved.status.device.did, '客厅小爱音箱');
  assert.equal(state.connectCalls.length, 1);
  assert.equal(state.connectCalls[0].password, 'xiaomi-password');
  assert.equal(fs.existsSync(path.join(dataDir, '.mi.json')), false);

  const raw = fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8');
  assert.ok(raw.includes('xiaomi-password'));
  assert.ok(raw.includes('sk-test-secret'));
  const viewText = JSON.stringify(saved);
  assert.ok(!viewText.includes('xiaomi-password'));
  assert.ok(!viewText.includes('sk-test-secret'));
  assert.equal(saved.config.xiaomi.hasPassword, true);
  assert.equal(saved.config.deepseek.hasApiKey, true);
  assert.equal(runtime.getConfig().configured, true);
});

test('saving the form with blank secrets preserves them; prompt edits do not clear cache', async (t) => {
  const { runtime, dataDir, state } = setup(t);
  await runtime.saveConfig(validInput());
  fs.writeFileSync(path.join(dataDir, '.mi.json'), '{"cache":"keep"}');
  const view = runtime.getConfig().config;
  const next = validInput({
    xiaomi: { password: '' },
    deepseek: { apiKey: '', systemPrompt: '只回答一句话。' },
  });
  const result = await runtime.saveConfig(next);
  assert.equal(result.status.state, 'running');
  assert.equal(state.connectCalls.at(-1).password, 'xiaomi-password');
  assert.equal(result.config.deepseek.systemPrompt, '只回答一句话。');
  assert.equal(state.chats.length, 0);
  assert.equal(fs.existsSync(path.join(dataDir, '.mi.json')), true);
  assert.equal(result.config.deepseek.apiKeyHint, view.deepseek.apiKeyHint);
});

test('changing Xiaomi identity or DID invalidates cached SDK state and keeps plaintext private', async (t) => {
  const { runtime, dataDir, state } = setup(t);
  await runtime.saveConfig(validInput());
  fs.writeFileSync(path.join(dataDir, '.mi.json'), '{"cache":"old"}');
  const changedDid = await runtime.saveConfig(
    validInput({ xiaomi: { password: '', did: '卧室音箱' } }),
  );
  assert.equal(fs.existsSync(path.join(dataDir, '.mi.json')), false);
  assert.equal(state.connectCalls.at(-1).did, '卧室音箱');
  assert.equal(state.connectCalls.at(-1).password, 'xiaomi-password');
  assert.equal(changedDid.config.xiaomi.did, '卧室音箱');
  assert.ok(!JSON.stringify(changedDid).includes('xiaomi-password'));

  fs.writeFileSync(path.join(dataDir, '.mi.json'), '{"cache":"older"}');
  const changedAccount = await runtime.saveConfig({
    xiaomi: {
      userId: '987654321',
      authType: 'passToken',
      password: '',
      passToken: 'a-pass-token',
      did: '卧室音箱',
    },
    deepseek: {},
  });
  assert.equal(fs.existsSync(path.join(dataDir, '.mi.json')), false);
  assert.equal(state.connectCalls.at(-1).passToken, 'a-pass-token');
  assert.equal(state.connectCalls.at(-1).password, '');
  assert.equal(changedAccount.config.xiaomi.hasPassToken, true);
  assert.equal(changedAccount.config.xiaomi.hasPassword, false);
  assert.ok(!JSON.stringify(changedAccount).includes('a-pass-token'));
});

test('start, stop and restart control the worker without duplicate connections', async (t) => {
  const { runtime, state } = setup(t);
  await runtime.saveConfig(validInput());
  await waitFor(() => state.pollCalls.length >= 1);
  assert.equal(state.connectCalls.length, 1);
  const duplicate = await runtime.control({ action: 'start' });
  assert.equal(duplicate.status.state, 'running');
  assert.equal(state.connectCalls.length, 1);
  const stopped = await runtime.control({ action: 'stop' });
  assert.equal(stopped.status.state, 'stopped');
  assert.equal(stopped.status.device, null);
  assert.equal(stopped.status.startedAt, null);
  const restarted = await runtime.control({ action: 'restart' });
  assert.equal(restarted.status.state, 'running');
  assert.equal(state.connectCalls.length, 2);
  await runtime.shutdown();
  assert.equal(runtime.getStatus().state, 'stopped');
});

test('saved settings survive a restart and boot reconnects automatically', async (t) => {
  const dataDir = temporaryDirectory();
  const firstFakes = createFakes();
  const firstLogger = new Logger({ logDir: path.join(dataDir, 'logs'), echo: false });
  const first = createRuntime({
    dataDir,
    logger: firstLogger,
    xiaomi: firstFakes.xiaomi,
    deepseek: firstFakes.deepseek,
    adminPassword: 'admin-secret',
    pollIntervalMs: 10,
  });
  t.after(async () => {
    await Promise.all([firstLogger.flush(), secondLogger.flush()]);
    removeDirectory(dataDir);
  });
  await first.saveConfig(validInput());
  await first.shutdown();

  const secondFakes = createFakes();
  const secondLogger = new Logger({ logDir: path.join(dataDir, 'logs'), echo: false });
  const second = createRuntime({
    dataDir,
    logger: secondLogger,
    xiaomi: secondFakes.xiaomi,
    deepseek: secondFakes.deepseek,
    adminPassword: 'admin-secret',
    pollIntervalMs: 10,
  });
  assert.equal(second.getConfig().configured, true);
  assert.equal(second.getStatus().state, 'stopped');
  assert.equal(second.auth.enabled, true);
  const booted = await second.boot();
  assert.equal(booted.state, 'running');
  assert.equal(secondFakes.state.connectCalls.length, 1);
  assert.equal(secondLogger.list(0, 250).some((entry) => entry.msg.includes('配置已保存')), false);

  const logsWithSavedSecrets = secondLogger.list(0, 250).map((entry) => entry.msg).join('\n');
  assert.ok(!logsWithSavedSecrets.includes('xiaomi-password'));
  assert.ok(!logsWithSavedSecrets.includes('sk-test-secret'));
  await second.shutdown();
});

test('a corrupt config is ignored with a log entry, controllable and replaceable', async (t) => {
  const { runtime, dataDir, logger } = setup(t);
  fs.writeFileSync(path.join(dataDir, 'config.json'), '{ this is not JSON');
  const broken = createRuntime({
    dataDir,
    logger,
    xiaomi: { connect: async () => ({}) },
    deepseek: { chat: async () => ({ text: 'x' }) },
    pollIntervalMs: 10,
  });
  t.after(() => broken.shutdown());
  assert.equal(broken.getConfig().configured, false);
  assert.equal(broken.getStatus().state, 'setup_required');
  assert.ok(logger.list(0, 250).some((entry) => entry.msg.includes('配置文件无法解析')));
  assert.equal(runtime.getConfig().configured, false);
});

test('discoverXiaomi validates fields, reuses saved credentials and returns only public devices', async (t) => {
  const { runtime, state } = setup(t);
  await assert.rejects(
    () => runtime.discoverXiaomi({ userId: 'abc', authType: 'password', password: '' }),
    (error) => Boolean(error.fields?.['xiaomi.userId']) && Boolean(error.fields?.['xiaomi.password']),
  );
  const result = await runtime.discoverXiaomi({ userId: '123456789', authType: 'password', password: 'pw' });
  assert.equal(result.devices.length, 2);
  assert.deepEqual(result.devices[0], {
    did: 'mico.123',
    name: '客厅小爱音箱',
    alias: '小爱',
    hardware: 'LX06',
    online: true,
  });
  assert.equal(state.discoverCalls.at(-1).did, '');
  assert.equal('password' in result.devices[0], false);
  assert.ok(!JSON.stringify(result).includes('pw'));

  await runtime.saveConfig(validInput());
  const savedAgain = await runtime.discoverXiaomi({
    userId: '123456789',
    authType: 'password',
    password: '',
  });
  assert.equal(savedAgain.devices.length, 2);
  assert.equal(state.discoverCalls.at(-1).password, 'xiaomi-password');
});

test('DeepSeek connection test uses current form values and falls back to saved credentials', async (t) => {
  const { runtime, state } = setup(t);
  await assert.rejects(
    () => runtime.testDeepSeek({}),
    (error) => Boolean(error.fields?.['deepseek.apiKey']),
  );
  const result = await runtime.testDeepSeek({
    apiKey: 'sk-typed-in-form-123456',
    baseURL: 'https://example.com/v1/chat/completions',
    model: 'deepseek-chat',
  });
  assert.equal(result.ok, true);
  assert.equal(state.tests.at(-1).apiKey, 'sk-typed-in-form-123456');
  assert.equal(state.tests.at(-1).baseURL, 'https://example.com/v1');
  const logs = runtime.getLogs(0, 250).logs.map((entry) => entry.msg).join('\n');
  assert.ok(!logs.includes('sk-typed-in-form-123456'));

  await runtime.saveConfig(validInput());
  await runtime.testDeepSeek({ baseURL: 'https://api.deepseek.com', model: 'deepseek-chat' });
  assert.equal(state.tests.at(-1).apiKey, 'sk-test-secret-0123456789abcdef');
});

test('a failed Xiaomi connection is reported as an error status, not an unhandled rejection', async (t) => {
  const { runtime, state } = setup(t);
  state.connectError = new XiaomiError('MI_LOGIN_FAILED', '小米账号登录失败，请检查账号信息。');
  const saved = await runtime.saveConfig(validInput());
  assert.equal(saved.configured, true);
  assert.equal(saved.status.state, 'error');
  assert.equal(saved.status.lastError, '小米账号登录失败，请检查账号信息。');
  assert.ok(!saved.status.lastError.includes('xiaomi-password'));
  state.connectError = null;
  const retried = await runtime.control({ action: 'start' });
  assert.equal(retried.status.state, 'running');
});

test('boot is idempotent while running and invalid form data never replaces saved config', async (t) => {
  const { runtime, state } = setup(t);
  await runtime.saveConfig(validInput());
  await waitFor(() => state.pollCalls.length >= 1);
  const before = state.connectCalls.length;
  await runtime.boot();
  assert.equal(state.connectCalls.length, before);
  await assert.rejects(
    () => runtime.saveConfig({ xiaomi: { userId: 'bad' }, deepseek: {} }),
    (error) => Boolean(error.fields),
  );
  assert.equal(runtime.getConfig().config.xiaomi.userId, '123456789');
  assert.equal(runtime.getStatus().state, 'running');
});

test('the worker ignores history at startup and handles only new eligible triggered records', async (t) => {
  const { runtime, state } = setup(t);
  state.records = [conversationRecord(1000, '请帮我记住旧问题')];
  await runtime.saveConfig(validInput());
  await waitFor(() => state.pollCalls.length >= 1);
  await sleep(60);
  assert.equal(state.chats.length, 0);
  assert.equal(state.plays.length, 0);
  assert.equal(runtime.getStatus().stats.messagesReceived, 0);

  state.records = [
    { time: 1005, requestId: 'ignored-multi', query: '请播放一首歌', answers: [{ type: 'TTS' }, { type: 'Audio' }] },
    conversationRecord(1004, '今天天气怎么样', 'ignored-trigger'),
    conversationRecord(1003, '请告诉我一个知识点', 'accepted'),
    ...state.records,
  ];
  await waitFor(() => runtime.getStatus().stats.repliesDelivered === 1);
  assert.equal(state.chats.length, 1);
  const call = state.chats[0];
  assert.equal(call.config.apiKey, 'sk-test-secret-0123456789abcdef');
  assert.deepEqual(call.messages, [
    { role: 'system', content: '你是一个简洁的语音助手。' },
    { role: 'user', content: '请告诉我一个知识点' },
  ]);
  assert.equal(call.options.signal.aborted, false);
  assert.deepEqual(state.plays, ['好的，这是 DeepSeek 的回答。']);
  const status = runtime.getStatus();
  assert.equal(status.state, 'running');
  assert.equal(status.stats.messagesReceived, 1);
  assert.equal(status.stats.errors, 0);
  assert.ok(status.stats.lastPollAt > 0);
  assert.ok(status.stats.lastQueryAt > 0);
  assert.ok(status.stats.lastReplyAt > 0);
  assert.ok(status.recent.some((item) => item.role === 'assistant' && item.status === 'ok'));
  await sleep(70);
  assert.equal(state.chats.length, 1, 'the same record must not be answered twice');
});

test('streaming replies play the first sentence early while polling continues', async (t) => {
  const { runtime, state, deepseek } = setup(t);
  let streamCalls = 0;
  deepseek.stream = async (config, messages, { signal, onDelta }) => {
    streamCalls += 1;
    assert.equal(signal.aborted, false);
    const pollsBefore = state.pollCalls.length;
    onDelta('第一句话。');
    await waitFor(() => state.plays.includes('第一句话。'));
    // The generator is still open, yet the first sentence is already at TTS.
    assert.equal(runtime.getStatus().stats.repliesDelivered, 0);
    await waitFor(() => state.pollCalls.length > pollsBefore);
    onDelta('第二句话。');
    return { text: '第一句话。第二句话。', model: config.model, latencyMs: 50, timeToFirstTokenMs: 10 };
  };
  await runtime.saveConfig(validInput({ deepseek: { historyRounds: 2, maxReplyChars: 200 } }));
  await waitFor(() => state.pollCalls.length >= 1);
  state.records = [conversationRecord(7001, '请用流式回答。'), ...state.records];
  await waitFor(() => runtime.getStatus().stats.repliesDelivered === 1);
  assert.equal(streamCalls, 1);
  assert.deepEqual(state.plays, ['第一句话。', '第二句话。']);
  const status = runtime.getStatus();
  assert.equal(status.stats.errors, 0);
  assert.equal(status.recent.at(-1).role, 'assistant');
  assert.equal(status.recent.at(-1).status, 'ok');
  assert.equal(status.recent.at(-1).text, '第一句话。第二句话。');
  assert.equal(typeof status.recent.at(-1).latencyMs, 'number');
  assert.ok(runtime.getLogs().logs.some((entry) => entry.msg.includes('流式回复')));
});

test('a streaming failure before any audio uses the friendly fallback', async (t) => {
  const { runtime, state, deepseek } = setup(t);
  deepseek.stream = async () => {
    throw new DeepSeekError('DeepSeek 响应超时，请稍后重试', { code: 'DEEPSEEK_TIMEOUT' });
  };
  await runtime.saveConfig(validInput());
  await waitFor(() => state.pollCalls.length >= 1);
  state.records = [conversationRecord(7101, '请回答会超时的问题'), ...state.records];
  await waitFor(() => runtime.getStatus().stats.errors === 1);
  await waitFor(() => state.plays.length === 1);
  assert.equal(state.plays[0], '抱歉，DeepSeek 暂时没能回答这个问题，请稍后再试。');
  assert.equal(runtime.getStatus().stats.repliesDelivered, 0);
  assert.equal(runtime.getStatus().recent.at(-1).status, 'fallback');
});

test('stopping during an unfinished stream cancels it and never plays late text', async (t) => {
  const { runtime, state, deepseek } = setup(t);
  let rejectStream = null;
  deepseek.stream = async (_config, _messages, { signal }) =>
    new Promise((_resolve, reject) => {
      rejectStream = reject;
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    });
  await runtime.saveConfig(validInput());
  await waitFor(() => state.pollCalls.length >= 1);
  state.records = [conversationRecord(7201, '请开始一个会被中断的回答'), ...state.records];
  await waitFor(() => typeof rejectStream === 'function' && runtime.getStatus().stats.messagesReceived === 1);
  await sleep(20);
  const stopped = await runtime.control({ action: 'stop' });
  assert.equal(stopped.status.state, 'stopped');
  assert.deepEqual(state.plays, []);
  assert.equal(stopped.status.stats.errors, 0);
});

test('multi-turn history is bounded, preserves role order, and reply length is enforced', async (t) => {
  const { runtime, state } = setup(t);
  await runtime.saveConfig(validInput({ deepseek: { historyRounds: 2, maxReplyChars: 80 } }));
  await waitFor(() => state.pollCalls.length >= 1);
  state.replyText = (callNumber) => `第${callNumber}次回答。` + '很长的补充说明。'.repeat(20);
  for (let turn = 1; turn <= 4; turn += 1) {
    state.records = [conversationRecord(2000 + turn, `请回答第${turn}问`), ...state.records];
    await waitFor(() => runtime.getStatus().stats.repliesDelivered === turn);
  }
  assert.equal(state.chats.length, 4);
  const fourthMessages = state.chats[3].messages;
  assert.deepEqual(fourthMessages, [
    { role: 'system', content: '你是一个简洁的语音助手。' },
    { role: 'user', content: '请回答第2问' },
    { role: 'assistant', content: state.plays[1] },
    { role: 'user', content: '请回答第3问' },
    { role: 'assistant', content: state.plays[2] },
    { role: 'user', content: '请回答第4问' },
  ]);
  assert.ok(Array.from(state.plays[0]).length <= 80);
  assert.ok(state.plays[0].endsWith('…'));
  assert.equal(new Set(state.plays).size, 4);
});

test('an empty trigger list treats every new eligible command as a conversation', async (t) => {
  const { runtime, state } = setup(t);
  await runtime.saveConfig(validInput({ deepseek: { triggerKeywords: [] } }));
  await waitFor(() => state.pollCalls.length >= 1);
  state.records = [conversationRecord(3000, '随便聊点什么'), ...state.records];
  await waitFor(() => runtime.getStatus().stats.repliesDelivered === 1);
  assert.equal(state.chats.length, 1);
});

test('DeepSeek failures play a friendly fallback and do not pollute later history', async (t) => {
  const { runtime, state } = setup(t);
  await runtime.saveConfig(validInput({ deepseek: { historyRounds: 3 } }));
  await waitFor(() => state.pollCalls.length >= 1);
  state.chatError = new DeepSeekError('DeepSeek 请求超时，请稍后再试。', { code: 'DEEPSEEK_TIMEOUT' });
  state.records = [conversationRecord(4001, '请回答会失败的问题'), ...state.records];
  await waitFor(() => runtime.getStatus().stats.errors === 1);
  await waitFor(() => state.plays.length === 1);
  assert.equal(state.plays[0], '抱歉，DeepSeek 暂时没能回答这个问题，请稍后再试。');
  assert.equal(runtime.getStatus().stats.repliesDelivered, 0);
  assert.equal(runtime.getStatus().recent.at(-1).status, 'fallback');
  assert.equal(runtime.getStatus().stats.messagesReceived, 1);
  assert.equal(runtime.getStatus().lastError, 'DeepSeek 请求超时，请稍后再试。');

  state.chatError = null;
  state.records = [conversationRecord(4002, '请回答会成功的问题'), ...state.records];
  await waitFor(() => runtime.getStatus().stats.repliesDelivered === 1);
  assert.equal(state.chats.length, 2);
  assert.deepEqual(state.chats[1].messages, [
    { role: 'system', content: '你是一个简洁的语音助手。' },
    { role: 'user', content: '请回答会成功的问题' },
  ]);
});

test('failed speaker playback is recorded and its turn is not saved to history', async (t) => {
  const { runtime, state } = setup(t);
  state.playResult = false;
  await runtime.saveConfig(validInput({ deepseek: { historyRounds: 3 } }));
  await waitFor(() => state.pollCalls.length >= 1);
  state.records = [conversationRecord(5001, '请说一句播报失败的话'), ...state.records];
  await waitFor(() => runtime.getStatus().stats.errors === 1);
  let status = runtime.getStatus();
  assert.equal(status.stats.repliesDelivered, 0);
  assert.equal(status.stats.messagesReceived, 1);
  assert.match(status.lastError, /音箱播报失败/);
  assert.equal(status.recent.at(-1).status, 'error');

  state.playResult = true;
  state.records = [conversationRecord(5002, '请说一句播报成功的话'), ...state.records];
  await waitFor(() => runtime.getStatus().stats.repliesDelivered === 1);
  assert.deepEqual(state.chats[1].messages, [
    { role: 'system', content: '你是一个简洁的语音助手。' },
    { role: 'user', content: '请说一句播报成功的话' },
  ]);
  status = runtime.getStatus();
  assert.equal(status.stats.errors, 1);
  assert.equal(status.lastError, null);
});

test('transient conversation polling errors degrade and recover automatically', async (t) => {
  const { runtime, state } = setup(t);
  await runtime.saveConfig(validInput());
  await waitFor(() => state.pollCalls.length >= 1);
  state.conversationError = new Error('temporary network outage');
  await waitFor(() => runtime.getStatus().degraded === true);
  assert.equal(runtime.getStatus().state, 'running');
  assert.match(runtime.getStatus().lastError, /自动重试/);
  state.conversationError = null;
  await waitFor(() => runtime.getStatus().degraded === false);
  assert.equal(runtime.getStatus().lastError, null);
  state.records = [conversationRecord(6001, '请确认恢复后能回答'), ...state.records];
  await waitFor(() => runtime.getStatus().stats.repliesDelivered === 1);
  assert.equal(runtime.getStatus().stats.errors, 0);
});

test('stopping during an in-flight AI request aborts it and never plays a late reply', async (t) => {
  const dataDir = temporaryDirectory();
  const fakes = createFakes();
  let notifyChatStarted;
  const chatStarted = new Promise((resolve) => {
    notifyChatStarted = resolve;
  });
  let sawAbort = false;
  const logger = new Logger({ logDir: path.join(dataDir, 'logs'), echo: false });
  const slowDeepSeek = {
    ...fakes.deepseek,
    chat: (_config, _messages, { signal }) =>
      new Promise((_resolve, reject) => {
        notifyChatStarted();
        signal.addEventListener(
          'abort',
          () => {
            sawAbort = true;
            reject(new DOMException('aborted', 'AbortError'));
          },
          { once: true },
        );
      }),
  };
  const runtime = createRuntime({
    dataDir,
    logger,
    xiaomi: fakes.xiaomi,
    deepseek: slowDeepSeek,
    pollIntervalMs: 10,
  });
  t.after(async () => {
    await runtime.shutdown();
    await logger.flush();
    removeDirectory(dataDir);
  });
  await runtime.saveConfig(validInput());
  await waitFor(() => fakes.state.pollCalls.length >= 1);
  fakes.state.records = [conversationRecord(7001, '请回答这个慢问题'), ...fakes.state.records];
  await chatStarted;
  const stopped = await runtime.control({ action: 'stop' });
  assert.equal(sawAbort, true);
  assert.equal(stopped.status.state, 'stopped');
  await sleep(30);
  assert.equal(fakes.state.plays.length, 0);
  assert.equal(runtime.getStatus().stats.errors, 0);
  assert.equal(runtime.getStatus().stats.repliesDelivered, 0);
  assert.equal(runtime.getStatus().stats.messagesReceived, 1);
});

test('suppresses the native Xiaomi answer while DeepSeek is thinking, then plays only the AI reply', async (t) => {
  const { runtime, state } = setup(t);
  state.chatDelayMs = 650;
  state.replyText = '这是唯一的 DeepSeek 回答。';
  await runtime.saveConfig(validInput());
  await waitFor(() => state.pollCalls.length >= 1);
  state.records = [conversationRecord(8001, '请讲一个关于月亮的故事'), ...state.records];

  await waitFor(() => state.stopCalls.length >= 2);
  assert.equal(state.plays.length, 0, 'TTS must wait while the native answer is being suppressed');

  await waitFor(() => runtime.getStatus().stats.repliesDelivered === 1);
  assert.deepEqual(state.plays, ['这是唯一的 DeepSeek 回答。']);
  assert.equal(state.events.at(-2), 'stop');
  assert.equal(state.events.at(-1), 'play');
  assert.ok(state.stopCalls.length >= 3, 'periodic stops plus the final stop before playback');

  const stopsAfterPlayback = state.stopCalls.length;
  await sleep(400);
  assert.equal(state.stopCalls.length, stopsAfterPlayback, 'no late stop may cut off the AI reply');
  assert.equal(runtime.getStatus().stats.repliesDelivered, 1);
});

test('retries playback once when the speaker transiently rejects TTS', async (t) => {
  const { runtime, state } = setup(t);
  state.playResults = [false, true];
  await runtime.saveConfig(validInput());
  await waitFor(() => state.pollCalls.length >= 1);
  state.records = [conversationRecord(9001, '请告诉我一个好消息'), ...state.records];

  await waitFor(() => runtime.getStatus().stats.repliesDelivered === 1);
  assert.equal(state.plays.length, 2);
  assert.equal(state.plays[0], state.plays[1]);
  assert.equal(runtime.getStatus().stats.errors, 0);
  assert.equal(runtime.getStatus().recent.at(-1).status, 'ok');
});
