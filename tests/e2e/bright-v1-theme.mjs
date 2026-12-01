// 墨馆 v2.1 改版验收 · 明亮主题（QA 独立）
// 用法：node tests/e2e/bright-v1-theme.mjs   产物：_qa-artifacts/bright-audio-v1/（截图 + theme.json）
import path from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT, spawnQaServer, launchBrowser, createCollector, allowedOriginsFor, nowIso, rel, sleep } from './harness.mjs';

const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'bright-audio-v1');
const DARK_BASE = path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-final');
const STATIC = 'http://127.0.0.1:8798';
const checks = [];
function check(id, pass, detail) { checks.push({ id, status: pass ? 'pass' : 'fail', detail: detail === undefined ? '' : String(detail).slice(0, 900) }); return pass; }

const SCREEN_OLD = {
  enter: 'local-1440-01-enter.png', pre: 'local-1440-02-pre.png', mood: 'local-1440-03-mood.png', scene: 'local-1440-03b-scene.png',
  line: 'local-1440-04-line.png', ink: 'local-1440-07-tray.png', post: 'local-1440-05-post.png', reveal: 'local-1440-06-reveal.png',
  gallery: 'local-1440-07-gallery.png', about: 'local-1440-08-about.png', report: 'local-1440-07-journey-report.png',
  screeningReport: 'screening-report.png', history: 'history.png', agent: 'agent-local.png',
};

async function meanLumOfDataUrl(page, dataUrl) {
  return page.evaluate(async (url) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    let sum = 0; let count = 0; let dark = 0;
    for (let y = 0; y < canvas.height; y += 6) for (let x = 0; x < canvas.width; x += 6) { const i = (y * canvas.width + x) * 4; const L = lum(data[i], data[i + 1], data[i + 2]); sum += L; count += 1; if (L < 0.05) dark += 1; }
    return { meanLum: sum / count, darkRatio: dark / count, width: canvas.width, height: canvas.height };
  }, dataUrl);
}

async function contrastSamples(page, dataUrl) {
  return page.evaluate(async (url) => {
    const img = new Image(); img.src = url; await img.decode();
    const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const parse = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const rel = (rgb) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(rgb.r) + 0.7152 * f(rgb.g) + 0.0722 * f(rgb.b); };
    const blend = (top, bottom) => { const a = top.a + bottom.a * (1 - top.a); if (a <= 0.001) return { r: 0, g: 0, b: 0, a: 0 }; return { r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / a, g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / a, b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / a, a }; };
    const leaves = [...document.querySelectorAll('h1,h2,h3,p,span,label,button,li,a,div')].filter((el) => {
      if (el.children.length > 0) return false;
      const text = String(el.textContent || '').trim();
      if (text.length < 1 || text.length > 90) return false;
      const rect = el.getBoundingClientRect();
      return el.offsetParent !== null && rect.width > 4 && rect.height > 4 && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
    }).slice(0, 12);
    const samples = [];
    for (const el of leaves) {
      const cs = getComputedStyle(el);
      const fg = parse(cs.color);
      if (!fg) continue;
      let node = el; let acc = { r: 255, g: 255, b: 255, a: 1 }; let hasImage = false; let depth = 0;
      while (node && node !== document.documentElement && depth < 12) {
        const ns = getComputedStyle(node);
        if (ns.backgroundImage && ns.backgroundImage !== 'none') { hasImage = true; break; }
        const bc = parse(ns.backgroundColor);
        if (bc && bc.a > 0) { acc = blend(acc, bc); if (bc.a >= 0.999) break; }
        node = node.parentElement; depth += 1;
      }
      const rect = el.getBoundingClientRect();
      let bg = { r: acc.r, g: acc.g, b: acc.b };
      let bgMethod = 'computed';
      if (hasImage) {
        const x = Math.min(canvas.width - 1, Math.max(0, Math.round(rect.left + 3)));
        const y = Math.min(canvas.height - 1, Math.max(0, Math.round(rect.top + 3)));
        const i = (y * canvas.width + x) * 4;
        bg = { r: data[i], g: data[i + 1], b: data[i + 2] }; bgMethod = 'pixel';
      }
      const Lf = rel(fg); const Lb = rel(bg);
      const ratio = (Math.max(Lf, Lb) + 0.05) / (Math.min(Lf, Lb) + 0.05);
      samples.push({ text: String(el.textContent || '').trim().slice(0, 24), tag: el.tagName, fg: cs.color, bg: 'rgb(' + Math.round(bg.r) + ',' + Math.round(bg.g) + ',' + Math.round(bg.b) + ')', bgMethod, ratio: Math.round(ratio * 100) / 100, fontSize: cs.fontSize, fontWeight: cs.fontWeight });
    }
    return samples;
  }, dataUrl);
}

