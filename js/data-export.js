// data-export.js — 本机数据打包与下载（R-06）
// 打包只读取本机报告与画卷，不读墨侍对话（AGENT_KEY），不含任何令牌。
import { CONTENT } from '../content/content.js';

const DEX_SCHEMA_VERSION = '2.1.1';

/** 本机报告 + 画卷 → 可导出的 JSON 包 */
export function buildLocalExportBundle({ reports = [], scrolls = [], now = Date.now, appVersion = '', contentVersion = '' } = {}) {
  const exportedAt = typeof now === 'function' ? new Date(now()).toISOString() : new Date(Number(now) || Date.now()).toISOString();
  return {
    exportedAt,
    schemaVersion: DEX_SCHEMA_VERSION,
    app: 'ink-museum',
    version: String(appVersion || ''),
    contentVersion: String(contentVersion || ''),
    reports: Array.isArray(reports) ? reports : [],
    scrolls: Array.isArray(scrolls) ? scrolls : [],
    safetyEvents: []
  };
}

/** 附件名：<prefix>-<YYYY-MM-DD>.json */
export function exportFilename(prefix, date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${String(prefix || 'ink-museum-data')}-${year}-${month}-${day}.json`;
}

/** 触发浏览器下载（JSON 文本） */
export function downloadJson(value, filename) {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n';
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = String(filename || 'ink-museum-data.json');
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  return true;
}

/** 用 content 模板拼计数行；安全事件为 0 时省略该段 */
export function formatCounts(template, counts = {}) {
  const source = String(template || '');
  const values = {
    reports: Number(counts.reports) || 0,
    scrolls: Number(counts.scrolls) || 0,
    safetyEvents: Number(counts.safetyEvents) || 0
  };
  const parts = source.split(' · ').filter((part) => {
    if (values.safetyEvents !== 0) return true;
    return !/\{safetyEvents\}/.test(part);
  });
  return parts
    .map((part) => part.replace(/\{(reports|scrolls|safetyEvents)\}/g, (match, key) => String(values[key])))
    .join(' · ');
}

/** 设置页/历史页共用的计数文案（取 content，不散落硬编码） */
export function dexCountsLine(counts) {
  const settings = CONTENT.settings || {};
  return formatCounts(settings.cloudCountsLine, counts);
}
