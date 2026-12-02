// 墨馆后端 · 测试辅助（临时 DATA_DIR / PUBLIC_DIR、端口 0、合法的最小图片、SQLite 读取、v2 报告夹具）
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import CONTENT from '../../content/content.js';
import { createApp } from '../app.mjs';
import { createLogger, recordFromArgs } from '../logger.mjs';
import { PROJECT_ROOT } from '../config.mjs';
import { PNG_MAGIC } from '../media.mjs';

export { CONTENT };

export const RELAXED_LIMITS = Object.freeze({
  save: { max: 200, windowMs: 60 * 1000 },
  read: { max: 2000, windowMs: 60 * 1000 },
  report: { max: 500, windowMs: 60 * 1000 },
  agent: { max: 500, windowMs: 60 * 1000 },
  adminAuth: { max: 1000, windowMs: 60 * 1000 }
});

export const CLIENT_A = 'im_clientaaaa01';
export const CLIENT_B = 'im_clientbbbb01';
export const TEST_ADMIN_TOKEN = 'test-admin-token-please-change';
export const TEST_VIEWER_TOKEN = 'test-viewer-token-please-change';

/** 测试用静默 logger（保留 error 便于排查真实故障） */
export const testLogger = Object.freeze({
  log() {},
  info() {},
  warn() {},
  error: (...args) => console.error(...args)
});

/** 会记录 info 日志的 logger（用于断言日志脱敏），text 格式逐字兼容旧断言 */
export function createCapturingLogger() {
  const lines = [];
  const sink = {
    log: (...args) => lines.push(args.join(' ')),
    info: (...args) => lines.push(args.join(' ')),
    warn: (...args) => lines.push(args.join(' ')),
    error: (...args) => lines.push(args.join(' '))
  };
  const inner = createLogger({ format: 'text', out: sink });
  return {
    lines,
    log: (...args) => inner.info(...args),
    info: (...args) => inner.info(...args),
    warn: (...args) => inner.warn(...args),
    error: (...args) => inner.error(...args)
  };
}

/** JSON 日志捕获：按 level 收集原始行，records()/byEvent() 解析为对象 */
export function createJsonCapturingLogger() {
  const byLevel = { debug: [], info: [], warn: [], error: [] };
  const lines = [];
  const push = (level, args) => {
    const text = args.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join(' ');
    lines.push(text);
    byLevel[level].push(text);
  };
  const parse = (line) => {
    try {
      return JSON.parse(line);
    } catch {
      return { event: 'app.log', msg: line, level: 'info', rid: null };
    }
  };
  return {
    lines,
    byLevel,
    records: () => lines.map(parse),
    byEvent: (name) => lines.map(parse).filter((record) => record.event === name),
    log: (...args) => push('info', args),
    info: (...args) => push('info', args),
    warn: (...args) => push('warn', args),
    error: (...args) => push('error', args),
    debug: (...args) => push('debug', args)
  };
}

/** spawn 真实 CLI（生产配置 fail-fast 测试用）；返回输出与退出码 */
export async function startProductionCli({ env = {}, dataDir, timeoutMs = 20000 } = {}) {
  const child = spawn(process.execPath, ['server/index.mjs'], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      PORT: '0',
      HOST: '127.0.0.1',
      TRUST_PROXY: '0',
      DATA_DIR: dataDir,
      ...env
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const state = { stdout: '', stderr: '', exitCode: null };
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    state.stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    state.stderr += chunk;
  });
  const startedAt = Date.now();
  while (child.exitCode === null && !state.stdout.includes('listening on') && Date.now() - startedAt < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  if (child.exitCode === null) {
    child.kill('SIGKILL');
    await new Promise((resolve) => {
      child.once('exit', resolve);
      setTimeout(resolve, 3000);
    });
  }
  state.exitCode = child.exitCode ?? 1;
  return state;
}

export async function makeTempDir(prefix = 'ink-museum-test-') {
  return await mkdtemp(path.join(os.tmpdir(), prefix));
}

export async function removeDir(dir) {
  if (!dir) return;
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}

export function makePngBytes(size = 128) {
  const buffer = Buffer.alloc(Math.max(size, 16), 0);
  PNG_MAGIC.copy(buffer, 0);
  return buffer;
}

export function makeWebpBytes(size = 256) {
  const buffer = Buffer.alloc(Math.max(size, 16), 0);
  buffer.write('RIFF', 0, 'latin1');
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WEBP', 8, 'latin1');
  buffer.write('VP8 ', 12, 'latin1');
  return buffer;
}

