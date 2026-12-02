// js/admin/views.js — 管理后台纯渲染（不进入 standalone）
import { ADMIN_CONTENT } from '../../content/admin.js';
import { button, el } from '../ui.js';
import { canPurge } from './api.js';

const ADM_REASON_RE = /^[a-z0-9_]{1,64}$/i;

function admSection(title, children) {
  return el('section', { class: 'admin-section' }, [
    el('h2', { class: 'admin-section-title', text: title }),
    ...children
  ]);
}

function admEmpty(text) {
  return el('p', { class: 'admin-empty', text });
}

/** 概览：只有计数，不含路径或 IP */
export function renderOverview(stats = {}) {
  const labels = ADMIN_CONTENT.overview;
  const fields = [
    ['reports', stats.reports],
    ['scrolls', stats.scrolls],
    ['safetyEvents', stats.safetyEvents],
    ['sessions', stats.sessions],
    ['researchConsents', stats.researchConsents]
  ];
  const cards = fields.map(([key, value]) => el('div', { class: 'admin-card' }, [
    el('span', { class: 'admin-card-label', text: labels[key] || key }),
    el('strong', { class: 'admin-card-value', text: String(Number(value) || 0) })
  ]));
  cards.push(el('p', { class: 'admin-footnote', text: `${labels.generatedAt}：${stats.generatedAt || ''}` }));
  return admSection(ADMIN_CONTENT.tabs.overview, cards);
}

/** 安全事件：按天分组，只显示枚举原因 */
export function renderSafety(payload = {}) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) return admSection(ADMIN_CONTENT.tabs.safety, [admEmpty(ADMIN_CONTENT.safety.empty)]);
  const groups = new Map();
  for (const item of items) {
    const day = String(item.createdAt || '').slice(0, 10) || '—';
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(item);
  }
  const children = [];
  for (const [day, rows] of groups) {
    children.push(el('h3', { class: 'admin-day', text: day }));
    const list = el('ul', { class: 'admin-list' });
    for (const item of rows) {
      const reasons = (Array.isArray(item.reasons) ? item.reasons : [])
        .filter((reason) => typeof reason === 'string' && ADM_REASON_RE.test(reason))
        .slice(0, 20);
      list.appendChild(el('li', { class: 'admin-list-item' }, [
        el('span', { class: 'admin-chip', text: String(item.source || '') }),
        el('span', { class: 'admin-reasons', text: reasons.join('、') || ADMIN_CONTENT.safety.reasons }),
        el('span', { class: 'admin-time', text: String(item.createdAt || '') })
      ]));
    }
    children.push(list);
  }
  children.push(el('p', { class: 'admin-footnote', text: `${ADMIN_CONTENT.tabs.safety}：${payload.total ?? items.length}` }));
  return admSection(ADMIN_CONTENT.tabs.safety, children);
}

/** 审计：只显示 ipHashPrefix，不显示完整哈希 */
export function renderAudit(payload = {}) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) return admSection(ADMIN_CONTENT.tabs.audit, [admEmpty(ADMIN_CONTENT.audit.empty)]);
  const head = el('div', { class: 'admin-table-row admin-table-head' }, [
    el('span', { text: ADMIN_CONTENT.audit.time }),
    el('span', { text: ADMIN_CONTENT.audit.action }),
    el('span', { text: ADMIN_CONTENT.audit.target }),
    el('span', { text: ADMIN_CONTENT.audit.ipHashPrefix })
  ]);
  const rows = items.map((item) => el('div', { class: 'admin-table-row' }, [
    el('span', { text: String(item.createdAt || '') }),
    el('span', { text: String(item.action || '') }),
    el('span', { text: String(item.target || '') }),
    el('span', { class: 'admin-mono', text: String(item.ipHashPrefix || '') })
  ]));
  return admSection(ADMIN_CONTENT.tabs.audit, [head, ...rows]);
}

/** 报告：去标识摘要 */
export function renderReports(payload = {}) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) return admSection(ADMIN_CONTENT.tabs.reports, [admEmpty(ADMIN_CONTENT.reports.empty)]);
  const list = el('ul', { class: 'admin-list' });
  for (const item of items) {
    list.appendChild(el('li', { class: 'admin-list-item' }, [
      el('span', { text: String(item.title || item.kind || '') }),
      el('span', { text: `${ADMIN_CONTENT.reports.phq9} ${item.phq9 ?? '—'} · ${ADMIN_CONTENT.reports.gad7} ${item.gad7 ?? '—'}` }),
      el('span', { text: `${ADMIN_CONTENT.reports.safety} ${item.safety ? '1' : '0'}` }),
      el('span', { class: 'admin-time', text: String(item.generatedAt || '') })
    ]));
  }
  return admSection(ADMIN_CONTENT.tabs.reports, [list]);
}

/** 导出与清理：三项条件满足后按钮才可用 */
export function renderExport({ role = '', onExport = () => {}, onPurge = () => {} } = {}) {
  const labels = ADMIN_CONTENT.exportPanel;
  const dateInput = el('input', { class: 'admin-date', type: 'text', placeholder: 'YYYY-MM-DDTHH:mm:ss.000Z', 'aria-label': labels.purgeLabel });
  const checkbox = el('input', { type: 'checkbox', class: 'admin-purge-check' });
  const purgeButton = button(labels.purgeButton, { class: 'btn admin-purge' });
  purgeButton.disabled = true;
  const hint = el('p', { class: 'admin-hint', text: labels.purgeDisabled });
  const sync = () => {
    purgeButton.disabled = !canPurge({ role, date: dateInput.value, checked: checkbox.checked });
    hint.textContent = purgeButton.disabled ? labels.purgeDisabled : '';
  };
  dateInput.addEventListener('input', sync);
  checkbox.addEventListener('change', sync);
  purgeButton.addEventListener('click', () => {
    if (purgeButton.disabled) return;
    onPurge(dateInput.value);
  });

  const jsonButton = button(labels.exportJson, { class: 'btn admin-export-json' });
  jsonButton.addEventListener('click', () => onExport('jsonl'));
  const csvButton = button(labels.exportCsv, { class: 'btn admin-export-csv' });
  csvButton.addEventListener('click', () => onExport('csv'));

  return admSection(ADMIN_CONTENT.tabs.export, [
    el('p', { class: 'admin-hint', text: labels.hint }),
    el('div', { class: 'admin-actions' }, [jsonButton, csvButton]),
    el('label', { class: 'admin-field' }, [
      el('span', { text: labels.purgeLabel }),
      dateInput
    ]),
    el('label', { class: 'admin-field admin-field--check' }, [checkbox, el('span', { text: labels.purgeConfirm })]),
    purgeButton,
    hint
  ]);
}
