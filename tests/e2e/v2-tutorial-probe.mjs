// 墨馆 v2 · 新手教程专项探针（文字/role 探测，不依赖 class）
// 用法：node tests/e2e/v2-tutorial-probe.mjs   产物：_qa-artifacts/v2-scaffold/tutorial-probe.json
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT, launchBrowser, spawnQaServer, nowIso, rel, sleep } from './harness.mjs';

const BASE = 'http://127.0.0.1:8798';
const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-scaffold');

function collect() {
  const out = { capturedAt: nowIso(), base: BASE, detected: false, selector: null, text: '', buttons: [], progress: [], steps: [], skip: {}, onboardingKey: null, checks: [] };
  return out;
}
function check(out, id, pass, detail) {
  out.checks.push({ id, status: pass ? 'pass' : 'fail', detail: detail || '' });
  console.log((pass ? 'PASS ' : 'FAIL ') + id + ' :: ' + (detail || ''));
}
async function findTutorial(page) {
  const testid = page.locator('[data-testid="onboarding"]').first();
  if ((await testid.count()) > 0 && (await testid.isVisible().catch(() => false))) return { selector: '[data-testid="onboarding"]', loc: testid };
  const skipBtn = page.getByRole('button', { name: /跳过/, exact: false }).first();
  const nextBtn = page.getByRole('button', { name: /继续|开始|下一步/, exact: false }).first();
  const skipVisible = (await skipBtn.count()) > 0 && (await skipBtn.isVisible().catch(() => false));
  const nextVisible = (await nextBtn.count()) > 0 && (await nextBtn.isVisible().catch(() => false));
  if (skipVisible && nextVisible) return { selector: 'role:跳过+继续', loc: skipBtn };
  const dialog = page.locator('#layers [role="dialog"], [role="dialog"]').first();
  if ((await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false))) {
    const dialogText = String(await dialog.innerText().catch(() => ''));
    if (/跳过|继续|开始|新手|第\s*1\s*步/.test(dialogText)) return { selector: 'dialog:教程', loc: dialog };
  }
  const progress = page.getByText(/1\s*\/\s*3/).first();
  if ((await progress.count()) > 0 && (await progress.isVisible().catch(() => false))) return { selector: 'text:1 / 3', loc: progress };
  for (const selector of ['#onboarding', '.onboarding', '.onboarding-overlay', '[data-onboarding]']) {
    const loc = page.locator(selector).first();
    if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) return { selector, loc };
  }
  return null;
}
async function waitTutorial(page, timeout = 4000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = await findTutorial(page);
    if (found) return found;
    await sleep(200);
  }
  return null;
}
async function text(page) { return page.evaluate(() => (document.body ? String(document.body.innerText || '') : '')).catch(() => ''); }

