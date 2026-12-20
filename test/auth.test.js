import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AdminAuth,
  clearedSessionCookie,
  SESSION_COOKIE,
  sessionCookie,
} from '../src/auth.js';

test('AdminAuth is open when no password is configured', () => {
  const auth = new AdminAuth('');
  assert.equal(auth.enabled, false);
  assert.equal(auth.isAuthenticated({ headers: {} }), true);
  assert.deepEqual(auth.login(''), { ok: true, token: null, maxAge: 0 });
});

test('AdminAuth creates, verifies and revokes a session cookie', () => {
  const auth = new AdminAuth('correct horse battery staple');
  assert.equal(auth.enabled, true);
  assert.equal(auth.isAuthenticated({ headers: {} }), false);
  assert.equal(auth.login('wrong', '1.2.3.4').ok, false);
  const login = auth.login('correct horse battery staple', '1.2.3.4');
  assert.equal(login.ok, true);
  assert.match(login.token, /^[0-9a-f]{64}$/);
  const req = { headers: { cookie: `other=x; ${SESSION_COOKIE}=${login.token}; more=y` } };
  assert.equal(auth.isAuthenticated(req), true);
  auth.logout(req);
  assert.equal(auth.isAuthenticated(req), false);
  assert.equal(auth.isAuthenticated({ headers: { cookie: `${SESSION_COOKIE}=unknown` } }), false);
  assert.equal(auth.isAuthenticated({ headers: { cookie: `${SESSION_COOKIE}=%E0%A4%A` } }), false);
});

test('AdminAuth rate-limits an IP after eight wrong passwords', () => {
  const auth = new AdminAuth('right-password');
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const result = auth.login('wrong', '192.168.1.50');
    assert.equal(result.ok, false);
    assert.equal(result.rateLimited, undefined);
  }
  const blocked = auth.login('right-password', '192.168.1.50');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.rateLimited, true);
  assert.ok(blocked.retryAfterSeconds > 0 && blocked.retryAfterSeconds <= 600);
  // A different client address is unaffected.
  assert.equal(auth.login('right-password', '192.168.1.51').ok, true);
});

test('cookie helpers set HttpOnly and SameSite protection', () => {
  const cookie = sessionCookie('a token', 3600);
  assert.ok(cookie.startsWith(`${SESSION_COOKIE}=a%20token;`));
  assert.ok(cookie.includes('HttpOnly'));
  assert.ok(cookie.includes('SameSite=Strict'));
  assert.ok(cookie.includes('Max-Age=3600'));
  assert.ok(clearedSessionCookie().includes('Max-Age=0'));
});
