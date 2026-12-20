import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { clearedSessionCookie, SESSION_COOKIE, sessionCookie } from './auth.js';
import { ValidationError } from './config.js';
import { DeepSeekError } from './deepseek.js';
import { RuntimeError } from './runtime.js';
import { XiaomiError } from './xiaomi.js';

const MAX_BODY_BYTES = 128 * 1024;
const API_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8', 'no-cache']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8', 'no-cache']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml', 'public, max-age=86400']],
]);
const ASSET_TYPES = new Map([
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.woff2', 'font/woff2'],
  ['.svg', 'image/svg+xml'],
]);

class HttpError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...API_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, status, code, message, extra = {}, headers = {}) {
  sendJson(res, status, { error: { code, message, ...extra } }, headers);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'BODY_TOO_LARGE', '请求内容过大');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('not an object');
    }
    return value;
  } catch {
    throw new HttpError(400, 'INVALID_JSON', '请求内容不是有效的 JSON');
  }
}

function serveStatic(req, res, publicDir, pathname, fallback = false) {
  let entry = STATIC_FILES.get(pathname);
  if (!entry && !fallback) {
    // Vite emits content-hashed files into /assets. Accept only a single
    // filename with a known static extension; never join an arbitrary path.
    const match = /^\/assets\/([A-Za-z0-9._-]+)(\.[a-z0-9]+)$/.exec(pathname);
    const type = match && ASSET_TYPES.get(match[2]);
    if (type) {
      if (match[1].includes('..')) return false;
      entry = [`assets/${match[1]}${match[2]}`, type, 'public, max-age=31536000, immutable'];
    }
  }
  if (!entry && fallback) entry = STATIC_FILES.get('/index.html');
  if (!entry) return false;
  if (!['GET', 'HEAD'].includes(req.method)) {
    sendError(res, 405, 'METHOD_NOT_ALLOWED', '不支持的请求方法', {}, { Allow: 'GET, HEAD' });
    return true;
  }
  let content;
  try {
    content = fs.readFileSync(path.join(publicDir, entry[0]));
  } catch {
    if (entry[0].startsWith('assets/')) {
      // A stale/unknown hash is an ordinary missing file, not a broken build.
      sendError(res, 404, 'NOT_FOUND', '页面不存在');
    } else {
      sendError(res, 500, 'STATIC_FILE_MISSING', '前端文件缺失，请检查部署文件是否完整');
    }
    return true;
  }
  res.writeHead(200, {
    'Content-Type': entry[1],
    'Content-Length': content.length,
    'Cache-Control': entry[2],
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      // MUI's Emotion runtime injects its own <style> elements at runtime.
      // Scripts remain restricted to bundled same-origin files (no unsafe-eval).
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  });
  res.end(req.method === 'HEAD' ? undefined : content);
  return true;
}

export function createRequestHandler({ runtime, publicDir }) {
  const { logger, auth } = runtime;

  return async function handle(req, res) {
    const method = req.method || 'GET';
    let pathname = '/';
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      pathname = url.pathname;

      if (method === 'GET' && pathname === '/healthz') {
        sendJson(res, 200, { ok: true, service: 'aurelia-voice', state: runtime.getStatus().state });
        return;
      }

      if (!pathname.startsWith('/api/')) {
        if (serveStatic(req, res, publicDir, pathname)) return;
        // BrowserRouter routes (/overview, /settings/deepseek, …) are rendered
        // client-side. Missing files and asset paths still return a real 404.
        if (['GET', 'HEAD'].includes(method) && !pathname.startsWith('/assets/') && !path.extname(pathname)) {
          if (serveStatic(req, res, publicDir, '/', true)) return;
        }
        sendError(res, 404, 'NOT_FOUND', '页面不存在');
        return;
      }

      if (method === 'GET' && pathname === '/api/session') {
        sendJson(res, 200, {
          authenticated: auth.isAuthenticated(req),
          authRequired: auth.enabled,
          appName: 'AURELIA Voice',
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/login') {
        const body = await readJson(req);
        if (!auth.enabled) {
          sendJson(res, 200, { ok: true });
          return;
        }
        const ip = req.socket.remoteAddress || 'unknown';
        const result = auth.login(body.password, ip);
        if (result.rateLimited) {
          sendError(
            res,
            429,
            'LOGIN_RATE_LIMITED',
            '尝试次数过多，请稍后再试',
            {},
            { 'Retry-After': String(result.retryAfterSeconds || 60) },
          );
          return;
        }
        if (!result.ok) {
          sendError(res, 401, 'LOGIN_FAILED', '管理密码不正确');
          return;
        }
        sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(result.token, result.maxAge) });
        return;
      }

      if (method === 'POST' && pathname === '/api/logout') {
        auth.logout(req);
        sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearedSessionCookie() });
        return;
      }

      if (!auth.isAuthenticated(req)) {
        sendError(res, 401, 'UNAUTHORIZED', '请先输入管理密码');
        return;
      }

      if (method === 'GET' && pathname === '/api/config') {
        sendJson(res, 200, runtime.getConfig());
        return;
      }

      if (method === 'PUT' && pathname === '/api/config') {
        const body = await readJson(req);
        const result = await runtime.saveConfig(body);
        sendJson(res, 200, result);
        return;
      }

      if (method === 'GET' && pathname === '/api/status') {
        sendJson(res, 200, { status: runtime.getStatus() });
        return;
      }

      if (method === 'POST' && pathname === '/api/control') {
        const body = await readJson(req);
        sendJson(res, 200, await runtime.control(body));
        return;
      }

      if (method === 'GET' && pathname === '/api/logs') {
        const url = new URL(req.url || '/', 'http://localhost');
        sendJson(res, 200, runtime.getLogs(url.searchParams.get('after') || 0, url.searchParams.get('limit') || 250));
        return;
      }

      if (method === 'POST' && pathname === '/api/deepseek/test') {
        const body = await readJson(req);
        sendJson(res, 200, await runtime.testDeepSeek(body));
        return;
      }

      if (method === 'POST' && pathname === '/api/xiaomi/discover') {
        const body = await readJson(req);
        sendJson(res, 200, await runtime.discoverXiaomi(body));
        return;
      }

      sendError(res, 404, 'NOT_FOUND', '接口不存在');
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (error instanceof ValidationError) {
        sendError(res, 400, error.code, error.message, { fields: error.fields });
        return;
      }
      if (error instanceof RuntimeError) {
        sendError(res, error.status, error.code, error.message);
        return;
      }
      if (error instanceof XiaomiError) {
        sendError(res, 422, error.code, error.message);
        return;
      }
      if (error instanceof DeepSeekError) {
        const status = ['DEEPSEEK_NETWORK', 'DEEPSEEK_TIMEOUT'].includes(error.code) ? 502 : 422;
        sendError(res, status, error.code, error.message);
        return;
      }
      if (error instanceof HttpError) {
        sendError(res, error.status, error.code, error.message, {}, error.headers);
        return;
      }
      logger.error(`请求处理失败：${method} ${pathname}：${error?.message ?? String(error)}`);
      sendError(res, 500, 'INTERNAL_ERROR', '服务内部错误，请稍后重试');
    }
  };
}

export function createHttpServer({ runtime, publicDir }) {
  return http.createServer(createRequestHandler({ runtime, publicDir }));
}
