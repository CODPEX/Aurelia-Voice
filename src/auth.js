import crypto from 'node:crypto';

export const SESSION_COOKIE = 'aurelia_voice_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILURES = 8;
const FAILURE_WINDOW_MS = 10 * 60 * 1000;

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function readCookie(header, name) {
  if (typeof header !== 'string') return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return part.slice(index + 1).trim();
    }
  }
  return null;
}

/**
 * Optional single-admin login. Without ADMIN_PASSWORD the UI is open, which is
 * convenient on a trusted home LAN but is called out in the README.
 */
export class AdminAuth {
  #expectedHash = null;
  #sessions = new Map();
  #failures = new Map();

  constructor(password) {
    if (typeof password === 'string' && password.length > 0) this.#expectedHash = sha256(password);
  }

  get enabled() {
    return this.#expectedHash !== null;
  }

  #prune(now = Date.now()) {
    for (const [token, expiresAt] of this.#sessions) if (expiresAt <= now) this.#sessions.delete(token);
    if (this.#failures.size > 500) {
      for (const [ip, record] of this.#failures) if (record.resetAt <= now) this.#failures.delete(ip);
    }
  }

  isAuthenticated(req) {
    if (!this.enabled) return true;
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (!token) return false;
    const expiresAt = this.#sessions.get(token);
    if (!expiresAt) return false;
    if (expiresAt <= Date.now()) {
      this.#sessions.delete(token);
      return false;
    }
    return true;
  }

  login(password, ip = 'unknown') {
    if (!this.enabled) return { ok: true, token: null, maxAge: 0 };
    const now = Date.now();
    this.#prune(now);
    const previous = this.#failures.get(ip);
    if (previous && previous.resetAt > now && previous.count >= MAX_FAILURES) {
      return { ok: false, rateLimited: true, retryAfterSeconds: Math.ceil((previous.resetAt - now) / 1000) };
    }

    const actualHash = sha256(typeof password === 'string' ? password : '');
    const ok = crypto.timingSafeEqual(actualHash, this.#expectedHash);
    if (!ok) {
      const count = previous && previous.resetAt > now ? previous.count + 1 : 1;
      this.#failures.set(ip, { count, resetAt: now + FAILURE_WINDOW_MS });
      return { ok: false };
    }

    this.#failures.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    this.#sessions.set(token, now + SESSION_TTL_MS);
    while (this.#sessions.size > 200) this.#sessions.delete(this.#sessions.keys().next().value);
    return { ok: true, token, maxAge: Math.floor(SESSION_TTL_MS / 1000) };
  }

  logout(req) {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (token) this.#sessions.delete(token);
  }
}

export function sessionCookie(token, maxAge) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}

export function clearedSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}
