import { formatSpeech } from './voice.js';

const STRONG_BREAK = /[。！？；!?;…]/u;
const SOFT_BREAK = /[，,：:、]/u;
const MAX_RAW_SEGMENT = 64;

function chars(text) {
  return Array.from(text);
}

/**
 * Turns streaming model text into speakable pieces. It releases the first
 * complete sentence immediately (or an earlier natural clause if the model
 * keeps running on), so TTS does not wait for the whole answer.
 */
export function splitSpeechDeltas(deltas, maxChars = 500) {
  const pieces = [];
  let raw = '';
  let used = 0;
  let truncated = false;
  const limit = Math.max(20, Number(maxChars) || 500);

  const takePiece = (segment, final) => {
    const clean = formatSpeech(segment, Number.MAX_SAFE_INTEGER);
    if (!clean) return;
    const list = chars(clean);
    const remaining = limit - used;
    if (remaining <= 0) {
      truncated = true;
      return;
    }
    if (list.length <= remaining) {
      pieces.push(clean);
      used += list.length;
      return;
    }
    truncated = true;
    if (remaining === 1) {
      pieces.push('…');
      used += 1;
      return;
    }
    const slice = list.slice(0, remaining - 1).join('');
    let boundary = -1;
    for (const mark of ['。', '！', '？', '；', '.', '!', '?', ';', '，', ',']) {
      boundary = Math.max(boundary, slice.lastIndexOf(mark));
    }
    const cut = boundary >= Math.floor((remaining - 1) * 0.55) ? slice.slice(0, boundary + 1) : slice;
    const clipped = `${cut.replace(/[，,、；;：:\s]+$/u, '')}…`;
    pieces.push(clipped);
    used += chars(clipped).length;
    void final;
  };

  const extract = (final) => {
    while (!truncated) {
      let list = chars(raw);
      if (!list.length) break;
      let cut = -1;
      for (let index = 0; index < list.length; index += 1) {
        if (STRONG_BREAK.test(list[index])) {
          cut = index + 1;
          break;
        }
      }
      if (cut < 0 && list.length >= MAX_RAW_SEGMENT) {
        for (let index = Math.min(MAX_RAW_SEGMENT - 1, list.length - 1); index >= 12; index -= 1) {
          if (SOFT_BREAK.test(list[index])) {
            cut = index + 1;
            break;
          }
        }
        if (cut < 0) cut = MAX_RAW_SEGMENT;
      }
      if (cut < 0 && final) cut = list.length;
      if (cut < 0) break;
      const segment = list.slice(0, cut).join('');
      raw = list.slice(cut).join('');
      takePiece(segment, final);
      if (used >= limit) truncated = true;
    }
  };

  for (const delta of deltas) {
    if (truncated) break;
    raw += String(delta ?? '');
    extract(false);
  }
  if (!truncated) {
    extract(true);
  }
  return { pieces, truncated };
}

/**
 * Plays a streaming answer sentence by sentence while the model is still
 * writing. It waits for each non-final sentence to finish before submitting
 * the next one, then resolves as soon as the final sentence is accepted by the
 * speaker cloud (it does not wait for the speaker to finish that last one).
 */
export class SpeechStreamPlayer {
  #client;
  #muter;
  #signal;
  #maxChars;
  #playAttempts;
  #playRetryDelayMs;
  #statusPollMs;
  #statusInitialDelayMs;
  #onFirstAudio;
  #createdAt = Date.now();
  #raw = '';
  #queue = [];
  #chunks = [];
  #used = 0;
  #truncated = false;
  #sealed = false;
  #cancelled = false;
  #pumping = false;
  #muted = false;
  #error = null;
  #firstAudioAt = null;
  #wake = null;
  #settled = false;
  #abortListener;
  #resolve;
  #done;

