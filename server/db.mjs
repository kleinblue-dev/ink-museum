// 墨馆后端 · SQLite 存储底座（node:sqlite，零 npm 依赖，Node >= 22.5）
// 职责：打开 DATA_DIR/museum.db、WAL/外键/busy_timeout、user_version 迁移、
//       表结构（scrolls / reports / safety_events / admin_audit / schema_meta）、
//       schema_meta 读写、VACUUM INTO 备份、checkpoint+优雅关闭、
//       v1 JSONL（server/data/scrolls.jsonl）→ SQLite 一次性迁移（保留原文件）。
// 隐私：只存 client_hash = sha256(pepper + clientId) 前 32 hex，数据库里不出现原始 clientId。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const DB_FILE_NAME = 'museum.db';
/** user_version：1 = v2.0.0 初版表结构 */
export const DB_SCHEMA_VERSION = 1;
export const LEGACY_JSONL_NAME = 'scrolls.jsonl';

const CLIENT_HASH_HEX_LENGTH = 32;

/** 通用 sha256 hex */
export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/** clientId → client_hash（前 32 hex；数据库不存原始 clientId） */
export function clientHashOf(pepper, clientId) {
  return sha256Hex(`${pepper}${clientId}`).slice(0, CLIENT_HASH_HEX_LENGTH);
}

/** IP → ip_hash（管理审计用；不存 IP 原文） */
export function ipHashOf(pepper, ip) {
  return sha256Hex(`ip:${pepper}:${ip}`).slice(0, CLIENT_HASH_HEX_LENGTH);
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scrolls (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  mood TEXT,
  client_hash TEXT NOT NULL,
  pre_json TEXT NOT NULL,
  post_json TEXT NOT NULL,
  ink_json TEXT NOT NULL,
  image_file TEXT NOT NULL,
  image_type TEXT NOT NULL,
  image_mime TEXT NOT NULL,
  image_sha256 TEXT NOT NULL,
  image_bytes INTEGER NOT NULL,
  content_version TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  report_id TEXT,
  consent_store INTEGER NOT NULL DEFAULT 1,
  idem_hash TEXT UNIQUE
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('screening', 'journey')),
  client_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  generated_at TEXT,
  report_json TEXT NOT NULL,
  safety_flag INTEGER NOT NULL DEFAULT 0,
  safety_reasons TEXT,
  consent_store INTEGER NOT NULL DEFAULT 1,
  consent_research INTEGER NOT NULL DEFAULT 0,
  user_note TEXT,
  duration_ms INTEGER,
  content_version TEXT,
  report_version TEXT,
  schema_version TEXT
);

CREATE TABLE IF NOT EXISTS safety_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id TEXT,
  client_hash TEXT,
  created_at TEXT,
  reasons_json TEXT,
  source TEXT
);

CREATE TABLE IF NOT EXISTS admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT,
  action TEXT,
  target TEXT,
  ip_hash TEXT
);
`;

const INDEX_SQL = `
CREATE INDEX IF NOT EXISTS idx_scrolls_created ON scrolls (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scrolls_client ON scrolls (client_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scrolls_scene ON scrolls (scene_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_client ON reports (client_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_generated ON reports (generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_research ON reports (consent_research, consent_store, generated_at);
CREATE INDEX IF NOT EXISTS idx_safety_created ON safety_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit (created_at DESC);
`;

/**
 * 运行迁移（PRAGMA user_version）。新建库从 0 → DB_SCHEMA_VERSION。
 * @param {DatabaseSync} db
 * @param {{logger?: Console}} [options]
 */
export function migrate(db, { logger = console } = {}) {
  const row = db.prepare('PRAGMA user_version').get();
  const version = Number(row?.user_version ?? 0);
  if (!Number.isInteger(version) || version < 0) throw new Error(`museum.db user_version 异常：${row?.user_version}`);
  if (version > DB_SCHEMA_VERSION) {
    throw new Error(`museum.db 版本 ${version} 高于本代码支持的 ${DB_SCHEMA_VERSION}，请升级后端后再启动`);
  }
  if (version === DB_SCHEMA_VERSION) return version;

  db.exec('BEGIN');
  try {
    if (version < 1) {
      db.exec(SCHEMA_SQL);
      db.exec(INDEX_SQL);
    }
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw error;
  }
  db.exec(`PRAGMA user_version = ${DB_SCHEMA_VERSION}`);
  logger?.log?.(`[ink-museum] SQLite 迁移完成：user_version ${version} → ${DB_SCHEMA_VERSION}`);
  return DB_SCHEMA_VERSION;
}

/**
 * 打开数据库（同步 API；单进程内串行）。目录不存在会自动创建。
 * @param {{dataDir: string, logger?: Console}} options
 */
export async function openDatabase({ dataDir, logger = console }) {
  await fsp.mkdir(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, DB_FILE_NAME);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = NORMAL');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');
    migrate(db, { logger });
  } catch (error) {
    try {
      db.close();
    } catch {
      /* ignore */
    }
    throw error;
  }

  let closed = false;

  function getMeta(key) {
    const row = db.prepare('SELECT value FROM schema_meta WHERE key = ?').get(key);
    return row ? row.value : null;
  }

  function setMeta(key, value) {
    db.prepare('INSERT INTO schema_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(String(key), String(value));
  }

  function getAllMeta() {
    const rows = db.prepare('SELECT key, value FROM schema_meta ORDER BY key').all();
    const out = {};
    for (const row of rows) out[row.key] = row.value;
    return out;
  }

  function checkpoint() {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      /* checkpoint 失败不应影响退出 */
    }
  }

  /** VACUUM INTO 备份（目标文件必须不存在） */
  function backupTo(targetPath) {
    const resolved = path.resolve(String(targetPath));
    if (fs.existsSync(resolved)) throw new Error(`备份目标已存在：${resolved}`);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    db.exec(`VACUUM INTO '${resolved.replace(/'/g, "''")}'`);
    return resolved;
  }

  function close() {
    if (closed) return;
    closed = true;
    checkpoint();
    db.close();
  }

  return { db, dbPath, dataDir, getMeta, setMeta, getAllMeta, checkpoint, backupTo, close, get closed() { return closed; } };
}

/** v1 记录的最小字段校验（迁移时用于识别坏行） */
function isValidLegacyRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  if (typeof record.id !== 'string' || record.id.length === 0 || record.id.length > 128) return false;
  if (!/^[A-Za-z0-9-]+$/.test(record.id)) return false;
  if (typeof record.sceneId !== 'string' || record.sceneId.length === 0) return false;
  if (typeof record.createdAt !== 'string' || record.createdAt.length === 0) return false;
  if (!Number.isFinite(Date.parse(record.createdAt))) return false;
  if (!record.image || typeof record.image !== 'object') return false;
  if (record.image.type !== 'webp' && record.image.type !== 'png') return false;
  if (typeof record.image.file === 'string' && path.basename(record.image.file) !== record.image.file) return false;
  return true;
}

