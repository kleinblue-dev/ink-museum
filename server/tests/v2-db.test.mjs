// 墨馆后端 v2 · SQLite 底座测试（schema/迁移元数据/WAL/client_hash/并发写/备份/checkpoint）
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { stat, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  CONTENT,
  RELAXED_LIMITS,
  TEST_ADMIN_TOKEN,
  startTestApp,
  startAppOnly,
  makeTempDir,
  removeDir,
  saveScroll,
  fetchJson,
  postJson,
  samplePayload,
  screeningBody,
  clientHeaders,
  withDatabase,
  readMeta,
  readRecords,
  readDbBytes,
  CLIENT_A
} from './helpers.mjs';
import { DEV_CLIENT_HASH_PEPPER } from '../config.mjs';
import { DB_SCHEMA_VERSION } from '../db.mjs';

const EXPECTED_TABLES = ['admin_audit', 'reports', 'safety_events', 'schema_meta', 'scrolls'];

test('SQLite schema：五张表 + user_version + WAL 模式 + 索引', async (t) => {
  const { baseUrl, dataDir } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  assert.equal((await fetchJson(`${baseUrl}/api/health`)).status, 200);
  const info = await withDatabase(dataDir, (db) => {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((row) => row.name);
    const version = db.prepare('PRAGMA user_version').get().user_version;
    const journal = db.prepare('PRAGMA journal_mode').get().journal_mode;
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'").all().length;
    return { tables, version: Number(version), journal, indexes };
  });
  assert.deepEqual(info.tables, EXPECTED_TABLES);
  assert.equal(info.version, DB_SCHEMA_VERSION);
  assert.equal(info.journal, 'wal');
  assert.ok(info.indexes >= 6, `期望至少 6 个索引，实际 ${info.indexes}`);

  const meta = await readMeta(dataDir);
  assert.equal(meta.schema_version, '2.0.0');
  assert.equal(meta.content_version, CONTENT.version);
  assert.ok(meta.db_created_at);
});

test('clientId 只存 sha256(pepper+clientId) 前 32 hex：库/响应都不泄漏原文', async (t) => {
  const { baseUrl, dataDir } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const saved = await saveScroll(baseUrl, { clientId: CLIENT_A });
  const expected = crypto.createHash('sha256').update(`${DEV_CLIENT_HASH_PEPPER}${CLIENT_A}`).digest('hex').slice(0, 32);

  const [row] = await readRecords(dataDir);
  assert.equal(row.clientHash, expected);
  const raw = await readDbBytes(dataDir);
  assert.equal(raw.includes(CLIENT_A), false, '数据库（含 WAL）不得存原始 clientId');

  const list = await fetchJson(`${baseUrl}/api/scrolls`);
  const item = list.body.items.find((entry) => entry.id === saved.id);
  assert.match(item.clientIdHash, /^[0-9a-f]{16}$/, 'v1 兼容字段 clientIdHash 仍保留（32 hex 的前 16）');
  assert.equal(JSON.stringify(list.body).includes(CLIENT_A), false);
});

test('并发写：10 个不同幂等键并行保存 → 全部 201，落库 10 条且 id 唯一', async (t) => {
  const { baseUrl, dataDir } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const base = samplePayload({ clientId: CLIENT_A });
  const saves = await Promise.all(
    Array.from({ length: 10 }, (_, index) => fetch(`${baseUrl}/api/scrolls`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': `concurrent-${index}` },
      body: JSON.stringify({ ...base, ink: { strokes: index, stamps: 0, ms: 1000 } })
    }))
  );
  assert.deepEqual(saves.map((response) => response.status), Array(10).fill(201));
  const records = await readRecords(dataDir);
  assert.equal(records.length, 10);
  assert.equal(new Set(records.map((record) => record.id)).size, 10);
  const list = await fetchJson(`${baseUrl}/api/scrolls?limit=24`);
  assert.equal(list.body.total, 10);
});