  constructor({
    client,
    muter,
    signal,
    maxChars = 500,
    playAttempts = 2,
    playRetryDelayMs = 700,
    statusPollMs = 250,
    statusInitialDelayMs = null,
    onFirstAudio = null,
  } = {}) {
    if (!client || typeof client.play !== 'function') throw new TypeError('client.play is required');
    if (!muter || typeof muter.stop !== 'function') throw new TypeError('muter.stop is required');
    this.#client = client;
    this.#muter = muter;
    this.#signal = signal;
    this.#maxChars = Math.max(20, Number(maxChars) || 500);
    this.#playAttempts = Math.max(1, Number(playAttempts) || 2);
    this.#playRetryDelayMs = Math.max(0, Number(playRetryDelayMs) || 0);
    this.#statusPollMs = Math.max(20, Number(statusPollMs) || 250);
    this.#statusInitialDelayMs = Number.isFinite(Number(statusInitialDelayMs)) && statusInitialDelayMs !== null
      ? Math.max(0, Number(statusInitialDelayMs))
      : null;
    this.#onFirstAudio = onFirstAudio;
    this.#abortListener = () => this.cancel();
    if (signal?.aborted) this.#cancelled = true;
    else signal?.addEventListener('abort', this.#abortListener, { once: true });
    this.#done = new Promise((resolve) => {
      this.#resolve = resolve;
    });
    if (this.#cancelled) queueMicrotask(() => this.#settle());
  }

  get done() {
    return this.#done;
  }

