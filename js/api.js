// api.js — 后端探测与降级：启动 GET api/health（800ms 超时）判定 server/local；
// local 模式是完整可玩的默认路径（GitHub Pages / 双击打开都能走完动线）。
// 本机馆藏写 localStorage（最多 6 条，超了丢最旧）；保存失败静默降级。

import { CONTENT } from '../content/content.js';
import { isClientId, loadLocalGallery, saveLocalGallery } from './state.js';

export const api = { mode: 'local', health: null, checked: false };

const HEALTH_TIMEOUT_MS = 800;
const LOCAL_MAX = 6;

let apiModePromise = null;

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/** 请求 ID：满足服务端 /^[A-Za-z0-9._:-]{8,128}$/；同一请求可跨客户端/服务端日志关联 */
export function makeRequestId() {
  let seed = '';
  try {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i += 1) seed += bytes[i].toString(16).padStart(2, '0');
  } catch (err) {
    seed = String(Math.floor(Math.random() * 0xffffffff)).padStart(8, '0');
  }
  return 'im-' + seed + '-' + Date.now().toString(36);
}

/** fetch + JSON 解析；注入 X-Request-Id，并回传响应中的 rid（R-15） */
export async function fetchJson(url, options, timeoutMs) {
  const opts = Object.assign({}, options || {});
  const headers = Object.assign({}, opts.headers || {});
  const localRid = makeRequestId();
  if (!headers['X-Request-Id'] && !headers['x-request-id']) headers['X-Request-Id'] = localRid;
  opts.headers = headers;
  let controller = null;
  if (typeof AbortController === 'function') {
    controller = new AbortController();
    opts.signal = controller.signal;
  }
  const task = (async () => {
    const response = await fetch(url, opts);
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (err) {
      data = null;
    }
    const rid = (response.headers && (response.headers.get('x-request-id') || response.headers.get('X-Request-Id'))) || localRid;
    return { response, data, rid };
  })();
  try {
    return await withTimeout(task, timeoutMs || HEALTH_TIMEOUT_MS);
  } finally {
    if (controller) controller.abort();
  }
}

/** HTTP 状态 → 用户文案；null 表示沿用调用方自己的默认文案 */
export function mapHttpError(status, data, rid, retryAfterSec) {
  const errors = CONTENT.errors || {};
  if (status === 429) return (errors.rateLimited || '操作太频繁，请稍后再试。').replace('{sec}', String(retryAfterSec || '几'));
  if (status === 413) return errors.payloadTooLarge || '内容太多，请精简后再试。';
  if (status >= 500) return (errors.server || '服务暂时不可用（编号 {rid}）。').replace('{rid}', rid || '');
  if (status === 0 || status === null || status === undefined) return errors.network || '连接不上，请检查网络后再试。';
  void data;
  return null;
}

function errorFromResult(result, network) {
  const response = result && result.response;
  const status = response ? response.status : 0;
  const data = result && result.data;
  const code = data && data.error && data.error.code ? data.error.code : 'unknown';
  const retryAfterRaw = response && response.headers ? response.headers.get('retry-after') : null;
  const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) || 0 : 0;
  return { status, code, rid: result && result.rid ? result.rid : null, retryAfterSec, network: Boolean(network) };
}

// 强制/短路：file://、*.github.io 一律 local（避免 404 红错污染控制台）；
// ?api=server|local 供 QA 强制指定。
export function resolveForcedMode() {
  try {
    const search = new URLSearchParams(window.location.search);
    const forced = search.get('api');
    if (forced === 'local' || forced === 'server') return forced;
  } catch (err) {
    /* ignore */
  }
  try {
    if (window.location.protocol === 'file:') return 'local';
    if (/\.github\.io$/i.test(window.location.hostname)) return 'local';
  } catch (err) {
    /* ignore */
  }
  return null;
}

export function detectApiMode() {
  const forced = resolveForcedMode();
  if (forced) {
    api.mode = forced;
    api.checked = true;
    return Promise.resolve(api.mode);
  }
  if (typeof fetch !== 'function') {
    api.mode = 'local';
    api.checked = true;
    return Promise.resolve(api.mode);
  }
  const task = (async () => {
    try {
      const result = await fetchJson(
        'api/health',
        { headers: { Accept: 'application/json' }, cache: 'no-store' },
        HEALTH_TIMEOUT_MS
      );
      if (result.response && result.response.ok && result.data && result.data.ok === true) {
        api.mode = 'server';
        api.health = result.data;
      } else {
        api.mode = 'local';
      }
    } catch (err) {
      api.mode = 'local';
    }
    api.checked = true;
    return api.mode;
  })();
  return task;
}

export function ensureApiMode() {
  if (!apiModePromise) apiModePromise = detectApiMode();
  return apiModePromise;
}

