// js/admin/api.js — 管理后台接口封装（仅 server 模式，不进入 standalone）
import { mapHttpError, makeRequestId } from '../api.js';

/**
 * 管理端请求：带 Bearer 令牌与 X-Request-Id，解析角色与请求编号。
 * @returns {Promise<{ok:boolean,status:number,data:any,rid:string|null,role:string|null,error:string|null}>}
 */
export async function adminFetch(path, { token = '', method = 'GET', body = null } = {}) {
  const rid = makeRequestId();
  const headers = { Accept: 'application/json', 'X-Request-Id': rid };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';
  try {
    const response = await fetch(path, {
      method,
      headers,
      body: body === null ? undefined : JSON.stringify(body),
      cache: 'no-store'
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (err) {
      data = null;
    }
    const resultRid = response.headers.get('x-request-id') || rid;
    const role = response.headers.get('x-admin-role');
    const ok = response.ok;
    const error = ok ? null : (mapHttpError(response.status, data, resultRid, Number(response.headers.get('retry-after')) || 0)
      || (data && data.error && data.error.message) || '请求失败');
    return { ok, status: response.status, data, rid: resultRid, role, error };
  } catch (err) {
    return { ok: false, status: 0, data: null, rid, role: null, error: mapHttpError(0, null, rid, 0) };
  }
}

/** 只有 admin 角色才显示「导出与清理」 */
export function shouldShowExport(role) {
  return role === 'admin';
}

/** 清理按钮的三项前置条件：admin 角色、合法 ISO 截止时间、已勾选不可恢复 */
export function canPurge({ role = '', date = '', checked = false } = {}) {
  if (role !== 'admin' || !checked || typeof date !== 'string' || date.trim().length === 0) return false;
  return Number.isFinite(Date.parse(date));
}