export function dataUrlFor(type, buffer) {
  const mime = type === 'png' ? 'image/png' : 'image/webp';
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

/** 静态托管测试夹具：PUBLIC_DIR + 一个位于 PUBLIC_DIR 之外的 secret.txt */
export async function makePublicFixture() {
  const root = await makeTempDir('ink-museum-public-');
  const publicDir = path.join(root, 'public');
  const files = {
    'index.html': '<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><title>墨馆测试首页</title></head><body><main data-fixture="home">墨馆测试首页</main></body></html>\n',
    'css/app.css': ':root { color: #26221c; }\n',
    'js/app.js': 'export const answer = 42;\n',
    'js/app.mjs': 'export default 1;\n',
    'data/masks.json': JSON.stringify({ fixture: true }) + '\n',
    'assets/bg/spring-wide.webp': makeWebpBytes(64),
    'assets/audio/gaoshan-water.m4a': Buffer.from([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]),
    'css/tones.css': ':root { color-scheme: light; }\n',
    'assets/icons/icon-192.png': makePngBytes(64),
    'assets/icons/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>\n',
    'assets/icons/favicon.ico': Buffer.from([0, 0, 1, 0]),
    'manifest.webmanifest': '{"name":"墨馆"}\n',
    'robots.txt': 'User-agent: *\n',
    'README.md': '# 墨馆测试\n',
    'nested/deep/index.html': '<!doctype html><title>deep</title>\n'
  };
  for (const [relative, value] of Object.entries(files)) {
    const target = path.join(publicDir, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, value);
  }
  await writeFile(path.join(root, 'secret.txt'), 'TOP-SECRET-OUTSIDE-PUBLIC');
  return { root, publicDir };
}

/** 只创建 + 监听，不注册清理（用于需要重启的场景） */
export async function startAppOnly(overrides = {}) {
  const dataDir = overrides.dataDir ?? await makeTempDir('ink-museum-data-');
  const publicFixture = overrides.publicDir ? null : await makePublicFixture();
  const publicDir = overrides.publicDir ?? publicFixture.publicDir;
  const app = await createApp({
    dataDir,
    publicDir,
    port: 0,
    host: '127.0.0.1',
    logger: testLogger,
    ...overrides
  });
  await app.listen();
  const cleanup = async () => {
    await app.close().catch(() => {});
    if (!overrides.dataDir) await removeDir(dataDir);
    if (publicFixture) await removeDir(publicFixture.root);
  };
  return { app, baseUrl: app.url, dataDir, publicDir, cleanup };
}

/** 标准测试起步：临时 DATA_DIR + 临时 PUBLIC_DIR + 端口 0，t.after 自动关闭并清理 */
export async function startTestApp(t, overrides = {}) {
  const ctx = await startAppOnly(overrides);
  if (t) {
    t.after(async () => {
      await ctx.cleanup();
    });
  }
  return ctx;
}

export function samplePayload(overrides = {}) {
  const sceneId = CONTENT.scenes?.[0]?.id ?? 'spring';
  const mood = CONTENT.post?.moods?.[0]?.key ?? 'quiet';
  return {
    schemaVersion: CONTENT.version ?? '1.0.0',
    clientId: 'im_testclient01',
    sceneId,
    pre: { tight: 3, tired: 4, scattered: 2 },
    post: { tight: 2, tired: 3, scattered: 1, mood },
    ink: { strokes: 12, stamps: 2, ms: 48000 },
    mood,
    image: dataUrlFor('webp', makeWebpBytes(256)),
    ...overrides
  };
}

/** 发 POST /api/scrolls；key 传 null 可测缺少幂等键 */
export async function postScroll(baseUrl, payload, options = {}) {
  const { key = `test-${crypto.randomUUID()}`, headers = {}, ...init } = options;
  const requestHeaders = { 'content-type': 'application/json', ...headers };
  if (key !== null && key !== undefined) requestHeaders['idempotency-key'] = key;
  return await fetch(`${baseUrl}/api/scrolls`, {
    method: 'POST',
    headers: requestHeaders,
    body: JSON.stringify(payload),
    ...init
  });
}

/** 保存一条并断言 201，返回响应 body */
export async function saveScroll(baseUrl, options = {}) {
  const payload = samplePayload(options.payload);
  if (options.sceneId) payload.sceneId = options.sceneId;
  if (options.mood) {
    payload.mood = options.mood;
    payload.post.mood = options.mood;
  }
  if (options.clientId) payload.clientId = options.clientId;
  if (options.image) payload.image = options.image;
  const { status, body } = await fetchJson(`${baseUrl}/api/scrolls`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': options.key ?? `save-${crypto.randomUUID()}` },
    body: JSON.stringify(payload)
  });
  if (status !== 201) throw new Error(`saveScroll 失败：${status} ${JSON.stringify(body)}`);
  return body;
}

