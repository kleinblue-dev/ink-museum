// js/admin/main.js — 管理后台最小 Web UI（仅 server 模式；不进入 standalone）
import { ADMIN_CONTENT } from '../../content/admin.js';
import { button, el, qs } from '../ui.js';
import { adminFetch, shouldShowExport } from './api.js';
import { makeRequestId } from '../api.js';
import { renderAudit, renderExport, renderOverview, renderReports, renderSafety } from './views.js';

const ADMIN_TOKEN_KEY = 'ink-museum.admin.token';
const TABS = ['overview', 'safety', 'audit', 'reports', 'export'];

const main = qs('#admin-main');
const notice = qs('[data-admin-notice]');
const title = qs('[data-admin-title]');
if (title) title.textContent = ADMIN_CONTENT.title;
if (notice) notice.textContent = ADMIN_CONTENT.notice;

let token = '';
try {
  token = sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
} catch (err) {
  token = '';
}
let role = '';
let currentTab = 'overview';

function status(text, isError) {
  if (!main) return;
  const node = qs('.admin-status', main) || el('p', { class: 'admin-status' });
  if (!node.parentNode) main.appendChild(node);
  node.textContent = String(text || '');
  node.classList.toggle('is-error', Boolean(isError));
}

function resetStorage() {
  try {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch (err) {
    /* ignore */
  }
}

function renderLogin(message) {
  if (!main) return;
  main.textContent = '';
  const input = el('input', { type: 'password', class: 'admin-token', 'aria-label': ADMIN_CONTENT.tokenLabel });
  const loginButton = button(ADMIN_CONTENT.loginButton, { class: 'btn btn--primary admin-login' });
  const submit = async () => {
    const candidate = input.value.trim();
    if (!candidate) return;
    loginButton.disabled = true;
    const result = await adminFetch('/api/admin/stats', { token: candidate });
    loginButton.disabled = false;
    if (!result.ok || !result.data) {
      status(message || ADMIN_CONTENT.loginFailed, true);
      return;
    }
    token = candidate;
    role = result.role || 'admin';
    try {
      sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    } catch (err) {
      /* ignore */
    }
    renderShell();
  };
  loginButton.addEventListener('click', submit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') submit();
  });
  main.appendChild(el('section', { class: 'admin-login-panel' }, [
    el('h2', { text: ADMIN_CONTENT.loginTitle }),
    el('p', { class: 'admin-hint', text: ADMIN_CONTENT.loginHint }),
    el('label', { class: 'admin-field' }, [el('span', { text: ADMIN_CONTENT.tokenLabel }), input]),
    loginButton
  ]));
  if (message) status(message, true);
}

function renderShell() {
  if (!main) return;
  main.textContent = '';
  const bar = el('div', { class: 'admin-bar' });
  const buttons = {};
  for (const name of TABS) {
    if (name === 'export' && !shouldShowExport(role)) continue;
    const tabButton = button(ADMIN_CONTENT.tabs[name], { class: 'admin-tab' + (name === currentTab ? ' is-active' : '') });
    tabButton.dataset.tab = name;
    tabButton.addEventListener('click', () => {
      currentTab = name;
      renderShell();
    });
    buttons[name] = tabButton;
    bar.appendChild(tabButton);
  }
  const logout = button(ADMIN_CONTENT.logout, { class: 'admin-logout' });
  logout.addEventListener('click', () => {
    resetStorage();
    token = '';
    role = '';
    currentTab = 'overview';
    renderLogin();
  });
  bar.appendChild(el('span', { class: 'admin-role', text: `${ADMIN_CONTENT.roleLabel}：${ADMIN_CONTENT.roles[role] || role}` }));
  bar.appendChild(logout);
  main.appendChild(bar);
  main.appendChild(el('div', { class: 'admin-status' }));
  const content = el('div', { class: 'admin-content' });
  main.appendChild(content);
  void buttons;
  loadTab(content);
}

async function loadTab(content) {
  if (currentTab === 'overview') {
    const result = await adminFetch('/api/admin/stats', { token });
    if (!result.ok) return status(ADMIN_CONTENT.loadFailed, true);
    content.appendChild(renderOverview(result.data || {}));
    return;
  }
  if (currentTab === 'export' && shouldShowExport(role)) {
    content.appendChild(renderExport({
      role,
      onExport: (format) => adminDownload(format),
      onPurge: (date) => adminPurge(date)
    }));
    return;
  }
  const pathMap = {
    safety: '/api/admin/safety-events?limit=50',
    audit: '/api/admin/audit?limit=50',
    reports: '/api/admin/reports?limit=50'
  };
  const result = await adminFetch(pathMap[currentTab] || '', { token });
  if (!result.ok) return status(ADMIN_CONTENT.loadFailed, true);
  if (currentTab === 'safety') content.appendChild(renderSafety(result.data || {}));
  else if (currentTab === 'audit') content.appendChild(renderAudit(result.data || {}));
  else content.appendChild(renderReports(result.data || {}));
}

/** 附件导出：接口返回的是二进制/文本附件，不走 JSON 解析 */
async function adminDownload(format) {
  const safe = format === 'csv' ? 'csv' : 'jsonl';
  const response = await fetch(`/api/admin/export?format=${safe}`, {
    headers: { Authorization: `Bearer ${token}`, 'X-Request-Id': makeRequestId() },
    cache: 'no-store'
  });
  if (!response.ok) return status(ADMIN_CONTENT.loadFailed, true);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: `ink-museum-research-${new Date().toISOString().slice(0, 10)}.${safe}` });
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  status(ADMIN_CONTENT.exportPanel.exported);
}

async function adminPurge(date) {
  const before = encodeURIComponent(date);
  const result = await adminFetch(`/api/admin/purge?before=${before}`, { token, method: 'POST' });
  status(result.ok ? ADMIN_CONTENT.exportPanel.purged : (result.error || ADMIN_CONTENT.loadFailed), !result.ok);
}

if (token) {
  (async () => {
    const check = await adminFetch('/api/admin/stats', { token });
    if (!check.ok) {
      resetStorage();
      token = '';
      renderLogin(ADMIN_CONTENT.loginFailed);
      return;
    }
    role = check.role || 'admin';
    renderShell();
  })();
} else {
  renderLogin();
}
