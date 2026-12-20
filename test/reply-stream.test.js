import test from 'node:test';
import assert from 'node:assert/strict';
import { SpeechStreamPlayer, splitSpeechDeltas } from '../src/reply-stream.js';
import { sleep, waitFor } from './helpers.js';

test('speech deltas release complete sentences early and respect the total limit', () => {
  const first = splitSpeechDeltas(['你好', '，我是助手。第二', '句话！'], 100);
  assert.deepEqual(first.pieces, ['你好，我是助手。', '第二句话！']);
  assert.equal(first.truncated, false);

  const long = '这是一个很长的句子，用来确认流式播报也绝不会超过配置的总长度。'.repeat(6);
  const limited = splitSpeechDeltas([long], 80);
  assert.equal(limited.truncated, true);
  const joined = limited.pieces.join('');
  assert.ok(Array.from(joined).length <= 80);
  assert.ok(joined.endsWith('…'));
});

test('SpeechStreamPlayer starts the first sentence while the model stream is still open', async () => {
  const events = [];
  const plays = [];
  const client = {
    async play({ text }) {
      plays.push(text);
      events.push(`play:${text}`);
      return true;
    },
  };
  const muter = {
    async stop() {
      events.push('muter.stop');
    },
  };
  const player = new SpeechStreamPlayer({ client, muter, maxChars: 200, playRetryDelayMs: 0 });
  player.push('第一句话。');
  await waitFor(() => plays.length === 1);
  assert.deepEqual(events, ['muter.stop', 'play:第一句话。']);
  assert.equal(await Promise.race([player.done.then(() => true), sleep(20).then(() => false)]), false);

  player.push('第二句话');
  await sleep(15);
  assert.deepEqual(plays, ['第一句话。']);
  player.push('。');
  await waitFor(() => plays.length === 2);
  player.seal();
  const result = await player.done;
  assert.equal(result.ok, true);
  assert.deepEqual(result.chunks, ['第一句话。', '第二句话。']);
  assert.equal(result.spokenText, '第一句话。第二句话。');
  assert.equal(typeof result.firstAudioLatencyMs, 'number');
});

test('SpeechStreamPlayer waits for the previous sentence to finish before the next one', async () => {
  const events = [];
  const statuses = ['playing', 'playing', 'idle'];
  let first = true;
  const client = {
    async play({ text }) {
      events.push(`play:${text}`);
      return true;
    },
    async getStatus() {
      events.push('status');
      return { status: statuses.shift() || 'idle' };
    },
  };
  const muter = {
    async stop() {
      events.push('muter.stop');
    },
  };
  const player = new SpeechStreamPlayer({
    client,
    muter,
    maxChars: 200,
    playRetryDelayMs: 0,
    statusPollMs: 20,
    statusInitialDelayMs: 0,
  });
  player.push('第一句话。');
  await waitFor(() => events.includes('status'));
  player.push('第二句话。');
  await sleep(15);
  assert.equal(events.filter((item) => item.startsWith('play:')).length, first ? 1 : 0);
  await waitFor(() => events.includes('play:第二句话。'));
  assert.ok(events.indexOf('play:第一句话。') < events.indexOf('play:第二句话。'));
  assert.equal(events.filter((item) => item === 'status').length >= 2, true);
  player.seal();
  const result = await player.done;
  assert.equal(result.ok, true);
  assert.deepEqual(result.chunks, ['第一句话。', '第二句话。']);
  first = false;
});

test('SpeechStreamPlayer truncates to maxChars and retries a transient playback rejection', async () => {
  let attempts = 0;
  const plays = [];
  const client = {
    async play({ text }) {
      attempts += 1;
      if (attempts === 1) return false;
      plays.push(text);
      return true;
    },
  };
  const muter = { async stop() {} };
  const player = new SpeechStreamPlayer({ client, muter, maxChars: 20, playRetryDelayMs: 5 });
  player.push('第一句话比较长一些。第二句话也很长很长。第三句话。');
  player.seal();
  const result = await player.done;
  assert.equal(attempts, result.chunks.length + 1, 'only the first rejected attempt should be retried');
  assert.equal(result.ok, true);
  assert.equal(result.truncated, true);
  assert.ok(Array.from(result.spokenText).length <= 20);
  // The first two sentences exactly fill the budget. The ellipsis is optional
  // then: they may already be in TTS and cannot be rewritten retroactively.
  assert.ok(result.spokenText.endsWith('…') || Array.from(result.spokenText).length === 20);
  assert.ok(!plays.some((text) => text.includes('第三句')), 'text beyond the limit must never be submitted');
  assert.deepEqual(plays, result.chunks);
  assert.equal(plays.join(''), result.spokenText);
});

test('SpeechStreamPlayer cancellation resolves without scheduling more speech', async () => {
  const controller = new AbortController();
  const plays = [];
  const client = {
    async play({ text }) {
      plays.push(text);
      return true;
    },
  };
  const muter = { async stop() {} };
  const player = new SpeechStreamPlayer({ client, muter, signal: controller.signal });
  player.push('会被打断。');
  await waitFor(() => plays.length === 1);
  controller.abort();
  const result = await player.done;
  assert.equal(result.cancelled, true);
  player.push('不应该再播。');
  assert.deepEqual(plays, ['会被打断。']);
});
