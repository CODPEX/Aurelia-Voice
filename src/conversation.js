function timestampOf(record) {
  const value = typeof record?.time === 'number' ? record.time : Number(record?.time);
  return Number.isFinite(value) ? value : null;
}

function keyOf(record) {
  if (typeof record?.requestId === 'string' && record.requestId.trim()) return `id:${record.requestId}`;
  return `fallback:${record?.time}:${record?.query}:${record?.answers?.[0]?.type ?? ''}`;
}

/**
 * Remembers where Xiaomi's newest-first conversation list ended. It processes
 * every record once, including multiple records sharing the same timestamp.
 */
export class ConversationTracker {
  #initialized = false;
  #cursor = -Infinity;
  #seen = new Set();
  #seenOrder = [];
  #maxSeen = 800;

  get initialized() {
    return this.#initialized;
  }

  prime(records) {
    const list = Array.isArray(records) ? records.filter((item) => timestampOf(item) !== null) : [];
    this.#cursor = list.reduce((max, item) => Math.max(max, timestampOf(item)), -Infinity);
    this.#seen.clear();
    this.#seenOrder = [];
    for (const item of list) {
      if (timestampOf(item) === this.#cursor) this.#remember(keyOf(item));
    }
    this.#initialized = true;
  }

  #remember(key) {
    if (this.#seen.has(key)) return;
    this.#seen.add(key);
    this.#seenOrder.push(key);
    while (this.#seenOrder.length > this.#maxSeen) this.#seen.delete(this.#seenOrder.shift());
  }

  /**
   * Accept Xiaomi's newest-first records and return unseen records oldest-first.
   * All returned records count as consumed, even if the bot later chooses to
   * ignore one because it has no trigger keyword.
   */
  take(records) {
    if (!this.#initialized) throw new Error('ConversationTracker must be primed first');
    const list = Array.isArray(records) ? records : [];
    const candidates = [];
    const candidateKeys = new Set();

    for (const record of list) {
      const time = timestampOf(record);
      if (time === null || time < this.#cursor) continue;
      const key = keyOf(record);
      if (time === this.#cursor && this.#seen.has(key)) continue;
      if (candidateKeys.has(key)) continue;
      candidateKeys.add(key);
      candidates.push({ record, time, key });
    }

    // Candidate evaluation above uses the old cursor; advance only after the scan.
    let nextCursor = this.#cursor;
    for (const candidate of candidates) nextCursor = Math.max(nextCursor, candidate.time);
    for (const candidate of candidates) {
      this.#remember(candidate.key);
    }
    this.#cursor = nextCursor;

    return candidates
      .map((candidate, index) => ({ ...candidate, index }))
      .sort((a, b) => a.time - b.time || a.index - b.index)
      .map((candidate) => candidate.record);
  }
}

export function isEligibleRecord(record) {
  const answers = record?.answers;
  return (
    typeof record?.query === 'string' &&
    Array.isArray(answers) &&
    answers.length === 1 &&
    ['TTS', 'LLM'].includes(answers[0]?.type)
  );
}
