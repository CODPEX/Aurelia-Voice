import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const publicDir = path.join(projectRoot, 'public');

export function temporaryDirectory(prefix = 'aurelia-voice-') {
  return fs.mkdtempSync(path.join(projectRoot, 'test', `.tmp-${prefix}`));
}

export function removeDirectory(directory) {
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

export function validInput(overrides = {}) {
  return {
    xiaomi: {
      userId: '123456789',
      authType: 'password',
      password: 'xiaomi-password',
      passToken: '',
      did: '客厅小爱音箱',
      deviceName: '小爱音箱',
      ...overrides.xiaomi,
    },
    deepseek: {
      apiKey: 'sk-test-secret-0123456789abcdef',
      baseURL: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      systemPrompt: '你是一个简洁的语音助手。',
      triggerKeywords: ['请', '你'],
      historyRounds: 2,
      maxReplyChars: 200,
      ...overrides.deepseek,
    },
  };
}

export function waitFor(predicate, { timeoutMs = 5000, intervalMs = 10 } = {}) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const check = async () => {
      try {
        const result = await predicate();
        if (result) return resolve(result);
        if (Date.now() >= deadline) return reject(new Error(`waitFor 超时（${timeoutMs}ms）`));
        setTimeout(check, intervalMs);
      } catch (error) {
        reject(error);
      }
    };
    void check();
  });
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Offline stand-ins for the Xiaomi and DeepSeek services. Tests can inspect
 * every request and change `state.records`, `state.replyText`, or error flags.
 */
export function createFakes() {
  const state = {
    records: [],
    devices: [
      { did: 'mico.123', name: '客厅小爱音箱', alias: '小爱', hardware: 'LX06', online: true },
      { did: 'mico.456', name: '卧室音箱', alias: '', hardware: 'LX05', online: false },
    ],
    connectCalls: [],
    discoverCalls: [],
    pollCalls: [],
    stopCalls: [],
    plays: [],
    events: [],
    chats: [],
    tests: [],
    replyText: '好的，这是 DeepSeek 的回答。',
    playResult: true,
    playResults: [],
    stopResult: true,
    stopDelayMs: 0,
    stopError: null,
    chatDelayMs: 0,
    connectError: null,
    discoverError: null,
    conversationError: null,
    chatError: null,
    playError: null,
    testError: null,
  };

  const xiaomi = {
    async discover(credentials) {
      state.discoverCalls.push({ ...credentials });
      if (state.discoverError) throw state.discoverError;
      return state.devices.map((device) => ({ ...device }));
    },
    async connect(credentials) {
      state.connectCalls.push({ ...credentials });
      if (state.connectError) throw state.connectError;
      const configured = state.devices.find((device) => device.did === credentials.did);
      return {
        account: {
          device: {
            miotDID: credentials.did,
            name: configured?.name ?? credentials.deviceName ?? '小爱音箱',
            alias: configured?.alias ?? '',
            hardware: configured?.hardware ?? 'LX06',
            presence: configured?.online === false ? 'offline' : 'online',
          },
        },
        async getConversations(options) {
          state.pollCalls.push(options);
          if (state.conversationError) throw state.conversationError;
          return { records: state.records.map((record) => ({ ...record })) };
        },
        async stop() {
          state.stopCalls.push(Date.now());
          state.events.push('stop');
          if (state.stopError) throw state.stopError;
          if (state.stopDelayMs) await sleep(state.stopDelayMs);
          return state.stopResult;
        },
        async play({ text }) {
          state.plays.push(text);
          state.events.push('play');
          if (state.playError) throw state.playError;
          if (state.playResults.length > 0) return state.playResults.shift();
          return state.playResult;
        },
      };
    },
  };

  const deepseek = {
    async chat(config, messages, options) {
      state.chats.push({ config, messages, options });
      if (state.chatError) throw state.chatError;
      if (state.chatDelayMs) await sleep(state.chatDelayMs);
      const text = typeof state.replyText === 'function' ? state.replyText(state.chats.length) : state.replyText;
      return { text, model: config.model, latencyMs: 42, usage: null };
    },
    async test(config) {
      state.tests.push({ ...config });
      if (state.testError) throw state.testError;
      return { ok: true, model: config.model, latencyMs: 17, reply: '连接成功' };
    },
  };

  return { state, xiaomi, deepseek };
}