/** fetch + 解析 JSON（解析失败时 body 为原始文本） */
export async function fetchJson(url, init = {}) {
  const response = await fetch(url, init);
  const text = await response.text();
  let body = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { response, status: response.status, headers: response.headers, body, text };
}

// ---------- SQLite 直读（断言落库结构 / 隐私边界） ----------

/** 在 museum.db 上执行一次查询（只读语义；DB 不存在返回 null） */
export async function withDatabase(dataDir, fn) {
  const dbPath = path.join(dataDir, 'museum.db');
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch {
    return null;
  }
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

/** 读 scrolls 表（按写入顺序），还原为接近 v1 记录的形状（不含原始 clientId） */
export async function readRecords(dataDir) {
  return await withDatabase(dataDir, (db) => {
    const rows = db.prepare('SELECT * FROM scrolls ORDER BY rowid ASC').all();
    return rows.map((row) => ({
      v: 1,
      id: row.id,
      schemaVersion: row.schema_version,
      contentVersion: row.content_version,
      clientHash: row.client_hash,
      sceneId: row.scene_id,
      mood: row.mood,
      pre: row.pre_json ? JSON.parse(row.pre_json) : null,
      post: row.post_json ? JSON.parse(row.post_json) : null,
      ink: row.ink_json ? JSON.parse(row.ink_json) : null,
      image: {
        file: row.image_file,
        type: row.image_type,
        mime: row.image_mime,
        bytes: row.image_bytes,
        sha256: row.image_sha256
      },
      idemHash: row.idem_hash,
      reportId: row.report_id,
      consentStore: Boolean(row.consent_store),
      createdAt: row.created_at
    }));
  }) ?? [];
}

/** 读 reports 表 */
export async function readReports(dataDir) {
  return await withDatabase(dataDir, (db) => {
    return db.prepare('SELECT * FROM reports ORDER BY rowid ASC').all().map((row) => ({
      id: row.id,
      kind: row.kind,
      clientHash: row.client_hash,
      createdAt: row.created_at,
      generatedAt: row.generated_at,
      report: JSON.parse(row.report_json),
      safetyFlag: Boolean(row.safety_flag),
      safetyReasons: row.safety_reasons ? JSON.parse(row.safety_reasons) : [],
      consentStore: Boolean(row.consent_store),
      consentResearch: Boolean(row.consent_research),
      userNote: row.user_note,
      durationMs: row.duration_ms,
      contentVersion: row.content_version,
      reportVersion: row.report_version,
      schemaVersion: row.schema_version
    }));
  }) ?? [];
}

/** 读 safety_events 表 */
export async function readSafetyEvents(dataDir) {
  return await withDatabase(dataDir, (db) => {
    return db.prepare('SELECT * FROM safety_events ORDER BY id ASC').all().map((row) => ({
      id: Number(row.id),
      reportId: row.report_id,
      clientHash: row.client_hash,
      createdAt: row.created_at,
      reasons: JSON.parse(row.reasons_json),
      source: row.source
    }));
  }) ?? [];
}

/** 读 admin_audit 表 */
export async function readAudit(dataDir) {
  return await withDatabase(dataDir, (db) => {
    return db.prepare('SELECT * FROM admin_audit ORDER BY id ASC').all().map((row) => ({
      id: Number(row.id),
      createdAt: row.created_at,
      action: row.action,
      target: row.target,
      ipHash: row.ip_hash
    }));
  }) ?? [];
}

/** 读 schema_meta */
export async function readMeta(dataDir) {
  return await withDatabase(dataDir, (db) => {
    const rows = db.prepare('SELECT key, value FROM schema_meta').all();
    const out = {};
    for (const row of rows) out[row.key] = row.value;
    return out;
  }) ?? {};
}

/** 原始 DB 字节（扫描是否泄漏原文，如 clientId / 备注 / 关键词） */
export async function readDbBytes(dataDir) {
  const parts = [];
  for (const name of ['museum.db', 'museum.db-wal', 'museum.db-shm']) {
    try {
      parts.push(await readFile(path.join(dataDir, name)));
    } catch {
      /* 文件不存在则跳过 */
    }
  }
  return Buffer.concat(parts);
}

/** 读 dataDir/scrolls.jsonl（v1 迁移测试用；不存在返回 []） */
export async function readLegacyRaw(dataDir) {
  try {
    return await readFile(path.join(dataDir, 'scrolls.jsonl'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** 把坏行/迁移行追加进 scrolls.jsonl */
export async function appendRaw(dataDir, contents) {
  await writeFile(path.join(dataDir, 'scrolls.jsonl'), contents, { flag: 'a' });
}

/** 构造一条 v1 风格的 JSONL 记录（迁移测试用；不写图片文件） */
export function makeLegacyRecord(overrides = {}) {
  const id = overrides.id ?? crypto.randomUUID();
  const createdAt = overrides.createdAt ?? new Date(Date.now() - 60_000).toISOString();
  return {
    v: 1,
    id,
    schemaVersion: '1.0.0',
    contentVersion: '1.0.0',
    serverVersion: '1.0.0',
    clientId: 'im_legacyclient01',
    clientIdHash: crypto.createHash('sha256').update('im_legacyclient01').digest('hex').slice(0, 16),
    sceneId: overrides.sceneId ?? (CONTENT.scenes?.[0]?.id ?? 'spring'),
    mood: CONTENT.post?.moods?.[0]?.key ?? 'quiet',
    pre: { tight: 3, tired: 4, scattered: 2 },
    post: { tight: 2, tired: 3, scattered: 1, mood: CONTENT.post?.moods?.[0]?.key ?? 'quiet' },
    ink: { strokes: 8, stamps: 1, ms: 30000 },
    image: {
      file: `${id}.webp`,
      type: 'webp',
      mime: 'image/webp',
      bytes: 256,
      sha256: crypto.createHash('sha256').update(id).digest('hex')
    },
    idemHash: overrides.idemHash ?? `idem:${crypto.randomUUID()}`,
    payloadHash: crypto.randomUUID().replace(/-/g, ''),
    createdAt,
    ...overrides
  };
}

// ---------- v2 报告 / 管理端夹具 ----------

export function validScreeningPayload(overrides = {}) {
  return {
    phq9: [1, 2, 1, 2, 1, 0, 2, 1, 0],
    gad7: [1, 1, 2, 1, 0, 1, 1],
    sleep: 2,
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:03:00.000Z',
    durationMs: 180000,
    ...overrides
  };
}

/** 安全 flag 版本：PHQ-9 第 9 题 > 0 */
export function flaggedScreeningPayload(overrides = {}) {
  return validScreeningPayload({ phq9: [1, 2, 1, 2, 1, 0, 2, 1, 2], ...overrides });
}

export function validJourneyPayload(overrides = {}) {
  return {
    sceneId: CONTENT.scenes?.[0]?.id ?? 'spring',
    pre: { tight: 4, tired: 5, scattered: 3 },
    post: { tight: 3, tired: 3, scattered: 2 },
    emotionPre: 'tense',
    emotionPost: 'still',
    valence: 2,
    sleep: 2,
    ink: { strokes: 30, stamps: 3, ms: 240000 },
    lineAnswer: 'stay',
    mood: CONTENT.post?.moods?.[0]?.key ?? 'quiet',
    ...overrides
  };
}

export function screeningBody(overrides = {}) {
  return {
    kind: 'screening',
    clientId: CLIENT_A,
    payload: validScreeningPayload(),
    consent: { store: true, research: false },
    ...overrides
  };
}

export function journeyBody(overrides = {}) {
  return {
    kind: 'journey',
    clientId: CLIENT_A,
    payload: validJourneyPayload(),
    consent: { store: true, research: false },
    ...overrides
  };
}

/** POST JSON（自动带 content-type 与可选 X-Client-Id） */
export async function postJson(baseUrl, urlPath, body, headers = {}) {
  return await fetchJson(`${baseUrl}${urlPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
}

export function clientHeaders(clientId = CLIENT_A) {
  return { 'x-client-id': clientId };
}

/** 轮询等待条件成立（测试用；避免 sleep 猜测时间） */
export async function waitUntil(predicate, { timeoutMs = 2000, intervalMs = 10 } = {}) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

export function adminHeaders(token = TEST_ADMIN_TOKEN) {
  return { authorization: `Bearer ${token}` };
}
