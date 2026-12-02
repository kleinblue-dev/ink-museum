// 墨馆后端 · 存储层（v2.0：SQLite 权威存储；images/ 仍是文件）
// - 画卷：rows 在 museum.db/scrolls；图片仍是 DATA_DIR/images/<id>.<webp|png>（临时文件 + fsync + rename 原子写）
// - 报告：rows 在 museum.db/reports（report_json 为 js/assessment/report.js 的确定性产物）
// - 安全事件只记账（reasons 枚举），不存原文
// - v1 JSONL 一次性迁移见 db.mjs#importLegacyScrolls（保留原文件）
// - 对外仍保留 v1 store 的形状（toPublicRecord / toDetailRecord / list / stats），v1 API 响应兼容
import crypto from 'node:crypto';
import { statSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { openDatabase, importLegacyScrolls, clientHashOf } from './db.mjs';
import { DEV_CLIENT_HASH_PEPPER } from './config.mjs';
import { reportSummary } from './reports.mjs';

/** 安全事件原因白名单：只输出枚举形式，绝不输出原文 */
const SAFETY_REASON_PATTERN = /^[a-z0-9_]{1,64}$/i;

/** 图片实际类型（webp|png）——文件扩展名 / URL 扩展名都以此为准 */
export function imageTypeOf(record) {
  return record?.image?.type === 'png' ? 'png' : 'webp';
}

/** 单套语义：imageUrl 扩展名 = 图片实际字节类型（webp 正常路径即 SPEC 的 /image.webp） */
export function imageUrlFor(record) {
  return `/api/scrolls/${encodeURIComponent(record.id)}/image.${imageTypeOf(record)}`;
}

/** 列表项：只暴露公开字段（clientId 只给哈希前缀，且哈希已带 pepper） */
export function toPublicRecord(record) {
  const imageUrl = imageUrlFor(record);
  return {
    id: record.id,
    sceneId: record.sceneId,
    mood: record.mood ?? null,
    createdAt: record.createdAt,
    imageUrl,
    thumbUrl: imageUrl, // 零依赖后端不生成缩略图；缩略图 URL 暂等于原图 URL
    clientIdHash: typeof record.clientHash === 'string' ? record.clientHash.slice(0, 16) : null
  };
}

/** 详情：在公开字段之外附带量表与统计（不含原始 clientId） */
export function toDetailRecord(record) {
  return {
    ...toPublicRecord(record),
    schemaVersion: record.schemaVersion ?? null,
    contentVersion: record.contentVersion ?? null,
    pre: record.pre ?? null,
    post: record.post ?? null,
    ink: record.ink ?? null
  };
}

async function writeFileAtomic(targetPath, buffer) {
  const directory = path.dirname(targetPath);
  const tempPath = path.join(directory, `.tmp-${process.pid}-${crypto.randomBytes(8).toString('hex')}`);
  const handle = await fsp.open(tempPath, 'wx');
  try {
    await handle.writeFile(buffer);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fsp.rename(tempPath, targetPath);
  } catch (error) {
    await fsp.rm(tempPath, { force: true });
    throw error;
  }
}

function scrollRowToRecord(row) {
  return {
    id: row.id,
    createdAt: row.created_at,
    sceneId: row.scene_id,
    mood: row.mood,
    clientHash: row.client_hash,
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
    contentVersion: row.content_version,
    schemaVersion: row.schema_version,
    reportId: row.report_id ?? null,
    consentStore: Boolean(row.consent_store),
    idemHash: row.idem_hash ?? null
  };
}

function reportRowToRecord(row) {
  let report = null;
  try {
    report = JSON.parse(row.report_json);
  } catch {
    report = null;
  }
  let reasons = [];
  try {
    const parsed = row.safety_reasons ? JSON.parse(row.safety_reasons) : [];
    reasons = Array.isArray(parsed) ? parsed : [];
  } catch {
    reasons = [];
  }
  return {
    id: row.id,
    kind: row.kind,
    clientHash: row.client_hash,
    createdAt: row.created_at,
    generatedAt: row.generated_at,
    report,
    safetyFlag: Boolean(row.safety_flag),
    safetyReasons: reasons,
    consentStore: Boolean(row.consent_store),
    consentResearch: Boolean(row.consent_research),
    userNote: row.user_note ?? '',
    durationMs: row.duration_ms ?? null,
    contentVersion: row.content_version ?? null,
    reportVersion: row.report_version ?? null,
    schemaVersion: row.schema_version ?? null
  };
}

/** 报告对外 meta（不含 client_hash / 备注原文以外的隐私字段） */
export function toReportMeta(record) {
  return {
    id: record.id,
    kind: record.kind,
    createdAt: record.createdAt,
    generatedAt: record.generatedAt,
    safetyFlag: record.safetyFlag,
    safetyReasons: record.safetyReasons,
    consent: { store: record.consentStore, research: record.consentResearch },
    durationMs: record.durationMs,
    contentVersion: record.contentVersion,
    reportVersion: record.reportVersion,
    schemaVersion: record.schemaVersion
  };
}

/**
 * 打开/初始化数据目录（SQLite + images/），并尝试一次性迁移 v1 JSONL。
 * @param {{dataDir: string, logger?: Console, now?: () => number, pepper?: string, migrate?: boolean}} options
 */
export async function openStore({ dataDir, logger = console, now = Date.now, pepper = DEV_CLIENT_HASH_PEPPER, migrate = true } = {}) {
  const imagesDir = path.join(dataDir, 'images');
  await fsp.mkdir(imagesDir, { recursive: true });
  const database = await openDatabase({ dataDir, logger });
  const db = database.db;
  let migration = { attempted: false, imported: 0, skipped: 0, totalLines: 0 };
  if (migrate) {
    migration = await importLegacyScrolls({ db, dataDir, pepper, logger, now });
  }

  const stmt = {
    insertScroll: db.prepare(`
      INSERT INTO scrolls (
        id, created_at, scene_id, mood, client_hash, pre_json, post_json, ink_json,
        image_file, image_type, image_mime, image_sha256, image_bytes,
        content_version, schema_version, report_id, consent_store, idem_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    getScroll: db.prepare('SELECT * FROM scrolls WHERE id = ?'),
    getByIdem: db.prepare('SELECT * FROM scrolls WHERE idem_hash = ?'),
    countScrolls: db.prepare('SELECT COUNT(*) AS c FROM scrolls'),
    listScrolls: db.prepare('SELECT * FROM scrolls ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?'),
    listScrollsByScene: db.prepare('SELECT * FROM scrolls WHERE scene_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?'),
    countScrollsByScene: db.prepare('SELECT COUNT(*) AS c FROM scrolls WHERE scene_id = ?'),
    scrollStats: db.prepare('SELECT COUNT(*) AS total, MIN(created_at) AS first_at, MAX(created_at) AS last_at FROM scrolls'),
    scrollsByScene: db.prepare('SELECT scene_id, COUNT(*) AS c FROM scrolls GROUP BY scene_id ORDER BY scene_id'),
    scrollsByMood: db.prepare("SELECT mood, COUNT(*) AS c FROM scrolls WHERE mood IS NOT NULL AND mood <> '' GROUP BY mood ORDER BY mood"),
    scrollImageFile: db.prepare('SELECT image_file FROM scrolls WHERE id = ?'),
    insertReport: db.prepare(`
      INSERT INTO reports (
        id, kind, client_hash, created_at, generated_at, report_json, safety_flag, safety_reasons,
        consent_store, consent_research, user_note, duration_ms, content_version, report_version, schema_version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    getReport: db.prepare('SELECT * FROM reports WHERE id = ?'),
    listReportsByClient: db.prepare('SELECT * FROM reports WHERE client_hash = ? ORDER BY created_at DESC, rowid DESC LIMIT ?'),
    countReportsByClient: db.prepare('SELECT COUNT(*) AS c FROM reports WHERE client_hash = ?'),
    countScrollsByClient: db.prepare('SELECT COUNT(*) AS c FROM scrolls WHERE client_hash = ?'),
    countSafetyByClient: db.prepare('SELECT COUNT(*) AS c FROM safety_events WHERE client_hash = ?'),
    listScrollsByClient: db.prepare('SELECT * FROM scrolls WHERE client_hash = ? ORDER BY created_at DESC, rowid DESC LIMIT ?'),
    listSafetyEventsByClient: db.prepare('SELECT * FROM safety_events WHERE client_hash = ? ORDER BY created_at DESC, id DESC LIMIT ?'),
    listScreeningHistory: db.prepare("SELECT report_json, generated_at FROM reports WHERE client_hash = ? AND kind = 'screening' ORDER BY created_at DESC, rowid DESC LIMIT ?"),
    deleteReportsByClient: db.prepare('DELETE FROM reports WHERE client_hash = ?'),
    deleteScrollsByClient: db.prepare('DELETE FROM scrolls WHERE client_hash = ?'),
    deleteSafetyByClient: db.prepare('DELETE FROM safety_events WHERE client_hash = ? OR report_id IN (SELECT id FROM reports WHERE client_hash = ?)'),
    scrollFilesByClient: db.prepare('SELECT image_file FROM scrolls WHERE client_hash = ?'),
    insertSafety: db.prepare('INSERT INTO safety_events (report_id, client_hash, created_at, reasons_json, source) VALUES (?, ?, ?, ?, ?)'),
    countSafety: db.prepare('SELECT COUNT(*) AS c FROM safety_events'),
    countReports: db.prepare('SELECT COUNT(*) AS c FROM reports'),
    countAudit: db.prepare('SELECT COUNT(*) AS c FROM admin_audit'),
    countReportsByKind: db.prepare('SELECT kind, COUNT(*) AS c FROM reports GROUP BY kind'),
    countFlaggedReports: db.prepare('SELECT COUNT(*) AS c FROM reports WHERE safety_flag = 1'),
    countResearchReports: db.prepare('SELECT COUNT(*) AS c FROM reports WHERE consent_research = 1 AND consent_store = 1'),
    countClients: db.prepare("SELECT COUNT(*) AS c FROM (SELECT client_hash FROM scrolls UNION SELECT client_hash FROM reports)"),
    exportReports: db.prepare("SELECT * FROM reports WHERE consent_research = 1 AND consent_store = 1 AND (? IS NULL OR generated_at >= ?) AND (? IS NULL OR generated_at <= ?) ORDER BY generated_at ASC, rowid ASC"),
    purgeReportsBefore: db.prepare('DELETE FROM reports WHERE generated_at IS NOT NULL AND generated_at < ?'),
    insertAudit: db.prepare('INSERT INTO admin_audit (created_at, action, target, ip_hash) VALUES (?, ?, ?, ?)'),
    listAudit: db.prepare('SELECT * FROM admin_audit ORDER BY id DESC LIMIT ?'),
    deleteScreeningHistoryNotDeleted: db.prepare('SELECT 1')
  };

  /** 保存一条画卷：先原子写图片，再插 SQLite（失败回滚图片） */
  async function save({ record, imageBuffer }) {
    if (!record || typeof record.id !== 'string' || record.id.length === 0) throw new Error('save: record.id 缺失');
    if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) throw new Error('save: imageBuffer 缺失');
    if (stmt.getScroll.get(record.id)) throw new Error(`save: id 已存在 ${record.id}`);
    const fallbackFile = `${record.id}.${imageTypeOf(record)}`;
    const imageFile = typeof record.image?.file === 'string' && record.image.file.length > 0 ? record.image.file : fallbackFile;
    if (path.basename(imageFile) !== imageFile) throw new Error('save: image.file 非法');
    const imagePath = path.join(imagesDir, imageFile);
    await writeFileAtomic(imagePath, imageBuffer);
    try {
      stmt.insertScroll.run(
        record.id,
        record.createdAt,
        record.sceneId,
        record.mood ?? null,
        record.clientHash,
        JSON.stringify(record.pre ?? null),
        JSON.stringify(record.post ?? null),
        JSON.stringify(record.ink ?? null),
        imageFile,
        imageTypeOf(record),
        record.image?.mime ?? (imageTypeOf(record) === 'png' ? 'image/png' : 'image/webp'),
        record.image?.sha256 ?? '',
        Number.isInteger(record.image?.bytes) ? record.image.bytes : imageBuffer.length,
        record.contentVersion,
        record.schemaVersion,
        record.reportId ?? null,
        record.consentStore === false ? 0 : 1,
        record.idemHash ?? null
      );
    } catch (error) {
      await fsp.rm(imagePath, { force: true });
      throw error;
    }
    return get(record.id);
  }

  function get(id) {
    const row = stmt.getScroll.get(String(id));
    return row ? scrollRowToRecord(row) : undefined;
  }

  function findByIdem(idemHash) {
    if (typeof idemHash !== 'string' || idemHash.length === 0) return undefined;
    const row = stmt.getByIdem.get(idemHash);
    return row ? scrollRowToRecord(row) : undefined;
  }

  async function readImage(id) {
    const record = get(id);
    if (!record) return null;
    const file = typeof record.image?.file === 'string' && record.image.file.length > 0
      ? record.image.file
      : `${id}.${imageTypeOf(record)}`;
    const imagePath = path.join(imagesDir, path.basename(file));
    try {
      return await fsp.readFile(imagePath);
    } catch (error) {
      if (error && error.code === 'ENOENT') return null;
      throw error;
    }
  }

  /** 按保存时间倒序（同毫秒按写入顺序倒序）；offset 分页 */
  function list({ limit = 24, sceneId = null, offset = 0 } = {}) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 24, 1000));
    const safeOffset = Math.max(0, Number(offset) || 0);
    const rows = sceneId === null
      ? stmt.listScrolls.all(safeLimit, safeOffset)
      : stmt.listScrollsByScene.all(String(sceneId), safeLimit, safeOffset);
    const total = sceneId === null
      ? Number(stmt.countScrolls.get().c)
      : Number(stmt.countScrollsByScene.get(String(sceneId)).c);
    const items = rows.map(scrollRowToRecord);
    const nextOffset = safeOffset + items.length < total ? safeOffset + items.length : null;
    return { items, total, nextOffset };
  }

  function stats() {
    const base = stmt.scrollStats.get();
    const byScene = {};
    for (const row of stmt.scrollsByScene.all()) byScene[row.scene_id] = Number(row.c);
    const byMood = {};
    for (const row of stmt.scrollsByMood.all()) byMood[row.mood] = Number(row.c);
    const badLines = Number(database.getMeta('migration_bad_lines') ?? 0);
    return {
      total: Number(base.total),
      byScene,
      byMood,
      firstCreatedAt: base.first_at ?? null,
      lastCreatedAt: base.last_at ?? null,
      badLines
    };
  }

  /** 报告落库（report 由 js/assessment/report.js 生成，服务端不重算） */
  function saveReport({ record }) {
    stmt.insertReport.run(
      record.id,
      record.kind,
      record.clientHash,
      record.createdAt,
      record.generatedAt ?? null,
      JSON.stringify(record.report),
      record.report?.safety?.flag ? 1 : 0,
      JSON.stringify(record.report?.safety?.reasons ?? []),
      record.consentStore ? 1 : 0,
      record.consentResearch ? 1 : 0,
      typeof record.userNote === 'string' ? record.userNote : '',
      Number.isInteger(record.durationMs) ? record.durationMs : null,
      record.contentVersion ?? null,
      record.reportVersion ?? null,
      record.schemaVersion ?? null
    );
    return getReport(record.id);
  }

  function getReport(id) {
    const row = stmt.getReport.get(String(id));
    return row ? reportRowToRecord(row) : undefined;
  }

  function listReportsByClient(clientHash, limit = 20) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 20, 200));
    return stmt.listReportsByClient.all(String(clientHash), safeLimit).map(reportRowToRecord);
  }

  function countReportsByClient(clientHash) {
    return Number(stmt.countReportsByClient.get(String(clientHash)).c);
  }

  /** 历史趋势输入：该 client 既往 screening 报告摘要（新→旧；只含 phq9/gad7/generatedAt） */
  function listScreeningHistory(clientHash, limit = 12) {
    const rows = stmt.listScreeningHistory.all(String(clientHash), Math.max(1, Math.min(Number(limit) || 12, 50)));
    const out = [];
    for (const row of rows) {
      try {
        const report = JSON.parse(row.report_json);
        const phq9 = report?.scales?.phq9?.total;
        const gad7 = report?.scales?.gad7?.total;
        if (Number.isFinite(phq9) && Number.isFinite(gad7)) {
          out.push({ phq9, gad7, generatedAt: report.generatedAt ?? row.generated_at ?? null });
        }
      } catch {
        /* 坏 JSON 跳过 */
      }
    }
    return out;
  }

  /** 删除某 client 的全部关联数据（reports + scrolls + safety_events + 图片文件） */
  async function deleteClientData(clientHash) {
    const files = stmt.scrollFilesByClient.all(String(clientHash)).map((row) => row.image_file).filter((file) => typeof file === 'string' && path.basename(file) === file);
    let deleted = { reports: 0, scrolls: 0, safetyEvents: 0 };
    db.exec('BEGIN');
    try {
      deleted.safetyEvents = Number(stmt.deleteSafetyByClient.run(String(clientHash), String(clientHash)).changes);
      deleted.reports = Number(stmt.deleteReportsByClient.run(String(clientHash)).changes);
      deleted.scrolls = Number(stmt.deleteScrollsByClient.run(String(clientHash)).changes);
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw error;
    }
    for (const file of files) {
      await fsp.rm(path.join(imagesDir, file), { force: true });
    }
    return deleted;
  }

  function insertSafetyEvent({ reportId = null, clientHash = null, createdAt, reasons = [], source = 'report' }) {
    const result = stmt.insertSafety.run(
      reportId,
      clientHash,
      createdAt,
      JSON.stringify(Array.isArray(reasons) ? reasons : []),
      source
    );
    return { id: Number(result.lastInsertRowid), reportId, createdAt, reasons, source };
  }

  /** 管理端统计（无 PII：只有计数） */
  function adminStats() {
    const byKind = {};
    for (const row of stmt.countReportsByKind.all()) byKind[row.kind] = Number(row.c);
    return {
      scrolls: Number(stmt.countScrolls.get().c),
      reports: Number(stmt.countReports.get().c),
      screeningReports: byKind.screening ?? 0,
      journeyReports: byKind.journey ?? 0,
      safetyEvents: Number(stmt.countSafety.get().c),
      safetyFlaggedReports: Number(stmt.countFlaggedReports.get().c),
      researchConsents: Number(stmt.countResearchReports.get().c),
      sessions: Number(stmt.countClients.get().c)
    };
  }

  /** 管理端导出：仅 consent_research=1 且 consent_store=1 的去标识报告 */
  function exportReports({ since = null, until = null } = {}) {
    const rows = stmt.exportReports.all(since, since, until, until);
    return rows.map(reportRowToRecord);
  }

  function purgeReportsBefore(beforeIso) {
    const result = stmt.purgeReportsBefore.run(String(beforeIso));
    return Number(result.changes);
  }

  function insertAudit({ createdAt, action, target = null, ipHash = null }) {
    const result = stmt.insertAudit.run(createdAt, action, target, ipHash);
    return { id: Number(result.lastInsertRowid), createdAt, action, target, ipHash };
  }

  function listAudit(limit = 20) {
    return stmt.listAudit.all(Math.max(1, Math.min(Number(limit) || 20, 200))).map((row) => ({
      id: Number(row.id),
      createdAt: row.created_at,
      action: row.action,
      target: row.target,
      ipHash: row.ip_hash
    }));
  }

  /** 深检探库：同步 SELECT 1；上界由 busy_timeout 决定（node:sqlite 无语句级超时） */
  function ping() {
    const startedAt = Date.now();
    try {
      db.prepare('SELECT 1 AS ok FROM schema_meta LIMIT 1').get();
      return { ok: true, ms: Date.now() - startedAt };
    } catch (error) {
      return { ok: false, reason: typeof error?.code === 'string' ? error.code : 'db_unavailable' };
    }
  }

  /** 深检用库体积与计数（只有数值，不含 PII） */
  function dbStats() {
    const safeStat = (file) => {
      try {
        return Number(statSync(file).size);
      } catch {
        return 0;
      }
    };
    return {
      sizeBytes: safeStat(database.dbPath),
      walBytes: safeStat(`${database.dbPath}-wal`),
      reports: Number(stmt.countReports.get().c),
      scrolls: Number(stmt.countScrolls.get().c),
      safetyEvents: Number(stmt.countSafety.get().c),
      auditEvents: Number(stmt.countAudit.get().c)
    };
  }

  function countScrollsByClient(clientHash) {
    return Number(stmt.countScrollsByClient.get(String(clientHash)).c);
  }

  function countSafetyByClient(clientHash) {
    return Number(stmt.countSafetyByClient.get(String(clientHash)).c);
  }

  function listScrollsByClient(clientHash, limit = 200) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 200, 1000));
    return stmt.listScrollsByClient.all(String(clientHash), safeLimit).map((row) => {
      const record = scrollRowToRecord(row);
      const detail = toDetailRecord(record);
      const { clientIdHash, ...rest } = detail;
      void clientIdHash;
      return {
        ...rest,
        image: {
          type: record.image?.type ?? 'webp',
          mime: record.image?.mime ?? 'image/webp',
          bytes: Number(record.image?.bytes ?? 0),
          sha256: record.image?.sha256 ?? ''
        },
        imageUrl: imageUrlFor(record)
      };
    });
  }

  function listSafetyEventsByClient(clientHash, limit = 200) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 200, 1000));
    return stmt.listSafetyEventsByClient.all(String(clientHash), safeLimit).map((row) => ({
      createdAt: row.created_at,
      reasons: parseSafetyReasons(row.reasons_json),
      source: row.source ?? 'report'
    }));
  }

  /** 白名单 SQL 片段：值一律 ? 绑定，杜绝注入 */
  function buildFilter({ since = null, until = null, column = 'created_at' } = {}) {
    const safeColumn = ['created_at', 'generated_at'].includes(column) ? column : 'created_at';
    const clauses = [];
    const values = [];
    if (since !== null && since !== undefined) {
      clauses.push(`${safeColumn} >= ?`);
      values.push(String(since));
    }
    if (until !== null && until !== undefined) {
      clauses.push(`${safeColumn} <= ?`);
      values.push(String(until));
    }
    return { where: clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '', values };
  }

  function parseSafetyReasons(raw) {
    try {
      const parsed = typeof raw === 'string' && raw.length > 0 ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter((item) => typeof item === 'string' && SAFETY_REASON_PATTERN.test(item)).slice(0, 20)
        : [];
    } catch {
      return [];
    }
  }

  /** 管理只读：安全事件分页（去标识，仅枚举原因） */
  function listSafetyEventsPage({ since = null, until = null, source = null, limit = 50, offset = 0 } = {}) {
    const filter = buildFilter({ since, until, column: 'created_at' });
    const sourceClause = source === 'report' || source === 'agent' ? ' AND source = ?' : '';
    const where = filter.where === ''
      ? (sourceClause.length > 0 ? ` WHERE 1=1${sourceClause}` : '')
      : `${filter.where}${sourceClause}`;
    const values = [...filter.values];
    if (sourceClause.length > 0) values.push(source);
    const total = Number(db.prepare(`SELECT COUNT(*) AS c FROM safety_events${where}`).get(...values).c);
    const rows = db.prepare(`SELECT * FROM safety_events${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...values, limit, offset);
    return {
      total,
      items: rows.map((row) => ({
        id: Number(row.id),
        createdAt: row.created_at,
        source: row.source ?? 'report',
        reasons: parseSafetyReasons(row.reasons_json),
        reportId: row.report_id ?? null
      }))
    };
  }

  /** 管理只读：审计分页（只给 ipHash 前 8 位） */
  function listAuditPage({ limit = 50, offset = 0, action = null } = {}) {
    const where = typeof action === 'string' && action.length > 0 ? ' WHERE action = ?' : '';
    const values = where.length > 0 ? [action] : [];
    const total = Number(db.prepare(`SELECT COUNT(*) AS c FROM admin_audit${where}`).get(...values).c);
    const rows = db.prepare(`SELECT * FROM admin_audit${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...values, limit, offset);
    return {
      total,
      items: rows.map((row) => ({
        id: Number(row.id),
        createdAt: row.created_at,
        action: row.action,
        target: row.target ?? null,
        ipHashPrefix: typeof row.ip_hash === 'string' ? row.ip_hash.slice(0, 8) : null
      }))
    };
  }

  /** 管理只读：报告分页（不输出 client_hash / user_note / report_json） */
  function listReportsAdminPage({ since = null, until = null, kind = null, safety = null, limit = 50, offset = 0 } = {}) {
    const filter = buildFilter({ since, until, column: 'generated_at' });
    const clauses = filter.where === '' ? [] : [filter.where.slice(7)];
    const values = [...filter.values];
    if (kind === 'screening' || kind === 'journey') {
      clauses.push('kind = ?');
      values.push(kind);
    }
    if (safety === 0 || safety === 1) {
      clauses.push('safety_flag = ?');
      values.push(safety);
    }
    const where = clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '';
    const total = Number(db.prepare(`SELECT COUNT(*) AS c FROM reports${where}`).get(...values).c);
    const rows = db.prepare(`SELECT * FROM reports${where} ORDER BY generated_at DESC, rowid DESC LIMIT ? OFFSET ?`)
      .all(...values, limit, offset);
    const items = [];
    for (const row of rows) {
      const record = reportRowToRecord(row);
      const summary = reportSummary(record.report);
      if (summary === null) continue;
      items.push({
        ...summary,
        consentStore: record.consentStore,
        consentResearch: record.consentResearch
      });
    }
    return { total, items };
  }

  async function flush() {
    /* node:sqlite 同步写；WAL 由 SQLite 保证，checkpoint 在 close 时做 */
  }

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    database.close();
  }

  const countRow = stmt.countScrolls.get();
  return {
    dataDir,
    dbPath: database.dbPath,
    imagesDir,
    db,
    database,
    migration,
    save,
    get,
    readImage,
    findByIdem,
    list,
    stats,
    saveReport,
    getReport,
    listReportsByClient,
    countReportsByClient,
    countScrollsByClient,
    countSafetyByClient,
    listScrollsByClient,
    listSafetyEventsByClient,
    listSafetyEventsPage,
    listReportsAdminPage,
    listAuditPage,
    ping,
    dbStats,
    listScreeningHistory,
    deleteClientData,
    insertSafetyEvent,
    adminStats,
    exportReports,
    purgeReportsBefore,
    insertAudit,
    listAudit,
    clientHashOf: (clientId) => clientHashOf(pepper, clientId),
    getMeta: database.getMeta,
    setMeta: database.setMeta,
    getAllMeta: database.getAllMeta,
    backupTo: database.backupTo,
    checkpoint: database.checkpoint,
    flush,
    close,
    size: () => Number(countRow.c),
    badLines: () => Number(database.getMeta('migration_bad_lines') ?? 0),
    loadedLines: () => Number(database.getMeta('legacy_lines_total') ?? 0)
  };
}