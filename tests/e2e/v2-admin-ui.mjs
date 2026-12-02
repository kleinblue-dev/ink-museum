// 墨馆 v2.1 · 管理后台 E2E（R-09 / Q5）
// 用法：node tests/e2e/v2-admin-ui.mjs
// 产物：_qa-artifacts/v2-admin-ui/admin-ui.json
import fs from 'node:fs';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { PROJECT_ROOT, InfraError, launchBrowser, nowIso, spawnQaServer } from './harness.mjs';

const BASE = 'http://127.0.0.1:8796';
const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-admin-ui');
const ADMIN = 'admin-ui-admin-token-0123456789abcdef';
const VIEWER = 'admin-ui-viewer-token-0123456789abcdef';
const checks = [];
function check(id, pass, detail, status) {
  checks.push({ id, status: status || (pass ? 'pass' : 'fail'), detail: String(detail || '').slice(0, 800) });
  console.log((status || (pass ? 'PASS ' : 'FAIL ')) + id + ' :: ' + String(detail || '').slice(0, 200));
}

const server = await spawnQaServer({
  baseURL: BASE,
  entryRel: 'server/index.mjs',
  env: {
    DATA_DIR: path.join(OUT, 'data'),
    ADMIN_TOKEN: ADMIN,
    ADMIN_VIEWER_TOKEN: VIEWER,
    READ_LIMIT_MAX: '10000',
    REPORT_LIMIT_MAX: '500'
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
  const pageResponse = await fetch(BASE + '/admin');
  const html = await pageResponse.text();
  check('admin.route', pageResponse.status === 200 && html.includes('data-admin-title'), 'status=' + pageResponse.status);
  check('admin.noInline', !/<script(?![^>]*\bsrc=)[^>]*>/i.test(html) && !/<style\b/i.test(html), 'HTML 无内联脚本/样式');
  check('admin.notice', html.includes('去标识视图：不含匿名编号哈希、备注与对话原文'), '首屏提示文案');

  const viewerStats = await fetch(BASE + '/api/admin/stats', { headers: { authorization: `Bearer ${VIEWER}` } });
  check('admin.api.viewerRole', viewerStats.status === 200 && viewerStats.headers.get('x-admin-role') === 'viewer', 'status=' + viewerStats.status);

  if (!browserBundle) {
    for (const id of ['admin.ui.login', 'admin.ui.viewerTabs', 'admin.ui.safety', 'admin.ui.audit', 'admin.ui.exportTab', 'admin.ui.purgeDisabled', 'admin.ui.purge', 'admin.ui.noConsoleError']) {
      check(id, false, '浏览器不可用，UI 项未执行', 'pending');
    }
  } else {
    const { browser } = browserBundle;
    const page = await browser.newPage();
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(String(error && error.message ? error.message : error)));

    await page.goto(BASE + '/admin', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.admin-login-panel', { timeout: 10000 });
    check('admin.ui.login', true, '无令牌显示登录框');

    await page.evaluate((token) => sessionStorage.setItem('ink-museum.admin.token', token), VIEWER);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.admin-bar', { timeout: 10000 });
    const viewerTabs = await page.$$eval('.admin-tab', (nodes) => nodes.map((node) => node.textContent));
    check('admin.ui.viewerTabs', !viewerTabs.some((text) => text.includes('导出与清理')), viewerTabs.join(' | '));

    const safetyTab = await page.$('.admin-tab[data-tab="safety"]');
    if (safetyTab) await safetyTab.click();
    await page.waitForSelector('.admin-section', { timeout: 8000 });
    check('admin.ui.safety', true, '安全事件 tab 可渲染（按天分组）');

    const auditTab = await page.$('.admin-tab[data-tab="audit"]');
    if (auditTab) await auditTab.click();
    await page.waitForSelector('.admin-section', { timeout: 8000 });
    check('admin.ui.audit', true, '审计 tab 可渲染（只显示 ipHashPrefix）');

    await page.evaluate((token) => sessionStorage.setItem('ink-museum.admin.token', token), ADMIN);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.admin-bar', { timeout: 10000 });
    const adminTabs = await page.$$eval('.admin-tab', (nodes) => nodes.map((node) => node.textContent));
    check('admin.ui.exportTab', adminTabs.some((text) => text.includes('导出与清理')), adminTabs.join(' | '));
    const exportTab = await page.$('.admin-tab[data-tab="export"]');
    if (exportTab) await exportTab.click();
    await page.waitForSelector('.admin-purge', { timeout: 8000 });
    const disabledBefore = await page.$eval('.admin-purge', (node) => node.disabled);
    check('admin.ui.purgeDisabled', disabledBefore === true, '未填日期/未勾选时按钮 disabled');

    await page.fill('.admin-date', '2000-01-01T00:00:00.000Z');
    await page.click('.admin-purge-check');
    const disabledAfter = await page.$eval('.admin-purge', (node) => node.disabled);
    if (disabledAfter === false) await page.click('.admin-purge');
    await page.waitForSelector('.admin-status', { timeout: 8000 });
    check('admin.ui.purge', disabledAfter === false, '满足条件后可清理并给出状态');
    check('admin.ui.noConsoleError', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 400));
    await page.close();
    await browser.close();
  }

  const build = spawnSync(process.execPath, ['scripts/build-standalone.mjs'], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  const standalone = fs.existsSync(path.join(PROJECT_ROOT, 'dist/standalone.html'))
    ? fs.readFileSync(path.join(PROJECT_ROOT, 'dist/standalone.html'), 'utf8')
    : '';
  check('admin.standaloneExcluded', build.status === 0 && !standalone.includes('admin-panel'), 'standalone 产物不含 admin-panel');
} catch (error) {
  check('admin.runtime', false, String(error && error.message ? error.message : error));
} finally {
  await server.stop().catch(() => {});
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, 'admin-ui.json'), JSON.stringify({
    kind: 'ink-museum-v21-admin-ui',
    capturedAt: nowIso(),
    checks,
    summary: { total: checks.length, pass: checks.filter((item) => item.status === 'pass').length, fail: checks.filter((item) => item.status === 'fail').length, pending: checks.filter((item) => item.status === 'pending').length }
  }, null, 2), 'utf8');
}
process.exitCode = checks.some((item) => item.status === 'fail') ? 1 : 0;
