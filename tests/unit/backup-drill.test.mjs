// backup-drill.test.mjs — 备份保留期与恢复演练（R-08）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PROJECT_ROOT } from '../../server/config.mjs';
import { createApp } from '../../server/app.mjs';
import { screeningBody, clientHeaders, RELAXED_LIMITS } from '../../server/tests/helpers.mjs';
import { parseTar } from '../../scripts/backup.mjs';

const silent = { log() {}, info() {}, warn() {}, error() {} };

async function makeSeedDataDir() {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'im-drill-data-'));
  const app = await createApp({
    dataDir,
    port: 0,
    host: '127.0.0.1',
    noStatic: true,
    env: { RATE_LIMIT: 'off' },
    limits: RELAXED_LIMITS,
    logger: silent,
    agentService: { mode: 'scripted', chat: async () => ({ reply: '', safety: { flag: false, reasons: [] }, mode: 'scripted' }) }
  });
  await app.listen();
  const response = await fetch(`${app.url}/api/reports`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...clientHeaders() },
    body: JSON.stringify(screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }))
  });
  assert.equal(response.status, 201);
  await app.close();
  return dataDir;
}

function run(script, args) {
  return spawnSync(process.execPath, [script, ...args], { cwd: PROJECT_ROOT, encoding: 'utf8', timeout: 120000 });
}

test('--keep-days 30：过期备份被清理，新备份存在且版本为 2.1.1', async () => {
  const dataDir = await makeSeedDataDir();
  const outDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'im-drill-out-'));
  try {
    const first = run('scripts/backup.mjs', ['--data-dir', dataDir, '--out-dir', outDir, '--json']);
    assert.equal(first.status, 0, first.stderr);
    const info = JSON.parse(first.stdout.trim().split('\n').pop());
    const oldPath = path.join(outDir, 'ink-museum-backup-20200101T000000Z.tar');
    await fsp.copyFile(info.archive, oldPath);
    const oldTime = Date.now() - 40 * 24 * 60 * 60 * 1000;
    await fsp.utimes(oldPath, new Date(oldTime), new Date(oldTime));

    const second = run('scripts/backup.mjs', ['--data-dir', dataDir, '--out-dir', outDir, '--json', '--keep-days', '30']);
    assert.equal(second.status, 0, second.stderr);
    const summary = JSON.parse(second.stdout.trim().split('\n').pop());
    assert.equal(summary.prunedCount, 1);
    assert.deepEqual(summary.pruned, ['ink-museum-backup-20200101T000000Z.tar']);
    assert.ok(fs.existsSync(summary.archive));

    const manifest = JSON.parse(parseTar(await fsp.readFile(summary.archive)).find((entry) => entry.name === 'manifest.json').data.toString('utf8'));
    assert.equal(manifest.app.version, '2.1.1');
    assert.equal(manifest.database.integrity, 'ok');
  } finally {
    await fsp.rm(dataDir, { recursive: true, force: true });
    await fsp.rm(outDir, { recursive: true, force: true });
  }
});

test('合法备份 → DRILL PASS 退出 0，生产数据库 mtime 不变', async () => {
  const dataDir = await makeSeedDataDir();
  const outDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'im-drill-out-'));
  try {
    assert.equal(run('scripts/backup.mjs', ['--data-dir', dataDir, '--out-dir', outDir, '--json']).status, 0);
    const before = (await fsp.stat(path.join(dataDir, 'museum.db'))).mtimeMs;
    const drill = run('scripts/backup-drill.mjs', ['--out-dir', outDir]);
    assert.equal(drill.status, 0, drill.stdout + drill.stderr);
    assert.match(drill.stdout, /DRILL PASS/);
    const after = (await fsp.stat(path.join(dataDir, 'museum.db'))).mtimeMs;
    assert.equal(after, before);
  } finally {
    await fsp.rm(dataDir, { recursive: true, force: true });
    await fsp.rm(outDir, { recursive: true, force: true });
  }
});

test('篡改 tar 内 museum.db → DRILL FAIL 退出 1，不启动服务', async () => {
  const dataDir = await makeSeedDataDir();
  const outDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'im-drill-out-'));
  try {
    const backup = run('scripts/backup.mjs', ['--data-dir', dataDir, '--out-dir', outDir, '--json']);
    assert.equal(backup.status, 0, backup.stderr);
    const archivePath = JSON.parse(backup.stdout.trim().split('\n').pop()).archive;
    const buffer = await fsp.readFile(archivePath);
    const entries = parseTar(buffer);
    const dbEntry = entries.find((entry) => entry.name === 'museum.db');
    assert.ok(dbEntry);
    dbEntry.data[0] = dbEntry.data[0] ^ 0xff;
    await fsp.writeFile(archivePath, buffer);
    const drill = run('scripts/backup-drill.mjs', ['--out-dir', outDir]);
    assert.equal(drill.status, 1);
    assert.doesNotMatch(drill.stdout, /DRILL PASS/);
    assert.match(drill.stderr, /DRILL FAIL/);
  } finally {
    await fsp.rm(dataDir, { recursive: true, force: true });
    await fsp.rm(outDir, { recursive: true, force: true });
  }
});

test('空目录 → DRILL FAIL 且提示找不到备份', async () => {
  const outDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'im-drill-empty-'));
  try {
    const drill = run('scripts/backup-drill.mjs', ['--out-dir', outDir]);
    assert.equal(drill.status, 1);
    assert.match(drill.stderr, /找不到备份/);
  } finally {
    await fsp.rm(outDir, { recursive: true, force: true });
  }
});
