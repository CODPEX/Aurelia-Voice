import { redact } from './redact.js';

const CHAT_TIMEOUT_MS = 90_000;
const TEST_TIMEOUT_MS = 40_000;

export class DeepSeekError extends Error {
  constructor(message, { status = null, code = 'DEEPSEEK_ERROR', cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'DeepSeekError';
    this.status = status;
    this.code = code;
  }
}

export function chatEndpoint(baseURL) {
  return `${String(baseURL).replace(/\/+$/, '')}/chat/completions`;
}

function friendlyStatus(status, detail) {
  if (status === 401) return 'DeepSeek API Key 无效或已失效（401），请检查或重新生成 Key';
  if (status === 402) return 'DeepSeek 账户余额不足（402），请充值后重试';
  if (status === 403) return 'DeepSeek 拒绝了请求（403），请检查 API Key 的权限';
  if (status === 404) return 'DeepSeek 接口地址或模型不存在（404），请检查接口地址和模型名称';
  if (status === 429) return 'DeepSeek 请求过于频繁或额度受限（429），请稍后重试';
  if (status >= 500) return `DeepSeek 服务暂时不可用（${status}），请稍后重试`;
  return `DeepSeek 请求失败（${status}）${detail ? `：${detail}` : ''}`;
}

export function createDeepSeekService({ fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('当前 Node.js 版本不支持 fetch，请使用 Node.js 20.9 或更高版本');

  async function chat(deepseek, messages, { signal, timeoutMs = CHAT_TIMEOUT_MS, maxTokens } = {}) {
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const startedAt = Date.now();
    let response;
    try {
      const body = { model: deepseek.model, messages, stream: false };
      if (Number.isInteger(maxTokens) && maxTokens > 0) body.max_tokens = maxTokens;
      response = await fetchImpl(chatEndpoint(deepseek.baseURL), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${deepseek.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: combined,
      });
    } catch (error) {
      if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
      if (controller.signal.aborted) throw new DeepSeekError('DeepSeek 响应超时，请稍后重试', { code: 'DEEPSEEK_TIMEOUT' });
      throw new DeepSeekError('无法连接 DeepSeek，请检查 NAS 的网络、DNS 或接口地址', {
        code: 'DEEPSEEK_NETWORK',
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }

    let raw;
    try {
      raw = await response.text();
    } catch (error) {
      if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
      throw new DeepSeekError('读取 DeepSeek 响应失败，请稍后重试', { code: 'DEEPSEEK_NETWORK', cause: error });
    }

    let data = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      // Handled below with a friendly protocol error.
    }

    if (!response.ok) {
      const detail = redact(data?.error?.message || data?.message || raw.slice(0, 200), [deepseek.apiKey])
        .replace(/\s+/g, ' ')
        .slice(0, 180);
      throw new DeepSeekError(friendlyStatus(response.status, detail), {
        status: response.status,
        code: 'DEEPSEEK_HTTP_ERROR',
      });
    }
    if (!data || !Array.isArray(data.choices)) {
      throw new DeepSeekError('DeepSeek 返回的数据格式不正确，请检查接口地址是否支持 OpenAI 兼容格式', {
        code: 'DEEPSEEK_BAD_RESPONSE',
      });
    }
    const choice = data.choices[0];
    const content = typeof choice?.message?.content === 'string' ? choice.message.content.trim() : '';
    if (!content) {
      const reason = choice?.finish_reason;
      throw new DeepSeekError(
        `DeepSeek 返回了空回复${reason ? `（finish_reason: ${reason}）` : ''}，请稍后重试或更换模型`,
        { code: 'DEEPSEEK_EMPTY_RESPONSE' },
      );
    }
    return {
      text: content,
      model: data.model || deepseek.model,
      usage: data.usage ?? null,
      latencyMs: Date.now() - startedAt,
    };
  }

  /**
   * Stream an OpenAI-compatible SSE response. `onDelta` is intentionally called
   * synchronously as each text fragment arrives so speech can start on the first
   * complete clause instead of waiting for the whole answer. DeepSeek reasoning
   * content (if a reasoner model is selected) is not spoken; only answer content is.
   */
  async function stream(deepseek, messages, { signal, timeoutMs = CHAT_TIMEOUT_MS, maxTokens, onDelta } = {}) {
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const startedAt = Date.now();
    let response;
    try {
      const body = { model: deepseek.model, messages, stream: true };
      if (Number.isInteger(maxTokens) && maxTokens > 0) body.max_tokens = maxTokens;
      response = await fetchImpl(chatEndpoint(deepseek.baseURL), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${deepseek.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(body),
        signal: combined,
      });
    } catch (error) {
      clearTimeout(timer);
      if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
      if (controller.signal.aborted) throw new DeepSeekError('DeepSeek 响应超时，请稍后重试', { code: 'DEEPSEEK_TIMEOUT' });
      throw new DeepSeekError('无法连接 DeepSeek，请检查 NAS 的网络、DNS 或接口地址', {
        code: 'DEEPSEEK_NETWORK',
        cause: error,
      });
    }

    if (!response.ok) {
      try {
        const raw = await response.text();
        let data = null;
        try {
          data = raw ? JSON.parse(raw) : null;
        } catch {
          // Use the raw body below.
        }
        const detail = redact(data?.error?.message || data?.message || raw.slice(0, 200), [deepseek.apiKey])
          .replace(/\s+/g, ' ')
          .slice(0, 180);
        throw new DeepSeekError(friendlyStatus(response.status, detail), {
          status: response.status,
          code: 'DEEPSEEK_HTTP_ERROR',
        });
      } catch (error) {
        if (error instanceof DeepSeekError) throw error;
        throw new DeepSeekError(friendlyStatus(response.status, ''), {
          status: response.status,
          code: 'DEEPSEEK_HTTP_ERROR',
        });
      } finally {
        clearTimeout(timer);
      }
    }
    if (!response.body || typeof response.body.getReader !== 'function') {
      clearTimeout(timer);
      throw new DeepSeekError('DeepSeek 未返回可读取的流式响应，请检查接口地址是否支持 OpenAI 兼容格式', {
        code: 'DEEPSEEK_BAD_RESPONSE',
      });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let raw = '';
    let pending = '';
    let content = '';
    let model = deepseek.model;
    let usage = null;
    let finishReason = null;
    let firstDeltaAt = null;

    const accept = (line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') return;
      let event;
      try {
        event = JSON.parse(payload);
      } catch {
        return; // Ignore comments/keep-alives or partial proxy noise.
      }
      if (event?.error) {
        const detail = redact(String(event.error.message || event.error), [deepseek.apiKey]).replace(/\s+/g, ' ').slice(0, 180);
        throw new DeepSeekError(`DeepSeek 流式响应出错${detail ? `：${detail}` : '，请稍后重试'}`, {
          code: 'DEEPSEEK_HTTP_ERROR',
        });
      }
      if (event?.model) model = event.model;
      if (event?.usage) usage = event.usage;
      const choice = event?.choices?.[0];
      if (!choice) return;
      if (choice.finish_reason) finishReason = choice.finish_reason;
      const delta = typeof choice.delta?.content === 'string' ? choice.delta.content : '';
      if (!delta) return;
      firstDeltaAt ??= Date.now();
      content += delta;
      if (typeof onDelta === 'function') onDelta(delta);
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        raw += chunk;
        pending += chunk;
        let newline;
        while ((newline = pending.indexOf('\n')) >= 0) {
          accept(pending.slice(0, newline));
          pending = pending.slice(newline + 1);
        }
      }
      const tail = decoder.decode();
      pending += tail;
      raw += tail;
      if (pending.trim()) accept(pending);
    } catch (error) {
      if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
      if (controller.signal.aborted) throw new DeepSeekError('DeepSeek 响应超时，请稍后重试', { code: 'DEEPSEEK_TIMEOUT' });
      if (error instanceof DeepSeekError) throw error;
      throw new DeepSeekError('读取 DeepSeek 流式响应失败，请稍后重试', { code: 'DEEPSEEK_NETWORK', cause: error });
    } finally {
      clearTimeout(timer);
      try {
        reader.releaseLock();
      } catch {
        // Already released.
      }
    }

    // Some OpenAI-compatible gateways ignore stream:true and return a regular
    // JSON completion. Accept it rather than reporting an empty stream.
    if (!content.trim() && raw.trim().startsWith('{')) {
      let data = null;
      try {
        data = JSON.parse(raw);
      } catch {
        // Reported as a bad response below.
      }
      const fallback = typeof data?.choices?.[0]?.message?.content === 'string' ? data.choices[0].message.content : '';
      if (fallback) {
        model = data.model || model;
        usage = data.usage ?? usage;
        firstDeltaAt ??= Date.now();
        content = fallback;
        if (typeof onDelta === 'function') onDelta(fallback);
      }
    }
    const text = content.trim();
    if (!text) {
      throw new DeepSeekError(
        `DeepSeek 返回了空回复${finishReason ? `（finish_reason: ${finishReason}）` : ''}，请稍后重试或更换模型`,
        { code: 'DEEPSEEK_EMPTY_RESPONSE' },
      );
    }
    return {
      text,
      model,
      usage,
      latencyMs: Date.now() - startedAt,
      timeToFirstTokenMs: firstDeltaAt === null ? null : firstDeltaAt - startedAt,
    };
  }

  async function test(deepseek) {
    const result = await chat(
      deepseek,
      [{ role: 'user', content: '请只回复：连接成功' }],
      {
        timeoutMs: TEST_TIMEOUT_MS,
        maxTokens: deepseek.model.toLocaleLowerCase().includes('reasoner') ? 256 : 24,
      },
    );
    return {
      ok: true,
      model: result.model,
      latencyMs: result.latencyMs,
      reply: result.text.slice(0, 80),
    };
  }

  return { chat, stream, test };
}
