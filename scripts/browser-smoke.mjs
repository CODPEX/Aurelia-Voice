/**
 * Real-browser smoke test and documentation screenshot generator for the MUI console.
 *
 * The server, session login, SPA routes and static files are real. Only Xiaomi,
 * DeepSeek, configuration persistence and worker status are mocked inside the
 * browser, so this test never needs real credentials or contacts a cloud API.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const screenshots = path.join(root, 'docs', 'screenshots');
const adminPassword = 'SmokeTest-Password-2026';
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/opt/google/chrome/chrome',
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
assert.ok(executablePath, '未找到 Chrome/Edge，请设置 CHROME_PATH 后重试。');

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const baseJSON = { 'content-type': 'application/json; charset=utf-8' };

async function step(name, fn) {
  try {
    await fn();
    console.log(`  ok  ${name}`);
  } catch (error) {
    console.error(`  FAIL ${name}`);
    throw error;
  }
}

const dataDir = await mkdtemp(path.join(root, 'test', '.tmp-browser-'));
await mkdir(screenshots, { recursive: true });
const port = await freePort();
const baseURL = `http://127.0.0.1:${port}`;
const logPath = path.join(dataDir, 'server.log');
const logHandle = await open(logPath, 'w');
const server = spawn(process.execPath, ['src/server.js'], {
  cwd: root,
  env: {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    ADMIN_PASSWORD: adminPassword,
    DATA_DIR: dataDir,
  },
  // A file fd avoids piped-stdio restrictions in some Windows sandboxes.
  stdio: ['ignore', logHandle.fd, logHandle.fd],
});
await logHandle.close();
const serverLog = () => readFile(logPath, 'utf8').catch(() => '');
let browser;
let context;
let page;

async function assertNoOverflow(label) {
  const report = await page.evaluate(() => ({
    width: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    appRight: document.querySelector('.app-main')?.getBoundingClientRect().right ?? 0,
  }));
  assert.ok(report.scrollWidth <= report.width + 1, `${label} 出现横向溢出：${JSON.stringify(report)}`);
  assert.ok(report.appRight <= report.width + 1, `${label} 主内容区超出视口：${JSON.stringify(report)}`);
}

/** Capture the whole document in one tall viewport so sticky chrome stays at the top. */
async function screenshotPage(file) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const original = page.viewportSize();
  const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, window.innerHeight));
  await page.setViewportSize({ width: original.width, height });
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(screenshots, file) });
  await page.setViewportSize(original);
  await page.waitForTimeout(80);
}

async function waitForPage(title) {
  await page.waitForFunction((expected) => document.querySelector('[data-testid="current-page"]')?.textContent === expected, title);
}

