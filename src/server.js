#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(rootDir, 'public');
const dataDir = path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data'));
fs.mkdirSync(dataDir, { recursive: true });
if (process.platform !== 'win32') process.umask(0o077);

// The Xiaomi SDK resolves its .mi.json credential cache against process.cwd().
// Evaluating the SDK modules after this chdir keeps that cache inside /data.
process.chdir(dataDir);

const { Logger, installConsoleBridge } = await import('./logger.js');
const logger = new Logger({ logDir: path.join(dataDir, 'logs') });
installConsoleBridge(logger);

const { createRuntime } = await import('./runtime.js');
const { createHttpServer } = await import('./app.js');

const adminPassword = process.env.ADMIN_PASSWORD ?? '';
const runtime = createRuntime({ dataDir, logger, adminPassword });
const httpServer = createHttpServer({ runtime, publicDir });
const host = process.env.HOST || '0.0.0.0';
const parsedPort = Number(process.env.PORT || 8787);
const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 8787;

await new Promise((resolve, reject) => {
  httpServer.once('error', reject);
  httpServer.listen(port, host, resolve);
});
logger.success(`管理界面已就绪：http://<NAS 的 IP>:${port}`);
if (runtime.auth.enabled) logger.info('已启用管理密码（ADMIN_PASSWORD）。');
else logger.warn('未设置 ADMIN_PASSWORD，管理界面在局域网内可直接打开。建议在 .env 中设置管理密码。');

if (runtime.getConfig().configured) {
  logger.info('检测到已保存的配置，正在自动启动服务…');
  runtime
    .boot()
    .then((status) => {
      if (status.state === 'error') logger.warn(`自动启动未成功：${status.message}`);
    })
    .catch(() => logger.error('自动启动服务失败，请在管理界面查看并重试。'));
} else {
  logger.info('尚未配置，请打开管理界面完成设置。');
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`收到 ${signal}，正在停止服务…`);
  const forceExit = setTimeout(() => process.exit(1), 12_000);
  forceExit.unref();
  try {
    httpServer.close();
  } catch {
    // Ignore; shutdown continues below.
  }
  await runtime.shutdown();
  clearTimeout(forceExit);
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('uncaughtException', (error) => {
  logger.error(`未捕获异常，进程即将退出：${error?.message ?? String(error)}`);
  process.exit(1);
});
process.on('unhandledRejection', (error) => {
  logger.error(`未处理的 Promise 异常，进程即将退出：${error?.message ?? String(error)}`);
  process.exit(1);
});
