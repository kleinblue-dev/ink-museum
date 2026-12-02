#!/usr/bin/env node
// 墨馆 v2.1 · 恢复演练（R-08）：取最新备份 → 恢复到临时目录 → 起临时服务深检 → 与 manifest 计数比对
// 全程不触碰生产 DATA_DIR；任何失败打印 DRILL FAIL 并退出 1。
// 用法：node scripts/backup-drill.mjs [--out-dir <dir>] [--keep]
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseTar } from './backup.mjs';
import { createApp } from '../server/app.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const options = { outDir: path.join(ROOT, 'backups'), keep: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out-dir') options.outDir = path.resolve(argv[++i]);
    else if (argv[i] === '--keep') options.keep = true;
    else throw new Error(`未知参数：${argv[i]}`);
  }
  return options;
}

async function latestBackup(outDir) {
  const names = await fsp.readdir(outDir).catch(() => []);
  const tars = names
    .filter((name) => /^ink-museum-backup-\d{8}T\d{6}Z\.tar$/.test(name))
    .sort()
    .reverse();
  if (tars.length === 0) throw new Error('找不到备份（expected ink-museum-backup-*.tar）');
  return path.join(outDir, tars[0]);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const tmp = await fsp.mkdtemp(path.join(requireTmp(), 'im-drill-'));
  let app = null;
  try {
    const archive = await latestBackup(options.outDir);
    const restore = spawnSync(process.execPath, ['scripts/restore.mjs', archive, '--data-dir', tmp, '--force'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 120000
    });
    if (restore.status !== 0) {
      throw new Error(`restore 失败（exit=${restore.status}）：${(restore.stderr || restore.stdout || '').slice(-800)}`);
    }

    const entries = parseTar(await fsp.readFile(archive));
    const manifestEntry = entries.find((entry) => entry.name === 'manifest.json');
    if (!manifestEntry) throw new Error('备份中缺少 manifest.json');
    const manifest = JSON.parse(manifestEntry.data.toString('utf8'));
    const expected = manifest.database && manifest.database.tables ? manifest.database.tables : {};
    const token = crypto.randomBytes(24).toString('hex');
    const silent = { log() {}, info() {}, warn() {}, error() {} };
    app = await createApp({
      dataDir: tmp,
      port: 0,
      host: '127.0.0.1',
      env: { ADMIN_TOKEN: token, RATE_LIMIT: 'off' },
      logger: silent,
      noStatic: true,
      agentService: { mode: 'scripted', chat: async () => ({ reply: '', safety: { flag: false, reasons: [] }, mode: 'scripted' }) }
    });
    await app.listen();
    const response = await fetch(`${app.url}/api/health?deep=1`, {
      headers: { authorization: `Bearer ${token}` }
    });
    const payload = await response.json();
    if (!response.ok || payload.deep !== true || !payload.dbStats) {
      throw new Error(`深检未通过：${response.status} ${JSON.stringify(payload).slice(0, 400)}`);
    }
    const actual = {
      reports: payload.dbStats.reports,
      scrolls: payload.dbStats.scrolls,
      safety_events: payload.dbStats.safetyEvents,
      admin_audit: payload.dbStats.auditEvents
    };
    for (const [key, value] of Object.entries(expected)) {
      if (key in actual && Number(value) !== Number(actual[key])) {
        throw new Error(`计数不一致 ${key}: manifest=${value} restored=${actual[key]}`);
      }
    }
    console.log(`DRILL PASS archive=${path.basename(archive)} tables=${JSON.stringify(actual)}`);
  } catch (error) {
    console.error(`DRILL FAIL ${error && error.message ? error.message : String(error)}`);
    process.exitCode = 1;
  } finally {
    if (app) await app.close().catch(() => {});
    if (!options.keep) await fsp.rm(tmp, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    else console.log(`DRILL KEEP tmp=${tmp}`);
  }
}

function requireTmp() {
  return process.env.TEMP || process.env.TMPDIR || '/tmp';
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) await main();