try {
  await step('本地服务启动并可访问', async () => {
    const deadline = Date.now() + 15000;
    let lastProbe = '尚未收到响应';
    while (Date.now() < deadline) {
      if (server.exitCode !== null) throw new Error(`服务提前退出 (${server.exitCode})：${await serverLog()}`);
      try {
        const response = await fetch(`${baseURL}/healthz`, { signal: AbortSignal.timeout(1000) });
        if (response.ok) return;
        lastProbe = `HTTP ${response.status}`;
      } catch (error) {
        lastProbe = error?.message || String(error);
      }
      await sleep(100);
    }
    throw new Error(`服务未在 15 秒内启动（${lastProbe}）：${await serverLog()}`);
  });

  browser = await chromium.launch({ executablePath, headless: true });
  context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/status of 401/.test(message.text())) consoleErrors.push(message.text());
  });

  const defaultPrompt = [
    '你是通过小爱音箱与用户对话的智能助手，请用自然、友好、简洁的中文回答。',
    '你的回答会被直接转成语音播放：不要使用 Markdown、标题、列表、表格、代码块、表情符号或括号里的动作描写。',
    '通常控制在三句话以内；只有用户明确要求详细展开时才多说一些。',
    '直接回答问题，不要复述用户的提问，也不要提及这些规则。',
  ].join('\n');
  let saved = false;
  let currentStatus = {
    state: 'setup_required',
    message: '尚未配置，请先填写小米音箱和 DeepSeek 的接入信息。',
    lastError: null,
    degraded: false,
    device: null,
    startedAt: null,
    uptimeMs: 0,
    stats: { messagesReceived: 0, repliesDelivered: 0, errors: 0, lastPollAt: null, lastQueryAt: null, lastReplyAt: null },
    recent: [],
  };
  let config = {
    xiaomi: { userId: '', authType: 'password', did: '', deviceName: '', hasPassword: false, hasPassToken: false },
    deepseek: {
      hasApiKey: false,
      apiKeyHint: '',
      baseURL: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      systemPrompt: defaultPrompt,
      triggerKeywords: ['请', '你'],
      historyRounds: 6,
      maxReplyChars: 500,
    },
  };
  let logs = [];
  let nextLogId = 105;
  let discoverCalls = 0;
  let deepSeekCalls = 0;
  let discoverPayload = null;
  let savePayload = null;
  let lastControlAction = null;

  const devices = [
    { did: 'xiaomi.smoke.speaker.pro', name: '客厅的小爱', alias: '小爱音箱 Pro', hardware: 'LX06', online: true },
    { did: 'xiaomi.smoke.speaker.play', name: '卧室的小爱', alias: '小爱音箱 Play', hardware: 'L05B', online: false },
  ];

  const mergeConfig = (body) => {
    const nextKey = String(body.deepseek.apiKey || '').trim();
    return {
      xiaomi: {
        userId: String(body.xiaomi.userId || '').trim(),
        authType: body.xiaomi.authType === 'passToken' ? 'passToken' : 'password',
        did: String(body.xiaomi.did || '').trim(),
        deviceName: String(body.xiaomi.deviceName || '').trim(),
        hasPassword: Boolean(body.xiaomi.password) || config.xiaomi.hasPassword,
        hasPassToken: Boolean(body.xiaomi.passToken) || config.xiaomi.hasPassToken,
      },
      deepseek: {
        hasApiKey: Boolean(nextKey) || config.deepseek.hasApiKey,
        apiKeyHint: nextKey ? `••••••••${nextKey.slice(-4)}` : config.deepseek.apiKeyHint,
        baseURL: body.deepseek.baseURL,
        model: body.deepseek.model,
        systemPrompt: body.deepseek.systemPrompt,
        triggerKeywords: String(body.deepseek.triggerKeywords).split(/[,，\n]/).map((value) => value.trim()).filter(Boolean),
        historyRounds: Number(body.deepseek.historyRounds),
        maxReplyChars: Number(body.deepseek.maxReplyChars),
      },
    };
  };

  const runningStatus = () => {
    const now = Date.now();
    return {
      state: 'running',
      message: '正在监听小爱音箱的新消息',
      device: { name: config.xiaomi.deviceName || config.xiaomi.did, alias: '小爱音箱 Pro', hardware: 'LX06', online: true, did: config.xiaomi.did },
      startedAt: new Date(now - 93_000).toISOString(),
      uptimeMs: 93_000,
      degraded: false,
      lastError: null,
      stats: {
        messagesReceived: 5,
        repliesDelivered: 3,
        errors: 0,
        lastPollAt: now - 600,
        lastQueryAt: now - 4_000,
        lastReplyAt: now - 2_500,
      },
      recent: [
        { id: 3, role: 'user', text: '请用三句话解释，为什么天空是蓝色的。', at: now - 15_000 },
        { id: 4, role: 'assistant', text: '太阳光里包含不同颜色的光。空气分子更容易把蓝光散射到各个方向。所以我们抬头时，天空看起来是蓝色的。', at: now - 13_500, status: 'ok', latencyMs: 842 },
        { id: 5, role: 'user', text: '请推荐一本适合周末读的书。', at: now - 4_000 },
        { id: 6, role: 'assistant', text: '可以读读《小王子》。它篇幅不长，故事温柔，也适合慢慢回味。', at: now - 2_500, status: 'ok', latencyMs: 638 },
      ],
    };
  };

  // Mock only the upstream integrations; auth, HTML, CSS, JS and routing stay real.
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    if (request.method() === 'GET' && pathname === '/api/config') {
      return route.fulfill({ status: 200, headers: baseJSON, body: JSON.stringify({ configured: saved, config }) });
    }
    if (request.method() === 'GET' && pathname === '/api/status') {
      return route.fulfill({ status: 200, headers: baseJSON, body: JSON.stringify({ status: currentStatus }) });
    }
    if (request.method() === 'GET' && pathname === '/api/logs') {
      const after = Number(url.searchParams.get('after') || 0);
      return route.fulfill({ status: 200, headers: baseJSON, body: JSON.stringify({ logs: logs.filter((entry) => entry.id > after) }) });
    }
    if (request.method() === 'POST' && pathname === '/api/xiaomi/discover') {
      discoverCalls += 1;
      discoverPayload = request.postDataJSON();
      return route.fulfill({ status: 200, headers: baseJSON, body: JSON.stringify({ devices }) });
    }
    if (request.method() === 'POST' && pathname === '/api/deepseek/test') {
      deepSeekCalls += 1;
      return route.fulfill({ status: 200, headers: baseJSON, body: JSON.stringify({ ok: true, model: 'deepseek-chat', latencyMs: 421, reply: '连接正常。' }) });
    }
    if (request.method() === 'PUT' && pathname === '/api/config') {
      const body = request.postDataJSON();
      savePayload = body;
      config = mergeConfig(body);
      saved = true;
      currentStatus = runningStatus();
      const now = Date.now();
      logs = [
        { id: 101, ts: new Date(now - 60_000).toISOString(), level: 'info', msg: '配置已保存到 NAS，正在连接小爱音箱。' },
        { id: 102, ts: new Date(now - 59_000).toISOString(), level: 'success', msg: '已连接小爱音箱：客厅的小爱。' },
        { id: 103, ts: new Date(now - 58_000).toISOString(), level: 'info', msg: '已开始监听新的对话，历史消息会被忽略。' },
        { id: 104, ts: new Date(now - 13_000).toISOString(), level: 'success', msg: 'DeepSeek 回复已交给小爱音箱播放。' },
      ];
      return route.fulfill({ status: 200, headers: baseJSON, body: JSON.stringify({ ok: true, configured: true, config, status: currentStatus }) });
    }
    if (request.method() === 'POST' && pathname === '/api/control') {
      const { action } = request.postDataJSON();
      lastControlAction = action;
      if (action === 'stop') {
        currentStatus = { ...currentStatus, state: 'stopped', message: '服务已停止，可随时重新启动。', startedAt: null, uptimeMs: 0 };
        logs.push({ id: nextLogId++, ts: new Date().toISOString(), level: 'info', msg: '服务已手动停止。' });
      } else {
        currentStatus = { ...currentStatus, state: 'running', message: '正在监听小爱音箱的新消息', startedAt: new Date().toISOString(), uptimeMs: 0 };
        logs.push({ id: nextLogId++, ts: new Date().toISOString(), level: 'success', msg: '服务已重新启动，正在监听小爱音箱。' });
      }
      return route.fulfill({ status: 200, headers: baseJSON, body: JSON.stringify({ ok: true, status: currentStatus }) });
    }
    return route.continue();
  });

  await step('桌面登录页使用 MUI 表单并正常渲染', async () => {
    await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="login-page"]').waitFor();
    assert.match(await page.title(), /AURELIA Voice/);
    const passwordInput = page.locator('#admin-password');
    assert.equal(await passwordInput.getAttribute('type'), 'password');
    assert.equal(await page.getByRole('button', { name: '进入控制台', exact: true }).isVisible(), true);
    await assertNoOverflow('登录页');
    await page.screenshot({ path: path.join(screenshots, 'login.png') });
  });

  await step('错误密码被真实后端拒绝并显示提示', async () => {
    await page.locator('#admin-password').fill('wrong-password');
    await page.getByRole('button', { name: '进入控制台', exact: true }).click();
    const alert = page.getByRole('alert');
    await alert.waitFor();
    assert.match(await alert.innerText(), /密码|错误|不正确/);
    assert.equal(await page.locator('#admin-password').inputValue(), 'wrong-password');
  });

  await step('正确密码登录后进入运行总览并载入默认配置', async () => {
    await page.locator('#admin-password').fill(adminPassword);
    await page.getByRole('button', { name: '进入控制台', exact: true }).click();
    await page.locator('.rail-headline').waitFor();
    assert.match(page.url(), /\/overview$/);
    await waitForPage('运行总览');
    assert.equal(await page.locator('.rail-headline').innerText(), '还没有完成接入配置');
    assert.equal(await page.locator('.nav-rail').first().isVisible(), true);
    assert.equal(await page.getByRole('link', { name: '小米音箱', exact: true }).isVisible(), true);
    assert.equal(await page.getByRole('link', { name: 'DeepSeek 模型', exact: true }).isVisible(), true);
    assert.deepEqual(await page.locator('.rail-metrics .metric-number').allInnerTexts(), ['0', '0', '0', '—']);
    assert.match(await page.locator('.overview-rail').innerText(), /还没有完成接入配置/);
    await assertNoOverflow('待配置总览');
    await page.screenshot({ path: path.join(screenshots, 'setup.png') });
    const desktopLayout = await page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
      return { rail: box('.nav-rail'), main: box('.app-main'), status: box('.overview-rail') };
    });
    assert.ok(desktopLayout.rail.width >= 240 && desktopLayout.main.left >= desktopLayout.rail.right - 2, '桌面端应显示固定侧栏');
    assert.ok(desktopLayout.status.left >= desktopLayout.rail.right && desktopLayout.status.right <= 1441, '状态条应在主内容区内');
  });

  let discovered = false;
  await step('分类导航到小米音箱页，识别并选择多台设备', async () => {
    await page.getByRole('link', { name: '小米音箱', exact: true }).click();
    await page.waitForURL('**/settings/xiaomi');
    await waitForPage('小米音箱');
    await page.locator('#xiaomi-user-id').fill('123456789');
    await page.locator('#xiaomi-password').fill('not-a-real-password');
    assert.equal(await page.locator('#xiaomi-password').getAttribute('type'), 'password');
    await page.getByLabel('显示账号凭据').click();
    assert.equal(await page.locator('#xiaomi-password').getAttribute('type'), 'text');
    await page.getByLabel('隐藏账号凭据').click();
    assert.equal(await page.locator('#xiaomi-password').getAttribute('type'), 'password');
    await page.locator('#discover-speaker').click();
    const picker = page.getByRole('radiogroup', { name: '选择要连接的音箱' });
    await picker.waitFor();
    assert.equal(discoverCalls, 1);
    assert.equal(discoverPayload.userId, '123456789');
    assert.equal(discoverPayload.authType, 'password');
    assert.equal('password' in discoverPayload, true);
    const options = picker.getByRole('radio');
    assert.equal(await options.count(), 2);
    assert.match(await options.nth(0).innerText(), /客厅的小爱/);
    assert.match(await options.nth(0).innerText(), /在线/);
    assert.match(await options.nth(1).innerText(), /卧室的小爱/);
    assert.match(await options.nth(1).innerText(), /离线/);
    assert.equal(await page.locator('#xiaomi-device-name').inputValue(), '');
    await options.nth(0).click();
    await page.waitForFunction(() => document.querySelector('[role="radio"]')?.getAttribute('aria-checked') === 'true');
    assert.equal(await page.locator('#xiaomi-device-name').inputValue(), 'xiaomi.smoke.speaker.pro');
    assert.match(await page.locator('.selected-device-strip').innerText(), /客厅的小爱/);
    assert.deepEqual(await options.evaluateAll((items) => items.map((item) => item.getAttribute('aria-checked'))), ['true', 'false']);
    discovered = true;
    await page.locator('.MuiSnackbar-root').waitFor({ state: 'hidden', timeout: 7000 }).catch(() => {});
    await assertNoOverflow('小米音箱配置页');
    await screenshotPage('xiaomi.png');
  });

  await step('PassToken 登录方式可切换，返回密码方式不丢草稿', async () => {
    assert.equal(discovered, true);
    await page.locator('#auth-pass-token').click();
    assert.equal(await page.locator('#xiaomi-pass-token').isVisible(), true);
    assert.equal(await page.locator('#xiaomi-password').isVisible(), false);
    await page.locator('#auth-password').click();
    assert.equal(await page.locator('#xiaomi-password').isVisible(), true);
    assert.equal(await page.locator('#xiaomi-user-id').inputValue(), '123456789');
    assert.match(await page.locator('.selected-device-strip').innerText(), /客厅的小爱/);
  });

  await step('DeepSeek 页可测试连通性，密钥默认遮罩', async () => {
    await page.getByRole('link', { name: 'DeepSeek 模型', exact: true }).click();
    await page.waitForURL('**/settings/deepseek');
    await waitForPage('DeepSeek 模型');
    const keyInput = page.locator('#deepseek-api-key');
    assert.equal(await keyInput.getAttribute('type'), 'password');
    assert.equal(await keyInput.inputValue(), '');
    assert.equal(await page.locator('#deepseek-base-url').inputValue(), 'https://api.deepseek.com');
    assert.equal(await page.locator('#deepseek-model').inputValue(), 'deepseek-chat');
    await keyInput.fill('sk-smoke-only-not-real-00009f3a');
    await page.getByLabel('显示 API Key').click();
    assert.equal(await keyInput.getAttribute('type'), 'text');
    await page.getByLabel('隐藏 API Key').click();
    assert.equal(await keyInput.getAttribute('type'), 'password');
    await page.locator('#test-deepseek').click();
    await page.getByText(/连接成功 · deepseek-chat · 421 ms · 测试回复：连接正常。/).waitFor();
    assert.equal(deepSeekCalls, 1);
    await assertNoOverflow('DeepSeek 配置页');
    await screenshotPage('deepseek.png');
  });

  await step('保存配置后进入运行态，信息架构与模拟数据正确', async () => {
    const saveButton = page.locator('[data-testid="save-dock"] button');
    assert.match(await saveButton.innerText(), /保存并应用/);
    assert.equal(await saveButton.isEnabled(), true);
    await saveButton.click();
    await page.waitForURL('**/overview');
    await page.waitForFunction(() => document.querySelector('.rail-headline')?.textContent === '正在监听小爱音箱');
    assert.ok(savePayload, '应当提交完整配置');
    assert.equal(savePayload.xiaomi.userId, '123456789');
    assert.equal(savePayload.xiaomi.authType, 'password');
    assert.equal(savePayload.xiaomi.password, 'not-a-real-password');
    assert.equal(savePayload.deepseek.apiKey, 'sk-smoke-only-not-real-00009f3a');
    assert.deepEqual(await page.locator('.rail-metrics .metric-number').allInnerTexts(), ['3', '5', '0', '1 分 33 秒']);
    assert.match(await page.locator('.overview-rail').innerText(), /客厅的小爱/);
    assert.match(await page.locator('.overview-rail').innerText(), /在线/);
    assert.equal(await page.getByRole('button', { name: '重启服务', exact: true }).isVisible(), true);
    assert.equal(await page.getByRole('button', { name: '停止服务', exact: true }).isVisible(), true);
    assert.equal(await page.locator('.transcript-line').count(), 4);
    assert.match(await page.locator('.overview-rail').innerText(), /服务运行中|正在监听小爱音箱/);
    assert.match(await page.locator('.app-main').innerText(), /DeepSeek · 842 ms/);
    await page.locator('#xiaomi-password').count().then((count) => assert.equal(count, 0));

    // Saved secrets are not echoed back by the public config.
    await page.getByRole('link', { name: '小米音箱', exact: true }).click();
    await page.waitForURL('**/settings/xiaomi');
    await waitForPage('小米音箱');
    assert.equal(await page.locator('#xiaomi-password').inputValue(), '');
    assert.match(await page.locator('#xiaomi-password').getAttribute('placeholder'), /已保存/);
    assert.equal(await page.locator('#xiaomi-device-name').inputValue(), 'xiaomi.smoke.speaker.pro');
    await page.getByRole('link', { name: 'DeepSeek 模型', exact: true }).click();
    await page.waitForURL('**/settings/deepseek');
    await waitForPage('DeepSeek 模型');
    assert.equal(await page.locator('#deepseek-api-key').inputValue(), '');
    assert.match(await page.locator('#deepseek-api-key').getAttribute('placeholder'), /已保存.*9f3a/);

    await page.getByRole('link', { name: '运行总览', exact: true }).click();
    await page.waitForURL('**/overview');
    await waitForPage('运行总览');
    // Let transient success/info snackbars dismiss before the hero screenshot.
    await page.waitForTimeout(4600);
    await page.locator('.MuiSnackbar-root').waitFor({ state: 'hidden', timeout: 7000 }).catch(() => {});
    const layout = await page.evaluate(() => {
      const box = (selector) => {
        const rect = document.querySelector(selector).getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
      };
      return {
        rail: box('.nav-rail'),
        topbar: box('.topbar'),
        status: box('.overview-rail'),
        overview: box('.overview-columns'),
      };
    });
    assert.ok(layout.rail.right <= 250 && layout.rail.left >= 0, `侧栏应固定在左侧：${JSON.stringify(layout)}`);
    assert.ok(layout.topbar.height <= 72, `顶栏应紧凑：${JSON.stringify(layout.topbar)}`);
    assert.ok(layout.status.left >= layout.rail.right - 2 && layout.status.bottom <= layout.overview.top, '通栏状态区应位于主内容顶部');
    await assertNoOverflow('运行态总览');
    await screenshotPage('dashboard.png');
  });

  await step('最近对话页支持搜索与按说话人筛选', async () => {
    await page.getByRole('link', { name: '最近对话', exact: true }).click();
    await page.waitForURL('**/conversations');
    await waitForPage('最近对话');
    const cards = page.locator('article.transcript-card');
    assert.equal(await cards.count(), 4);
    assert.match(await page.locator('.app-main').innerText(), /对话存档/);
    await assertNoOverflow('最近对话页');
    await page.getByLabel('筛选记录').fill('天空');
    await page.waitForFunction(() => document.querySelectorAll('article.transcript-card').length === 2);
    assert.match(await cards.first().innerText(), /蓝光散射|天空看起来是蓝色的/);
    assert.match(await cards.last().innerText(), /为什么天空是蓝色的/);
    await page.getByLabel('筛选记录').fill('');
    await page.waitForFunction(() => document.querySelectorAll('article.transcript-card').length === 4);
    await page.getByRole('button', { name: '我的提问 2', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('article.transcript-card').length === 2);
    assert.match((await cards.allInnerTexts()).join(' '), /为什么天空是蓝色的/);
    assert.equal(await page.locator('article.transcript-card.is-user').count(), 2);
    assert.equal(await page.locator('article.transcript-card.is-assistant').count(), 0);
    await page.getByRole('button', { name: '全部 4', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('article.transcript-card').length === 4);
    await page.getByLabel('筛选记录').fill('不存在的关键词');
    await page.waitForFunction(() => document.querySelectorAll('article.transcript-card').length === 0);
    await page.getByLabel('筛选记录').fill('');
    await page.waitForFunction(() => document.querySelectorAll('article.transcript-card').length === 4);
    await screenshotPage('conversations.png');
  });

  await step('运行日志页显示真实时间格式的模拟日志并支持过滤', async () => {
    await page.getByRole('link', { name: '运行日志', exact: true }).click();
    await page.waitForURL('**/logs');
    await waitForPage('运行日志');
    const book = page.getByRole('log', { name: '服务运行日志' });
    await book.waitFor();
    await page.waitForFunction(() => document.querySelector('[role="log"]')?.innerText.includes('DeepSeek 回复已交给小爱音箱播放'));
    assert.match(await book.innerText(), /配置已保存到 NAS/);
    assert.doesNotMatch(await book.innerText(), /Invalid Date|加密保存/);
    await page.getByLabel('在日志里查找').fill('DeepSeek');
    await page.waitForFunction(() => document.querySelector('[role="log"]')?.innerText.includes('DeepSeek') && !document.querySelector('[role="log"]')?.innerText.includes('已连接小爱音箱'));
    await page.getByLabel('在日志里查找').fill('');
    await assertNoOverflow('运行日志页');
    await screenshotPage('logs.png');
  });

  await step('对话与播报页可修改参数，重置后回到已保存状态', async () => {
    await page.getByRole('link', { name: '对话与播报', exact: true }).click();
    await page.waitForURL('**/settings/behavior');
    await waitForPage('对话与播报');
    const triggers = page.locator('#behavior-triggers');
    assert.equal(await triggers.inputValue(), '请，你');
    assert.deepEqual((await page.locator('.trigger-preview-chip').allInnerTexts()).map((text) => text.split('\n').pop()), ['请', '你']);
    await triggers.fill('请，月光，小爱同学');
    await page.waitForFunction(() => document.querySelectorAll('.trigger-preview-chip').length === 3);
    assert.deepEqual((await page.locator('.trigger-preview-chip').allInnerTexts()).map((text) => text.split('\n').pop()), ['请', '月光', '小爱同学']);
    assert.equal(await triggers.inputValue(), '请，月光，小爱同学');
    assert.match(await page.locator('[data-testid="save-dock"]').innerText(), /有尚未保存的修改/);
    const prompt = page.locator('#behavior-system-prompt');
    assert.equal(await prompt.inputValue(), defaultPrompt);
    await prompt.fill(`${defaultPrompt}\n回答尽量简短。`);
    await page.getByRole('button', { name: '恢复默认', exact: true }).click();
    assert.equal(await prompt.inputValue(), defaultPrompt);
    await triggers.fill('请，你');
    assert.equal(await triggers.inputValue(), '请，你');
    assert.equal(await page.locator('#behavior-history-rounds').inputValue(), '6');
    assert.equal(await page.locator('#behavior-max-reply').inputValue(), '500');
    assert.match(await page.locator('[data-testid="save-dock"]').innerText(), /当前配置已同步/);
    await assertNoOverflow('对话与播报页');
    await screenshotPage('behavior.png');
  });

  await step('使用说明独立成页，唤醒词与口语播报提示可读', async () => {
    await page.getByRole('link', { name: '使用说明', exact: true }).click();
    await page.waitForURL('**/guide');
    await waitForPage('使用说明');
    const mainText = await page.locator('.app-main').innerText();
    assert.match(mainText, /小爱同学/);
    assert.match(mainText, /请/);
    assert.match(mainText, /DeepSeek/);
    await assertNoOverflow('使用说明页');
    await screenshotPage('guide.png');
  });

  await step('运行总览可停止并重新启动服务，日志与状态同步', async () => {
    await page.getByRole('link', { name: '运行总览', exact: true }).click();
    await page.waitForURL('**/overview');
    await waitForPage('运行总览');
    await page.getByRole('button', { name: '停止服务', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.rail-headline')?.textContent === '监听已手动停止');
    assert.equal(lastControlAction, 'stop');
    assert.equal(await page.getByRole('button', { name: '启动服务', exact: true }).isVisible(), true);
    assert.equal(await page.getByRole('button', { name: '停止服务', exact: true }).count(), 0);
    await page.getByRole('button', { name: '启动服务', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.rail-headline')?.textContent === '正在监听小爱音箱');
    assert.equal(lastControlAction, 'start');
    await page.getByRole('link', { name: '运行日志', exact: true }).click();
    await page.waitForURL('**/logs');
    await waitForPage('运行日志');
    await page.getByText('服务已重新启动，正在监听小爱音箱。', { exact: false }).waitFor();
    assert.equal(await page.getByText('服务已手动停止。', { exact: false }).count() > 0, true);
  });

  await step('响应式矩阵无横向溢出，移动端有抽屉入口', async () => {
    await page.getByRole('link', { name: '运行总览', exact: true }).click();
    await page.waitForURL('**/overview');
    await waitForPage('运行总览');
    for (const width of [360, 390, 430, 600, 768, 820, 900, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: width < 900 ? 844 : 1000 });
      await page.waitForTimeout(120);
      await assertNoOverflow(`${width}px 运行总览`);
      const report = await page.evaluate(() => {
        const rect = (selector) => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const box = element.getBoundingClientRect();
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height };
        };
        return {
          rail: rect('.nav-rail'),
          main: rect('.app-main'),
          topbar: rect('.topbar'),
          status: rect('.overview-rail'),
        };
      });
      assert.ok(report.main.left >= -1 && report.main.right <= width + 1, `${width}px 主内容越界：${JSON.stringify(report)}`);
      assert.ok(report.status.left >= -1 && report.status.right <= width + 1 && report.status.width > 280, `${width}px 状态区越界：${JSON.stringify(report)}`);
      assert.ok(report.topbar.height <= 72, `${width}px 顶栏异常：${JSON.stringify(report.topbar)}`);
      if (width >= 900) {
        assert.ok(report.rail.left >= -1 && report.rail.right <= width && report.rail.width >= 240, `${width}px 应使用桌面侧栏`);
        assert.ok(report.main.left >= report.rail.right - 2, `${width}px 主内容应与侧栏相接`);
      } else {
        assert.equal(await page.getByRole('button', { name: '打开导航' }).isVisible(), true, `${width}px 应提供抽屉按钮`);
        assert.ok(!report.rail || report.rail.right <= 1, `${width}px 临时抽屉应处于收起状态`);
      }
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(160);
    await page.getByRole('button', { name: '打开导航' }).click();
    const drawer = page.locator('.MuiDrawer-root.MuiModal-root').filter({ hasText: '运行总览' }).last();
    await drawer.waitFor();
    assert.equal(await drawer.getByRole('link', { name: 'DeepSeek 模型', exact: true }).isVisible(), true);
    await drawer.getByRole('link', { name: '使用说明', exact: true }).click();
    await page.waitForURL('**/guide');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.MuiDrawer-root.MuiModal-root').filter({ hasText: '运行总览' }).last().isVisible().catch(() => false), false);
    // Long mobile capture on the overview dashboard, after restoring navigation.
    await page.getByRole('button', { name: '打开导航' }).click();
    const mobileDrawer = page.locator('.MuiDrawer-root.MuiModal-root').filter({ hasText: '运行总览' }).last();
    await mobileDrawer.waitFor();
    await mobileDrawer.getByRole('link', { name: '运行总览', exact: true }).click();
    await page.waitForURL('**/overview');
    await page.waitForTimeout(300);
    const mainText = await page.locator('.app-main').innerText();
    assert.match(mainText, /正在监听小爱音箱/);
    await page.locator('.MuiSnackbar-root').waitFor({ state: 'hidden', timeout: 7000 }).catch(() => {});
    await assertNoOverflow('390px 运行总览');
    await screenshotPage('dashboard-mobile.png');
  });

  await step('退出登录清除真实会话并返回登录页', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.waitForTimeout(120);
    await page.getByRole('button', { name: '退出', exact: true }).click();
    await page.locator('[data-testid="login-page"]').waitFor();
    const session = await (await fetch(`${baseURL}/api/session`)).json();
    assert.equal(session.authenticated, false);
  });

  await step('浏览器未出现脚本异常', async () => {
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
  });

  const anonymousResponse = await fetch(`${baseURL}/api/config`);
  assert.equal(anonymousResponse.status, 401);
  const html = await readFile(path.join(root, 'public', 'index.html'), 'utf8');
  assert.match(html, /lang="zh-CN"/);
  assert.match(html, /<div id="root"><\/div>/);
  assert.doesNotMatch(html, /app\.js|styles\.css/);

  console.log('Browser smoke passed: MUI login, seven classified pages, discover/test/save, controls, filters, responsive drawer, logout.');
  console.log(`Screenshots: ${path.relative(root, screenshots)}`);
} catch (error) {
  console.error(error);
  console.error(`--- server output ---\n${await serverLog()}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server.exitCode === null) {
    server.kill();
    await Promise.race([
      new Promise((resolve) => server.once('exit', resolve)),
      sleep(5000).then(() => server.kill('SIGKILL')),
    ]);
  }
  await rm(dataDir, { recursive: true, force: true });
}