export function currentApiMode() {
  return api.mode;
}

// 服务端 content（一般与本地 content.js 一致）；失败静默回退本地模块。
export async function getContent() {
  if (api.mode !== 'server') return CONTENT;
  try {
    const result = await fetchJson('api/content', { headers: { Accept: 'application/json' }, cache: 'no-store' }, 900);
    if (result.response && result.response.ok && result.data && result.data.museum) return result.data;
  } catch (err) {
    /* fallthrough */
  }
  return CONTENT;
}

export function makeIdempotencyKey() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
  } catch (err) {
    /* ignore */
  }
  let seed = '';
  try {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i += 1) seed += bytes[i].toString(16).padStart(2, '0');
  } catch (err) {
    seed = String(Date.now()) + String(Math.random()).slice(2);
  }
  return seed;
}

export function makeLocalId() {
  return 'local_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

// ---------- 保存画卷 ----------

export async function saveScroll(payload, idempotencyKey) {
  await ensureApiMode();
  if (api.mode !== 'server') throw new Error('local-mode');
  const result = await fetchJson(
    'api/scrolls',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': idempotencyKey || makeIdempotencyKey()
      },
      body: JSON.stringify(payload)
    },
    8000
  );
  if (!result.response || !result.response.ok) {
    throw new Error('save-failed-' + (result.response ? result.response.status : 'network'));
  }
  return result.data;
}

export async function listScrolls(limit) {
  await ensureApiMode();
  if (api.mode !== 'server') return { items: [], error: false };
  const size = Math.max(1, Math.min(60, Math.round(Number(limit) || 24)));
  try {
    const result = await fetchJson('api/scrolls?limit=' + size, { headers: { Accept: 'application/json' }, cache: 'no-store' }, 3500);
    if (result.response && result.response.ok && result.data) {
      return { items: Array.isArray(result.data.items) ? result.data.items : [], error: false };
    }
    return { items: [], error: true };
  } catch (err) {
    return { items: [], error: true };
  }
}

// ---------- 本机馆藏（local 模式） ----------

function sortByTimeDesc(items) {
  return items.slice().sort((a, b) => {
    const ta = Date.parse(a && a.createdAt) || 0;
    const tb = Date.parse(b && b.createdAt) || 0;
    return tb - ta;
  });
}

export function listLocalScrolls(storage) {
  const items = loadLocalGallery(storage);
  const valid = items.filter(
    (item) => item && typeof item === 'object' && typeof item.image === 'string' && item.image.slice(0, 5) === 'data:'
  );
  return sortByTimeDesc(valid);
}

// 返回 { ok, items }；配额不足时逐条丢最旧再试。
export function saveLocalScroll(item, storage) {
  const existing = listLocalScrolls(storage).filter((entry) => entry.id !== item.id);
  let items = [item].concat(existing).slice(0, LOCAL_MAX);
  while (items.length > 0) {
    if (saveLocalGallery(storage, items)) return { ok: true, items };
    items = items.slice(0, items.length - 1);
  }
  return { ok: false, items: [] };
}

export const INK_VALUE_MAX = 600000;

export function clampInkValue(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(INK_VALUE_MAX, n);
}

export function buildPayload(session, image, mood) {
  return {
    schemaVersion: session.schemaVersion,
    clientId: session.clientId,
    sceneId: session.sceneId,
    pre: { tight: session.pre.tight, tired: session.pre.tired, scattered: session.pre.scattered },
    post: {
      tight: session.post.tight,
      tired: session.post.tired,
      scattered: session.post.scattered,
      mood: mood || session.post.mood
    },
    ink: {
      strokes: clampInkValue(session.ink.strokes),
      stamps: clampInkValue(session.ink.stamps),
      ms: clampInkValue(session.ink.ms)
    },
    image,
    mood: mood || session.post.mood
  };
}


// ---------- v2 云端报告（server 模式；local 模式一律返回 null/false，不抛） ----------

let clientIdValue = null;

export function setClientId(id) {
  clientIdValue = isClientId(id) ? id : null;
  return clientIdValue;
}

export function getClientId() {
  return clientIdValue;
}

function reportHeaders(extra) {
  const headers = Object.assign(
    { Accept: 'application/json', 'Content-Type': 'application/json' },
    extra || {}
  );
  if (clientIdValue) headers['X-Client-Id'] = clientIdValue;
  return headers;
}

async function requireServer() {
  await ensureApiMode();
  return api.mode === 'server';
}

