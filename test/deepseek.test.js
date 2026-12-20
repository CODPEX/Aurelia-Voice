import test from 'node:test';
import assert from 'node:assert/strict';
import { chatEndpoint, createDeepSeekService, DeepSeekError } from '../src/deepseek.js';

const config = {
  apiKey: 'sk-very-secret-key-12345',
  baseURL: 'https://api.deepseek.com',
  model: 'deepseek-chat',
};

function jsonResponse(body, { status = 200 } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

test('chatEndpoint joins the API root with /chat/completions', () => {
  assert.equal(chatEndpoint('https://api.deepseek.com/'), 'https://api.deepseek.com/chat/completions');
  assert.equal(chatEndpoint('https://example.com/v1'), 'https://example.com/v1/chat/completions');
});

test('chat sends an OpenAI-compatible request and returns trimmed text', async () => {
  let captured;
  const service = createDeepSeekService({
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return jsonResponse({
        model: 'deepseek-chat-actual',
        choices: [{ message: { role: 'assistant', content: '  你好，世界！  ' }, finish_reason: 'stop' }],
        usage: { total_tokens: 9 },
      });
    },
  });
  const result = await service.chat(config, [{ role: 'user', content: '你好' }], { maxTokens: 100 });
  assert.equal(captured.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.Authorization, `Bearer ${config.apiKey}`);
  assert.equal(captured.init.headers['Content-Type'], 'application/json');
  const body = JSON.parse(captured.init.body);
  assert.deepEqual(body, {
    model: 'deepseek-chat',
    messages: [{ role: 'user', content: '你好' }],
    stream: false,
    max_tokens: 100,
  });
  assert.equal(result.text, '你好，世界！');
  assert.equal(result.model, 'deepseek-chat-actual');
  assert.equal(result.usage.total_tokens, 9);
  assert.equal(typeof result.latencyMs, 'number');
});

test('test() calls the model with a small token budget and returns a short reply', async () => {
  let body;
  const service = createDeepSeekService({
    fetchImpl: async (_url, init) => {
      body = JSON.parse(init.body);
      return jsonResponse({ choices: [{ message: { content: '连接成功，一切正常。' } }] });
    },
  });
  const result = await service.test(config);
  assert.equal(result.ok, true);
  assert.equal(result.reply, '连接成功，一切正常。');
  assert.equal(result.model, 'deepseek-chat');
  assert.equal(body.max_tokens, 24);
  assert.equal(body.messages.at(-1).content, '请只回复：连接成功');
});

test('HTTP failures become friendly DeepSeekError messages without key leakage', async () => {
  const statuses = new Map([
    [401, /API Key 无效/],
    [402, /余额不足/],
    [403, /拒绝/],
    [404, /接口地址或模型不存在/],
    [429, /过于频繁/],
    [500, /暂时不可用/],
  ]);
  for (const [status, pattern] of statuses) {
    const service = createDeepSeekService({
      fetchImpl: async () => jsonResponse({ error: { message: `bad ${config.apiKey}` } }, { status }),
    });
    await assert.rejects(
      () => service.chat(config, [{ role: 'user', content: 'x' }]),
      (error) => {
        assert.ok(error instanceof DeepSeekError);
        assert.equal(error.status, status);
        assert.equal(error.code, 'DEEPSEEK_HTTP_ERROR');
        assert.match(error.message, pattern);
        assert.ok(!error.message.includes(config.apiKey));
        return true;
      },
    );
  }
});

test('malformed, empty and non-JSON responses are rejected', async () => {
  const cases = [
    [jsonResponse('not json'), 'DEEPSEEK_BAD_RESPONSE'],
    [jsonResponse({ choices: [] }), 'DEEPSEEK_EMPTY_RESPONSE'],
    [jsonResponse({ choices: [{ message: { content: '   ' }, finish_reason: 'length' }] }), 'DEEPSEEK_EMPTY_RESPONSE'],
    [jsonResponse({ error: 'unexpected' }), 'DEEPSEEK_BAD_RESPONSE'],
  ];
  for (const [response, code] of cases) {
    const service = createDeepSeekService({ fetchImpl: async () => response });
    await assert.rejects(
      () => service.chat(config, []),
      (error) => error instanceof DeepSeekError && error.code === code,
    );
  }
});