test('同幂等键并发：只落一条（201×1 + 200×N）', async (t) => {
  const { baseUrl, dataDir } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const payload = samplePayload();
  const responses = await Promise.all(
    Array.from({ length: 5 }, () => fetch(`${baseUrl}/api/scrolls`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'same-key-concurrent' },
      body: JSON.stringify(payload)
    }))
  );
  const statuses = responses.map((response) => response.status).sort();
  assert.deepEqual(statuses, [200, 200, 200, 200, 201]);
  const bodies = await Promise.all(responses.map((response) => response.json()));
  assert.equal(new Set(bodies.map((body) => body.id)).size, 1);
  assert.equal((await readRecords(dataDir)).length, 1);
});

test('VACUUM INTO 备份可独立打开且数据一致；目标已存在时抛错', async (t) => {
  const { baseUrl, dataDir, app } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  await saveScroll(baseUrl);
  await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }), clientHeaders());
  const backupDir = await mkdtemp(path.join(os.tmpdir(), 'ink-museum-backup-'));
  try {
    const target = path.join(backupDir, 'museum-backup.db');
    const written = app.store.backupTo(target);
    assert.equal(written, target);
    const backup = new DatabaseSync(target, { readOnly: true });
    try {
      assert.equal(Number(backup.prepare('SELECT COUNT(*) AS c FROM scrolls').get().c), 1);
      assert.equal(Number(backup.prepare('SELECT COUNT(*) AS c FROM reports').get().c), 1);
      assert.equal(backup.prepare('SELECT value FROM schema_meta WHERE key = ?').get('schema_version').value, '2.0.0');
    } finally {
      backup.close();
    }
    assert.throws(() => app.store.backupTo(target), /已存在/);
  } finally {
    await rm(backupDir, { recursive: true, force: true });
  }
});

test('关闭时 WAL checkpoint：优雅退出后 WAL 清空，重启/直连都能读到数据', async () => {
  const dataDir = await makeTempDir('ink-museum-db-');
  try {
    const active = await startAppOnly({ env: {}, dataDir, limits: RELAXED_LIMITS });
    await saveScroll(active.baseUrl);
    await active.app.close();
    let walStat = null;
    try {
      walStat = await stat(path.join(dataDir, 'museum.db-wal'));
    } catch {
      walStat = null;
    }
    assert.ok(walStat === null || walStat.size === 0, '优雅退出后 WAL 应被 checkpoint/truncate');
    const db = new DatabaseSync(path.join(dataDir, 'museum.db'), { readOnly: true });
    try {
      assert.equal(Number(db.prepare('SELECT COUNT(*) AS c FROM scrolls').get().c), 1);
    } finally {
      db.close();
    }
  } finally {
    await removeDir(dataDir);
  }
});

test('schema_meta 记录版本；未配置 v1 JSONL 时不误标迁移完成', async (t) => {
  const { baseUrl, dataDir } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const created = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }), clientHeaders());
  assert.equal(created.status, 201);
  const meta = await readMeta(dataDir);
  assert.equal(meta.schema_version, '2.0.0');
  assert.equal(meta.content_version, CONTENT.version);
  assert.ok(meta.db_created_at);
  assert.equal(meta.migration_done ?? null, null);
});

test('应用契约：store 暴露 dbPath/backupTo/checkpoint/meta，config 暴露 v2 字段', async (t) => {
  const { app, dataDir } = await startTestApp(t, { env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN }, limits: RELAXED_LIMITS });
  assert.equal(app.store.dbPath, path.join(dataDir, 'museum.db'));
  assert.equal(typeof app.store.backupTo, 'function');
  assert.equal(typeof app.store.checkpoint, 'function');
  assert.equal(app.store.getMeta('schema_version'), '2.0.0');
  assert.equal(app.config.adminToken, TEST_ADMIN_TOKEN);
  assert.equal(app.config.agentMode, 'scripted');
  assert.equal(app.config.consentVersion, '2.0.0');
  assert.equal(app.config.retentionDays, 365);
  assert.equal(app.store.size(), 0);
  assert.equal(app.agent.mode, 'scripted');
});