async function capture(page, name, opts = {}) {
  const file = path.join(OUT, opts.prefix ? name + '-' + opts.prefix : name) + '.png';
  const buffer = await page.screenshot({ path: file, fullPage: false });
  const dataUrl = 'data:image/png;base64,' + buffer.toString('base64');
  const stats = await meanLumOfDataUrl(page, dataUrl);
  const bodyBg = await page.evaluate(() => {
    const b = document.body; const s = getComputedStyle(b);
    const html = getComputedStyle(document.documentElement);
    return { body: s.backgroundColor, html: html.backgroundColor, colorScheme: getComputedStyle(document.documentElement).colorScheme || '', themeColor: (document.querySelector('meta[name="theme-color"]') || {}).content || '' };
  });
  return { file: rel(file), ...stats, bodyBg };
}

async function pageFree(page) {
  return page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, innerWidth: innerWidth, step: document.body.dataset.step }));
}

async function clickName(page, name) {
  const loc = page.getByRole('button', { name, exact: true }).first();
  await loc.waitFor({ state: 'visible', timeout: 12000 });
  await loc.click();
}
async function clickAny(page, names) {
  for (const name of names) {
    const loc = page.getByRole('button', { name, exact: true }).first();
    if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) { await loc.click(); return name; }
  }
  throw new Error('找不到按钮: ' + names.join('/'));
}
async function waitStep(page, step, timeout = 20000) {
  await page.waitForSelector('body[data-step="' + step + '"]', { timeout });
  await page.waitForFunction(() => document.querySelectorAll('#stage .screen').length <= 1, null, { timeout: 5000 }).catch(() => {});
  await sleep(150);
}
async function waitStepAny(page, steps, timeout = 20000) {
  await page.waitForFunction((list) => list.includes(document.body.dataset.step), steps, { timeout });
  await page.waitForFunction(() => document.querySelectorAll('#stage .screen').length <= 1, null, { timeout: 5000 }).catch(() => {});
  await sleep(150);
  return page.evaluate(() => document.body.dataset.step);
}
async function touchScale(page, phase, key) {
  const input = page.locator('input#' + phase + '-' + key).first();
  await input.waitFor({ state: 'visible', timeout: 10000 });
  await input.click(); await input.press('ArrowRight'); await sleep(80);
}
async function pickGroup(page, groupRe, labelRe) {
  const group = page.getByRole('group', { name: groupRe }).first();
  if ((await group.count()) > 0) {
    const btn = group.getByRole('button', { name: labelRe }).first();
    if ((await btn.count()) > 0 && (await btn.isVisible().catch(() => false))) { await btn.click(); return true; }
  }
  const all = page.getByRole('button', { name: labelRe });
  for (let i = 0; i < (await all.count()); i += 1) { if (await all.nth(i).isVisible().catch(() => false)) { await all.nth(i).click(); return true; } }
  return false;
}
async function waitEnabled(page, nameRe, timeout = 10000) {
  await page.waitForFunction((source) => { const re = new RegExp(source); const btn = [...document.querySelectorAll('button')].find((b) => re.test((b.textContent || '') + (b.getAttribute('aria-label') || ''))); return Boolean(btn && !btn.disabled); }, nameRe.source, { timeout }).catch(() => {});
}
async function dismissTutorial(page, captureTutorial) {
  let found = null;
  for (let i = 0; i < 20; i += 1) {
    const el = page.locator('[data-testid="onboarding"]').first();
    if ((await el.count()) > 0 && (await el.isVisible().catch(() => false))) { found = el; break; }
    await sleep(200);
  }
  if (!found) return null;
  await sleep(800);
  if (captureTutorial) await captureTutorial();
  const skip = page.getByRole('button', { name: /跳过/, exact: false }).first();
  if ((await skip.count()) > 0) await skip.click({ timeout: 5000 }).catch(() => {});
  await sleep(700);
  return 'tutorial';
}
async function gotoFresh(page) {
  await page.goto(STATIC + '/?fresh=1', { waitUntil: 'load', timeout: 40000 });
  await page.waitForSelector('body[data-step="enter"]', { timeout: 20000 });
}