test('network failures and caller cancellation map to distinct errors', async () => {
  const offline = createDeepSeekService({
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(
    () => offline.chat(config, []),
    (error) => error instanceof DeepSeekError && error.code === 'DEEPSEEK_NETWORK',
  );
  const caller = new AbortController();
  caller.abort();
  await assert.rejects(
    () => offline.chat(config, [], { signal: caller.signal }),
    (error) => error.name === 'AbortError',
  );
});

test('a hanging request is aborted by the per-request timeout', async () => {
  const service = createDeepSeekService({
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
      }),
  });
  await assert.rejects(
    () => service.chat(config, [], { timeoutMs: 15 }),
    (error) => error instanceof DeepSeekError && error.code === 'DEEPSEEK_TIMEOUT',
  );
});

function sseResponse(frames, { status = 200 } = {}) {
  const encoder = new TextEncoder();
  const chunks = frames.map((frame) => encoder.encode(typeof frame === 'string' ? frame : `data: ${JSON.stringify(frame)}\n\n`));
  let index = 0;
  return {
    ok: status >= 200 && status < 300,
    status,
    body: {
      getReader() {
        return {
          async read() {
            if (index >= chunks.length) return { done: true, value: undefined };
            return { done: false, value: chunks[index++] };
          },
          releaseLock() {},
        };
      },
    },
    text: async () => '',
  };
}

test('stream sends stream:true and emits only answer deltas as SSE frames arrive', async () => {
  const encoder = new TextEncoder();
  const wire = [
    'data: {"model":"deepseek-chat","choices":[{"delta":{"role":"assistant","reasoning_content":"思考过程"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"，世界！"},"finish_reason":"stop"}],"usage":{"total_tokens":12}}\n\n',
    'data: [DONE]\n\n',
  ].join('');
  // Deliberately split a UTF-8 character and an SSE line across network chunks.
  const bytes = encoder.encode(wire);
  const cuts = [7, 109, 110, 173, bytes.length];
  let previous = 0;
  const chunks = cuts.map((end) => bytes.slice(previous, (previous = end)));
  let index = 0;
  let captured;
  const service = createDeepSeekService({
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return {
        ok: true,
        status: 200,
        body: {
          getReader: () => ({
            async read() {
              if (index >= chunks.length) return { done: true, value: undefined };
              return { done: false, value: chunks[index++] };
            },
            releaseLock() {},
          }),
        },
      };
    },
  });
  const deltas = [];
  const result = await service.stream(config, [{ role: 'user', content: '你好' }], {
    maxTokens: 64,
    onDelta: (delta) => deltas.push(delta),
  });
  assert.equal(captured.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(captured.init.headers.Accept, 'text/event-stream');
  const body = JSON.parse(captured.init.body);
  assert.equal(body.stream, true);
  assert.equal(body.max_tokens, 64);
  assert.deepEqual(deltas, ['你好', '，世界！']);
  assert.equal(result.text, '你好，世界！');
  assert.equal(result.model, 'deepseek-chat');
  assert.equal(result.usage.total_tokens, 12);
  assert.equal(typeof result.timeToFirstTokenMs, 'number');
});

test('stream falls back for JSON gateways and reports friendly stream errors', async () => {
  const jsonGateway = createDeepSeekService({
    fetchImpl: async () =>
      sseResponse([JSON.stringify({ model: 'proxy-model', choices: [{ message: { content: '普通 JSON 回复。' } }] })]),
  });
  const deltas = [];
  const plain = await jsonGateway.stream(config, [], { onDelta: (delta) => deltas.push(delta) });
  assert.equal(plain.text, '普通 JSON 回复。');
  assert.equal(plain.model, 'proxy-model');
  assert.deepEqual(deltas, ['普通 JSON 回复。']);

  const failing = createDeepSeekService({
    fetchImpl: async () =>
      sseResponse([
        { choices: [{ delta: { content: '已经说了一半。' } }] },
        { error: { message: `upstream failed for ${config.apiKey}` } },
        'data: [DONE]\n\n',
      ]),
  });
  await assert.rejects(
    () => failing.stream(config, []),
    (error) => {
      assert.ok(error instanceof DeepSeekError);
      assert.equal(error.code, 'DEEPSEEK_HTTP_ERROR');
      assert.match(error.message, /流式响应出错/);
      assert.ok(!error.message.includes(config.apiKey));
      return true;
    },
  );

  const empty = createDeepSeekService({ fetchImpl: async () => sseResponse(['data: [DONE]\n\n']) });
  await assert.rejects(
    () => empty.stream(config, []),
    (error) => error instanceof DeepSeekError && error.code === 'DEEPSEEK_EMPTY_RESPONSE',
  );
});
