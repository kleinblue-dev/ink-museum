// 墨馆 v2 · Pages 线上冒烟（QA）：首页/心迹/墨侍 local + 0 console error + 0 外链 + 无 /api 请求
// 用法：node tests/e2e/v2-pages-smoke.mjs   产物：_qa-artifacts/v2-final/pages-smoke.json + 截图
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT, launchBrowser, allowedOriginsFor, createCollector, nowIso, rel, sleep } from './harness.mjs';

const BASE = 'https://kleinblue-dev.github.io/ink-museum/';
const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-final');
await mkdir(OUT, { recursive: true });
const checks = [];
function check(id, pass, detail) {
  checks.push({ id, status: pass ? 'pass' : 'fail', detail: detail === undefined ? '' : String(detail).slice(0, 500) });
  console.log((pass ? 'PASS ' : 'FAIL ') + id + ' :: ' + String(detail || '').slice(0, 250));
}
const { browser } = await launchBrowser({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  const collector = createCollector(page, { allowedOrigins: allowedOriginsFor(BASE) });
  const resp = await page.goto(BASE + '?fresh=1', { waitUntil: 'load', timeout: 45000 });
  check('pages.http', resp && resp.status() === 200, 'status=' + (resp && resp.status()));
  await page.waitForSelector('body[data-step="enter"]', { timeout: 20000 });
  const title = await page.title();
  check('pages.title', /墨馆/.test(title), JSON.stringify(title));
  // 教程（线上 core 已加 testid；等待自动弹）
  let tutorial = false;
  try {
    await page.waitForSelector('[data-testid="onboarding"]', { timeout: 4000 });
    tutorial = true;
    const skip = page.getByRole('button', { name: /跳过/, exact: false }).first();
    if ((await skip.count()) > 0) await skip.click({ timeout: 4000 });
    await sleep(600);
  } catch { tutorial = false; }
  check('pages.tutorial', tutorial, 'autoOpen=' + tutorial);
  await page.screenshot({ path: path.join(OUT, 'pages-home.png') });
  // 入馆 → pre
  const enter = page.getByRole('button', { name: '入馆', exact: true }).first();
  await enter.click({ timeout: 8000 });
  await page.waitForSelector('body[data-step="pre"]', { timeout: 15000 });
  check('pages.enterToPre', true, 'step=pre');
  // 回首页，打开心迹
  await page.goto(BASE + '?fresh=1', { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('body[data-step="enter"]', { timeout: 15000 });
  try { const skip = page.getByRole('button', { name: /跳过/, exact: false }).first(); if ((await skip.count()) > 0 && (await skip.isVisible().catch(() => false))) await skip.click({ timeout: 3000 }); } catch {}
  const checkup = page.getByRole('button', { name: /心迹/, exact: false }).first();
  let screeningOpened = false;
  if ((await checkup.count()) > 0) {
    await checkup.click({ timeout: 8000 });
    await sleep(800);
    const text = await page.evaluate(() => (document.body ? String(document.body.innerText || '') : ''));
    screeningOpened = /心迹|筛查|PHQ-9|开始/.test(text);
  }
  check('pages.screening', screeningOpened, 'screeningOpened=' + screeningOpened);
  await page.screenshot({ path: path.join(OUT, 'pages-screening.png') });
  await page.keyboard.press('Escape');
  await sleep(600);
  // 若筛查浮层仍在（Esc 未关），点「合上」
  const closing = page.locator('#layers .overlay').first();
  if ((await closing.count()) > 0 && (await closing.isVisible().catch(() => false))) {
    const closeBtn = page.getByRole('button', { name: /合上|关闭/, exact: false }).first();
    if ((await closeBtn.count()) > 0) await closeBtn.click({ timeout: 4000 }).catch(() => {});
    await sleep(600);
  }
  // 墨侍：回到干净首页（避免筛查浮层遮挡），再点浮动入口
  await page.goto(BASE + '?fresh=1', { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('body[data-step="enter"]', { timeout: 15000 });
  try { const skipNow = page.getByRole('button', { name: /跳过/, exact: false }).first(); if ((await skipNow.count()) > 0 && (await skipNow.isVisible().catch(() => false))) await skipNow.click({ timeout: 3000 }); } catch (err) {}
  await sleep(400);
  // 墨侍浮动入口在 enter/ink 步按 CSS 隐藏：先进入 pre 再点
  await page.getByRole('button', { name: '入馆', exact: true }).first().click({ timeout: 8000 }).catch(() => {});
  await page.waitForSelector('body[data-step="pre"]', { timeout: 15000 }).catch(() => {});
  await sleep(400);
  const layerCount = await page.locator('#layers > *').count();
  const agentBtn = page.locator('button.agent-fab, [aria-label*="墨侍"], [data-agent], [data-testid*="agent"], button:has-text("墨侍")').first();
  let agentOk = false;
  let agentDebug = 'layersBefore=' + layerCount + ';';
  if ((await agentBtn.count()) > 0) {
    await agentBtn.click({ timeout: 8000 }).catch((err) => { agentDebug += 'clickErr=' + err.message.split('\n')[0] + ';'; });
    try {
      await page.waitForSelector('.agent-drawer, #agent-root .agent-drawer, [aria-labelledby="agent-dialog-title"]', { timeout: 8000 });
      agentDebug += 'drawer=open;';
    } catch (err) { agentDebug += 'drawerTimeout;'; }
    await sleep(400);
    const input = page.locator('.agent-drawer textarea, #agent-root textarea, textarea[aria-label="写一句就好"]').first();
    if ((await input.count()) > 0) {
      await input.fill('最近有点累');
      const send = page.locator('.agent-form button[type="submit"], .agent-drawer button[aria-label="说"], button[aria-label="说"]').first();
      if ((await send.count()) > 0) {
        await send.click({ timeout: 5000 }).catch(() => {});
        try {
          await page.waitForFunction(() => document.querySelectorAll('.agent-msg.is-bot').length >= 2, null, { timeout: 8000 });
        } catch (err) { /* ignore */ }
      }
      await sleep(500);
      const botReplies = await page.evaluate(() => Array.from(document.querySelectorAll('.agent-msg.is-bot')).map((node) => String(node.innerText || '')));
      const drawerText = await page.evaluate(() => (document.querySelector('.agent-drawer') ? String(document.querySelector('.agent-drawer').innerText || '') : ''));
      agentOk = botReplies.length >= 2 && botReplies[botReplies.length - 1].length > 5 && /程序|不是医生|墨侍/.test(drawerText);
      agentDebug += 'botReplies=' + botReplies.length + ';';
    } else { agentDebug += 'noInput;'; }
  } else { agentDebug += 'noFab;'; }
  check('pages.agentLocal', agentOk, 'agentOk=' + agentOk + ' ' + String(agentDebug || ''));
  await page.screenshot({ path: path.join(OUT, 'pages-agent.png') });
  const requests = collector.events.requests || [];
  const apiRequests = requests.filter((req) => req.url.includes('/api/'));
  const external = collector.externalRequests;
  const consoleErrors = collector.consoleErrors;
  const pageErrors = collector.pageErrors;
  check('pages.noApiRequests', apiRequests.length === 0, 'apiRequests=' + apiRequests.length);
  check('pages.zeroExternal', external.length === 0, external.map((e) => e.url).join(',').slice(0, 300));
  check('pages.noConsoleErrors', consoleErrors.length === 0, consoleErrors.map((e) => e.text).join(' | ').slice(0, 400));
  check('pages.noPageErrors', pageErrors.length === 0, pageErrors.map((e) => e.message).join(' | ').slice(0, 300));
  await context.close();
} catch (err) {
  check('pages.internal', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
} finally {
  await browser.close();
  const failed = checks.filter((item) => item.status !== 'pass').length;
  const payload = { kind: 'ink-museum-v2-pages-smoke', capturedAt: nowIso(), base: BASE, checks, summary: { checks: checks.length, pass: checks.filter((c) => c.status === 'pass').length, fail: failed } };
  await writeFile(path.join(OUT, 'pages-smoke.json'), JSON.stringify(payload, null, 2), 'utf8');
  console.log('[pages-smoke] checks=' + checks.length + ' fail=' + failed + ' JSON=' + rel(path.join(OUT, 'pages-smoke.json')));
  process.exitCode = failed > 0 ? 1 : 0;
}