// POST /api/reports → 成功 {id,stored,report}；失败 {id:null,stored:false,report:null,error}
export async function saveReportRemote(input) {
  if (!(await requireServer())) {
    return { id: null, stored: false, report: null, error: { status: 0, code: 'local-mode', rid: null, retryAfterSec: 0, network: false } };
  }
  const source = input && typeof input === 'object' ? input : {};
  const consent = {
    store: Boolean(source.consent && source.consent.store),
    research: Boolean(source.consent && source.consent.research)
  };
  // 门控：只有后端声明支持 consentVersion 时才带上该字段（Pages 先部署、后端后部署也安全）
  const consentVersion = api.health && api.health.features && api.health.features.consentVersion;
  if (typeof consentVersion === 'string' && consentVersion.length > 0) consent.version = consentVersion;
  const body = {
    kind: source.kind,
    payload: source.payload || {},
    consent,
    generatedAt: source.generatedAt || undefined,
    note: typeof source.note === 'string' ? source.note : undefined
  };
  if (clientIdValue) body.clientId = clientIdValue;
  try {
    const result = await fetchJson('api/reports', { method: 'POST', headers: reportHeaders(), body: JSON.stringify(body) }, 15000);
    if (result.response && (result.response.ok || result.response.status === 201) && result.data) {
      return { id: result.data.id || null, stored: result.data.stored !== false, report: result.data.report || null };
    }
    return { id: null, stored: false, report: null, error: errorFromResult(result, false) };
  } catch (err) {
    return { id: null, stored: false, report: null, error: { status: 0, code: 'network', rid: null, retryAfterSec: 0, network: true } };
  }
}

// GET /api/reports?limit → [{...reportSummary}]（失败/本机 → []）
export async function listReportsRemote(limit) {
  if (!(await requireServer())) return [];
  const size = Math.max(1, Math.min(20, Math.round(Number(limit) || 20)));
  try {
    const result = await fetchJson('api/reports?limit=' + size, { headers: reportHeaders(), cache: 'no-store' }, 6000);
    if (result.response && result.response.ok && result.data) {
      const items = Array.isArray(result.data.items) ? result.data.items : [];
      return items;
    }
    return [];
  } catch (err) {
    return [];
  }
}

// GET /api/reports/:id → report | null
export async function getReportRemote(id) {
  if (!(await requireServer()) || typeof id !== 'string' || !id) return null;
  try {
    const result = await fetchJson('api/reports/' + encodeURIComponent(id), { headers: reportHeaders(), cache: 'no-store' }, 6000);
    if (result.response && result.response.ok && result.data) return result.data.report || null;
    return null;
  } catch (err) {
    return null;
  }
}

// GET /api/clients/me → {reports,scrolls,safetyEvents} | null
export async function getRemoteSummary() {
  if (!(await requireServer())) return null;
  try {
    const result = await fetchJson('api/clients/me', { headers: reportHeaders(), cache: 'no-store' }, 8000);
    if (result.response && result.response.ok && result.data) return result.data;
    return null;
  } catch (err) {
    return null;
  }
}

// GET /api/clients/me/export?format= → {ok,filename} | {ok:false,error}
export async function exportRemoteData(format) {
  if (!(await requireServer())) return { ok: false, error: { status: 0, code: 'local-mode', rid: null, retryAfterSec: 0, network: false } };
  const safeFormat = format === 'csv' ? 'csv' : 'json';
  try {
    const url = 'api/clients/me/export?format=' + safeFormat;
    const response = await fetch(url, { headers: reportHeaders() });
    if (!response.ok) {
      const text = await response.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch (err) {
        data = null;
      }
      return {
        ok: false,
        error: {
          status: response.status,
          code: data && data.error && data.error.code ? data.error.code : 'unknown',
          rid: response.headers.get('x-request-id') || null,
          retryAfterSec: Number(response.headers.get('retry-after')) || 0,
          network: false
        }
      };
    }
    const disposition = response.headers.get('content-disposition') || '';
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match ? match[1] : 'ink-museum-my-data.' + safeFormat;
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return { ok: true, filename };
  } catch (err) {
    return { ok: false, error: { status: 0, code: 'network', rid: null, retryAfterSec: 0, network: true } };
  }
}

// DELETE /api/clients/me → {ok:true,deleted} | {ok:false,error}
export async function deleteRemoteData() {
  if (!(await requireServer())) {
    return { ok: false, error: { status: 0, code: 'local-mode', rid: null, retryAfterSec: 0, network: false } };
  }
  try {
    const result = await fetchJson('api/clients/me', { method: 'DELETE', headers: reportHeaders() }, 8000);
    if (result.response && result.response.ok && result.data) return { ok: true, deleted: result.data.deleted };
    return { ok: false, error: errorFromResult(result, false) };
  } catch (err) {
    return { ok: false, error: { status: 0, code: 'network', rid: null, retryAfterSec: 0, network: true } };
  }
}