  push(delta) {
    if (this.#cancelled || this.#sealed || this.#truncated || this.#error) return;
    this.#raw += String(delta ?? '');
    this.#extract(false);
    if (this.#queue.length) this.#signalWake();
    this.#kick();
  }

  /** No more model deltas will arrive. Flushes whatever text is buffered. */
  seal() {
    if (this.#cancelled || this.#sealed) return;
    this.#sealed = true;
    this.#extract(true);
    this.#signalWake();
    this.#kick();
    this.#maybeSettle();
  }

  /** Stop scheduling/speaking immediately (e.g. the user interrupted). */
  cancel() {
    if (this.#cancelled) return;
    this.#cancelled = true;
    this.#queue = [];
    this.#signalWake();
    this.#settle();
  }

  #takeWithinBudget(clean) {
    const list = chars(clean);
    const remaining = this.#maxChars - this.#used;
    if (remaining <= 0) {
      this.#truncated = true;
      return '';
    }
    if (list.length <= remaining) {
      this.#used += list.length;
      return clean;
    }
    this.#truncated = true;
    if (remaining === 1) {
      this.#used += 1;
      return '…';
    }
    const slice = list.slice(0, remaining - 1).join('');
    let boundary = -1;
    for (const mark of ['。', '！', '？', '；', '.', '!', '?', ';', '，', ',']) {
      boundary = Math.max(boundary, slice.lastIndexOf(mark));
    }
    const cut = boundary >= Math.floor((remaining - 1) * 0.55) ? slice.slice(0, boundary + 1) : slice;
    const clipped = `${cut.replace(/[，,、；;：:\s]+$/u, '')}…`;
    this.#used += chars(clipped).length;
    return clipped;
  }

  #extract(final) {
    while (!this.#truncated) {
      const list = chars(this.#raw);
      if (!list.length) break;
      let cut = -1;
      for (let index = 0; index < list.length; index += 1) {
        if (STRONG_BREAK.test(list[index])) {
          cut = index + 1;
          break;
        }
      }
      if (cut < 0 && list.length >= MAX_RAW_SEGMENT) {
        for (let index = Math.min(MAX_RAW_SEGMENT - 1, list.length - 1); index >= 12; index -= 1) {
          if (SOFT_BREAK.test(list[index])) {
            cut = index + 1;
            break;
          }
        }
        if (cut < 0) cut = MAX_RAW_SEGMENT;
      }
      if (cut < 0 && final) cut = list.length;
      if (cut < 0) break;
      const segment = list.slice(0, cut).join('');
      this.#raw = list.slice(cut).join('');
      const clean = formatSpeech(segment, Number.MAX_SAFE_INTEGER);
      if (!clean) continue;
      const piece = this.#takeWithinBudget(clean);
      if (piece) this.#queue.push(piece);
      if (this.#used >= this.#maxChars) this.#truncated = true;
    }
    if (this.#truncated) this.#raw = '';
  }

  #kick() {
    if (this.#cancelled || this.#pumping || this.#error) return;
    if (!this.#queue.length) return;
    this.#pumping = true;
    void this.#pump()
      .catch((error) => {
        if (!this.#cancelled) this.#error = error?.message || '音箱播报失败';
      })
      .finally(() => {
        this.#pumping = false;
        if (this.#cancelled) return;
        if (this.#queue.length) {
          this.#kick();
          return;
        }
        this.#maybeSettle();
      });
  }

  #maybeSettle() {
    if (this.#settled || this.#pumping || !this.#sealed || this.#queue.length) return;
    this.#settle();
  }

  #settle() {
    if (this.#settled) return;
    this.#settled = true;
    this.#signal?.removeEventListener('abort', this.#abortListener);
    this.#resolve(this.result());
  }

  result() {
    return {
      ok: !this.#cancelled && !this.#error,
      cancelled: this.#cancelled,
      error: this.#error,
      spokenText: this.#chunks.join(''),
      chunks: [...this.#chunks],
      truncated: this.#truncated,
      firstAudioAt: this.#firstAudioAt,
      firstAudioLatencyMs: this.#firstAudioAt === null ? null : Math.max(0, this.#firstAudioAt - this.#createdAt),
    };
  }

  #sleep(ms) {
    return new Promise((resolve) => {
      if (this.#cancelled || this.#signal?.aborted) return resolve();
      const done = () => {
        clearTimeout(timer);
        this.#signal?.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.#signal?.addEventListener('abort', done, { once: true });
    });
  }

  #signalWake() {
    const wake = this.#wake;
    this.#wake = null;
    wake?.();
  }

  #waitForWake() {
    return new Promise((resolve) => {
      this.#wake = resolve;
    });
  }

  async #play(text) {
    for (let attempt = 1; attempt <= this.#playAttempts; attempt += 1) {
      if (this.#cancelled) return false;
      try {
        if (await this.#client.play({ text })) return true;
      } catch {
        // The same friendly error is reported after the last attempt.
      }
      if (this.#cancelled) return false;
      if (attempt < this.#playAttempts) {
        await this.#sleep(this.#playRetryDelayMs);
      }
    }
    return false;
  }

  async #waitUntilPlaybackEnds(text) {
    if (typeof this.#client.getStatus !== 'function') return;
    const length = chars(text).length;
    const initialDelay = this.#statusInitialDelayMs ?? Math.min(3500, Math.max(1500, length * 150));
    await this.#sleep(initialDelay);
    if (this.#cancelled) return;
    const deadline = Date.now() + Math.min(30_000, Math.max(6000, length * 700));
    let failures = 0;
    while (!this.#cancelled && Date.now() < deadline) {
      try {
        const status = await this.#client.getStatus();
        if (this.#cancelled) return;
        const state = status?.status;
        if (state === 'playing') {
          failures = 0;
          await this.#sleep(this.#statusPollMs);
          continue;
        }
        // idle / stopped / paused means the previous sentence has finished.
        if (state) return;
        failures += 1;
      } catch {
        failures += 1;
      }
      if (failures >= 3) return;
      await this.#sleep(this.#statusPollMs);
    }
  }

  async #pump() {
    while (!this.#cancelled) {
      if (!this.#queue.length) {
        if (this.#sealed) return;
        await this.#waitForWake();
        continue;
      }
      const text = this.#queue.shift();
      if (!this.#muted) {
        // Finish the native-reply suppression before the first DeepSeek chunk.
        await this.#muter.stop();
        if (this.#cancelled) return;
        this.#muted = true;
      }
      const accepted = await this.#play(text);
      if (this.#cancelled) return;
      if (!accepted) {
        this.#error = '音箱未接受播报';
        this.#queue = [];
        return;
      }
      this.#chunks.push(text);
      if (this.#firstAudioAt === null) {
        this.#firstAudioAt = Date.now();
        try {
          this.#onFirstAudio?.(this.#firstAudioAt);
        } catch {
          // Metrics callbacks must never interrupt speech.
        }
      }
      if (!this.#sealed || this.#queue.length) {
        await this.#waitUntilPlaybackEnds(text);
      }
    }
  }
}
