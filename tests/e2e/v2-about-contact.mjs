// 墨馆 v2.1 · 关于页联系入口 E2E（R-10 / R-19）
// 用法：node tests/e2e/v2-about-contact.mjs
// 产物：_qa-artifacts/v2-about-contact/about-contact.json
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT, InfraError, launchBrowser, nowIso, spawnQaServer } from './harness.mjs';

const BASE = 'http://127.0.0.1:8795';
const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-about-contact');
const checks = [];
function check(id, pass, detail, status) {
  checks.push({ id, status: status || (pass ? 'pass' : 'fail'), detail: String(detail || '').slice(0, 800) });
  console.log((status || (pass ? 'PASS ' : 'FAIL ')) + id + ' :: ' + String(detail || '').slice(0, 200));
}

const server = await spawnQaServer({
  baseURL: BASE,
  entryRel: 'server/index.mjs',
  env: { DATA_DIR: path.join(OUT, 'data'), READ_LIMIT_MAX: '10000' },
  serverLogPath: path.join(OUT, 'server.log')
});

let browserBundle = null;
try {
  browserBundle = await launchBrowser();
} catch (error) {
  if (!(error instanceof InfraError)) throw error;
}

try {
  if (!browserBundle) {
    for (const id of ['about.contact.title', 'about.contact.link', 'about.settings.button', 'about.noExternalRequest']) {
      check(id, false, '浏览器不可用，UI 项未执行', 'pending');
    }
  } else {
    const { browser } = browserBundle;
    const page = await browser.newPage();
    const external = [];
    const consoleErrors = [];
    page.on('request', (request) => {
      const url = request.url();
      if (url.startsWith('http') && !url.startsWith(BASE)) external.push(url);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    await page.goto(BASE + '/#about', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.about-panel', { timeout: 10000 });
    const aboutText = await page.$eval('.about-panel', (node) => node.textContent || '');
    check('about.contact.title', aboutText.includes('联系与反馈'), aboutText.slice(0, 120));
    const hrefs = await page.$$eval('.about-contact a', (nodes) => nodes.map((node) => node.getAttribute('href') || ''));
    check('about.contact.link', hrefs.some((href) => href.startsWith('https://github.com/')), hrefs.join(' | '));
    check('about.noExternalRequest', external.length === 0, external.join(' | '));
    await page.goto(BASE + '/#settings', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.settings-panel', { timeout: 10000 });
    const settingsText = await page.$eval('.settings-panel', (node) => node.textContent || '');
    check('about.settings.button', settingsText.includes('联系与反馈'), settingsText.slice(-160));
    check('about.noConsoleError', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 400));
    await page.close();
    await browser.close();
  }
} catch (error) {
  check('about.runtime', false, String(error && error.message ? error.message : error));
} finally {
  await server.stop().catch(() => {});
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, 'about-contact.json'), JSON.stringify({
    kind: 'ink-museum-v21-about-contact',
    capturedAt: nowIso(),
    checks,
    summary: { total: checks.length, pass: checks.filter((item) => item.status === 'pass').length, fail: checks.filter((item) => item.status === 'fail').length, pending: checks.filter((item) => item.status === 'pending').length }
  }, null, 2), 'utf8');
}
process.exitCode = checks.some((item) => item.status === 'fail') ? 1 : 0;