const server = await spawnQaServer({ baseURL: BASE, entryRel: 'scripts/serve-static.mjs', serverLogPath: path.join(OUT, 'tutorial-static.log') });
const handle = await launchBrowser({ headless: true });
const out = collect();
try {
  // 场景 A：首次进入自动弹 + 三步文案
  const contextA = await handle.browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const pageA = await contextA.newPage();
  await pageA.goto(BASE + '/?fresh=1', { waitUntil: 'load', timeout: 30000 });
  await pageA.waitForSelector('body[data-step="enter"]', { timeout: 15000 });
  const found = await waitTutorial(pageA, 4000);
  out.detected = Boolean(found);
  out.selector = found ? found.selector : null;
  out.text = String(await text(pageA)).slice(0, 400);
  out.buttons = await pageA.evaluate(() => Array.from(document.querySelectorAll('button')).filter((b) => b.offsetParent !== null).map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim()).filter(Boolean));
  check(out, 'tutorial.autoOpen', out.detected, 'selector=' + out.selector + ' buttons=' + out.buttons.join(','));
  const dialogTextA = await (async () => {
    const d = pageA.locator('#layers [role="dialog"], [role="dialog"]').first();
    return (await d.count()) > 0 ? String(await d.innerText().catch(() => '')) : '';
  })();
  out.dialogText = dialogTextA.slice(0, 400);
  check(out, 'tutorial.progress', /1\s*\/\s*3/.test(out.text) || /1\s*\/\s*3/.test(dialogTextA) || /第\s*1\s*步|第一步/.test(dialogTextA), 'dialogText=' + JSON.stringify(dialogTextA.slice(0, 160)));
  if (out.detected) {
    await pageA.screenshot({ path: path.join(OUT, 'tutorial-1.png') });
    for (let i = 0; i < 4; i += 1) {
      const btn = pageA.getByRole('button', { name: /继续|开始|下一步/, exact: false }).first();
      if (!(await btn.count()) || !(await btn.isVisible().catch(() => false))) break;
      await btn.click();
      await sleep(500);
      const t = String(await text(pageA));
      out.progress.push(t.slice(0, 120));
      if (i === 0) await pageA.screenshot({ path: path.join(OUT, 'tutorial-2.png') });
      if (!(await findTutorial(pageA))) break;
    }
    await sleep(500);
    out.steps = out.progress.length;
    const stillTutorial = await findTutorial(pageA);
    check(out, 'tutorial.finish', !stillTutorial, 'steps=' + out.steps + ' still=' + Boolean(stillTutorial));
    await pageA.screenshot({ path: path.join(OUT, 'tutorial-3.png') });
  }
  out.onboardingKey = await pageA.evaluate(() => { try { return localStorage.getItem('ink-museum.onboarded.v2'); } catch (e) { return null; } });
  check(out, 'tutorial.persisted', Boolean(out.onboardingKey), 'key=' + JSON.stringify(out.onboardingKey));
  // 刷新后不应再自动弹（已看过教程）
  await pageA.goto(BASE + '/?fresh=1', { waitUntil: 'load', timeout: 30000 });
  await pageA.waitForSelector('body[data-step="enter"]', { timeout: 15000 });
  const afterReload = await findTutorial(pageA);
  check(out, 'tutorial.notBlocking', !afterReload, 'reloadedTutorial=' + Boolean(afterReload));
  await contextA.close();

  // 场景 C：新会话，Esc/跳过 路径
  const contextC = await handle.browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const pageC = await contextC.newPage();
  await pageC.goto(BASE + '/?fresh=1', { waitUntil: 'load', timeout: 30000 });
  await pageC.waitForSelector('body[data-step="enter"]', { timeout: 15000 });
  const foundC = await waitTutorial(pageC, 4000);
  const skipBtn = pageC.getByRole('button', { name: /跳过/, exact: false }).first();
  let skipped = false;
  if (foundC) {
    if ((await skipBtn.count()) > 0 && (await skipBtn.isVisible().catch(() => false))) { await skipBtn.click(); skipped = true; }
    else { await pageC.keyboard.press('Escape'); skipped = true; }
    await sleep(600);
  }
  let afterSkip = await findTutorial(pageC);
  const skipDeadline = Date.now() + 2500;
  while (afterSkip && Date.now() < skipDeadline) { await sleep(200); afterSkip = await findTutorial(pageC); }
  out.skip = { found: Boolean(foundC), skipped, closed: !afterSkip };
  check(out, 'tutorial.skip', Boolean(foundC) && skipped && !afterSkip, JSON.stringify(out.skip));
  await contextC.close();

  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, 'tutorial-probe.json'), JSON.stringify(out, null, 2), 'utf8');
  const failed = out.checks.filter((item) => item.status !== 'pass').length;
  console.log('[tutorial-probe] checks=' + out.checks.length + ' fail=' + failed + ' JSON=' + rel(path.join(OUT, 'tutorial-probe.json')));
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  await handle.browser.close();
  await server.stop();
}