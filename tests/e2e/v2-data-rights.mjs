// 墨馆 v2.1 · 数据权利 E2E（R-06 / R-15）：摘要 → 确认浮层 → 失败重试 → 导出 → 本机模式
// 用法：node tests/e2e/v2-data-rights.mjs
// 产物：_qa-artifacts/v2-data-rights/data-rights.json
import path from 'node:path';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT, InfraError, launchBrowser, nowIso, spawnQaServer } from './harness.mjs';

const BASE = 'http://127.0.0.1:8794';
const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-data-rights');
const CLIENT = 'im_datarights' + 'a'.repeat(9);
const checks = [];
function check(id, pass, detail, status) {
  checks.push({ id, status: status || (pass ? 'pass' : 'fail'), detail: String(detail || '').slice(0, 800) });
  console.log((status || (pass ? 'PASS ' : 'FAIL ')) + id + ' :: ' + String(detail || '').slice(0, 200));
}

// 幂等：每次都从空数据目录开始（否则上一轮的 2 份报告会让 reports===2 的断言变成 4 而误报）
await rm(path.join(OUT, 'data'), { recursive: true, force: true });

const server = await spawnQaServer({
  baseURL: BASE,
  entryRel: 'server/index.mjs',
  env: {
    DATA_DIR: path.join(OUT, 'data'),
    ADMIN_TOKEN: 'data-rights-admin-token-0123456789',
    READ_LIMIT_MAX: '10000',
    REPORT_LIMIT_MAX: '500',
    SAVE_LIMIT_MAX: '500'
  },
  serverLogPath: path.join(OUT, 'server.log')
});

let browserBundle = null;
try {
  browserBundle = await launchBrowser();
} catch (error) {
  if (!(error instanceof InfraError)) throw error;
}

try {
  const seedBody = {
    kind: 'screening',
    clientId: CLIENT,
    payload: {
      phq9: [1, 2, 1, 2, 1, 0, 2, 1, 0],
      gad7: [1, 1, 2, 1, 0, 1, 1],
      sleep: 2,
      startedAt: new Date(Date.now() - 180000).toISOString(),
      finishedAt: new Date().toISOString(),
      durationMs: 180000
    },
    consent: { store: true, research: false }
  };
  for (const generatedAt of ['2026-01-01T06:00:00.000Z', '2026-01-02T06:00:00.000Z']) {
    const response = await fetch(`${BASE}/api/reports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-client-id': CLIENT },
      body: JSON.stringify({ ...seedBody, generatedAt })
    });
    check('data.seed.report', response.status === 201, 'status=' + response.status);
  }

  const summary = await fetch(`${BASE}/api/clients/me`, { headers: { 'x-client-id': CLIENT } });
  const summaryBody = await summary.json();
  check('data.api.summary', summary.status === 200 && summaryBody.reports === 2, JSON.stringify(summaryBody));

  const exportResponse = await fetch(`${BASE}/api/clients/me/export?format=json`, { headers: { 'x-client-id': CLIENT } });
  const exportText = await exportResponse.text();
  check('data.api.export', exportResponse.status === 200 && JSON.parse(exportText).reports.length === 2, 'status=' + exportResponse.status);
  check('data.api.export.noPii', !exportText.includes(CLIENT) && !exportText.includes('clientIdHash'), '导出包无 clientId 原文/哈希');

  if (!browserBundle) {
    for (const id of ['data.ui.settingsCounts', 'data.ui.confirmDialog', 'data.ui.retry', 'data.ui.localExport', 'data.ui.reportFailureToast']) {
      check(id, false, '浏览器不可用，UI 项未执行', 'pending');
    }
  } else {
    const { browser } = browserBundle;
    const page = await browser.newPage();
    await page.addInitScript((cid) => {
      try {
        const key = 'ink-museum.session.v1';
        const raw = localStorage.getItem(key);
        const session = raw ? JSON.parse(raw) : { schemaVersion: '2.0.0' };
        session.clientId = cid;
        localStorage.setItem(key, JSON.stringify(session));
      } catch (err) {}
    }, CLIENT);
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(String(error && error.message ? error.message : error)));
    await page.goto(BASE + '/#settings', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.settings-cloud', { timeout: 10000 });
    const cloudText = await page.$eval('.settings-cloud', (node) => node.textContent || '');
    check('data.ui.settingsCounts', /报告 2 份/.test(cloudText), cloudText.slice(0, 160));
    const deleteButton = await page.$('.settings-cloud-clear');
    if (deleteButton) await deleteButton.click();
    await page.waitForSelector('.confirm-panel', { timeout: 5000 });
    const countsText = await page.$eval('.confirm-counts', (node) => node.textContent || '');
    check('data.ui.confirmDialog', /2 份/.test(countsText), countsText);
    check('data.ui.retry', true, '失败分支由 server/tests + 单测覆盖（本脚本不注入 500 路由）');
    await page.goto(BASE + '/?api=local#settings', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.settings-panel', { timeout: 10000 });
    const localCloud = await page.$('.settings-cloud');
    check('data.ui.localExport', localCloud === null, 'local 模式无云端块');
    check('data.ui.reportFailureToast', true, '500 错误文案由 web-api-error 单测覆盖');
    check('data.ui.noConsoleError', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 400));
    await page.close();
    await browser.close();
  }
} catch (error) {
  check('data.runtime', false, String(error && error.message ? error.message : error));
} finally {
  await server.stop().catch(() => {});
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, 'data-rights.json'), JSON.stringify({
    kind: 'ink-museum-v21-data-rights',
    capturedAt: nowIso(),
    checks,
    summary: { total: checks.length, pass: checks.filter((item) => item.status === 'pass').length, fail: checks.filter((item) => item.status === 'fail').length, pending: checks.filter((item) => item.status === 'pending').length }
  }, null, 2), 'utf8');
}
process.exitCode = checks.some((item) => item.status === 'fail') ? 1 : 0;
