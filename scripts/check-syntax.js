import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsFiles = [];

function collect(directory) {
  const absolute = path.join(root, directory);
  if (!fs.existsSync(absolute)) return;
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    const relative = path.join(directory, entry.name);
    if (entry.isDirectory()) collect(relative);
    else if (entry.isFile() && entry.name.endsWith('.js')) jsFiles.push(relative);
  }
}

for (const directory of ['src', 'scripts', 'test', 'tests']) collect(directory);
if (fs.existsSync(path.join(root, 'public', 'app.js'))) jsFiles.push(path.join('public', 'app.js'));
jsFiles.sort();

let failed = false;
for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', path.join(root, file)], { stdio: 'inherit' });
  if (result.status !== 0) {
    failed = true;
    console.error(`语法检查失败：${file}`);
  }
}
if (failed) process.exit(1);

const compose = parse(fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8'));
const service = compose?.services?.['aurelia-voice'];
if (!service || !Array.isArray(service.ports) || !service.volumes?.some((item) => item.includes('/app/data'))) {
  console.error('docker-compose.yml 缺少服务、端口映射或数据卷配置');
  process.exit(1);
}
if (!String(service.image || '').includes('ghcr.io/codpex/aurelia-voice')) {
  console.error('docker-compose.yml 的默认镜像应指向 ghcr.io/codpex/aurelia-voice');
  process.exit(1);
}
if (!fs.existsSync(path.join(root, 'package-lock.json'))) {
  console.error('缺少 package-lock.json，Docker 构建需要它来锁定依赖版本');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const licenseFile = path.join(root, 'LICENSE');
if (pkg.name !== 'aurelia-voice' || pkg.author !== 'CODPEX <https://github.com/CODPEX>' ||
    pkg.license !== 'GPL-3.0-only' || !pkg.repository?.url?.includes('github.com/CODPEX/Aurelia-Voice')) {
  console.error('package.json 的发行元数据不完整（AURELIA Voice、CODPEX、GPL-3.0-only、GitHub 仓库）');
  process.exit(1);
}
if (!fs.existsSync(licenseFile) || fs.statSync(licenseFile).size < 30000 ||
    !fs.readFileSync(licenseFile, 'utf8').includes('GNU GENERAL PUBLIC LICENSE')) {
  console.error('LICENSE 不是完整的 GNU GPL v3.0 文本');
  process.exit(1);
}
const workflowDir = path.join(root, '.github', 'workflows');
const workflows = fs.existsSync(workflowDir)
  ? fs.readdirSync(workflowDir).filter((name) => /\.ya?ml$/i.test(name)).sort()
  : [];
if (!workflows.length) {
  console.error('缺少 .github/workflows 下的 GitHub Actions 工作流');
  process.exit(1);
}
for (const name of workflows) {
  try {
    const workflow = parse(fs.readFileSync(path.join(workflowDir, name), 'utf8'));
    if (!workflow || typeof workflow !== 'object' || !workflow.jobs) throw new Error('缺少 jobs');
  } catch (error) {
    console.error(`GitHub Actions 工作流无效：${name}：${error.message}`);
    process.exit(1);
  }
}

console.log(`检查通过：${jsFiles.length} 个 JavaScript 文件语法正确，Compose、GPLv3 与 ${workflows.length} 个 Actions 工作流有效。`);
