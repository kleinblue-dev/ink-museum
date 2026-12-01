// 墨馆 v2.1 · 对比度复核（QA）：稳健背景取色（模态色）+ 顶层可见元素 + 大字豁免
// 用法：node tests/e2e/bright-v1-contrast.mjs   产物：_qa-artifacts/bright-audio-v1/contrast2.json + fail-*.png
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT, spawnQaServer, launchBrowser, nowIso, rel, sleep } from './harness.mjs';

const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'bright-audio-v1');
const BASE = 'http://127.0.0.1:8798';
const checks = [];
function check(id, pass, detail) { checks.push({ id, status: pass ? 'pass' : 'fail', detail: detail === undefined ? '' : String(detail).slice(0, 1200) }); return pass; }

async function analyzeScreen(page, screenshotDataUrl, screenName) {
  return page.evaluate(async ({ url, name }) => {
    const img = new Image(); img.src = url; await img.decode();
    const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const W = canvas.width; const H = canvas.height;
    const parse = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const rel = (rgb) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(rgb.r) + 0.7152 * f(rgb.g) + 0.0722 * f(rgb.b); };
    const blend = (top, bottom) => { const a = top.a + bottom.a * (1 - top.a); if (a <= 0.001) return { r: 0, g: 0, b: 0, a: 0 }; return { r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / a, g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / a, b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / a, a }; };
    const pixel = (x, y) => { const px = Math.min(W - 1, Math.max(0, Math.round(x))); const py = Math.min(H - 1, Math.max(0, Math.round(y))); const i = (py * W + px) * 4; return { r: data[i], g: data[i + 1], b: data[i + 2] }; };
    const dist = (a, b) => Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
    const modalColor = (rect, fg) => {
      const counts = new Map();
      const points = [];
      // 元素外扩 2px 的环 + 内部九宫格（避开中心字形）
      const pad = 2;
      const xs = [rect.left - pad, rect.left + pad, rect.left + rect.width / 2, rect.right - pad, rect.right + pad];
      const ys = [rect.top - pad, rect.top + pad, rect.top + rect.height / 2, rect.bottom - pad, rect.bottom + pad];
      for (const x of xs) for (const y of ys) points.push([x, y]);
      for (let gx = 0; gx <= 8; gx += 1) for (let gy = 0; gy <= 6; gy += 1) points.push([rect.left + (rect.width * gx) / 8, rect.top + (rect.height * gy) / 6]);
      for (const [x, y] of points) { if (x < 0 || y < 0 || x >= W || y >= H) continue; const c = pixel(x, y); const key = (c.r >> 4) + ',' + (c.g >> 4) + ',' + (c.b >> 4); if (!counts.has(key)) counts.set(key, { count: 0, sum: { r: 0, g: 0, b: 0 } }); const item = counts.get(key); item.count += 1; item.sum.r += c.r; item.sum.g += c.g; item.sum.b += c.b; }
      const sorted = [...counts.values()].sort((a, b) => b.count - a.count);
      const toColor = (item) => ({ r: item.sum.r / item.count, g: item.sum.g / item.count, b: item.sum.b / item.count });
      if (!sorted.length) return null;
      const first = toColor(sorted[0]);
      if (fg && dist(first, fg) < 26 && sorted[1]) return toColor(sorted[1]);
      return first;
    };
    const container = (() => {
      const layers = document.querySelector('#layers');
      if (layers) { const dialog = layers.querySelector('[role="dialog"], .overlay, .agent-drawer'); if (dialog && dialog.offsetParent !== null) return dialog; }
      return document.querySelector('#stage') || document.body;
    })();
    const candidates = [...container.querySelectorAll('h1,h2,h3,p,span,label,button,li,a,div,strong,em')].filter((el) => {
      if (el.children.length > 0) return false;
      const text = String(el.textContent || '').trim(); if (!text || text.length > 120) return false;
      if (el.closest('[aria-hidden="true"], [hidden]')) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 6 || rect.height < 5) return false;
      if (rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= innerWidth) return false;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.15) return false;
      // 被更高层（含 scrim）遮挡的元素跳过
      const cx = Math.min(innerWidth - 1, Math.max(1, rect.left + rect.width / 2));
      const cy = Math.min(innerHeight - 1, Math.max(1, rect.top + rect.height / 2));
      const top = document.elementFromPoint(cx, cy);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) return false;
      return true;
    }).slice(0, 30);
    const samples = [];
    for (const el of candidates) {
      const cs = getComputedStyle(el);
      const fgRaw = parse(cs.color); if (!fgRaw) continue;
      const rect = el.getBoundingClientRect();
      let node = el; let acc = { r: 255, g: 255, b: 255, a: 1 }; let hasImage = false; let depth = 0;
      while (node && node !== document.documentElement && depth < 14) {
        const ns = getComputedStyle(node);
        if (ns.backgroundImage && ns.backgroundImage !== 'none') { hasImage = true; break; }
        const bc = parse(ns.backgroundColor);
        if (bc && bc.a > 0) { acc = blend(bc, acc); if (bc.a >= 0.999) break; }
        node = node.parentElement; depth += 1;
      }
      let bg = acc; let bgMethod = 'computed';
      if (hasImage) { const modal = modalColor(rect, fgRaw); if (modal) { bg = modal; bgMethod = 'pixel-modal'; } }
      const fgEff = fgRaw.a < 1 ? blend({ ...fgRaw, a: fgRaw.a }, { ...bg, a: 1 }) : fgRaw;
      const ratio = (Math.max(rel(fgEff), rel(bg)) + 0.05) / (Math.min(rel(fgEff), rel(bg)) + 0.05);
      const fontSize = parseFloat(cs.fontSize) || 16;
      const bold = Number(cs.fontWeight) >= 600;
      const large = fontSize >= 24 || (fontSize >= 18.66 && bold);
      samples.push({ screen: name, tag: el.tagName, cls: String(el.className || '').slice(0, 40), text: String(el.textContent || '').trim().slice(0, 40), fg: cs.color, bg: 'rgb(' + Math.round(bg.r) + ',' + Math.round(bg.g) + ',' + Math.round(bg.b) + ')', bgMethod, ratio: Math.round(ratio * 100) / 100, fontSize, bold, large, threshold: large ? 3 : 4.5, pass: ratio >= (large ? 3 : 4.5) });
    }
    return samples;
  }, { url: screenshotDataUrl, name: screenName });
}

