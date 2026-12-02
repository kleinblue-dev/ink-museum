// diag.js — 前端诊断环形缓冲（R-15）
// 只记录错误类型/简短消息/当前步骤/请求编号/UA 摘要；绝不记录用户内容、对话、备注或令牌。
// 不调用 preventDefault、不调用 console.error：浏览器默认控制台输出保留，便于回归排查。
import { CONTENT } from '../content/content.js';
import { toast } from './ui.js';

export const DIAG_KEY = 'ink-museum.diag.v1';
export const DIAG_MAX = 20;

const DIAG_TOAST_INTERVAL_MS = 5000;
let diagLastToastAt = 0;

function diagStorage(storage) {
  if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') return storage;
  try {
    return globalThis.localStorage ?? null;
  } catch (err) {
    return null;
  }
}

/** UA → {os,browser} 粗分类；不保留完整 UA 原文 */
export function summarizeUa(ua) {
  const text = typeof ua === 'string' ? ua : '';
  let os = 'linux*';
  if (/iPhone|iPad|iPod/i.test(text)) os = 'ios';
  else if (/Android/i.test(text)) os = 'android';
  else if (/Mac OS X|Macintosh/i.test(text)) os = 'mac';
  else if (/Windows/i.test(text)) os = 'win';
  else if (/Linux/i.test(text)) os = 'linux';
  let browser = '';
  if (/Edg\//i.test(text)) browser = 'edge';
  else if (/Firefox\//i.test(text)) browser = 'firefox';
  else if (/Chrome\//i.test(text)) browser = 'chrome';
  else if (/Safari\//i.test(text)) browser = 'safari';
  return { os, browser };
}

/** 环形写入最近 20 条；字段白名单 */
export function recordDiag(entry, storage) {
  const store = diagStorage(storage);
  if (!store) return [];
  const source = entry && typeof entry === 'object' ? entry : {};
  const ua = summarizeUa(typeof source.ua === 'string' ? source.ua : '');
  const record = {
    t: typeof source.t === 'number' ? source.t : Date.now(),
    type: source.type === 'rejection' ? 'rejection' : 'error',
    message: String(source.message ?? '').slice(0, 200),
    step: String(source.step ?? '').slice(0, 40),
    version: String(source.version ?? '').slice(0, 40),
    rid: null,
    ua
  };
  const items = readDiagnostics(store);
  const next = [record].concat(items).slice(0, DIAG_MAX);
  try {
    store.setItem(DIAG_KEY, JSON.stringify(next));
  } catch (err) {
    /* 存储配额不足时放弃，不影响主流程 */
  }
  return next;
}

export function readDiagnostics(storage) {
  const store = diagStorage(storage);
  if (!store) return [];
  try {
    const parsed = JSON.parse(store.getItem(DIAG_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.slice(0, DIAG_MAX) : [];
  } catch (err) {
    return [];
  }
}

/** 生成可复制给客服的诊断文本（JSON，不含用户内容） */
export function diagnosticsText(storage, meta = {}) {
  const options = meta || {};
  return JSON.stringify({
    app: 'ink-museum',
    version: String(options.version ?? ''),
    generatedAt: typeof options.now === 'function' ? new Date(options.now()).toISOString() : new Date().toISOString(),
    entries: readDiagnostics(storage)
  }, null, 2);
}

/** 安装全局兜底；返回卸载函数 */
export function installDiagnostics({ storage = null, version = '', getStep = () => '', userAgent = '', now = Date.now } = {}) {
  if (typeof window === 'undefined') return () => {};
  const ua = typeof userAgent === 'string' ? userAgent : (window.navigator && window.navigator.userAgent) || '';
  const onError = (event) => {
    const message = event && event.message ? event.message : 'error';
    recordDiag({ t: now(), type: 'error', message, step: getStep(), version, ua }, storage);
    diagMaybeToast(now());
  };
  const onRejection = (event) => {
    const reason = event && event.reason;
    const message = reason && reason.message ? reason.message : String(reason ?? 'rejection');
    recordDiag({ t: now(), type: 'rejection', message, step: getStep(), version, ua }, storage);
    diagMaybeToast(now());
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}

function diagMaybeToast(nowValue) {
  const at = Number(nowValue) || Date.now();
  if (at - diagLastToastAt < DIAG_TOAST_INTERVAL_MS) return;
  diagLastToastAt = at;
  const text = (CONTENT.errors || {}).unexpected;
  if (text) toast(text);
}

/** 复制到剪贴板；失败退回 textarea + execCommand */
export async function copyText(text) {
  const value = String(text ?? '');
  try {
    if (globalThis.navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (err) {
    /* 退回下方方案 */
  }
  try {
    if (typeof document === 'undefined') return false;
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}
