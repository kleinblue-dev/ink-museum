// 墨馆后端 · v2 路由（报告 / 历史 / 导出 / 删除 / 管理 / 墨侍）
// 约定：所有响应 JSON；错误 {error:{code,message}}；新接口除注明外都要 X-Client-Id；
//       报告只由 server/reports.mjs（进而 js/assessment/*）生成；管理端 ADMIN_TOKEN 空时一律 404。
import {
  HttpError,
  sendJson,
  sendError,
  sendAttachment,
  readJsonBody,
  clientIp
} from './http-util.mjs';
import { CLIENT_ID_RE, assertMaxDepth, isPlainObject } from './validate.mjs';
import {
  validateReportRequest,
  buildReport,
  makeReportRecord,
  newReportId,
  reportSummary,
  flattenReportForCsv,
  canonicalIso
} from './reports.mjs';
import { toReportMeta } from './store.mjs';
import { normalizeMessages } from './agent-bridge.mjs';

const REPORT_ID_PATTERN = /^[A-Za-z0-9-]{4,80}$/;
const REPORT_ID_ROUTE = /^\/api\/reports\/([^/]+)$/;
const REPORT_EXPORT_ROUTE = /^\/api\/reports\/([^/]+)\/export$/;
const EXPORT_FORMATS = new Set(['json', 'csv']);
const ADMIN_EXPORT_FORMATS = new Set(['jsonl', 'csv']);
const AGENT_CONTEXT_KEYS = new Set(['step', 'emotion', 'reportId', 'item9', 'valence', 'sleep']);

function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** 研究导出的固定列（与 flattenReportForCsv 的键顺序一致；空结果也输出表头） */
export const ADMIN_EXPORT_COLUMNS = Object.freeze([
  'report_id', 'kind', 'generated_at', 'phq9_total', 'gad7_total', 'safety_flag', 'advice_tier',
  'emotion_pre', 'emotion_post', 'scene_id', 'ink_strokes', 'ink_stamps', 'ink_ms'
]);

/** 对象数组 → CSV（UTF-8 BOM + CRLF；空结果也输出表头） */
export function rowsToCsv(rows, columns = null) {
  const list = Array.isArray(rows) ? rows : [];
  const headers = columns ?? (list.length > 0 ? Object.keys(list[0]) : []);
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of list) lines.push(headers.map((header) => csvEscape(row[header])).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/** 对象数组 → JSONL（每行一个对象；无 BOM） */
export function rowsToJsonl(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  return rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
}

function readHeaderValue(req, name) {
  const raw = req.headers[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' ? value : null;
}

function decodeReportId(raw) {
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return REPORT_ID_PATTERN.test(decoded) ? decoded : null;
}

function parseLimitParam(raw, fallback, max) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(String(raw))) throw new HttpError(400, 'invalid_limit', 'limit 必须是正整数');
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1) throw new HttpError(400, 'invalid_limit', 'limit 必须是正整数');
  return Math.min(limit, max);
}

function readIsoParam(searchParams, name) {
  const raw = searchParams.get(name);
  if (raw === null || raw === '') return null;
  const iso = canonicalIso(raw);
  if (iso === null) throw new HttpError(400, 'invalid_time', `${name} 必须是合法 ISO 时间`);
  return iso;
}

/** agent context：白名单键 + 类型校验（防注入/深度炸弹） */
function readAgentContext(value) {
  if (value === undefined || value === null) return {};
  if (!isPlainObject(value)) throw new HttpError(400, 'invalid_context', 'context 必须是对象');
  const context = {};
  for (const key of Object.keys(value)) {
    if (!AGENT_CONTEXT_KEYS.has(key)) continue;
    const item = value[key];
    if (key === 'item9') {
      if (typeof item !== 'boolean') throw new HttpError(400, 'invalid_context', 'context.item9 必须是布尔值');
      context.item9 = item;
    } else if (key === 'valence' || key === 'sleep') {
      if (!Number.isInteger(item) || item < 1 || item > 3) throw new HttpError(400, 'invalid_context', `context.${key} 必须是 1..3 的整数`);
      context[key] = item;
    } else {
      if (typeof item !== 'string' || item.length > 64) throw new HttpError(400, 'invalid_context', `context.${key} 必须是 ≤64 字符的字符串`);
      context[key] = item;
    }
  }
  return context;
}