function textSpec(page, shot) { return contrastSamples(page, shot).catch(() => []); }

async function walk(page, tag, collector, opts = {}) {
  const result = { tag, screens: {}, samples: [], overflow: [], consoleErrors: [], pageErrors: [], external: [], httpErrors: [] };
  const record = async (name, oldName) => {
    const shot = await capture(page, name, { prefix: tag });
    const samples = await textSpec(page, 'data:image/png;base64,' + (await readFile(path.join(PROJECT_ROOT, shot.file))).toString('base64'));
    result.screens[name] = { ...shot, oldBaseline: oldName || null, pixelFree: await pageFree(page) };
    for (const sample of samples) result.samples.push({ screen: name, ...sample });
    if (oldName) {
      const oldPath = path.join(DARK_BASE, oldName);
      if (existsSync(oldPath)) {
        const oldBuf = await readFile(oldPath);
        const oldStats = await meanLumOfDataUrl(page, 'data:image/png;base64,' + oldBuf.toString('base64'));
        result.screens[name].oldMeanLum = oldStats.meanLum;
        result.screens[name].oldDarkRatio = oldStats.darkRatio;
      }
    }
    return shot;
  };
  // 教程 / enter
  await gotoFresh(page);
  const tut = await dismissTutorial(page, async () => { await record('tutorial'); });
  await record('enter', SCREEN_OLD.enter);
  await clickName(page, '入馆');
  await waitStep(page, 'pre');
  for (const key of ['tight', 'tired', 'scattered']) await touchScale(page, 'pre', key);
  await record('pre', SCREEN_OLD.pre);
  await clickAny(page, ['看看心境', '往里走']);
  await waitStepAny(page, ['mood', 'scene']);
  if ((await page.evaluate(() => document.body.dataset.step)) === 'mood') {
    await pickGroup(page, /此刻的心情/, /沉/);
    await pickGroup(page, /昨夜睡得/, /浅/);
    await waitEnabled(page, /看看墨境/);
    await record('mood', SCREEN_OLD.mood);
    await clickAny(page, ['看看墨境']);
    await waitStepAny(page, ['scene']);
  }
  await waitStep(page, 'scene');
  await record('scene', SCREEN_OLD.scene);
  const cardInfo = await page.evaluate(() => [...document.querySelectorAll('.scene-card')].map((c, i) => ({ i, rec: /合此刻/.test(c.textContent || '') })));
  const rec = cardInfo.find((c) => c.rec);
  await page.locator('.scene-card').nth(rec ? rec.i : 0).click();
  await waitStep(page, 'line');
  await record('line', SCREEN_OLD.line);
  await clickName(page, '看一看');
  await page.waitForSelector('.line-next.is-visible', { timeout: 12000 });
  await clickAny(page, ['落墨']);
  await waitStep(page, 'ink');
  await page.locator('canvas.ink-canvas').first().waitFor({ state: 'visible', timeout: 12000 });
  await record('ink', SCREEN_OLD.ink);
  await clickName(page, '墨块');
  await sleep(700);
  await record('inkTray');
  await page.keyboard.press('Escape');
  await sleep(400);
  await clickAny(page, ['收笔']);
  await waitStep(page, 'post');
  for (const key of ['tight', 'tired', 'scattered']) await touchScale(page, 'post', key);
  await pickGroup(page, /像什么/, /静/);
  await waitEnabled(page, /收卷/);
  await record('post', SCREEN_OLD.post);
  await clickAny(page, ['收卷']);
  await waitStep(page, 'reveal', 30000);
  await sleep(800);
  await record('reveal', SCREEN_OLD.reveal);
  // gallery / about
  await clickName(page, '馆藏');
  await page.waitForSelector('#layers .overlay, #layers [role="dialog"]', { timeout: 10000 }).catch(() => {});
  await sleep(700);
  await record('gallery', SCREEN_OLD.gallery);
  await page.keyboard.press('Escape'); await sleep(600);
  await clickName(page, '关于');
  await page.waitForSelector('#layers .overlay, #layers [role="dialog"]', { timeout: 10000 }).catch(() => {});
  await sleep(600);
  await record('about', SCREEN_OLD.about);
  await page.keyboard.press('Escape'); await sleep(600);
  // journey report
  const reportBtn = page.getByRole('button', { name: /看这一程|看报告/ }).first();
  if ((await reportBtn.count()) > 0) { await reportBtn.click().catch(() => {}); await sleep(900); await record('report', SCREEN_OLD.report); await page.keyboard.press('Escape'); await sleep(600); }
  // agent
  const fab = page.locator('button.agent-fab').first();
  if ((await fab.count()) > 0) { await fab.click({ timeout: 6000 }).catch(() => {}); await sleep(900); await record('agent', SCREEN_OLD.agent); await page.keyboard.press('Escape'); await sleep(500); }
  // settings / history
  await page.goto(STATIC + '/?fresh=1#settings', { waitUntil: 'load', timeout: 40000 }); await sleep(1000); await record('settings');
  await page.keyboard.press('Escape'); await sleep(500);
  await page.goto(STATIC + '/?fresh=1#history', { waitUntil: 'load', timeout: 40000 }); await sleep(1000); await record('history', SCREEN_OLD.history);
  await page.keyboard.press('Escape'); await sleep(500);
  // screening intro + report
  await page.goto(STATIC + '/?fresh=1', { waitUntil: 'load', timeout: 40000 });
  await page.waitForSelector('body[data-step="enter"]', { timeout: 15000 });
  await sleep(500);
  const skip2 = page.getByRole('button', { name: /跳过/, exact: false }).first();
  if ((await skip2.count()) > 0 && (await skip2.isVisible().catch(() => false))) await skip2.click({ timeout: 4000 }).catch(() => {});
  await sleep(400);
  const checkup = page.getByRole('button', { name: '心迹', exact: true }).first();
  if ((await checkup.count()) > 0) await checkup.click();
  await sleep(900);
  await record('screening');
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
    await sleep(120);
    const next = page.getByRole('button', { name: '下一题', exact: true }).first();
    if ((await next.count()) > 0 && (await next.isVisible().catch(() => false))) await next.click().catch(() => {});
    await sleep(180);
  }
  const submit = page.getByRole('button', { name: '生成报告', exact: true }).first();
  if ((await submit.count()) > 0) await submit.click().catch(() => {});
  await sleep(1200);
  await record('screeningReport', SCREEN_OLD.screeningReport);
  // 收集事件
  result.consoleErrors = collector.consoleErrors.map((e) => e.text);
  result.pageErrors = collector.pageErrors.map((e) => e.message);
  result.external = collector.externalRequests.map((e) => e.url);
  result.httpErrors = collector.failedResponses.map((e) => e.status + ' ' + e.url);
  return result;
}

