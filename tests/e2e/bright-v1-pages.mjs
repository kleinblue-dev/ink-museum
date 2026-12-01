// 墨馆 v2.1 · Pages 线上冒烟（明亮主题 + 新音频）
// 用法：node tests/e2e/bright-v1-pages.mjs   产物：_qa-artifacts/bright-audio-v1/pages-*.png + pages.json
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT, launchBrowser, createCollector, allowedOriginsFor, nowIso, rel, sleep } from './harness.mjs';

const BASE = 'https://kleinblue-dev.github.io/ink-museum/';
const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'bright-audio-v1');
const checks = [];
function check(id, pass, detail) { checks.push({ id, status: pass ? 'pass' : 'fail', detail: detail === undefined ? '' : String(detail).slice(0, 700) }); return pass; }
const { browser } = await launchBrowser({ headless: true });
const result = { kind: 'ink-museum-bright-pages-smoke', capturedAt: nowIso(), base: BASE, checks };
try {
  await mkdir(OUT, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', colorScheme: 'light' });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  const collector = createCollector(page, { allowedOrigins: allowedOriginsFor(BASE) });
  const skipTutorial = async () => {
    try { await page.waitForSelector('[data-testid="onboarding"]', { timeout: 5000 }); const skip = page.getByRole('button', { name: /跳过/, exact: false }).first(); if ((await skip.count()) > 0) await skip.click({ timeout: 4000 }); await sleep(700); return true; } catch (err) { return false; }
  };
  const resp = await page.goto(BASE + '?fresh=1&v=a4c0e3c', { waitUntil: 'load', timeout: 45000 });
  check('pages.http', Boolean(resp) && resp.status() === 200, 'status=' + (resp && resp.status()));
  await page.waitForSelector('body[data-step="enter"]', { timeout: 20000 });
  const theme = await page.evaluate(() => ({
    title: document.title,
    themeColor: (document.querySelector('meta[name="theme-color"]') || {}).content || '',
    colorSchemeMeta: (document.querySelector('meta[name="color-scheme"]') || {}).content || '',
    bodyBg: getComputedStyle(document.body).backgroundColor,
    htmlBg: getComputedStyle(document.documentElement).backgroundColor,
    audioState: document.documentElement.dataset.audioState || '',
  }));
  result.theme = theme;
  check('pages.themeColor', String(theme.themeColor).toLowerCase() === '#f5f0e5', 'theme-color=' + theme.themeColor);
  check('pages.colorScheme', /light/i.test(theme.colorSchemeMeta), 'color-scheme=' + theme.colorSchemeMeta);
  check('pages.bodyLight', /rgb\(24[0-9], 2[0-9][0-9], 2[0-9][0-9]\)/.test(String(theme.bodyBg)) || !/rgb\([0-4][0-9], [0-4][0-9], [0-4][0-9]\)/.test(String(theme.bodyBg)), 'body bg=' + theme.bodyBg);
  check('pages.title', /墨馆/.test(theme.title), 'title=' + JSON.stringify(theme.title));
  const cssResp = await fetch(BASE + 'css/steps.css?v=a4c0e3c');
  const cssText = await cssResp.text();
  const kickerOk = /\.screen--enter\s+\.kicker\s*\{[^}]*var\(--ink-faint\)[^}]*text-shadow:\s*none/s.test(cssText);
  check('pages.kickerCss', kickerOk, '线上 steps.css 的 enter kicker 已修复=' + kickerOk + ' status=' + cssResp.status + ' len=' + cssText.length);
  const baseCss = await (await fetch(BASE + 'css/base.css?v=a4c0e3c')).text();
  check('pages.brightCss', /--paper-1:\s*#f5f0e5/.test(baseCss), '线上 base.css 含浅纸变量 --paper-1:#f5f0e5=' + /--paper-1:\s*#f5f0e5/.test(baseCss));
  const tut = await skipTutorial();
  check('pages.tutorial', tut, '教程自动弹=' + tut);
  await page.screenshot({ path: path.join(OUT, 'pages-home.png') });
  // 心迹
  const checkup = page.getByRole('button', { name: '心迹', exact: true }).first();
  if ((await checkup.count()) > 0) await checkup.click();
  await sleep(900);
  await page.screenshot({ path: path.join(OUT, 'pages-screening.png') });
  const screeningText = await page.evaluate(() => (document.body ? String(document.body.innerText || '') : ''));
  check('pages.screening', /心迹|筛查|PHQ-9|开始/.test(screeningText), 'screeningOpened');
  // 16题 → 报告
  const start = page.getByRole('button', { name: '开始', exact: true }).first();
  if ((await start.count()) > 0 && (await start.isVisible().catch(() => false))) await start.click();
  await sleep(500);
  const optionLabels = ['完全不会', '好几天', '一半以上的天数', '几乎每天'];
  const answers = [1, 2, 1, 2, 1, 2, 1, 2, 1, 1, 2, 1, 2, 1, 2, 1, 2];
  for (let i = 0; i < answers.length; i += 1) {
    const labels = i < 16 ? optionLabels : ['没有', '有一点', '比较明显', '很明显'];
    const option = page.getByRole('button', { name: labels[answers[i]], exact: true }).first();
    if ((await option.count()) > 0) await option.click().catch(() => {});
    await sleep(110);
    const next = page.getByRole('button', { name: '下一题', exact: true }).first();
    if ((await next.count()) > 0 && (await next.isVisible().catch(() => false))) await next.click().catch(() => {});
    await sleep(170);
  }
  const submit = page.getByRole('button', { name: '生成报告', exact: true }).first();
  if ((await submit.count()) > 0) await submit.click().catch(() => {});
  await sleep(1200);
  const reportText = await page.evaluate(() => (document.querySelector('#layers') ? String(document.querySelector('#layers').innerText || '') : ''));
  check('pages.report', reportText.length > 150 && /不是诊断/.test(reportText), 'reportTextLen=' + reportText.length);
  await page.screenshot({ path: path.join(OUT, 'pages-report.png') });
  await page.keyboard.press('Escape'); await sleep(700);
  // 回首页 → 墨侍（需先入馆到 pre，浮动入口在 enter/ink 隐藏）
  await page.goto(BASE + '?fresh=1&v=a4c0e3c', { waitUntil: 'load', timeout: 40000 });
  await page.waitForSelector('body[data-step="enter"]', { timeout: 15000 });
  await skipTutorial();
  await sleep(300);
  const enterBtn = page.getByRole('button', { name: '入馆', exact: true }).first();
  await enterBtn.click({ timeout: 8000 }).catch(() => {});
  await page.waitForSelector('body[data-step="pre"]', { timeout: 15000 }).catch(() => {});
  await sleep(400);
  const fab = page.locator('button.agent-fab').first();
  let agentOk = false;
  if ((await fab.count()) > 0) {
    await fab.click({ timeout: 6000 }).catch(() => {});
    try { await page.waitForSelector('.agent-drawer', { timeout: 8000 }); agentOk = true; } catch (err) { agentOk = false; }
    await sleep(400);
    const drawerText = await page.evaluate(() => (document.querySelector('.agent-drawer') ? String(document.querySelector('.agent-drawer').innerText || '') : ''));
    agentOk = agentOk && /程序|不是医生|墨侍/.test(drawerText);
    await page.screenshot({ path: path.join(OUT, 'pages-agent.png') });
    await page.keyboard.press('Escape'); await sleep(500);
  }
  check('pages.agent', agentOk, '墨侍抽屉 local=' + agentOk);
  // 声音
  const soundBtn = page.locator('button.corner-btn--sound').first();
  let audioOk = false; let audioState = '';
  if ((await soundBtn.count()) > 0) {
    await soundBtn.click({ timeout: 5000 }).catch(() => {});
    try { await page.waitForFunction(() => document.documentElement.dataset.audioState === 'playing', null, { timeout: 10000 }); audioOk = true; } catch (err) { audioOk = false; }
    audioState = await page.evaluate(() => ({ state: document.documentElement.dataset.audioState || '', src: (() => { const a = document.querySelector('audio'); return a ? String(a.currentSrc || a.src || '') : ''; })() }));
    await page.screenshot({ path: path.join(OUT, 'pages-audio.png') });
  }
  check('pages.audio', audioOk, '线上声音可播放 data-audio-state=' + JSON.stringify(audioState));
  const audioHead = await fetch(BASE + 'assets/audio/gaoshan-water.m4a');
  const audioBytes = (await audioHead.arrayBuffer()).byteLength;
  check('pages.audioFile', audioHead.status === 200 && audioBytes === 1110213, '线上音频 status=' + audioHead.status + ' bytes=' + audioBytes);
  const requests = collector.events.requests || [];
  const apiRequests = requests.filter((r) => r.url.includes('/api/'));
  check('pages.noApiRequests', apiRequests.length === 0, 'apiRequests=' + apiRequests.length);
  check('pages.zeroExternal', collector.externalRequests.length === 0, collector.externalRequests.slice(0, 3).map((e) => e.url).join(' | '));
  check('pages.noConsoleErrors', collector.consoleErrors.length === 0, collector.consoleErrors.slice(0, 3).map((e) => e.text).join(' | '));
  check('pages.noPageErrors', collector.pageErrors.length === 0, collector.pageErrors.slice(0, 3).map((e) => e.message).join(' | '));
  check('pages.noHttpErrors', collector.failedResponses.length === 0, collector.failedResponses.slice(0, 3).map((e) => e.status + ' ' + e.url).join(' | '));
  await ctx.close();
} catch (err) {
  check('pages.internal', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
} finally {
  await browser.close();
  result.summary = { checks: checks.length, pass: checks.filter((c) => c.status === 'pass').length, fail: checks.filter((c) => c.status === 'fail').length };
  await writeFile(path.join(OUT, 'pages.json'), JSON.stringify(result, null, 2), 'utf8');
  console.log('[pages] checks=' + result.summary.checks + ' pass=' + result.summary.pass + ' fail=' + result.summary.fail);
  for (const item of checks.filter((c) => c.status !== 'pass')) console.log('[pages][FAIL] ' + item.id + ' :: ' + item.detail.slice(0, 400));
  console.log('[pages] JSON=' + rel(path.join(OUT, 'pages.json')));
  process.exitCode = result.summary.fail > 0 ? 1 : 0;
}