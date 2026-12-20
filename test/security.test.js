import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Logger } from '../src/logger.js';
import { redact } from '../src/redact.js';
import { temporaryDirectory, removeDirectory } from './helpers.js';

test('redact removes registered secrets and common credential patterns', () => {
  const input = 'password=abc123456 api_key: "sk-abcdefgh12345" Authorization: Bearer abcdefgh123456 passToken=abcdef serviceToken=zzzzzz Cookie: a=b';
  const result = redact(input, ['abc123456']);
  assert.ok(!result.includes('abc123456'));
  assert.ok(!result.includes('sk-abcdefgh12345'));
  assert.ok(!result.includes('abcdefgh123456'));
  assert.ok(!result.includes('passToken=abcdef'));
  assert.ok(!result.includes('serviceToken=zzzzzz'));
  assert.ok(!result.includes('Cookie: a=b'));
  assert.ok(result.includes('[已隐藏]'));
});

test('Logger redacts secrets, honors incremental ids and persists to its log file', async () => {
  const directory = temporaryDirectory();
  try {
    const logger = new Logger({ logDir: directory, echo: false });
    logger.setSecrets(['super-secret-password']);
    logger.info('first message');
    logger.error('failed with super-secret-password and sk-1234567890');
    logger.warn('line1\nline2');
    const all = logger.list(0, 250);
    assert.equal(all.length, 3);
    assert.deepEqual(all.map((entry) => entry.level), ['info', 'error', 'warn']);
    assert.ok(all[1].msg.includes('[已隐藏]'));
    assert.ok(!all[1].msg.includes('super-secret-password'));
    assert.ok(!all[1].msg.includes('sk-1234567890'));
    assert.deepEqual(logger.list(all[0].id, 250).map((entry) => entry.level), ['error', 'warn']);
    assert.deepEqual(logger.list(0, 1).map((entry) => entry.level), ['warn']);
    assert.deepEqual(logger.list(999, 250), []);
    await logger.flush();
    const persisted = fs.readFileSync(path.join(directory, 'service.log'), 'utf8');
    assert.ok(persisted.includes('first message'));
    assert.ok(!persisted.includes('super-secret-password'));
    assert.ok(!persisted.includes('line1\nline2'));
  } finally {
    removeDirectory(directory);
  }
});