/**
 * 创建 v2 路由表。
 * @param {{config: any, store: any, limiters: any, logger?: Console, now?: () => number, agent: any}} options
 */
export function createV2Routes({ config, store, limiters, logger = console, now = Date.now, agent, adminAuth, metrics = null }) {
  const nowIso = () => new Date(now()).toISOString();

  function gate(limiter, req, res) {
    const result = limiter.consume(clientIp(req, config.trustProxy), now());
    if (result.allowed) return true;
    res.__bucket = limiter.name ?? '?';
    logger?.warn?.({ event: 'ratelimit.blocked', bucket: res.__bucket, rid: req.requestId ?? null, retryAfterSec: result.retryAfterSec });
    metrics?.recordRateLimit?.(res.__bucket);
    sendError(req, res, 429, 'rate_limited', `请求太频繁，请 ${result.retryAfterSec} 秒后再试`, {
      'Retry-After': String(result.retryAfterSec)
    });
    return false;
  }

  function notAllowed(req, res, allow) {
    sendError(req, res, 405, 'method_not_allowed', '不支持的请求方法', { Allow: allow.join(', ') });
    return true;
  }

  function clientIdFromHeader(req, { required = false } = {}) {
    const value = readHeaderValue(req, 'x-client-id');
    if (value === null || value.trim().length === 0) {
      if (required) throw new HttpError(400, 'invalid_client_id', '缺少 X-Client-Id 请求头（im_[a-z0-9]{8,32}）');
      return null;
    }
    const text = value.trim();
    if (!CLIENT_ID_RE.test(text)) throw new HttpError(400, 'invalid_client_id', 'X-Client-Id 必须匹配 im_[a-z0-9]{8,32}');
    return text;
  }

  async function createReport(req, res) {
    const body = await readJsonBody(req, { limit: config.maxReportBodyBytes });
    assertMaxDepth(body, config.maxNestedDepth);
    const headerClientId = clientIdFromHeader(req, { required: false });
    const normalized = validateReportRequest(body, {
      headerClientId,
      maxNestedDepth: config.maxNestedDepth,
      consentVersion: config.consentVersion,
      now
    });
    const clientHash = store.clientHashOf(normalized.clientId);
    const createdAt = nowIso();
    const generatedAt = normalized.generatedAt ?? createdAt;
    const reportId = normalized.consent.store ? newReportId() : null;
    const history = normalized.kind === 'screening' ? store.listScreeningHistory(clientHash, 12) : [];
    const built = buildReport({
      kind: normalized.kind,
      payload: normalized.payload,
      generatedAt,
      reportId,
      history,
      emotion: normalized.emotion,
      note: normalized.note
    });

    if (!normalized.consent.store) {
      // 未同意存储：只算不存（连安全计数也不落，隐私优先）
      return sendJson(req, res, 200, { id: null, stored: false, report: built.report });
    }

    const record = makeReportRecord({
      report: built.report,
      kind: normalized.kind,
      clientHash,
      consent: normalized.consent,
      note: built.note ?? normalized.note,
      durationMs: built.durationMs,
      createdAt
    });
    store.saveReport({ record });
    if (built.safetyReasons.length > 0) {
      store.insertSafetyEvent({
        reportId,
        clientHash,
        createdAt,
        reasons: built.safetyReasons,
        source: 'report'
      });
      logger?.info?.({ event: 'safety.event', source: 'report', reasons: built.safetyReasons, reportId, rid: req.requestId ?? null });
    }
    return sendJson(req, res, 201, { id: reportId, stored: true, report: built.report });
  }

  function listReports(req, res, url) {
    const clientId = clientIdFromHeader(req, { required: true });
    const clientHash = store.clientHashOf(clientId);
    const limit = parseLimitParam(url.searchParams.get('limit'), config.defaultReportsLimit, config.maxReportsLimit);
    const records = store.listReportsByClient(clientHash, limit);
    const items = records.map((record) => reportSummary(record.report)).filter((item) => item !== null);
    return sendJson(req, res, 200, { items, total: store.countReportsByClient(clientHash) });
  }

  function getReportById(req, res, rawId) {
    const clientId = clientIdFromHeader(req, { required: true });
    const clientHash = store.clientHashOf(clientId);
    const id = decodeReportId(rawId);
    const record = id === null ? undefined : store.getReport(id);
    if (!record || record.clientHash !== clientHash) {
      throw new HttpError(404, 'report_not_found', '报告不存在');
    }
    return sendJson(req, res, 200, { report: record.report, meta: toReportMeta(record) });
  }

  function exportReport(req, res, url, rawId) {
    const id = decodeReportId(rawId);
    if (id === null) throw new HttpError(404, 'report_not_found', '报告不存在');
    const format = String(url.searchParams.get('format') ?? 'json').toLowerCase();
    if (!EXPORT_FORMATS.has(format)) throw new HttpError(400, 'invalid_format', 'format 只能是 json|csv');
    const state = adminAuth.adminState(req);
    if (state === 'invalid') throw new HttpError(401, 'unauthorized', '管理令牌无效');
    const record = store.getReport(id);
    if (state === 'ok') {
      if (!record) throw new HttpError(404, 'report_not_found', '报告不存在');
    } else {
      const clientId = clientIdFromHeader(req, { required: true });
      const clientHash = store.clientHashOf(clientId);
      if (!record || record.clientHash !== clientHash) throw new HttpError(404, 'report_not_found', '报告不存在');
    }
    if (format === 'json') {
      const body = Buffer.from(`${JSON.stringify(record.report, null, 2)}\n`, 'utf8');
      return sendAttachment(req, res, {
        body,
        contentType: 'application/json; charset=utf-8',
        filename: `ink-museum-report-${record.id}.json`
      });
    }
    const csv = rowsToCsv([flattenReportForCsv(record.report)]);
    return sendAttachment(req, res, {
      body: Buffer.from(csv, 'utf8'),
      contentType: 'text/csv; charset=utf-8',
      filename: `ink-museum-report-${record.id}.csv`
    });
  }

  function clientSummary(req, res) {
    const clientId = clientIdFromHeader(req, { required: true });
    const clientHash = store.clientHashOf(clientId);
    return sendJson(req, res, 200, {
      reports: store.countReportsByClient(clientHash),
      scrolls: store.countScrollsByClient(clientHash),
      safetyEvents: store.countSafetyByClient(clientHash)
    });
  }

  /** 去标识导出：只含本人报告/画卷/安全事件，不含 clientId 原文、哈希、备注原文、对话与 base64 图片 */
  function exportClientData(req, res, url) {
    const clientId = clientIdFromHeader(req, { required: true });
    const format = String(url.searchParams.get('format') ?? 'json').toLowerCase();
    if (!EXPORT_FORMATS.has(format)) throw new HttpError(400, 'invalid_format', 'format 只能是 json|csv');
    const clientHash = store.clientHashOf(clientId);
    const reports = store.listReportsByClient(clientHash, 200).map((record) => ({
      report: record.report,
      meta: toReportMeta(record)
    }));
    const date = nowIso().slice(0, 10);
    if (format === 'csv') {
      const csv = rowsToCsv(reports.map((item) => flattenReportForCsv(item.report)));
      return sendAttachment(req, res, {
        body: Buffer.from(csv, 'utf8'),
        contentType: 'text/csv; charset=utf-8',
        filename: `ink-museum-my-data-${date}.csv`
      });
    }
    const scrolls = store.listScrollsByClient(clientHash, 200);
    const safetyEvents = store.listSafetyEventsByClient(clientHash, 200);
    return sendAttachment(req, res, {
      body: Buffer.from(`${JSON.stringify({
        exportedAt: nowIso(),
        schemaVersion: '2.1.1',
        app: 'ink-museum',
        reports,
        scrolls,
        safetyEvents
      }, null, 2)}\n`, 'utf8'),
      contentType: 'application/json; charset=utf-8',
      filename: `ink-museum-my-data-${date}.json`
    });
  }

  async function deleteClient(req, res) {
    const clientId = clientIdFromHeader(req, { required: true });
    const clientHash = store.clientHashOf(clientId);
    const deleted = await store.deleteClientData(clientHash);
    return sendJson(req, res, 200, { deleted });
  }

  async function agentChat(req, res) {
    const body = await readJsonBody(req, { limit: config.maxReportBodyBytes });
    assertMaxDepth(body, config.maxNestedDepth);
    const normalized = normalizeMessages(body.messages, {
      maxMessageCount: config.maxMessageCount,
      maxMessageLength: config.maxMessageLength
    });
    if (!normalized.ok) {
      const message = normalized.error === 'too_many_messages'
        ? `messages 最多 ${config.maxMessageCount} 条`
        : normalized.error === 'invalid_message_length'
          ? `每条消息 1..${config.maxMessageLength} 字符`
          : 'messages 必须是 [{role,content}] 数组';
      throw new HttpError(400, normalized.error, message);
    }
    const context = readAgentContext(body.context);
    const clientId = clientIdFromHeader(req, { required: false });
    const clientHash = clientId === null ? null : store.clientHashOf(clientId);
    const result = await agent.chat({ messages: normalized.messages, context, clientHash });
    if (result.safety && result.safety.flag) {
      const reasons = Array.isArray(result.safety.reasons) ? result.safety.reasons : [];
      store.insertSafetyEvent({
        reportId: null,
        clientHash,
        createdAt: nowIso(),
        reasons,
        source: 'agent'
      });
      logger?.info?.({ event: 'safety.event', source: 'agent', reasons, reportId: null, rid: req.requestId ?? null });
    }
    return sendJson(req, res, 200, {
      reply: result.reply,
      safety: result.safety,
      mode: result.mode,
      requestId: req.requestId ?? null,
      fallback: result.fallback === true
    });
  }

  function adminExport(req, res, url) {
    adminAuth.requireAdmin(req, res, 'admin');
    const format = String(url.searchParams.get('format') ?? 'jsonl').toLowerCase();
    if (!ADMIN_EXPORT_FORMATS.has(format)) throw new HttpError(400, 'invalid_format', 'format 只能是 jsonl|csv');
    const since = readIsoParam(url.searchParams, 'since');
    const until = readIsoParam(url.searchParams, 'until');
    if (since !== null && until !== null && since >= until) {
      throw new HttpError(400, 'invalid_time', 'since 必须早于 until');
    }
    const records = store.exportReports({ since, until });
    const rows = records.map((record) => flattenReportForCsv(record.report));
    adminAuth.audit(req, 'admin_export', `format=${format};count=${rows.length};since=${since ?? ''};until=${until ?? ''}`);
    if (format === 'csv') {
      return sendAttachment(req, res, {
        body: Buffer.from(rowsToCsv(rows, ADMIN_EXPORT_COLUMNS), 'utf8'),
        contentType: 'text/csv; charset=utf-8',
        filename: `ink-museum-research-${nowIso().slice(0, 10)}.csv`
      });
    }
    return sendAttachment(req, res, {
      body: Buffer.from(rowsToJsonl(rows), 'utf8'),
      contentType: 'application/x-ndjson; charset=utf-8',
      filename: `ink-museum-research-${nowIso().slice(0, 10)}.jsonl`
    });
  }

  function adminStats(req, res) {
    adminAuth.requireAdmin(req, res, 'viewer');
    const stats = store.adminStats();
    return sendJson(req, res, 200, {
      ...stats,
      db: 'sqlite',
      schemaVersion: store.getMeta('schema_version') ?? null,
      generatedAt: nowIso()
    });
  }

  function adminPurge(req, res, url) {
    adminAuth.requireAdmin(req, res, 'admin');
    const raw = url.searchParams.get('before');
    const before = canonicalIso(raw ?? '');
    if (before === null) throw new HttpError(400, 'invalid_time', 'before 必须是合法 ISO 时间');
    if (Date.parse(before) > now()) throw new HttpError(400, 'invalid_time', 'before 不得晚于当前时间');
    const deleted = store.purgeReportsBefore(before);
    const stats = store.adminStats();
    adminAuth.audit(req, 'admin_purge', `before=${before};deleted=${deleted}`);
    return sendJson(req, res, 200, {
      deleted: { reports: deleted },
      before,
      retained: { safetyEvents: stats.safetyEvents }
    });
  }

  /**
   * 分发 v2 路由。命中返回 true；未命中返回 false（交给 v1/静态）。
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {URL} url
   * @param {string} method
   */
  async function handle(req, res, url, method) {
    const pathname = url.pathname;

    if (pathname === '/api/reports') {
      if (method === 'POST') {
        if (!gate(limiters.report, req, res)) return true;
        await createReport(req, res);
        return true;
      }
      if (method === 'GET') {
        if (!gate(limiters.read, req, res)) return true;
        listReports(req, res, url);
        return true;
      }
      return notAllowed(req, res, ['GET', 'HEAD', 'POST']);
    }

    if (pathname === '/api/clients/me/export') {
      if (method !== 'GET') return notAllowed(req, res, ['GET', 'HEAD']);
      if (!gate(limiters.read, req, res)) return true;
      exportClientData(req, res, url);
      return true;
    }

    if (pathname === '/api/clients/me') {
      if (method === 'GET') {
        if (!gate(limiters.read, req, res)) return true;
        clientSummary(req, res);
        return true;
      }
      if (method === 'DELETE') {
        if (!gate(limiters.report, req, res)) return true;
        await deleteClient(req, res);
        return true;
      }
      return notAllowed(req, res, ['GET', 'HEAD', 'DELETE']);
    }

    if (pathname === '/api/agent/chat') {
      if (method !== 'POST') return notAllowed(req, res, ['POST']);
      if (!gate(limiters.agent, req, res)) return true;
      await agentChat(req, res);
      return true;
    }

    const exportMatch = REPORT_EXPORT_ROUTE.exec(pathname);
    if (exportMatch) {
      if (method !== 'GET') return notAllowed(req, res, ['GET', 'HEAD']);
      if (!gate(limiters.read, req, res)) return true;
      exportReport(req, res, url, exportMatch[1]);
      return true;
    }

    const detailMatch = REPORT_ID_ROUTE.exec(pathname);
    if (detailMatch) {
      if (method !== 'GET') return notAllowed(req, res, ['GET', 'HEAD']);
      if (!gate(limiters.read, req, res)) return true;
      getReportById(req, res, detailMatch[1]);
      return true;
    }

    if (pathname === '/api/admin/export') {
      if (method !== 'GET') return notAllowed(req, res, ['GET', 'HEAD']);
      if (!gate(limiters.read, req, res)) return true;
      adminExport(req, res, url);
      return true;
    }

    if (pathname === '/api/admin/stats') {
      if (method !== 'GET') return notAllowed(req, res, ['GET', 'HEAD']);
      if (!gate(limiters.read, req, res)) return true;
      adminStats(req, res);
      return true;
    }

    if (pathname === '/api/admin/purge') {
      if (method !== 'POST') return notAllowed(req, res, ['POST']);
      if (!gate(limiters.report, req, res)) return true;
      adminPurge(req, res, url);
      return true;
    }

    return false;
  }

  return { handle };
}