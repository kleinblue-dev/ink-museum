// 墨馆后端 · 管理只读端点 + /api/metrics（v2.1）
// 统一顺序：405 → requireAdmin（404/429/401）→ 读桶 → 参数校验 → 业务。
// 只读端点不写审计（避免运营者日常查询刷爆审计表）。
import {
  HttpError,
  sendError,
  sendJson,
  clientIp,
  encodeCursor,
  decodeCursor,
  parseLimitParam
} from './http-util.mjs';
import { canonicalIso } from './reports.mjs';

const AUDIT_ACTIONS = new Set(['admin_export', 'admin_purge', 'admin_auth_failed', 'admin_read']);
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

function readIso(searchParams, name) {
  const raw = searchParams.get(name);
  if (raw === null || raw === '') return null;
  const iso = canonicalIso(raw);
  if (iso === null) throw new HttpError(400, 'invalid_time', `${name} 必须是合法 ISO 时间`);
  return iso;
}

function readRange(searchParams) {
  const since = readIso(searchParams, 'since');
  const until = readIso(searchParams, 'until');
  if (since !== null && until !== null && since >= until) {
    throw new HttpError(400, 'invalid_time', 'since 必须早于 until');
  }
  return { since, until };
}

/**
 * @param {{config: any, store: any, limiters: any, log?: Console, now?: () => number,
 *          adminAuth: any, metrics: any, getUptimeSec?: () => number}} options
 */
export function createAdminRoutes({ config, store, limiters, log = console, now = Date.now, adminAuth, metrics, getUptimeSec = () => 0 }) {
  const nextPage = (offset, total, limit) => {
    const current = typeof offset === 'number' ? offset : Number(offset);
    return current + limit < total ? encodeCursor(current + limit) : null;
  };

  function gate(req, res) {
    const result = limiters.read.consume(clientIp(req, config.trustProxy), now());
    if (result.allowed) return true;
    res.__bucket = limiters.read.name ?? 'read';
    log?.warn?.({ event: 'ratelimit.blocked', bucket: res.__bucket, rid: req.requestId ?? null, retryAfterSec: result.retryAfterSec });
    metrics?.recordRateLimit?.(res.__bucket);
    sendError(req, res, 429, 'rate_limited', `请求太频繁，请 ${result.retryAfterSec} 秒后再试`, {
      'Retry-After': String(result.retryAfterSec)
    });
    return false;
  }

  function sendPage(req, res, page, limit, offset) {
    return sendJson(req, res, 200, {
      items: page.items,
      total: page.total,
      nextCursor: nextPage(offset, page.total, limit)
    });
  }

  function safetyEvents(req, res, url) {
    const { since, until } = readRange(url.searchParams);
    const rawSource = url.searchParams.get('source');
    const source = rawSource === null || rawSource === '' ? null : String(rawSource).toLowerCase();
    if (source !== null && source !== 'report' && source !== 'agent') {
      throw new HttpError(400, 'invalid_source', 'source 只能是 report|agent');
    }
    const limit = parseLimitParam(url.searchParams.get('limit'), DEFAULT_LIMIT, MAX_LIMIT);
    const offset = decodeCursor(url.searchParams.get('cursor'));
    const page = store.listSafetyEventsPage({ since, until, source, limit, offset });
    return sendPage(req, res, page, limit, offset);
  }

  function audit(req, res, url) {
    const rawAction = url.searchParams.get('action');
    const action = rawAction === null || rawAction === '' ? null : String(rawAction);
    if (action !== null && !AUDIT_ACTIONS.has(action)) {
      throw new HttpError(400, 'invalid_action', 'action 不在允许的枚举中');
    }
    const limit = parseLimitParam(url.searchParams.get('limit'), DEFAULT_LIMIT, MAX_LIMIT);
    const offset = decodeCursor(url.searchParams.get('cursor'));
    const page = store.listAuditPage({ limit, offset, action });
    return sendPage(req, res, page, limit, offset);
  }

  function reports(req, res, url) {
    const { since, until } = readRange(url.searchParams);
    const rawKind = url.searchParams.get('kind');
    const kind = rawKind === null || rawKind === '' ? null : String(rawKind);
    if (kind !== null && kind !== 'screening' && kind !== 'journey') {
      throw new HttpError(400, 'invalid_kind', 'kind 只能是 screening|journey');
    }
    const rawSafety = url.searchParams.get('safety');
    let safety = null;
    if (rawSafety !== null && rawSafety !== '') {
      if (rawSafety !== '0' && rawSafety !== '1') throw new HttpError(400, 'invalid_safety', 'safety 只能是 0|1');
      safety = Number(rawSafety);
    }
    const limit = parseLimitParam(url.searchParams.get('limit'), DEFAULT_LIMIT, MAX_LIMIT);
    const offset = decodeCursor(url.searchParams.get('cursor'));
    const page = store.listReportsAdminPage({ since, until, kind, safety, limit, offset });
    return sendPage(req, res, page, limit, offset);
  }

  /** 命中返回 true；未命中返回 false */
  async function handle(req, res, url, method) {
    const pathname = url.pathname;
    if (pathname === '/api/metrics') {
      if (method !== 'GET') {
        sendError(req, res, 405, 'method_not_allowed', '不支持的请求方法', { Allow: 'GET, HEAD' });
        return true;
      }
      adminAuth.requireAdmin(req, res, 'viewer');
      return sendJson(req, res, 200, metrics.snapshot({
        uptimeSec: getUptimeSec(),
        dbStats: store.dbStats(),
        safetyEventsTotal: store.adminStats().safetyEvents
      }));
    }

    let handler = null;
    let allow = ['GET', 'HEAD'];
    if (pathname === '/api/admin/safety-events') handler = safetyEvents;
    else if (pathname === '/api/admin/audit') handler = audit;
    else if (pathname === '/api/admin/reports') handler = reports;
    if (handler === null) return false;
    if (method !== 'GET') {
      sendError(req, res, 405, 'method_not_allowed', '不支持的请求方法', { Allow: allow.join(', ') });
      return true;
    }
    adminAuth.requireAdmin(req, res, 'viewer');
    if (!gate(req, res)) return true;
    handler(req, res, url);
    return true;
  }

  return { handle, readRange };
}
