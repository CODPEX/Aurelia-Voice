import fs from 'node:fs';
import path from 'node:path';
import { redact } from './redact.js';

const MAX_BUFFER = 500;
const MAX_LOG_BYTES = 2 * 1024 * 1024;

export class Logger {
  #entries = [];
  #nextId = 1;
  #secrets = [];
  #logFile;
  #echo;
  #bytes = null;
  #pending = Promise.resolve();

  constructor({ logDir = null, echo = true } = {}) {
    this.#echo = echo;
    if (logDir) {
      fs.mkdirSync(logDir, { recursive: true });
      this.#logFile = path.join(logDir, 'service.log');
    }
  }

  setSecrets(secrets) {
    this.#secrets = secrets.filter(Boolean);
  }

  #write(level, message) {
    const msg = redact(String(message ?? '').replace(/\r?\n/g, ' ⏎ '), this.#secrets).slice(0, 3000);
    const entry = { id: this.#nextId++, ts: new Date().toISOString(), level, msg };
    this.#entries.push(entry);
    if (this.#entries.length > MAX_BUFFER) this.#entries.splice(0, this.#entries.length - MAX_BUFFER);

    const line = `${entry.ts} [${level.toUpperCase()}] ${msg}\n`;
    if (this.#echo) {
      try {
        process.stdout.write(line);
      } catch {
        // A detached terminal must never stop the speaker service.
      }
    }
    if (this.#logFile) {
      // NAS data volumes can be slow. Never block the polling loop on logging:
      // the in-memory entry is immediate and disk writes are serialized behind it.
      const logFile = this.#logFile;
      this.#pending = this.#pending.then(() => this.#append(logFile, line)).catch(() => {});
    }
  }

  async #append(logFile, line) {
    try {
      if (this.#bytes === null) {
        try {
          this.#bytes = (await fs.promises.stat(logFile)).size;
        } catch {
          this.#bytes = 0;
        }
      }
      if (this.#bytes > MAX_LOG_BYTES) {
        const rotated = `${logFile}.1`;
        await fs.promises.rm(rotated, { force: true });
        await fs.promises.rename(logFile, rotated);
        this.#bytes = 0;
      }
      await fs.promises.appendFile(logFile, line, { mode: 0o600 });
      this.#bytes += Buffer.byteLength(line);
    } catch {
      // Logging is best-effort; keep serving even if the volume is read-only.
    }
  }

  /** Wait until entries queued so far have reached disk (used by tests and shutdown). */
  async flush() {
    await this.#pending;
  }

  info(message) {
    this.#write('info', message);
  }

  warn(message) {
    this.#write('warn', message);
  }

  error(message) {
    this.#write('error', message);
  }

  success(message) {
    this.#write('success', message);
  }

  debug(message) {
    this.#write('debug', message);
  }

  list(after = 0, limit = 250) {
    const numericAfter = Number.isFinite(Number(after)) ? Number(after) : 0;
    const numericLimit = Math.min(MAX_BUFFER, Math.max(1, Number(limit) || 250));
    return this.#entries.filter((entry) => entry.id > numericAfter).slice(-numericLimit);
  }
}

/**
 * The Xiaomi SDK prints request/account objects on errors. Route only primitive
 * text through our redacting logger and never echo those objects to the terminal.
 */
export function installConsoleBridge(logger) {
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    console[method] = (...args) => {
      const text = args
        .filter((item) => ['string', 'number', 'boolean'].includes(typeof item))
        .map(String)
        .join(' ');
      if (!text.trim()) return;
      if (method === 'error') logger.error(text);
      else if (method === 'warn') logger.warn(text);
      else logger.info(text);
    };
  }
}
