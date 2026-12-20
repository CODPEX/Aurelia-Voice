import test from 'node:test';
import assert from 'node:assert/strict';
import { ConversationTracker, isEligibleRecord } from '../src/conversation.js';

const record = (time, id, query = `q-${id}`) => ({
  time,
  requestId: id,
  query,
  answers: [{ type: 'TTS', tts: { text: 'answer' } }],
});

test('ConversationTracker requires priming and ignores conversation history', () => {
  const tracker = new ConversationTracker();
  assert.equal(tracker.initialized, false);
  assert.throws(() => tracker.take([]), /primed first/);
  tracker.prime([record(100, 'old-1'), record(200, 'old-2'), record(200, 'old-3')]);
  assert.equal(tracker.initialized, true);
  assert.deepEqual(tracker.take([record(100, 'old-1'), record(200, 'old-2'), record(200, 'old-3')]), []);
});

test('ConversationTracker returns new records once, oldest first', () => {
  const tracker = new ConversationTracker();
  tracker.prime([record(200, 'existing')]);
  const list = [record(304, 'new-c'), record(301, 'new-a'), record(302, 'new-b'), record(200, 'existing')];
  assert.deepEqual(
    tracker.take(list).map((item) => item.requestId),
    ['new-a', 'new-b', 'new-c'],
  );
  assert.deepEqual(tracker.take(list), []);
});

test('ConversationTracker distinguishes different records sharing the latest timestamp', () => {
  const tracker = new ConversationTracker();
  tracker.prime([record(500, 'same-time-old')]);
  const records = tracker.take([record(500, 'same-time-new'), record(500, 'same-time-old')]);
  assert.deepEqual(records.map((item) => item.requestId), ['same-time-new']);
  assert.deepEqual(tracker.take([record(500, 'same-time-new'), record(500, 'same-time-old')]), []);
});

test('ConversationTracker falls back to content identity and tolerates empty pages', () => {
  const tracker = new ConversationTracker();
  tracker.prime([]);
  const first = { time: 10, query: '你好', answers: [{ type: 'TTS' }] };
  const duplicate = { ...first };
  assert.equal(tracker.take([duplicate, first]).length, 1);
  assert.deepEqual(tracker.take([first]), []);
  assert.deepEqual(tracker.take([]), []);
  assert.deepEqual(tracker.take(null), []);
  tracker.prime(null);
  assert.deepEqual(tracker.take([record(20, 'fresh')]).map((item) => item.requestId), ['fresh']);
});

test('old or malformed records are not emitted by take', () => {
  const tracker = new ConversationTracker();
  tracker.prime([record(100, 'a')]);
  const malformed = { requestId: 'bad', time: 'not-number', query: 'x', answers: [] };
  assert.deepEqual(tracker.take([record(99, 'stale'), malformed]), []);
});

test('isEligibleRecord accepts only plain TTS or LLM utterances', () => {
  assert.equal(isEligibleRecord({ query: 'hi', answers: [{ type: 'TTS' }] }), true);
  assert.equal(isEligibleRecord({ query: 'hi', answers: [{ type: 'LLM' }] }), true);
  assert.equal(isEligibleRecord({ query: 'hi', answers: [{ type: 'TTS' }, { type: 'AUDIO' }] }), false);
  assert.equal(isEligibleRecord({ query: 'hi', answers: [{ type: 'AUDIO' }] }), false);
  assert.equal(isEligibleRecord({ query: 'hi', answers: [] }), false);
  assert.equal(isEligibleRecord({ query: null, answers: [{ type: 'TTS' }] }), false);
  assert.equal(isEligibleRecord(null), false);
});
