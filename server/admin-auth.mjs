// 墨馆后端 · 管理端鉴权（双令牌 + 失败桶 + 审计）
// 顺序：405（路由层）→ 404（未配置）→ 429（失败桶满）→ 401（凭证错）→ 200
// 成功不计数；失败计 1 次 adminAuth 桶；只读端点不写业务审计。
import crypto from 'node:crypto';
import { HttpError, clientIp } from './http-util.mjs';
import { ipHashOf } from './db.mjs';

function safeEqual(a, b) {
  const left = crypto.createHash('sha256').update(String(a)).digest();
  const right = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}

function readHeaderValue(req, name) {
  const raw = req.headers?.[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' ? value : null;
}

/** Authorization: Bearer <t> 或 X-Admin-Token */
export function readAdminCredential(req) {
  const authorization = readHeaderValue(req, 'authorization');
  if (authorization !== null) {
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
    if (match) return match[1].trim();
  }
  const token = readHeaderValue(req, 'x-admin-token');
  if (token !== null && token.trim().length > 0) return token.trim();
  return null;
}

/**
 * @param {{config: any, limiters: any, store: any, log?: Console, metrics?: any, now?: () => number}} options
 */
export function createAdminAuth({ config, limiters, store, log = console, metrics = null, now = Date.now } = {}) {
  const nowIso = () => new Date(now()).toISOString();
  const ridOf = (req) => req?.requestId ?? null;

  function rolesConfigured() {
    return { admin: Boolean(config.adminToken), viewer: Boolean(config.adminViewerToken) };
  }

  function rolesConfiguredList() {
    const roles = rolesConfigured();
    const list = [];
    if (roles.admin) list.push('admin');
    if (roles.viewer) list.push('viewer');
    return list;
  }

  /** 失败计数 + 日志 +（ADMIN_TOKEN 已配置时）审计；桶满只记日志 */
  function noteFailure(req) {
    const ip = clientIp(req, config.trustProxy);
    const gate = limiters.adminAuth?.peek?.(ip, now()) ?? { allowed: true, retryAfterSec: 0 };
    if (!gate.allowed) {
      log?.warn?.({ event: 'ratelimit.blocked', bucket: 'adminAuth', rid: ridOf(req), retryAfterSec: gate.retryAfterSec });
      metrics?.recordRateLimit?.('adminAuth');
      return;
    }
    limiters.adminAuth?.consume?.(ip, now());
    const ipHash = ipHashOf(config.clientHashPepper, ip);
    log?.warn?.({ event: 'admin.auth_failed', rid: ridOf(req), ipHashPrefix: ipHash.slice(0, 8) });
    metrics?.recordAdminAuthFailure?.();
    if (config.adminToken) {
      store.insertAudit({ createdAt: nowIso(), action: 'admin_auth_failed', target: null, ipHash });
    }
  }

  /** 凭证匹配：'admin' | 'viewer' | null。viewer 令牌不算 admin。 */
  function matchedRole(req) {
    const credential = readAdminCredential(req);
    if (credential === null) return null;
    const roles = rolesConfigured();
    if (roles.admin && safeEqual(credential, config.adminToken)) return 'admin';
    if (roles.viewer && safeEqual(credential, config.adminViewerToken)) return 'viewer';
    return null;
  }

  /** 旧 exportReport 语义：none / ok / invalid / disabled（viewer 令牌 → invalid） */
  function adminState(req) {
    const credential = readAdminCredential(req);
    const roles = rolesConfigured();
    if (!roles.admin && !roles.viewer) return credential === null ? 'none' : 'disabled';
    if (credential === null) return 'none';
    const role = matchedRole(req);
    if (role === 'admin') return 'ok';
    noteFailure(req);
    return 'invalid';
  }

  /** 深检：无凭证 → null 不计数；凭证错 → 计数后 null；不改状态码 */
  function checkDeep(req) {
    const credential = readAdminCredential(req);
    if (credential === null) return null;
    const role = matchedRole(req);
    if (role === null) {
      noteFailure(req);
      return null;
    }
    return role;
  }

  /**
   * 管理端点鉴权。
   * @returns {'admin'|'viewer'}
   */
  function requireAdmin(req, res, role = 'admin') {
    const roles = rolesConfigured();
    if (!roles.admin && !roles.viewer) throw new HttpError(404, 'not_found', '没有这个接口');
    if (role === 'admin' && !roles.admin) throw new HttpError(404, 'not_found', '没有这个接口');

    const ip = clientIp(req, config.trustProxy);
    const gate = limiters.adminAuth?.peek?.(ip, now()) ?? { allowed: true, retryAfterSec: 0 };
    if (!gate.allowed) {
      log?.warn?.({ event: 'ratelimit.blocked', bucket: 'adminAuth', rid: ridOf(req), retryAfterSec: gate.retryAfterSec });
      metrics?.recordRateLimit?.('adminAuth');
      throw new HttpError(429, 'rate_limited', `请求太频繁，请 ${gate.retryAfterSec} 秒后再试`, {
        headers: { 'Retry-After': String(gate.retryAfterSec) }
      });
    }

    const matched = matchedRole(req);
    if (matched === null || (role === 'admin' && matched === 'viewer')) {
      noteFailure(req);
      throw new HttpError(401, 'unauthorized', '管理令牌无效');
    }
    res?.setHeader?.('X-Admin-Role', matched);
    return matched;
  }

  function audit(req, action, target) {
    store.insertAudit({
      createdAt: nowIso(),
      action,
      target,
      ipHash: ipHashOf(config.clientHashPepper, clientIp(req, config.trustProxy))
    });
    log?.info?.({ event: 'admin.action', action, target, rid: ridOf(req) });
  }

  return { rolesConfigured, rolesConfiguredList, adminState, checkDeep, noteFailure, requireAdmin, audit };
}
