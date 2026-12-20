import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

test('发行元数据：AURELIA Voice、作者 CODPEX、GPL-3.0-only 与 GitHub 仓库', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name, 'aurelia-voice');
  assert.equal(pkg.version, '2.0.0');
  assert.equal(pkg.author, 'CODPEX <https://github.com/CODPEX>');
  assert.equal(pkg.license, 'GPL-3.0-only');
  assert.equal(pkg.homepage, 'https://github.com/CODPEX/Aurelia-Voice#readme');
  assert.equal(pkg.repository.url, 'git+https://github.com/CODPEX/Aurelia-Voice.git');
  assert.equal(pkg.bugs.url, 'https://github.com/CODPEX/Aurelia-Voice/issues');
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.name, 'aurelia-voice');
  assert.equal(lock.version, '2.0.0');
  assert.equal(lock.packages[''].name, 'aurelia-voice');
  assert.equal(lock.packages[''].license, 'GPL-3.0-only');
});

test('仓库包含完整的 GNU GPL v3.0 许可证原文', () => {
  const license = read('LICENSE');
  assert.ok(license.length > 34000, '许可证文本不应被截断');
  assert.match(license, /GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/);
  assert.match(license, /TERMS AND CONDITIONS/);
  assert.match(license, /END OF TERMS AND CONDITIONS/);
});

test('GitHub Actions：CI 在 Node 22/24 上测试，并含浏览器冒烟', () => {
  const workflow = parse(read('.github/workflows/ci.yml'));
  assert.equal(workflow.name, 'CI');
  assert.ok(workflow.on.push || workflow.on?.push, '应支持 push 触发');
  assert.ok(workflow.on.pull_request !== undefined, '应支持 Pull Request 触发');
  const job = workflow.jobs.test;
  assert.deepEqual(job.strategy.matrix.node, [22, 24]);
  const runs = job.steps.map((step) => step.run).filter(Boolean).join('\n');
  assert.match(runs, /npm ci/);
  assert.match(runs, /npm run check/);
  assert.match(runs, /npm test/);
  assert.match(runs, /npm run build:web/);
  assert.match(runs, /npm run smoke:ui/);
  assert.ok(job.steps.some((step) => step.if === 'matrix.node == 22' && step.run === 'npm run smoke:ui'));
});

test('GitHub Actions：验证后构建 amd64/arm64 镜像并发布到 CODPEX 的 GHCR', () => {
  const workflow = parse(read('.github/workflows/release.yml'));
  assert.equal(workflow.name, 'Build & Publish Container');
  assert.match(String(workflow.permissions?.packages || ''), /^write$/i);
  assert.deepEqual(workflow.jobs.publish.needs, 'verify');
  const steps = workflow.jobs.publish.steps;
  const buildx = steps.find((step) => String(step.uses || '').startsWith('docker/build-push-action@'));
  assert.ok(buildx, '应使用 docker/build-push-action');
  assert.equal(buildx.with.platforms, 'linux/amd64,linux/arm64');
  assert.equal(buildx.with.push, true);
  const metadata = steps.find((step) => String(step.uses || '').startsWith('docker/metadata-action@'));
  assert.equal(metadata.with.images, 'ghcr.io/codpex/aurelia-voice');
  assert.match(metadata.with.tags, /type=semver,pattern=\{\{version\}\}/);
  assert.match(metadata.with.tags, /type=sha,prefix=sha-/);
  const login = steps.find((step) => String(step.uses || '').startsWith('docker/login-action@'));
  assert.equal(login.with.registry, 'ghcr.io');
  assert.equal(login.with.password, '${{ secrets.GITHUB_TOKEN }}');
  const dockerfile = read('Dockerfile');
  assert.match(dockerfile, /org\.opencontainers\.image\.source="https:\/\/github\.com\/CODPEX\/Aurelia-Voice"/);
  assert.match(dockerfile, /org\.opencontainers\.image\.licenses="GPL-3\.0-only"/);
  assert.match(dockerfile, /COPY --chown=node:node LICENSE \.\/LICENSE/);
  const exportSteps = steps.filter((step) => step.if === "startsWith(github.ref, 'refs/tags/v')");
  const runs = exportSteps.map((step) => step.run).filter(Boolean).join('\n');
  assert.match(runs, /type=docker,dest=release-assets\/aurelia-voice-linux-amd64\.tar/);
  assert.match(runs, /type=docker,dest=release-assets\/aurelia-voice-linux-arm64\.tar/);
  assert.match(runs, /gh release upload "\$tag" release-assets\/\*\.tar\.gz --clobber/);
  assert.equal(workflow.jobs.publish.permissions.contents, 'write');
});

test('NAS 部署脚本在 GHCR 私有或不可达时从公开 Release 导入对应架构镜像', () => {
  const script = read('scripts/deploy.sh');
  assert.match(script, /x86_64\|amd64\) NAS_ARCH=amd64/);
  assert.match(script, /aarch64\|arm64\) NAS_ARCH=arm64/);
  assert.match(script, /releases\/download\/v\$\{VERSION\}\/aurelia-voice-linux-\$\{NAS_ARCH\}\.tar\.gz/);
  assert.match(script, /docker load -i "\$IMAGE_TAR"/);
  assert.match(script, /compose up -d --build/);
});