function legacyImageFile(record) {
  if (typeof record.image?.file === 'string' && record.image.file.length > 0) return record.image.file;
  return `${record.id}.${record.image.type}`;
}

/**
 * v1 JSONL → SQLite 一次性迁移。保留原文件（只读）。
 * 幂等：schema_meta.migration_done=1 或 scrolls 已有记录时直接跳过。
 * @param {{db: import('node:sqlite').DatabaseSync, dataDir: string, pepper: string, logger?: Console, now?: () => number}} options
 */
export async function importLegacyScrolls({ db, dataDir, pepper, logger = console, now = () => Date.now() }) {
  const sourcePath = path.join(dataDir, LEGACY_JSONL_NAME);
  const already = db.prepare("SELECT value FROM schema_meta WHERE key = 'migration_done'").get();
  const countRow = db.prepare('SELECT COUNT(*) AS c FROM scrolls').get();
  if (already || Number(countRow?.c ?? 0) > 0) {
    return { attempted: false, imported: 0, skipped: 0, totalLines: 0, sourcePath };
  }
  let text;
  try {
    text = await fsp.readFile(sourcePath, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return { attempted: false, imported: 0, skipped: 0, totalLines: 0, sourcePath };
    throw error;
  }

  const lines = text.split('\n');
  let totalLines = 0;
  let imported = 0;
  let skipped = 0;
  const skippedReasons = [];
  const insert = db.prepare(`
    INSERT OR IGNORE INTO scrolls (
      id, created_at, scene_id, mood, client_hash, pre_json, post_json, ink_json,
      image_file, image_type, image_mime, image_sha256, image_bytes,
      content_version, schema_version, report_id, consent_store, idem_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line.length === 0) continue;
      totalLines += 1;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        skipped += 1;
        skippedReasons.push('invalid_json');
        continue;
      }
      if (!isValidLegacyRecord(record)) {
        skipped += 1;
        skippedReasons.push('invalid_record');
        continue;
      }
      const clientId = typeof record.clientId === 'string' && record.clientId.length > 0 ? record.clientId : null;
      const clientHash = clientId ? clientHashOf(pepper, clientId) : sha256Hex(`legacy:${record.id}`).slice(0, CLIENT_HASH_HEX_LENGTH);
      const image = record.image || {};
      const idemHash = typeof record.idemHash === 'string' && record.idemHash.length > 0 ? record.idemHash : null;
      const result = insert.run(
        record.id,
        String(record.createdAt),
        String(record.sceneId),
        typeof record.mood === 'string' ? record.mood : (typeof record.post?.mood === 'string' ? record.post.mood : null),
        clientHash,
        JSON.stringify(record.pre ?? null),
        JSON.stringify(record.post ?? null),
        JSON.stringify(record.ink ?? null),
        legacyImageFile(record),
        image.type,
        typeof image.mime === 'string' ? image.mime : `image/${image.type}`,
        typeof image.sha256 === 'string' ? image.sha256 : '',
        Number.isInteger(image.bytes) ? image.bytes : 0,
        typeof record.contentVersion === 'string' ? record.contentVersion : '1.0.0',
        typeof record.schemaVersion === 'string' ? record.schemaVersion : '1.0.0',
        null,
        1,
        idemHash
      );
      if (Number(result.changes) > 0) imported += 1;
      else {
        skipped += 1;
        skippedReasons.push('duplicate');
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw error;
  }

  const putMeta = db.prepare('INSERT INTO schema_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  putMeta.run('migration_done', '1');
  putMeta.run('migration_source', LEGACY_JSONL_NAME);
  putMeta.run('migration_at', new Date(now()).toISOString());
  putMeta.run('migrated_scrolls', String(imported));
  putMeta.run('migration_bad_lines', String(skipped));
  putMeta.run('legacy_lines_total', String(totalLines));

  const summary = { attempted: true, imported, skipped, totalLines, sourcePath, skippedReasons };
  if (imported > 0 || skipped > 0) {
    logger?.log?.(`[ink-museum] v1 JSONL 迁移：导入 ${imported} 条，跳过 ${skipped} 条（原文件保留：${sourcePath}）`);
    if (skipped > 0) logger?.warn?.(`[ink-museum] 迁移跳过原因：${[...new Set(skippedReasons)].join(', ')}`);
  }
  return summary;
}