async function overflowProbe(page, widths) {
  const rows = [];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width >= 700 ? 900 : 844 });
    await sleep(150);
    const info = await pageFree(page);
    rows.push({ width, ...info });
  }
  return rows;
}

const server = await spawnQaServer({ baseURL: STATIC, entryRel: 'scripts/serve-static.mjs', serverLogPath: path.join(OUT, 'static.log') });
const { browser } = await launchBrowser({ headless: true });
const report = { kind: 'ink-museum-bright-theme-v1', capturedAt: nowIso(), viewports: [], checks, screens: [], samples: [], tones: [], overflow: [] };
try {
  await rm(OUT, { recursive: true, force: true }).catch(() => {});
  await mkdir(OUT, { recursive: true });
  // 1440 全量走查
  let ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', colorScheme: 'light' });
  let page = await ctx.newPage(); page.setDefaultTimeout(15000);
  let collector = createCollector(page, { allowedOrigins: allowedOriginsFor(STATIC) });
  const walk1440 = await walk(page, '1440', collector);
  report.viewports.push({ name: '1440x900', screens: Object.keys(walk1440.screens).length });
  report.screens.push(...Object.entries(walk1440.screens).map(([name, data]) => ({ viewport: '1440', name, ...data })));
  report.samples.push(...walk1440.samples);
  report.consoleErrors = (report.consoleErrors || []).concat(walk1440.consoleErrors);
  report.pageErrors = (report.pageErrors || []).concat(walk1440.pageErrors);
  report.external = (report.external || []).concat(walk1440.external);
  report.httpErrors = (report.httpErrors || []).concat(walk1440.httpErrors);
  // 390 全量走查（含 320/375/430 溢出探针）
  await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', colorScheme: 'light', isMobile: true, hasTouch: true });
  page = await ctx.newPage(); page.setDefaultTimeout(15000);
  collector = createCollector(page, { allowedOrigins: allowedOriginsFor(STATIC) });
  const walk390 = await walk(page, '390', collector);
  report.viewports.push({ name: '390x844', screens: Object.keys(walk390.screens).length });
  report.screens.push(...Object.entries(walk390.screens).map(([name, data]) => ({ viewport: '390', name, ...data })));
  report.samples.push(...walk390.samples);
  report.consoleErrors = (report.consoleErrors || []).concat(walk390.consoleErrors);
  report.pageErrors = (report.pageErrors || []).concat(walk390.pageErrors);
  report.external = (report.external || []).concat(walk390.external);
  report.httpErrors = (report.httpErrors || []).concat(walk390.httpErrors);
  // 390 下对代表屏做 320/375/430 溢出探针
  await gotoFresh(page);
  const widths = [320, 375, 430];
  const overflowRows = await overflowProbe(page, widths);
  report.overflow.push(...overflowRows.map((row) => ({ screen: 'enter', ...row })));
  report.samples.push(...[]);
  // 六 tone 可区分：6 种情绪各跑到 line，采样截图平均 RGB
  const emotionMod = await import(new URL('../../js/assessment/emotion.js', import.meta.url).href);
  const emotionsMod = await import(new URL('../../content/emotions.js', import.meta.url).href);
  const targets = new Map();
  for (const tight of [1, 3, 5, 7]) for (const tired of [1, 3, 5, 7]) for (const scattered of [1, 3, 5, 7]) for (const valence of [1, 2, 3]) for (const sleep of [1, 2, 3]) {
    const res = emotionMod.classifyEmotion({ tight, tired, scattered, valence, sleep });
    if (!targets.has(res.id)) targets.set(res.id, { input: { tight, tired, scattered, valence, sleep }, expected: res });
    if (targets.size === 6) break;
  }
  for (const [id, mapping] of targets) {
    const tctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', colorScheme: 'light' });
    const tpage = await tctx.newPage(); tpage.setDefaultTimeout(15000);
    try {
      await gotoFresh(tpage);
      await dismissTutorial(tpage);
      await clickName(tpage, '入馆'); await waitStep(tpage, 'pre');
      for (const key of ['tight', 'tired', 'scattered']) { const input = tpage.locator('input#pre-' + key).first(); await input.click(); await input.press('Home'); const vals = [mapping.input[key]]; await input.evaluate((el, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, mapping.input[key]); }
      await clickAny(tpage, ['看看心境', '往里走']); await waitStepAny(tpage, ['mood', 'scene']);
      if ((await tpage.evaluate(() => document.body.dataset.step)) === 'mood') {
        const valenceLabel = (emotionsMod.MOOD_CHECK.valence.options.find((o) => o.value === mapping.input.valence) || {}).label || '沉';
        const sleepLabel = (emotionsMod.MOOD_CHECK.sleep.options.find((o) => o.value === mapping.input.sleep) || {}).label || '浅';
        await pickGroup(tpage, /此刻的心情/, new RegExp(valenceLabel));
        await pickGroup(tpage, /昨夜睡得/, new RegExp(sleepLabel));
        await waitEnabled(tpage, /看看墨境/);
        await clickAny(tpage, ['看看墨境']); await waitStepAny(tpage, ['scene']);
      }
      const cards = tpage.locator('.scene-card');
      const info = await tpage.evaluate(() => [...document.querySelectorAll('.scene-card')].map((c, i) => ({ i, rec: /合此刻/.test(c.textContent || '') })));
      const rec = info.find((c) => c.rec);
      await cards.nth(rec ? rec.i : 0).click();
      await waitStep(tpage, 'line');
      await sleep(1200);
      const buffer = await tpage.screenshot({ path: path.join(OUT, 'tone-' + id + '.png') });
      const stats = await tpage.evaluate(async (url) => {
        const img = new Image(); img.src = url; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const ctx2 = c.getContext('2d'); ctx2.drawImage(img, 0, 0);
        const d = ctx2.getImageData(0, 0, c.width, c.height).data;
        let r = 0; let g = 0; let b = 0; let n = 0;
        for (let y = 0; y < c.height; y += 10) for (let x = 0; x < c.width; x += 10) { const i = (y * c.width + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n += 1; }
        return { r: r / n, g: g / n, b: b / n, meanLum: 0 };
      }, 'data:image/png;base64,' + buffer.toString('base64'));
      report.tones.push({ id, expectedTone: mapping.expected.toneId, actualTone: await tpage.evaluate(() => document.body.dataset.tone || ''), meanRgb: { r: Math.round(stats.r), g: Math.round(stats.g), b: Math.round(stats.b) } });
    } finally { await tctx.close(); }
  }
  await ctx.close();
} catch (err) {
  check('theme.internal', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
} finally {
  await browser.close();
  await server.stop();
}

// ---------- 判定 ----------
const screenList = report.screens.filter((s) => s.viewport === '1440');
const screenList390 = report.screens.filter((s) => s.viewport === '390');
const brightChecks = [];
for (const screen of screenList) {
  const hasOld = typeof screen.oldMeanLum === 'number';
  const detail = 'meanLum=' + screen.meanLum.toFixed(3) + (hasOld ? ' old=' + screen.oldMeanLum.toFixed(3) + ' (Δ=' + (screen.meanLum - screen.oldMeanLum).toFixed(3) + ')' : ' (无暗色基线)') + ' darkRatio=' + screen.darkRatio.toFixed(3);
  if (hasOld) brightChecks.push(check('theme.bright.' + screen.name, screen.meanLum > screen.oldMeanLum + 0.05 && screen.meanLum > 0.45, '1440 ' + screen.name + ' 亮度上升：' + detail));
  else brightChecks.push(check('theme.bright.' + screen.name, screen.meanLum > 0.45, '1440 ' + screen.name + ' 整体明亮（无暗色基线）：' + detail));
}
for (const screen of screenList390) {
  brightChecks.push(check('theme.bright390.' + screen.name, screen.meanLum > 0.45, '390 ' + screen.name + ' meanLum=' + screen.meanLum.toFixed(3)));
}
check('theme.darkResidue', screenList.every((s) => s.darkRatio < 0.32), '1440 无强黑底残留：maxDarkRatio=' + Math.max(...screenList.map((s) => s.darkRatio)).toFixed(3));
check('theme.colorSchemeLight', screenList.every((s) => String(s.bodyBg.themeColor).toLowerCase() === '#f5f0e5'), 'theme-color 统一 #f5f0e5；样例如 ' + JSON.stringify(screenList[0].bodyBg));
const measured = report.samples.filter((s) => typeof s.ratio === 'number');
const contrastFails = measured.filter((s) => s.ratio < 4.5);
report.contrast = { measured: measured.length, min: measured.length ? Math.min(...measured.map((s) => s.ratio)) : null, fails: contrastFails, samples: measured };
// 对比度以 bright-v1-contrast.mjs（稳健模态取色）为准，此处样本仅作参考落盘
report.contrastLegacy = { note: '旧版采样方法保留供参考；权威结果见 contrast2.json', measured: measured.length, min: measured.length ? Math.min(...measured.map((s) => s.ratio)) : null };
// 六 tone 可区分
const toneIds = new Set(report.tones.map((t) => t.actualTone));
check('theme.tone.distinctIds', toneIds.size === 6, 'tone id 6 个且不重复：' + [...toneIds].join(','));
let minDist = Infinity; const dists = [];
for (let i = 0; i < report.tones.length; i += 1) for (let j = i + 1; j < report.tones.length; j += 1) {
  const a = report.tones[i].meanRgb; const b = report.tones[j].meanRgb;
  const d = Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
  dists.push({ pair: report.tones[i].id + '-' + report.tones[j].id, dist: Math.round(d * 10) / 10 }); minDist = Math.min(minDist, d);
}
report.toneDistances = dists;
check('theme.tone.distinguishable', minDist >= 3, '六套 tone 截图平均色两两最小距离=' + Math.round(minDist * 10) / 10 + '（阈值 3）; 明细 ' + dists.map((d) => d.pair + ':' + d.dist).join(','));
// 溢出
const overflowFails = report.overflow.filter((row) => row.scrollWidth > row.innerWidth + 1 || row.bodyScrollWidth > row.innerWidth + 1);
check('theme.overflow', overflowFails.length === 0, '横屏探针 320/375/430 无横向溢出（' + report.overflow.length + ' 组）' + (overflowFails.length ? '；FAIL ' + JSON.stringify(overflowFails) : ''));
// 事件
const cErr = (report.consoleErrors || []); const pErr = (report.pageErrors || []); const ext = (report.external || []); const httpErr = (report.httpErrors || []);
check('theme.console.noErrors', cErr.length === 0, '0 console error' + (cErr.length ? ': ' + cErr.slice(0, 5).join(' | ') : ''));
check('theme.page.noPageErrors', pErr.length === 0, '0 pageerror' + (pErr.length ? ': ' + pErr.slice(0, 5).join(' | ') : ''));
check('theme.network.zeroExternal', ext.length === 0, '0 外站请求' + (ext.length ? ': ' + ext.slice(0, 5).join(' | ') : ''));
check('theme.network.noHttpErrors', httpErr.length === 0, '0 个 ≥400 响应' + (httpErr.length ? ': ' + httpErr.slice(0, 5).join(' | ') : ''));
// 落盘
report.summary = { checks: checks.length, pass: checks.filter((c) => c.status === 'pass').length, fail: checks.filter((c) => c.status === 'fail').length };
delete report.consoleErrors; delete report.pageErrors; delete report.external; delete report.httpErrors;
await writeFile(path.join(OUT, 'theme.json'), JSON.stringify(report, null, 2), 'utf8');
console.log('[theme] checks=' + report.summary.checks + ' pass=' + report.summary.pass + ' fail=' + report.summary.fail);
for (const item of checks.filter((c) => c.status !== 'pass')) console.log('[theme][FAIL] ' + item.id + ' :: ' + item.detail.slice(0, 400));
console.log('[theme] samples=' + measured.length + ' minRatio=' + (measured.length ? Math.min(...measured.map((s) => s.ratio)) : 'n/a') + ' screens=' + report.screens.length + ' tones=' + report.tones.length);
console.log('[theme] JSON=' + rel(path.join(OUT, 'theme.json')));
process.exitCode = report.summary.fail > 0 ? 1 : 0;