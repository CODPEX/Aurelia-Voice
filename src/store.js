import fs from 'node:fs';
import path from 'node:path';
import { hasSavedConfig, publicConfig } from './config.js';

export class ConfigStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, 'config.json');
  }

  load() {
    if (!fs.existsSync(this.filePath)) return null;
    const text = fs.readFileSync(this.filePath, 'utf8');
    const parsed = JSON.parse(text);
    if (!hasSavedConfig(parsed)) return null;
    return parsed;
  }

  save(config) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tempPath, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, this.filePath);
    try {
      fs.chmodSync(this.filePath, 0o600);
    } catch {
      // chmod is not meaningful on every filesystem (notably Windows mounts).
    }
  }

  clearSdkCache() {
    // @mi-gpt/miot caches Xiaomi service tokens in ./.mi.json relative to cwd.
    try {
      fs.rmSync(path.join(this.dataDir, '.mi.json'), { force: true });
    } catch {
      // The next login will simply refresh the cache if removal was not possible.
    }
  }

  publicView() {
    let config = null;
    try {
      config = this.load();
    } catch {
      return { configured: false, config: null };
    }
    return { configured: Boolean(config), config: publicConfig(config) };
  }
}
