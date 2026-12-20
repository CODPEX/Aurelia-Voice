import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendHistoryTurn,
  buildChatMessages,
  formatSpeech,
  previewText,
  shouldRespond,
} from '../src/voice.js';

test('shouldRespond matches triggers case-insensitively and allows an empty trigger list', () => {
  assert.equal(shouldRespond('小爱同学，请告诉我天气', ['请']), true);
  assert.equal(shouldRespond('帮我用 deepseek 回答', ['DeepSeek']), true);
  assert.equal(shouldRespond('今天天气怎么样', ['请', '你']), false);
  assert.equal(shouldRespond('任何话', []), true);
  assert.equal(shouldRespond('任何话', ['']), false);
  assert.equal(shouldRespond(null, ['请']), false);
});

test('buildChatMessages keeps system prompt first and history chronological', () => {
  const messages = buildChatMessages({
    systemPrompt: '系统规则',
    history: [
      { role: 'user', content: '第一问' },
      { role: 'assistant', content: '第一答' },
    ],
    userText: '第二问',
  });
  assert.deepEqual(messages, [
    { role: 'system', content: '系统规则' },
    { role: 'user', content: '第一问' },
    { role: 'assistant', content: '第一答' },
    { role: 'user', content: '第二问' },
  ]);
});

test('appendHistoryTurn retains at most maxRounds recent turns', () => {
  const history = [];
  appendHistoryTurn(history, 'u1', 'a1', 2);
  appendHistoryTurn(history, 'u2', 'a2', 2);
  appendHistoryTurn(history, 'u3', 'a3', 2);
  assert.deepEqual(history.map((item) => item.content), ['u2', 'a2', 'u3', 'a3']);
  appendHistoryTurn(history, 'u4', 'a4', 0);
  assert.equal(history.length, 0);
  assert.equal(buildChatMessages({ systemPrompt: 'x', userText: 'y' }).length, 2);
});

test('formatSpeech turns common Markdown into plain spoken text', () => {
  const result = formatSpeech('## 标题\n**你好**，这是[链接](https://example.com)和 `代码`。\n- 第一条\n2. 第二条\n> 引用');
  assert.ok(!result.includes('**'));
  assert.ok(!result.includes('https://'));
  assert.ok(!result.includes('#'));
  assert.ok(result.includes('链接'));
  assert.ok(result.includes('你好'));
  assert.ok(!result.includes('\n'));
});

test('formatSpeech removes code fences but keeps their text', () => {
  assert.equal(formatSpeech('请看\n```js\nconst a = 1;\n```\n完毕'), '请看，const a = 1;，完毕');
  assert.equal(formatSpeech(''), '');
  assert.equal(formatSpeech(null), '');
});

test('formatSpeech trims long replies at a natural boundary within the limit', () => {
  const sentence = '这是第一句话。这是第二句话。这是第三句话。这是第四句话。';
  const output = formatSpeech(sentence, 23);
  assert.ok(Array.from(output).length <= 23);
  assert.ok(output.endsWith('…'));
  const long = '啊'.repeat(100);
  const truncated = formatSpeech(long, 20);
  assert.equal(Array.from(truncated).length, 20);
  assert.ok(truncated.endsWith('…'));
});

test('previewText collapses whitespace and counts Unicode code points', () => {
  assert.equal(previewText(' a\n\tb  c ', 120), 'a b c');
  assert.equal(previewText('😀😀😀', 2), '😀😀…');
  assert.equal(previewText(null), '');
});
