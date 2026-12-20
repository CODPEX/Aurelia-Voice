import { configSecrets, hasSavedConfig } from './config.js';
import { ConversationTracker, isEligibleRecord } from './conversation.js';
import { DeepSeekError } from './deepseek.js';
import { NativeReplyMuter } from './native-reply.js';
import { redact } from './redact.js';
import { SpeechStreamPlayer } from './reply-stream.js';
import { appendHistoryTurn, buildChatMessages, formatSpeech, previewText, shouldRespond } from './voice.js';
import { publicDevice, XiaomiError } from './xiaomi.js';

const FALLBACK_TEXT = '抱歉，DeepSeek 暂时没能回答这个问题，请稍后再试。';
const MAX_RECENT = 24;
const PLAY_ATTEMPTS = 2;
const PLAY_RETRY_DELAY_MS = 700;

function blankStats() {
  return {
    messagesReceived: 0,
    repliesDelivered: 0,
    errors: 0,
    lastPollAt: null,
    lastQueryAt: null,
    lastReplyAt: null,
  };
}

export class SpeakerWorker {
  #store;
  #logger;
  #xiaomi;
  #deepseek;
  #pollIntervalMs;
  #nativeMuteIntervalMs;
  #playRetryDelayMs;
  #statusPollMs;
  #runId = 0;
  #abortController = null;
  #loopPromise = null;
  #activeReply = null;
  #client = null;
  #history = [];
  #nextRecentId = 1;
  #status;