const server = await spawnQaServer({ baseURL: BASE, entryRel: 'scripts/serve-static.mjs', serverLogPath: path.join(OUT, 'contrast-static.log') });
const { browser } = await launchBrowser({ headless: true });
const report = { kind: 'ink-museum-bright-contrast-v1', capturedAt: nowIso(), screens: [], samples: [], checks };
try {
  await mkdir(OUT, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', colorScheme: 'light' });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  const click = async (name) => { const l = page.getByRole('button', { name, exact: true }).first(); await l.waitFor({ state: 'visible', timeout: 12000 }); await l.click(); };
  const clickAny = async (names) => { for (const n of names) { const l = page.getByRole('button', { name: n, exact: true }).first(); if ((await l.count()) > 0 && (await l.isVisible().catch(() => false))) { await l.click(); return; } } };
  const waitStep = async (s) => { await page.waitForSelector('body[data-step="' + s + '"]', { timeout: 20000 }); await page.waitForFunction(() => document.querySelectorAll('#stage .screen').length <= 1, null, { timeout: 5000 }).catch(() => {}); await sleep(200); };
  const waitAny = async (list) => { await page.waitForFunction((ls) => ls.includes(document.body.dataset.step), list, { timeout: 20000 }); await sleep(200); return page.evaluate(() => document.body.dataset.step); };
  const touch = async (phase, key) => { const i = page.locator('input#' + phase + '-' + key).first(); await i.click(); await i.press('ArrowRight'); await sleep(60); };
  const pick = async (groupRe, labelRe) => { const g = page.getByRole('group', { name: groupRe }).first(); if ((await g.count()) > 0) { const b = g.getByRole('button', { name: labelRe }).first(); if ((await b.count()) > 0 && (await b.isVisible().catch(() => false))) { await b.click(); return; } } const all = page.getByRole('button', { name: labelRe }); for (let i = 0; i < (await all.count()); i += 1) { if (await all.nth(i).isVisible().catch(() => false)) { await all.nth(i).click(); return; } } };
  const waitEnabled = async (re) => { await page.waitForFunction((src) => { const r = new RegExp(src); const b = [...document.querySelectorAll('button')].find((x) => r.test(x.textContent || '')); return Boolean(b && !b.disabled); }, re.source, { timeout: 10000 }).catch(() => {}); };
  const analyze = async (name) => {
    const buf = await page.screenshot({ path: path.join(OUT, 'contrast-' + name + '.png') });
    const samples = await analyzeScreen(page, 'data:image/png;base64,' + buf.toString('base64'), name);
    report.screens.push({ name, elements: samples.length, fails: samples.filter((s) => !s.pass).length });
    report.samples.push(...samples);
    return samples;
  };
  // tutorial（等浮层淡入稳定后采样）
  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load', timeout: 40000 });
  await page.waitForSelector('body[data-step="enter"]', { timeout: 20000 });
  try {
    await page.waitForSelector('[data-testid="onboarding"]', { timeout: 6000 });
    await sleep(900);
    await analyze('tutorial');
    await page.getByRole('button', { name: /跳过/, exact: false }).first().click({ timeout: 4000 });
    await sleep(800);
  } catch (err) { /* 教程未出现则跳过 */ }
  await analyze('enter');
  // scene
  await click('入馆'); await waitStep('pre');
  for (const k of ['tight', 'tired', 'scattered']) await touch('pre', k);
  await clickAny(['看看心境', '往里走']); await waitAny(['mood', 'scene']);
  if ((await page.evaluate(() => document.body.dataset.step)) === 'mood') { await pick(/此刻的心情/, /沉/); await pick(/昨夜睡得/, /浅/); await waitEnabled(/看看墨境/); await clickAny(['看看墨境']); await waitAny(['scene']); }
  await waitStep('scene'); await analyze('scene');
  const ci = await page.evaluate(() => [...document.querySelectorAll('.scene-card')].map((c, i) => ({ i, rec: /合此刻/.test(c.textContent || '') })));
  const rec = ci.find((c) => c.rec);
  await page.locator('.scene-card').nth(rec ? rec.i : 0).click(); await waitStep('line');
  await analyze('line');
  // ink tray
  await click('看一看'); await page.waitForSelector('.line-next.is-visible', { timeout: 12000 });
  await clickAny(['落墨']); await waitStep('ink');
  await page.locator('canvas.ink-canvas').first().waitFor({ state: 'visible', timeout: 12000 });
  await click('墨块'); await sleep(700); await analyze('inkTray');
  await page.keyboard.press('Escape'); await sleep(400);
  // reveal + journey report
  await clickAny(['收笔']); await waitStep('post');
  for (const k of ['tight', 'tired', 'scattered']) await touch('post', k);
  await pick(/像什么/, /静/); await waitEnabled(/收卷/); await clickAny(['收卷']); await waitStep('reveal'); await sleep(900);
  await analyze('reveal');
  const reportBtn = page.getByRole('button', { name: /看这一程|看报告/ }).first();
  if ((await reportBtn.count()) > 0) { await reportBtn.click().catch(() => {}); await sleep(1000); await analyze('report'); await page.keyboard.press('Escape'); await sleep(500); }
  // agent drawer
  const fab = page.locator('button.agent-fab').first();
  if ((await fab.count()) > 0) { await fab.click({ timeout: 6000 }).catch(() => {}); await sleep(900); await analyze('agent'); await page.keyboard.press('Escape'); await sleep(500); }
  // screening report
  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load', timeout: 40000 }); await page.waitForSelector('body[data-step="enter"]', { timeout: 15000 }); await sleep(400);
  const ck = page.getByRole('button', { name: '心迹', exact: true }).first();
  if ((await ck.count()) > 0) await ck.click();
  await sleep(800);
  const start = page.getByRole('button', { name: '开始', exact: true }).first();
  if ((await start.count()) > 0) await start.click();
  await sleep(400);
  const opts = ['完全不会', '好几天', '一半以上的天数', '几乎每天'];
  const answers = [1, 2, 1, 2, 1, 2, 1, 2, 1, 1, 2, 1, 2, 1, 2, 1, 2];
  for (let i = 0; i < answers.length; i += 1) {
    const labels = i < 16 ? opts : ['没有', '有一点', '比较明显', '很明显'];
    const b = page.getByRole('button', { name: labels[answers[i]], exact: true }).first();
    if ((await b.count()) > 0) await b.click().catch(() => {});
    await sleep(100);
    const n = page.getByRole('button', { name: '下一题', exact: true }).first();
    if ((await n.count()) > 0 && (await n.isVisible().catch(() => false))) await n.click().catch(() => {});
    await sleep(160);
  }
  const sub = page.getByRole('button', { name: '生成报告', exact: true }).first();
  if ((await sub.count()) > 0) await sub.click().catch(() => {});
  await sleep(1300);
  await analyze('screeningReport');
  // 失败元素证据截图（每个屏最多 2 个）
  const fails = report.samples.filter((s) => !s.pass);
  const shotFails = [];
  for (const name of [...new Set(fails.map((f) => f.screen))]) {
    // 无法从样本精确回找元素，改为整屏截图已存 contrast-<name>.png
    shotFails.push('contrast-' + name + '.png');
  }
  report.failScreenshots = shotFails;
  await ctx.close();
} catch (err) {
  check('contrast.internal', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
} finally {
  await browser.close();
  await server.stop();
}
const samples = report.samples;
const fails = samples.filter((s) => !s.pass);
report.summary = { screens: report.screens.length, samples: samples.length, fails: fails.length, minRatio: samples.length ? Math.min(...samples.map((s) => s.ratio)) : null };
check('contrast2.samples', samples.length >= 8, '对比度抽测样本=' + samples.length + '（≥8；WCAG AA，大字 3:1 例外）');
check('contrast2.aa', fails.length === 0, '全部样本达标；最低=' + report.summary.minRatio + (fails.length ? '；FAIL ' + fails.slice(0, 14).map((s) => s.screen + '/' + s.tag + ' "' + s.text + '"=' + s.ratio + ' (fg ' + s.fg + ' vs bg ' + s.bg + ')').join(' | ') : ''));
report.checks = checks;
report.summary.checks = checks.length;
report.summary.pass = checks.filter((c) => c.status === 'pass').length;
report.summary.fail = checks.filter((c) => c.status === 'fail').length;
await writeFile(path.join(OUT, 'contrast2.json'), JSON.stringify(report, null, 2), 'utf8');
console.log('[contrast2] screens=' + report.screens.length + ' samples=' + samples.length + ' fails=' + fails.length + ' minRatio=' + report.summary.minRatio);
for (const f of fails) console.log('[contrast2][FAIL] ' + f.screen + ' | ' + f.tag + ' ' + (f.cls ? '.' + f.cls : '') + ' "' + f.text + '" | ratio=' + f.ratio + ' threshold=' + f.threshold + ' | fg=' + f.fg + ' bg=' + f.bg + ' (' + f.bgMethod + ')');
console.log('[contrast2] checks=' + checks.length + ' pass=' + report.summary.pass + ' fail=' + report.summary.fail + ' JSON=' + rel(path.join(OUT, 'contrast2.json')));
process.exitCode = report.summary.fail > 0 ? 1 : 0;