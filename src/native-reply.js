/**
 * Suppresses Xiaomi's own assistant answer while DeepSeek is thinking.
 *
 * Xiaomi starts its built-in TTS as soon as it has the spoken query. A single
 * stop request can arrive too early, so keep sending stop until the answer is
 * ready, then make one final synchronous stop before asking the speaker to
 * play DeepSeek's reply.
 */
export class NativeReplyMuter {
  #client;
  #intervalMs;
  #active = false;
  #timer = null;
  #inFlight = null;

  constructor({ client, intervalMs = 350 }) {
    this.#client = client;
    this.#intervalMs = Math.max(20, Number(intervalMs) || 350);
    this.stats = { stopRequests: 0, stopAccepted: 0, stopFailed: 0 };
  }

  get active() {
    return this.#active;
  }

  start() {
    if (this.#active || typeof this.#client?.stop !== 'function') return false;
    this.#active = true;
    this.#schedule(0);
    return true;
  }

  #schedule(delay) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.#runOnce();
    }, delay);
    this.#timer.unref?.();
  }

  async #runOnce() {
    if (!this.#active) return;
    await this.#attempt();
    if (this.#active) this.#schedule(this.#intervalMs);
  }

  #attempt() {
    if (this.#inFlight) return this.#inFlight;
    const request = (async () => {
      this.stats.stopRequests += 1;
      try {
        const accepted = await this.#client.stop();
        if (accepted) this.stats.stopAccepted += 1;
        else this.stats.stopFailed += 1;
        return Boolean(accepted);
      } catch {
        this.stats.stopFailed += 1;
        return false;
      }
    })();
    this.#inFlight = request;
    void request.finally(() => {
      if (this.#inFlight === request) this.#inFlight = null;
    });
    return request;
  }

  /** Finish muting and wait for every stop request before allowing playback. */
  async stop() {
    const wasActive = this.#active;
    this.#active = false;
    clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#inFlight) await this.#inFlight;
    if (wasActive) await this.#attempt();
    return { ...this.stats };
  }

  /** Cancel muting without sending another stop (service stopping/aborted). */
  async cancel() {
    this.#active = false;
    clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#inFlight) await this.#inFlight;
    return { ...this.stats };
  }
}