  constructor({
    store,
    logger,
    xiaomi,
    deepseek,
    pollIntervalMs = 650,
    nativeMuteIntervalMs = 350,
    playRetryDelayMs = PLAY_RETRY_DELAY_MS,
    statusPollMs = 250,
  }) {
    this.#store = store;
    this.#logger = logger;
    this.#xiaomi = xiaomi;
    this.#deepseek = deepseek;
    this.#pollIntervalMs = Math.max(5, Number(pollIntervalMs) || 650);
    this.#nativeMuteIntervalMs = Math.max(20, Number(nativeMuteIntervalMs) || 350);
    this.#playRetryDelayMs = Math.max(0, Number(playRetryDelayMs) || 0);
    this.#statusPollMs = Math.max(20, Number(statusPollMs) || 250);
    this.#status = {
      state: store.publicView().configured ? 'stopped' : 'setup_required',
      message: store.publicView().configured ? '等待启动服务' : '请先完成配置',
      lastError: null,
      degraded: false,
      device: null,
      startedAt: null,
      stats: blankStats(),
      recent: [],
    };
  }

  snapshot() {
    return {
      ...this.#status,
      uptimeMs: this.#status.startedAt ? Math.max(0, Date.now() - this.#status.startedAt) : 0,
      stats: { ...this.#status.stats },
      recent: this.#status.recent.map((item) => ({ ...item })),
    };
  }

  #pushRecent(entry) {
    this.#status.recent.push({ id: this.#nextRecentId++, at: Date.now(), ...entry });
    if (this.#status.recent.length > MAX_RECENT) this.#status.recent.splice(0, this.#status.recent.length - MAX_RECENT);
  }

  #resetSession(config) {
    this.#history = [];
    this.#status.device = null;
    this.#status.startedAt = null;
    this.#status.stats = blankStats();
    this.#status.recent = [];
  }

  async start() {
    let config;
    try {
      config = this.#store.load();
    } catch {
      this.#status.state = 'error';
      this.#status.message = '配置文件无法读取，请重新保存配置';
      this.#status.lastError = this.#status.message;
      return this.snapshot();
    }
    if (!hasSavedConfig(config)) {
      this.#status.state = 'setup_required';
      this.#status.message = '请先完成配置';
      return this.snapshot();
    }
    if (this.#abortController && ['starting', 'running'].includes(this.#status.state)) return this.snapshot();

    const runId = ++this.#runId;
    const abort = new AbortController();
    this.#abortController = abort;
    this.#client = null;
    this.#resetSession(config);
    Object.assign(this.#status, {
      state: 'starting',
      message: '正在登录小米账号并连接音箱…',
      lastError: null,
      degraded: false,
    });
    this.#logger.info(`正在连接小爱音箱${config.xiaomi.deviceName ? `「${config.xiaomi.deviceName}」` : ''}…`);

    let client;
    try {
      client = await this.#xiaomi.connect(config.xiaomi);
    } catch (error) {
      if (runId !== this.#runId || abort.signal.aborted) return this.snapshot();
      const message = redact(
        error instanceof XiaomiError ? error.message : '连接小爱音箱失败，请检查网络和账号配置',
        configSecrets(config),
      );
      this.#abortController = null;
      Object.assign(this.#status, { state: 'error', message, lastError: message, degraded: false });
      this.#logger.error(`连接失败：${message}`);
      return this.snapshot();
    }
    if (runId !== this.#runId || abort.signal.aborted || this.#abortController !== abort) return this.snapshot();

    this.#client = client;
    const device = publicDevice(client.account?.device);
    Object.assign(this.#status, {
      state: 'running',
      message: '服务运行中，正在监听小爱音箱…',
      lastError: null,
      degraded: false,
      device,
      startedAt: Date.now(),
    });
    this.#logger.success(`服务已启动，已连接音箱${device?.name ? `「${device.name}」` : ''}。`);

    const loop = this.#runLoop({ config, client, signal: abort.signal, runId });
    this.#loopPromise = loop
      .catch((error) => {
        if (runId !== this.#runId || abort.signal.aborted) return;
        const message = '后台服务异常，请查看日志或重启服务';
        Object.assign(this.#status, { state: 'error', message, lastError: message });
        this.#logger.error(`后台循环异常：${redact(error?.message ?? String(error), configSecrets(config))}`);
      })
      .finally(() => {
        if (this.#runId === runId) {
          this.#loopPromise = null;
          this.#abortController = null;
          this.#client = null;
        }
      });
    return this.snapshot();
  }

  async stop() {
    const wasActive = ['starting', 'running'].includes(this.#status.state);
    ++this.#runId;
    const abort = this.#abortController;
    this.#abortController = null;
    abort?.abort();
    const loop = this.#loopPromise;
    this.#loopPromise = null;
    if (loop) await loop.catch(() => {});
    const active = this.#activeReply;
    if (active) {
      active.controller.abort();
      await active.done.catch(() => {});
      if (this.#activeReply === active) this.#activeReply = null;
    }
    this.#client = null;
    this.#history = [];
    const configured = this.#store.publicView().configured;
    Object.assign(this.#status, {
      state: configured ? 'stopped' : 'setup_required',
      message: configured ? '服务已停止' : '请先完成配置',
      lastError: null,
      degraded: false,
      device: null,
      startedAt: null,
    });
    if (wasActive) this.#logger.info('服务已停止');
    return this.snapshot();
  }

  async restart() {
    await this.stop();
    return this.start();
  }

  #sleep(ms, signal) {
    return new Promise((resolve) => {
      if (signal?.aborted) return resolve();
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal?.addEventListener('abort', done, { once: true });
    });
  }

  async #runLoop({ config, client, signal, runId }) {
    const tracker = new ConversationTracker();
    let failures = 0;

    while (!signal.aborted && runId === this.#runId) {
      let records;
      try {
        const conversation = await client.getConversations({ limit: 10 });
        if (!conversation || !Array.isArray(conversation.records)) throw new Error('conversation response format');
        records = conversation.records;
        failures = 0;
        this.#status.stats.lastPollAt = Date.now();
        if (this.#status.degraded) {
          this.#status.degraded = false;
          this.#status.lastError = null;
          this.#status.message = '服务运行中，正在监听小爱音箱…';
          this.#logger.success('已恢复与小爱云服务的连接');
        }
      } catch {
        if (signal.aborted || runId !== this.#runId) return;
        failures += 1;
        this.#status.degraded = true;
        this.#status.message = '连接波动，正在自动重试…';
        this.#status.lastError = '暂时读取不到小爱对话记录，正在自动重试…';
        if (failures === 1 || failures % 10 === 0) {
          this.#logger.warn(`读取小爱对话记录失败（连续第 ${failures} 次），稍后自动重试`);
        }
        await this.#sleep(Math.min(15_000, this.#pollIntervalMs * 2 ** Math.min(failures, 5)), signal);
        continue;
      }

      if (!tracker.initialized) {
        tracker.prime(records);
        this.#logger.info('已同步小爱当前对话记录，等待新的语音指令。');
      } else {
        const fresh = tracker.take(records);
        for (const record of fresh) {
          if (signal.aborted || runId !== this.#runId) return;
          await this.#handleRecord(record, { config, client, signal, runId });
        }
      }
      await this.#sleep(this.#pollIntervalMs, signal);
    }
  }

  async #handleRecord(record, { config, client, signal, runId }) {
    if (!isEligibleRecord(record)) return;
    const text = record.query.trim();
    if (!text) return;
    if (!shouldRespond(text, config.deepseek.triggerKeywords)) {
      this.#logger.info(`收到新对话（未命中唤醒词，已跳过）：${previewText(text, 70)}`);
      return;
    }

    this.#status.stats.messagesReceived += 1;
    this.#status.stats.lastQueryAt = Date.now();
    this.#pushRecent({ role: 'user', text });
    this.#logger.info(`收到语音指令：${previewText(text, 100)}`);

    if (typeof this.#deepseek.stream === 'function') {
      await this.#cancelActiveReply();
      this.#startStreamingReply({ text, config, client, signal, runId });
      return;
    }

    const muter = new NativeReplyMuter({ client, intervalMs: this.#nativeMuteIntervalMs });
    muter.start();
    let result;
    try {
      const messages = buildChatMessages({
        systemPrompt: config.deepseek.systemPrompt,
        history: this.#history,
        userText: text,
      });
      result = await this.#deepseek.chat(config.deepseek, messages, { signal });
    } catch (error) {
      if (signal.aborted || runId !== this.#runId) {
        await muter.cancel();
        return;
      }
      await muter.stop();
      if (signal.aborted || runId !== this.#runId) return;
      await this.#handleAiFailure(error, client);
      return;
    }
    if (signal.aborted || runId !== this.#runId) {
      await muter.cancel();
      return;
    }
    // No stop requests may still be in flight when DeepSeek's TTS starts,
    // otherwise a late stop response could cut off our own reply.
    await muter.stop();
    if (signal.aborted || runId !== this.#runId) return;

    const speech = formatSpeech(result.text, config.deepseek.maxReplyChars);
    if (!speech) {
      await this.#handleAiFailure(new DeepSeekError('DeepSeek 返回了无法播报的空内容'), client);
      return;
    }
    this.#logger.info(`DeepSeek 回复（${result.latencyMs} ms）：${previewText(speech, 100)}`);

    const played = await this.#play(client, speech, signal);
    if (signal.aborted || runId !== this.#runId) return;
    if (!played) {
      const message = '音箱播报失败，请检查音箱是否在线后重试';
      this.#status.stats.errors += 1;
      this.#status.lastError = message;
      this.#pushRecent({ role: 'assistant', text: speech, status: 'error' });
      this.#logger.error(message);
      return;
    }

    appendHistoryTurn(this.#history, text, speech, config.deepseek.historyRounds);
    this.#status.stats.repliesDelivered += 1;
    this.#status.stats.lastReplyAt = Date.now();
    this.#status.lastError = null;
    this.#pushRecent({ role: 'assistant', text: speech, status: 'ok', latencyMs: result.latencyMs });
    this.#logger.success('回复已发送到小爱音箱播放。');
  }

  async #cancelActiveReply() {
    const active = this.#activeReply;
    if (!active) return;
    active.controller.abort();
    await active.done.catch(() => {});
    if (this.#activeReply === active) this.#activeReply = null;
  }

  #startStreamingReply({ text, config, client, signal, runId }) {
    const controller = new AbortController();
    const combined = AbortSignal.any([signal, controller.signal]);
    const active = { controller, done: null };
    active.done = this.#runStreamingReply({ text, config, client, signal: combined, runId })
      .catch((error) => {
        if (combined.aborted || runId !== this.#runId) return;
        const message = '流式回复处理异常，请稍后重试';
        this.#status.stats.errors += 1;
        this.#status.lastError = message;
        this.#logger.error(`流式回复异常：${redact(error?.message ?? String(error), configSecrets(config))}`);
      })
      .finally(() => {
        if (this.#activeReply === active) this.#activeReply = null;
      });
    this.#activeReply = active;
  }

  async #runStreamingReply({ text, config, client, signal, runId }) {
    const muter = new NativeReplyMuter({ client, intervalMs: this.#nativeMuteIntervalMs });
    muter.start();
    const messages = buildChatMessages({
      systemPrompt: config.deepseek.systemPrompt,
      history: this.#history,
      userText: text,
    });
    const player = new SpeechStreamPlayer({
      client,
      muter,
      signal,
      maxChars: config.deepseek.maxReplyChars,
      playAttempts: PLAY_ATTEMPTS,
      playRetryDelayMs: this.#playRetryDelayMs,
      statusPollMs: this.#statusPollMs,
    });

    let result = null;
    let streamError = null;
    try {
      result = await this.#deepseek.stream(config.deepseek, messages, {
        signal,
        onDelta: (delta) => player.push(delta),
      });
    } catch (error) {
      streamError = error;
    }

    if (signal.aborted || runId !== this.#runId) {
      player.cancel();
      await muter.cancel();
      return;
    }

    if (streamError) {
      const partial = player.result();
      player.cancel();
      if (partial.chunks.length === 0) {
        // Nothing was spoken yet: release suppression, then use the same
        // friendly fallback path as a non-streaming failure.
        await muter.stop();
        if (signal.aborted || runId !== this.#runId) return;
        await this.#handleAiFailure(streamError, client);
        return;
      }
      await muter.stop();
      const message = streamError instanceof DeepSeekError ? streamError.message : '生成回复时发生未知错误，请稍后重试';
      this.#status.stats.errors += 1;
      this.#status.lastError = message;
      this.#pushRecent({ role: 'assistant', text: partial.spokenText, status: 'error' });
      this.#logger.error(`流式回复中途失败：${message}`);
      return;
    }

    player.seal();
    const playback = await player.done;
    if (signal.aborted || runId !== this.#runId) {
      await muter.cancel();
      return;
    }
    // If no speakable text was produced, player never stopped the muter.
    await muter.stop();
    if (signal.aborted || runId !== this.#runId) return;

    if (!playback.ok) {
      const message = '音箱播报失败，请检查音箱是否在线后重试';
      this.#status.stats.errors += 1;
      this.#status.lastError = message;
      if (playback.spokenText) this.#pushRecent({ role: 'assistant', text: playback.spokenText, status: 'error' });
      this.#logger.error(message);
      return;
    }
    if (!playback.spokenText) {
      await this.#handleAiFailure(new DeepSeekError('DeepSeek 返回了无法播报的空内容'), client);
      return;
    }

    const firstAudioLatencyMs = playback.firstAudioLatencyMs ?? result.latencyMs;
    this.#logger.info(
      `DeepSeek 流式回复（首段 ${firstAudioLatencyMs} ms，生成 ${result.latencyMs} ms，分 ${playback.chunks.length} 段）：${previewText(playback.spokenText, 100)}`,
    );
    appendHistoryTurn(this.#history, text, playback.spokenText, config.deepseek.historyRounds);
    this.#status.stats.repliesDelivered += 1;
    this.#status.stats.lastReplyAt = Date.now();
    this.#status.lastError = null;
    this.#pushRecent({ role: 'assistant', text: playback.spokenText, status: 'ok', latencyMs: firstAudioLatencyMs });
    this.#logger.success('回复已发送到小爱音箱播放。');
  }

  async #play(client, text, signal) {
    for (let attempt = 1; attempt <= PLAY_ATTEMPTS; attempt += 1) {
      if (signal?.aborted) return false;
      try {
        if (await client.play({ text })) return true;
      } catch {
        // Report the same friendly failure after the final attempt.
      }
      if (attempt < PLAY_ATTEMPTS) {
        this.#logger.warn(`音箱暂未接受播报，正在重试（${attempt}/${PLAY_ATTEMPTS - 1}）。`);
        await this.#sleep(this.#playRetryDelayMs, signal);
      }
    }
    return false;
  }

  async #handleAiFailure(error, client) {
    const message = error instanceof DeepSeekError ? error.message : '生成回复时发生未知错误，请稍后重试';
    this.#status.stats.errors += 1;
    this.#status.lastError = message;
    this.#pushRecent({ role: 'assistant', text: FALLBACK_TEXT, status: 'fallback' });
    this.#logger.error(`本次对话失败：${message}`);
    try {
      if (!(await this.#play(client, FALLBACK_TEXT))) {
        this.#logger.warn('未能通过音箱播报故障提示。');
      }
    } catch {
      this.#logger.warn('未能通过音箱播报故障提示。');
    }
  }
}
