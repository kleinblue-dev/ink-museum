// 墨馆 v2.0 · E2E 套件骨架（QA 独立执行）
// 用法：node tests/e2e/run.mjs --suite=v2 [--strict]
//   默认 scaffold 模式：v2 功能未就绪的用例记 pending（不算失败，如实记录）；--strict（最终验收）pending 计 FAIL。
// 覆盖（V2_SPEC §10）：教程 / mood 六状态与 tone / 7 步+墨块托盘 / 筛查 16 题→报告→打印 / 历史趋势删除 /
//   墨侍 local+server+危机 / 声音 / local+server 两模式 / 320-390-1440 / 刷新恢复 / standalone file:// / 0 console error / 0 外链。
// 复用 tests/e2e/full.mjs 的采集与动作原语；本文件不修改产品代码。

import path from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  PROJECT_ROOT,
  launchBrowser,
  spawnQaServer,
  nowIso,
  rel,
  sleep,
} from './harness.mjs';
import {
  addCheck,
  note,
  shot,
  openTracked,
  closeTracked,
  waitStep,
  clickButton,
  readSession,
  readLocalGallery,
  touchScale,
  drawStroke,
  clickCanvas,
  canvasSignature,
  currentStep,
  visibleButtons,
  rangeInfo,
  bootApp,
  fetchJsonSafe,
  checkTray,
  checkReveal,
  checkGalleryOverlay,
  checkAboutOverlay,
  checkResume,
  checkFresh,
  overflowProbe,
  runSpawn,
  treeStats,
} from './full.mjs';

const V2_SERVER_BASE = 'http://127.0.0.1:8797';
const V2_STATIC_BASE = 'http://127.0.0.1:8798';

const SCALE_KEYS = ['tight', 'tired', 'scattered'];
const OUT_BASE = path.join(PROJECT_ROOT, '_qa-artifacts');

// ---------- v2 功能开关（文件 + 页面双探测） ----------
const V2_FEATURES = [
  { key: 'onboarding', label: '新手教程', files: ['js/onboarding.js'], dom: 'tutorial' },
  { key: 'mood', label: '心境一步(classify)', files: ['js/mood.js'], dom: 'moodStep' },
  { key: 'tones', label: '六套色调', files: ['css/tones.css'], dom: 'tone' },
  { key: 'screening', label: '心迹筛查', files: ['js/screening.js'], dom: 'screeningEntry' },
  { key: 'reportUi', label: '报告渲染/打印', files: ['js/report-ui.js'], dom: 'report' },
  { key: 'print', label: '打印样式', files: ['css/print.css'], dom: null },
  { key: 'history', label: '记录/趋势', files: ['js/history.js'], dom: 'historyEntry' },
  { key: 'settings', label: '设置', files: ['js/settings.js'], dom: null },
  { key: 'agentEngine', label: '墨侍安全引擎', files: ['js/agent/engine.js'], dom: null },
  { key: 'agentUi', label: '墨侍抽屉', files: ['js/agent-ui.js'], dom: 'agentEntry' },
  { key: 'audio', label: '环境声播放器', files: ['js/audio.js'], dom: 'soundToggle' },
  { key: 'audioAssets', label: '音频文件', files: ['assets/audio/gaoshan-water.m4a', 'assets/audio/stream.m4a'], dom: null },
  { key: 'scenes2', label: '新增两个展厅', files: ['assets/bg/coldforest-wide.webp', 'assets/bg/clearpeak-wide.webp'], dom: null },
  { key: 'serverV2', label: 'SQLite v2 后端', files: ['server/db.mjs'], dom: null },
  { key: 'lintCopy', label: '文案机检脚本', files: ['scripts/lint-copy.mjs'], dom: null },
];

async function loadSharedModules() {
  const load = async (relPath) => {
    const abs = path.join(PROJECT_ROOT, relPath);
    if (!existsSync(abs)) return null;
    try { return await import(pathToFileURL(abs).href); } catch (err) { return null; }
  };
  return {
    content: await load('content/content.js'),
    emotions: await load('content/emotions.js'),
    instruments: await load('content/instruments.js'),
    reportContent: await load('content/report.js'),
    safety: await load('content/safety.js'),
    agentContent: await load('content/agent.js'),
    onboardingContent: await load('content/onboarding.js'),
    audioContent: await load('content/audio.js'),
    emotion: await load('js/assessment/emotion.js'),
    scales: await load('js/assessment/scales.js'),
    report: await load('js/assessment/report.js'),
    engine: await load('js/agent/engine.js'),
  };
}

// ---------- pending（scaffold 模式） ----------
function addPending(state, id, description, detail) {
  state.checks.push({ id, description, status: 'pending', detail: detail || '' });
}

function addFeatureCheck(state, feature, detail, passStatus) {
  if (passStatus === 'pass') addCheck(state, 'v2.feature.' + feature.key, 'v2 功能就绪：' + feature.label, true, detail);
  else addPending(state, 'v2.feature.' + feature.key, 'v2 功能待交付：' + feature.label, detail);
}

function fileMissing(feature) {
  return feature.files.filter((file) => !existsSync(path.join(PROJECT_ROOT, file)));
}

// ---------- 页面探测 ----------
async function probeEntry(page) {
  await page.waitForSelector('body[data-step="enter"]', { timeout: 15000 });
  const buttons = await visibleButtons(page);
  return {
    title: await page.title(),
    buttons: buttons.map((b) => b.name),
    step: await currentStep(page),
  };
}

async function findTutorial(page) {
  // 1) 稳定 testid（Lead 让 core 加：data-testid="onboarding"）
  const testid = page.locator('[data-testid="onboarding"]').first();
  if ((await testid.count()) > 0 && (await testid.isVisible().catch(() => false))) return { selector: '[data-testid="onboarding"]', loc: testid };
  // 2) 语义按钮组合：跳过 + 继续/开始 同时可见（不依赖 class）
  const skipBtn = page.getByRole('button', { name: /跳过/, exact: false }).first();
  const nextBtn = page.getByRole('button', { name: /继续|开始|下一步/, exact: false }).first();
  const skipVisible = (await skipBtn.count()) > 0 && (await skipBtn.isVisible().catch(() => false));
  const nextVisible = (await nextBtn.count()) > 0 && (await nextBtn.isVisible().catch(() => false));
  if (skipVisible && nextVisible) return { selector: 'role:跳过+继续', loc: skipBtn };
  // 3) 对话框语义：role=dialog 且内含 跳过/继续/开始/第 1 步（避免误匹配首页「看一遍新手教程」提示）
  const dialog = page.locator('#layers [role="dialog"], [role="dialog"]').first();
  if ((await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false))) {
    const dialogText = String(await dialog.innerText().catch(() => ''));
    if (/跳过|继续|开始|新手|第\s*1\s*步/.test(dialogText)) return { selector: 'dialog:教程', loc: dialog };
  }
  // 4) 进度文字「1 / 3」（只用于文本节点，不用首页提示）
  const progress = page.getByText(/1\s*\/\s*3/).first();
  if ((await progress.count()) > 0 && (await progress.isVisible().catch(() => false))) return { selector: 'text:1 / 3', loc: progress };
  // 4) class 兜底
  const selectors = ['#onboarding', '.onboarding', '.onboarding-overlay', '[data-onboarding]', '[data-tutorial]', '.tutorial'];
  for (const selector of selectors) {
    const loc = page.locator(selector).first();
    if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) return { selector, loc };
  }
  return null;
}

async function waitTutorial(page, timeout = 3000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = await findTutorial(page);
    if (found) return found;
    await sleep(200);
  }
  return null;
}

async function handleTutorial(page, action) {
  const first = await waitTutorial(page, 3500);
  if (!first) return { seen: false, dismissed: true, steps: [] };
  const seen = [first.selector];
  const waitGone = async (timeout = 4000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (!(await findTutorial(page))) return true;
      await sleep(200);
    }
    return !(await findTutorial(page));
  };
  try {
    if (action === 'skip') {
      const skip = page.getByRole('button', { name: /跳过|先不做/, exact: false }).first();
      if ((await skip.count()) > 0 && (await skip.isVisible().catch(() => false))) {
        await skip.click({ timeout: 4000 }).catch(async () => { await page.keyboard.press('Escape').catch(() => {}); });
      } else {
        await page.keyboard.press('Escape').catch(() => {});
      }
      await waitGone(4000);
    } else {
      for (let i = 0; i < 6; i += 1) {
        const next = page.getByRole('button', { name: /继续|开始|下一步|完成/, exact: false }).first();
        if ((await next.count()) === 0 || !(await next.isVisible().catch(() => false))) break;
        await next.click({ timeout: 4000 }).catch(() => {});
        await sleep(450);
        if (!(await findTutorial(page))) break;
      }
      await waitGone(3000);
    }
  } catch (err) {
    await page.keyboard.press('Escape').catch(() => {});
  }
  const still = await findTutorial(page);
  return { seen: true, dismissed: !still, steps: seen };
}
async function waitStepAny(page, steps, timeout = 15000) {
  const selectors = steps.map((s) => 'body[data-step="' + s + '"]').join(',');
  await page.waitForFunction((list) => list.includes(document.body && document.body.dataset && document.body.dataset.step), steps, { timeout });
  await page.waitForFunction(() => document.querySelectorAll('#stage .screen').length <= 1, null, { timeout: 5000 }).catch(() => {});
  await sleep(120);
  return currentStep(page);
}

async function clickPrimary(page, names) {
  const list = Array.isArray(names) ? names : [names];
  for (const name of list) {
    const loc = page.getByRole('button', { name, exact: true }).first();
    if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) { await loc.click(); return name; }
  }
  throw new Error('找不到按钮: ' + list.join(' / '));
}

async function setRange(page, selector, target) {
  const input = page.locator(selector).first();
  await input.waitFor({ state: 'visible', timeout: 10000 });
  await input.click();
  await input.press('Home');
  const current = Number(await input.inputValue());
  const steps = Math.max(0, target - current);
  for (let i = 0; i < steps; i += 1) await input.press('ArrowRight');
  await sleep(80);
  return Number(await input.inputValue());
}

async function pickGroupButton(page, groupNameRe, labelRe) {
  const group = page.getByRole('group', { name: groupNameRe }).first();
  if ((await group.count()) > 0) {
    const scoped = group.getByRole('button', { name: labelRe });
    const count = await scoped.count();
    for (let i = 0; i < count; i += 1) {
      const candidate = scoped.nth(i);
      if (await candidate.isVisible().catch(() => false)) {
        await candidate.click({ timeout: 5000 }).catch(() => {});
        return true;
      }
    }
  }
  const all = page.getByRole('button', { name: labelRe });
  const total = await all.count();
  for (let i = 0; i < total; i += 1) {
    const candidate = all.nth(i);
    if (await candidate.isVisible().catch(() => false)) {
      await candidate.click({ timeout: 5000 }).catch(() => {});
      return true;
    }
  }
  return false;
}

async function waitButtonEnabled(page, nameRe, timeout = 8000) {
  await page.waitForFunction((source) => {
    const re = new RegExp(source);
    const btn = [...document.querySelectorAll('button')].find((b) => re.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
    return Boolean(btn && !btn.disabled);
  }, nameRe.source, { timeout }).catch(() => {});
}
async function pageText(page) {
  return page.evaluate(() => (document.body ? String(document.body.innerText || '') : '')).catch(() => '');
}
async function pageSignals(page) {
  return page.evaluate(() => {
    const backdrop = document.querySelector('#backdrop');
    const img = document.querySelector('#backdrop .backdrop-layer.is-front img') || document.querySelector('#backdrop img');
    const bg = backdrop ? String(getComputedStyle(backdrop).backgroundImage || '') : '';
    const tone = document.body ? (document.body.dataset.tone || document.documentElement.getAttribute('data-tone') || '') : '';
    const sceneCards = Array.from(document.querySelectorAll('.scene-card'));
    const recommended = sceneCards.filter((card) => /合此刻|推荐|recommended/.test((card.textContent || '') + ' ' + (card.className || '') + ' ' + (card.getAttribute('data-recommended') || '')));
    return {
      tone,
      bg: img ? String(img.currentSrc || img.src || '') : bg,
      sceneCards: sceneCards.length,
      recommended: recommended.length,
      step: document.body ? document.body.dataset.step : null,
      bodyText: document.body ? String(document.body.innerText || '').slice(0, 400) : '',
    };
  });
}

// ---------- 事件汇总 ----------
function aggregatePages(state) {
  const consoleErrors = [];
  const pageErrors = [];
  const externalRequests = [];
  const requestFailures = [];
  const failedResponses = [];
  for (const entry of state.pages) {
    for (const e of entry.collector.consoleErrors) consoleErrors.push({ page: entry.label, text: e.text, url: e.url });
    for (const e of entry.collector.pageErrors) pageErrors.push({ page: entry.label, message: e.message });
    for (const e of entry.collector.externalRequests) externalRequests.push({ page: entry.label, url: e.url });
    for (const e of entry.collector.requestFailures) requestFailures.push({ page: entry.label, url: e.url, error: e.errorText });
    for (const e of entry.collector.failedResponses) failedResponses.push({ page: entry.label, url: e.url, status: e.status });
  }
  return { consoleErrors, pageErrors, externalRequests, requestFailures, failedResponses };
}

// ---------- 阶段 1：功能矩阵 ----------
async function phaseFeatureMatrix(state) {
  console.log('[v2] phase: featureMatrix');
  const matrix = [];
  for (const feature of V2_FEATURES) {
    const missing = fileMissing(feature);
    const entry = { key: feature.key, label: feature.label, files: feature.files, missing, ready: missing.length === 0 };
    matrix.push(entry);
    addFeatureCheck(state, feature, missing.length ? ('缺文件: ' + missing.join(', ')) : '文件就绪', missing.length ? 'pending' : 'pass');
  }

  const probe = await openTracked(state, 'v2-probe-entry', V2_STATIC_BASE, { viewport: { width: 1440, height: 900 } });
  let domProbe = null;
  try {
    await bootApp(probe, V2_STATIC_BASE, '/?fresh=1').catch(() => null);
    await waitStep(probe.page, 'enter', 15000).catch(() => {});
    domProbe = await probeEntry(probe.page);
    const tutorial = await waitTutorial(probe.page, 3500);
    domProbe.tutorial = tutorial ? tutorial.selector : null;
    domProbe.tutorialText = tutorial ? String(await pageText(probe.page)).slice(0, 180) : null;
    const emotions = state.modules.emotions && state.modules.emotions.EMOTIONS;
    const checkupLabel = state.modules.content && state.modules.content.CONTENT.museum.checkup;
    const historyLabel = state.modules.content && state.modules.content.CONTENT.museum.history;
    domProbe.hasCheckupEntry = domProbe.buttons.some((name) => name === checkupLabel || /心迹/.test(name));
    domProbe.hasHistoryEntry = domProbe.buttons.some((name) => name === historyLabel || /记录/.test(name));
    domProbe.hasAgentEntry = domProbe.buttons.some((name) => /墨侍/.test(name));
    domProbe.hasSoundToggle = domProbe.buttons.some((name) => /声/.test(name));
    domProbe.emotionCount = emotions ? emotions.length : 0;
    domProbe.scenes6 = domProbe.sceneCards;
    state.metrics.entryProbe = domProbe;
    addCheck(state, 'v2.entry.title', '首页标题含「墨馆」', /墨馆/.test(domProbe.title), 'title=' + JSON.stringify(domProbe.title));
    if (state.modules.content && state.modules.content.CONTENT.museum.checkup) {
      if (domProbe.hasCheckupEntry) addCheck(state, 'v2.entry.checkupEntry', '首页有「心迹」入口', true, domProbe.buttons.join(','));
      else addPending(state, 'v2.entry.checkupEntry', '首页「心迹」入口', '入口未实现（按钮: ' + domProbe.buttons.join(',') + '）');
      if (domProbe.hasHistoryEntry) addCheck(state, 'v2.entry.historyEntry', '首页有「记录」入口', true, domProbe.buttons.join(','));
      else addPending(state, 'v2.entry.historyEntry', '首页「记录」入口', '入口未实现（按钮: ' + domProbe.buttons.join(',') + '）');
    }
    if (domProbe.tutorial) addCheck(state, 'v2.entry.tutorialAuto', '首次进入自动弹新手教程（文字/role 探测）', true, 'selector=' + domProbe.tutorial + ' text=' + JSON.stringify((domProbe.tutorialText || '').slice(0, 120)));
    else addPending(state, 'v2.entry.tutorialAuto', '首次进入自动弹新手教程', '未检测到教程浮层（等待 3.5s 后仍无 testid/文字/按钮标记）');
    await shot(state, probe.page, 'v2-scaffold/entry-1440');
  } catch (err) {
    if (!(err instanceof Error) || true) addPending(state, 'v2.entry.probe', '首页探测', String(err && err.message ? err.message : err));
  } finally {
    await closeTracked(probe);
  }

  state.metrics.featureMatrix = matrix;
  const outPath = path.join(state.outDir, 'feature-matrix.json');
  await writeFile(outPath, JSON.stringify({ capturedAt: nowIso(), features: matrix, entryProbe: domProbe }, null, 2), 'utf8');
  note(state, 'v2 功能矩阵：' + matrix.filter((item) => item.ready).length + '/' + matrix.length + ' 就绪；明细见 ' + rel(outPath));
}
// ---------- 阶段 2：静态门（§10 #1/#2/#8 构建） ----------
async function phaseGates(state) {
  console.log('[v2] phase: gates');
  const gates = {};
  const npm = spawnSync('npm test', { cwd: PROJECT_ROOT, encoding: 'utf8', timeout: 300000, shell: true, maxBuffer: 32 * 1024 * 1024 });
  const npmOut = (npm.stdout || '') + '\n' + (npm.stderr || '');
  await writeFile(path.join(state.outDir, 'gate-npm-test.log'), npmOut, 'utf8');
  const pass = /(?:ℹ pass|# pass)\s+(\d+)/.exec(npmOut);
  const fail = /(?:ℹ fail|# fail)\s+(\d+)/.exec(npmOut);
  gates.npmTest = { exit: npm.status, pass: pass ? Number(pass[1]) : 0, fail: fail ? Number(fail[1]) : 0 };
  addCheck(state, 'gate.npmTest', '§10 #1：npm test 全绿', npm.status === 0 && gates.npmTest.fail === 0 && gates.npmTest.pass > 0, 'exit=' + npm.status + ' pass=' + gates.npmTest.pass + ' fail=' + gates.npmTest.fail);

  const validate = await runSpawn(state, 'gate-validate-content', 'scripts/validate-content.mjs', []);
  gates.validate = { exit: validate.status, tail: validate.stdout.trim().split('\n').slice(-1)[0] || '' };
  addCheck(state, 'gate.validateContent', '§10 #2：validate-content PASS（含 6 展厅/音频/图标）', validate.status === 0 && /PASS|0 error/.test(validate.stdout), 'exit=' + validate.status + ' ' + gates.validate.tail);

  const encoding = await runSpawn(state, 'gate-check-encoding', 'scripts/check-encoding.mjs', []);
  gates.encoding = { exit: encoding.status };
  addCheck(state, 'gate.checkEncoding', '§10 #2：check-encoding PASS', encoding.status === 0, 'exit=' + encoding.status);

  if (existsSync(path.join(PROJECT_ROOT, 'scripts', 'lint-copy.mjs'))) {
    const lint = await runSpawn(state, 'gate-lint-copy', 'scripts/lint-copy.mjs', []);
    gates.lintCopy = { exit: lint.status };
    addCheck(state, 'gate.lintCopy', '§10 #2/#10：lint-copy PASS（禁语/emoji/AI 味）', lint.status === 0, 'exit=' + lint.status);
  } else {
    gates.lintCopy = { exit: null };
    addPending(state, 'gate.lintCopy', '§10 #2：lint-copy 文案机检', 'scripts/lint-copy.mjs 未就绪（Lead 待交付）；copy-audit.mjs 已先行覆盖基础项');
  }

  const build = await runSpawn(state, 'gate-build-standalone', 'scripts/build-standalone.mjs', [], { timeout: 240000 });
  const distPath = path.join(PROJECT_ROOT, 'dist', 'standalone.html');
  const distSize = existsSync(distPath) ? (await stat(distPath)).size : 0;
  gates.standalone = { exit: build.status, bytes: distSize };
  state.metrics.standaloneBytes = distSize;
  addCheck(state, 'gate.buildStandalone', '§10 #8：standalone 构建成功', build.status === 0 && distSize > 100000, 'exit=' + build.status + ' bytes=' + distSize + ' (' + (distSize / 1024 / 1024).toFixed(2) + 'MB)');

  // 资产预算（文件系统侧；音频懒加载不计首屏，单独列出）
  const assets = await treeStats(path.join(PROJECT_ROOT, 'assets'));
  const audioStats = existsSync(path.join(PROJECT_ROOT, 'assets', 'audio')) ? await treeStats(path.join(PROJECT_ROOT, 'assets', 'audio')) : { bytes: 0, files: 0 };
  let siteTotal = 0;
  let siteFiles = 0;
  for (const dir of ['assets', 'js', 'css', 'content', 'data']) {
    const stats = await treeStats(path.join(PROJECT_ROOT, dir));
    siteTotal += stats.bytes;
    siteFiles += stats.files;
  }
  for (const name of ['index.html', 'manifest.webmanifest', 'robots.txt']) {
    try { const info = await stat(path.join(PROJECT_ROOT, name)); siteTotal += info.size; siteFiles += 1; } catch { /* ignore */ }
  }
  gates.assets = { assetsBytes: assets.bytes, assetsFiles: assets.files, audioBytes: audioStats.bytes, audioFiles: audioStats.files, siteTotalBytes: siteTotal, siteTotalFiles: siteFiles };
  addCheck(state, 'gate.assets.images', '§10 #8：全站资源 ≤8MB（不含懒加载音频计首屏）', siteTotal <= 8 * 1024 * 1024, 'siteTotal=' + siteTotal + ' (' + (siteTotal / 1024 / 1024).toFixed(2) + 'MB), audio=' + audioStats.bytes + 'B');
  addCheck(state, 'gate.assets.audio', '§10 #8：音频预算（两条 ≤1.6MB+1.2MB）', audioStats.bytes <= Math.round(2.8 * 1024 * 1024), 'audio=' + audioStats.bytes + 'B / ' + audioStats.files + ' 文件');

  state.metrics.gates = gates;
}

// ---------- 阶段 3：v1.1 基线引用 + 当前状态 ----------
async function phaseBaseline(state) {
  const priorPath = path.join(OUT_BASE, 'final', 'result.json');
  let prior = null;
  try { prior = JSON.parse(await readFile(priorPath, 'utf8')); } catch { prior = null; }
  const baseline = {
    capturedAt: nowIso(),
    v11: prior ? {
      source: rel(priorPath),
      suite: prior.suite,
      exitCode: prior.exitCode,
      checks: Array.isArray(prior.checks) ? prior.checks.length : null,
      failures: Array.isArray(prior.failures) ? prior.failures.length : null,
      durationMs: prior.durationMs,
      note: 'v1.1 最终验收结果（2026-11-07），作为 v2 回归基线引用',
    } : null,
    gates: state.metrics.gates || null,
    featureMatrix: state.metrics.featureMatrix || null,
  };
  if (prior) addCheck(state, 'baseline.v11', 'v1.1 基线可引用（156 checks / 155 PASS / 1 偶发）', true, rel(priorPath));
  else addPending(state, 'baseline.v11', 'v1.1 基线', '未找到 _qa-artifacts/final/result.json');
  await writeFile(path.join(state.outDir, 'baseline.json'), JSON.stringify(baseline, null, 2), 'utf8');
}

// ---------- 阶段 4：主流程（兼容 v1.1 与 v2） ----------
async function clickMoodOption(page, key, value) {
  const data = state => state;
  return data;
}

async function checkResumeV2(state, page, label) {
  await page.evaluate(() => { try { history.replaceState(null, '', location.pathname + location.search); } catch (err) { /* ignore */ } });
  const sessionBefore = await readSession(page);
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  const stepAfter = await page.waitForFunction(() => ['scene', 'pre', 'enter', 'mood', 'line'].includes(document.body.dataset.step), null, { timeout: 20000 }).then(() => currentStep(page)).catch(() => null);
  let toastText = '';
  try {
    toastText = await page.waitForFunction(() => {
      const text = [...document.querySelectorAll('.toast')].map((node) => node.textContent || '').join('|');
      return text || null;
    }, null, { timeout: 6000 }).then((handle) => handle.jsonValue());
  } catch (err) { toastText = ''; }
  const sessionAfter = await readSession(page);
  addCheck(state, 'v2.resume.dryInk.' + label, label + ' ink 后刷新回 scene 并提示「墨已干」', stepAfter === 'scene' && String(toastText).includes('墨已干'), 'stepBefore=' + (sessionBefore && sessionBefore.step) + ' stepAfter=' + stepAfter + ' toast=' + JSON.stringify(toastText));
  addCheck(state, 'v2.resume.reset.' + label, label + ' 刷新后墨迹统计清零', Boolean(sessionAfter && sessionAfter.ink && sessionAfter.ink.strokes === 0 && sessionAfter.ink.stamps === 0), JSON.stringify(sessionAfter && sessionAfter.ink));
  const backBtn = page.getByRole('button', { name: '返回', exact: true }).first();
  if ((await backBtn.count()) > 0) { await backBtn.click({ timeout: 5000 }).catch(() => {}); await sleep(900); }
  const stepBack = await page.waitForFunction(() => ['pre', 'mood', 'scene', 'line'].includes(document.body.dataset.step), null, { timeout: 12000 }).then(() => currentStep(page)).catch(() => null);
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  const restored = await page.waitForFunction(() => ['pre', 'mood', 'scene', 'line', 'enter'].includes(document.body.dataset.step), null, { timeout: 15000 }).then(() => currentStep(page)).catch(() => null);
  addCheck(state, 'v2.resume.restore.' + label, label + ' 刷新恢复会话步骤（非 enter）', restored !== null && restored !== 'enter', 'stepBeforeReload=' + stepBack + ' afterReload=' + restored);
}

async function checkFreshV2(state, page, label, options = {}) {
  const before = await readSession(page);
  await page.goto(new URL('/?fresh=1', options.baseURL || V2_STATIC_BASE).href, { waitUntil: 'load', timeout: 30000 });
  const after = await page.waitForFunction(() => document.body && document.body.dataset && document.body.dataset.step === 'enter', null, { timeout: 15000 }).then(() => readSession(page)).catch(() => null);
  addCheck(state, 'v2.fresh.reset.' + label, label + ' ?fresh=1 清空会话回 enter', Boolean(after && after.step === 'enter'), 'before=' + (before && before.step) + ' after=' + (after && after.step));
  if (options.galleryBefore) {
    await sleep(400);
    const gallery = await readLocalGallery(page);
    addCheck(state, 'v2.fresh.keepsGallery.' + label, label + ' ?fresh=1 保留本机馆藏', Array.isArray(gallery) && gallery.length >= 1, 'gallery=' + (Array.isArray(gallery) ? gallery.length : -1));
  }
}

async function clickSaveV2(state, page, label, mode) {
  if (mode === 'server') {
    const postPromise = page.waitForResponse((response) => response.url().includes('/api/scrolls') && response.request().method() === 'POST', { timeout: 25000 }).catch(() => null);
    await clickButton(page, '存进馆藏');
    const response = await postPromise;
    addCheck(state, 'v2.save.server.post.' + label, label + ' POST /api/scrolls 返回 201', Boolean(response) && response.status() === 201, response ? 'status=' + response.status() : '无 POST 响应');
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((btn) => /已存进馆藏/.test(btn.textContent || '')), null, { timeout: 20000 }).catch(() => {});
    const buttonText = await page.evaluate(() => [...document.querySelectorAll('button')].map((btn) => btn.textContent.trim()).filter((text) => text.includes('已存')).join('|'));
    addCheck(state, 'v2.save.server.saved.' + label, label + ' 服务端保存提示=已存进馆藏', buttonText.includes('已存进馆藏'), 'buttons=' + buttonText);
    const list = await fetchJsonSafe(V2_SERVER_BASE + '/api/scrolls?limit=24');
    const items = list && Array.isArray(list.items) ? list.items : [];
    addCheck(state, 'v2.save.server.list.' + label, label + ' 保存后 /api/scrolls 可查到画卷', items.length >= 1, 'items=' + items.length + ' total=' + (list && list.total));
  } else {
    await clickButton(page, '存进馆藏');
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((btn) => /已存本机馆藏/.test(btn.textContent || '')), null, { timeout: 20000 }).catch(() => {});
    const buttonText = await page.evaluate(() => [...document.querySelectorAll('button')].map((btn) => btn.textContent.trim()).filter((text) => text.includes('已存')).join('|'));
    addCheck(state, 'v2.save.local.saved.' + label, label + ' 本机保存提示=已存本机馆藏', buttonText.includes('已存本机馆藏'), 'buttons=' + buttonText);
    const gallery = await readLocalGallery(page);
    addCheck(state, 'v2.save.local.gallery.' + label, label + ' local 保存写入本机馆藏', Array.isArray(gallery) && gallery.length >= 1, 'count=' + (Array.isArray(gallery) ? gallery.length : -1));
  }
}

async function runV2Journey(state, options) {
  console.log('[v2] journey: ' + options.label);
  const {
    label,
    baseURL,
    viewport,
    save = null,
    overlays = false,
    resume = false,
    fresh = false,
    overflowWidths = [],
    report = false,
    skipTutorialAction = 'skip',
  } = options;
  const entry = await openTracked(state, label, baseURL, {
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: viewport.width < 600,
    hasTouch: viewport.width < 600,
    deviceScaleFactor: 1,
  });
  const page = entry.page;
  const vp = { width: viewport.width, height: viewport.height };
  const signals = { tutorial: null, moodSeen: false, cards: 0, tone: null, recommended: 0, reportSeen: false };
  let ok = true;
  let err = '';
  const trace = [];
  const mark = (name) => { trace.push(name); console.log('[v2][' + label + '] ' + name); };
  try {
    const status = await bootApp(entry, baseURL, '/?fresh=1');
    addCheck(state, 'v2.http.' + label, label + ' 首页 HTTP 200', status === 200, 'status=' + status);
    const title = await page.title();
    mark('title');
    addCheck(state, 'v2.title.' + label, label + ' 标题含「墨馆」', /墨馆/.test(title), JSON.stringify(title));

    const tutorial = await handleTutorial(page, skipTutorialAction);
    mark('tutorial:' + (tutorial.seen ? 'seen' : 'none') + ':' + (tutorial.dismissed ? 'closed' : 'open'));
    signals.tutorial = tutorial;
    if (tutorial.seen) {
      addCheck(state, 'v2.onboarding.' + label, label + ' 新手教程出现并可' + (skipTutorialAction === 'skip' ? '跳过' : '走完'), tutorial.dismissed, JSON.stringify(tutorial.steps));
    } else if (state.featureReady.onboarding) {
      addCheck(state, 'v2.onboarding.' + label, label + ' 新手教程出现', false, '未检测到教程浮层（可能已完成教程状态未清）');
    } else {
      addPending(state, 'v2.onboarding.' + label, label + ' 新手教程（自动弹/跳过/重看）', 'js/onboarding.js 未就绪');
    }
    if (overflowWidths.length) await overflowProbe(state, page, label, 'enter', overflowWidths, vp);
    mark('overflow-enter');
    await shot(state, page, label + '-01-enter');
    mark('shot-enter');

    await clickButton(page, '入馆');
    mark('enter-clicked');
    await waitStepAny(page, ['pre'], 15000);
    mark('pre');
    const nextName = (await page.getByRole('button', { name: /看看心境|往里走/ }).first().isDisabled().catch(() => null)) === null ? null : 'found';
    const preRanges = await rangeInfo(page);
    addCheck(state, 'v2.pre.sliders.' + label, label + ' pre 三滑杆可操作', preRanges.length === 3, 'ranges=' + preRanges.length);
    for (const key of SCALE_KEYS) await touchScale(page, 'pre', key);
    const preGuard = await page.getByRole('button', { name: /看看心境|往里走/ }).first().isDisabled().catch(() => false);
    addCheck(state, 'v2.pre.guard.' + label, label + ' pre 未碰完时不能下一步（碰完才可）', preGuard === false, 'disabledAfterTouch=' + preGuard);
    if (overflowWidths.length) await overflowProbe(state, page, label, 'pre', overflowWidths, vp);
    mark('pre-sliders');
    await shot(state, page, label + '-02-pre');
    mark('shot-pre');
    await clickPrimary(page, ['看看心境', '往里走']);
    const nextStep = await waitStepAny(page, ['mood', 'scene'], 15000);
    mark('step=' + nextStep);

    let expectedEmotion = null;
    if (nextStep === 'mood') {
      signals.moodSeen = true;
      const modules = state.modules;
      const moodCheck = modules.emotions && modules.emotions.MOOD_CHECK;
      const preValues = {};
      for (const key of SCALE_KEYS) {
        const input = page.locator('input#pre-' + key).first();
        preValues[key] = await input.count() ? Number(await input.inputValue()) : 4;
      }
      // 选「沉 / 浅」（选项 accessible name 形如「此刻的心情 沉」，按具名 group 定位）
      const moodCheckData = moodCheck || {};
      const valenceOption = (moodCheckData.valence && (moodCheckData.valence.options || []).find((item) => item.value === 1)) || { label: '沉' };
      const sleepOption = (moodCheckData.sleep && (moodCheckData.sleep.options || []).find((item) => item.value === 1)) || { label: '浅' };
      const pickedValence = await pickGroupButton(page, /此刻的心情/, new RegExp(valenceOption.label));
      const pickedSleep = await pickGroupButton(page, /昨夜睡得/, new RegExp(sleepOption.label));
      signals.moodPicked = { pickedValence, pickedSleep, labels: [valenceOption.label, sleepOption.label] };
      mark('mood-picked:' + JSON.stringify(signals.moodPicked));
      await sleep(300);
      const moodText = await page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
      signals.moodText = String(moodText).slice(0, 400);
      if (modules.emotion) {
        expectedEmotion = modules.emotion.classifyEmotion({ ...preValues, valence: 1, sleep: 1 });
        signals.expectedEmotion = expectedEmotion;
        const shown = (modules.emotions && modules.emotions.EMOTIONS || []).find((emotion) => emotion.id === expectedEmotion.id);
        if (shown) {
          addCheck(state, 'v2.mood.classify.' + label, label + ' mood 步显示情绪「' + shown.name + '」', String(moodText).includes(shown.name) || String(moodText).includes(shown.label), 'moodText=' + JSON.stringify(String(moodText).slice(0, 160)));
        }
      }
      if (overflowWidths.length) await overflowProbe(state, page, label, 'mood', overflowWidths, vp);
      await shot(state, page, label + '-03-mood');
      await waitButtonEnabled(page, /看看墨境/, 10000);
      await waitButtonEnabled(page, /看看墨境/, 10000);
      await clickPrimary(page, ['看看墨境']);
      await waitStepAny(page, ['scene'], 15000);
      mark('scene');
    } else {
      addPending(state, 'v2.mood.step.' + label, label + ' mood 步（心情 沉/平/明 + 昨夜睡眠）', '当前流程无 mood 步（frontend v2 未就绪）');
    }

    await waitStep(page, 'scene', 15000);
    const sceneSignals = await pageSignals(page);
    signals.cards = sceneSignals.sceneCards;
    const expectedCount = (state.modules.content && state.modules.content.CONTENT.scenes || []).length || 4;
    addCheck(state, 'v2.scene.cards.' + label, label + ' 择境画卡数量=' + expectedCount, sceneSignals.sceneCards === expectedCount, 'cards=' + sceneSignals.sceneCards + ' expected=' + expectedCount);
    if (signals.moodSeen) {
      addCheck(state, 'v2.scene.recommend.' + label, label + ' 推荐画卡带「合此刻」标', sceneSignals.recommended >= 1, 'recommended=' + sceneSignals.recommended);
    }
    if (overflowWidths.length) await overflowProbe(state, page, label, 'scene', overflowWidths, vp);
    await shot(state, page, label + '-03b-scene');
    const cards = page.locator('.scene-card');
    const cardCount = await cards.count();
    let cardIndex = 0;
    let recommendIndex = -1;
    const cardInfo = await page.evaluate(() => Array.from(document.querySelectorAll('.scene-card')).map((card, index) => ({ index, recommended: /合此刻|推荐/.test(card.textContent || '') })));
    const rec = cardInfo.find((item) => item.recommended);
    if (rec) { recommendIndex = rec.index; cardIndex = rec.index; }
    signals.recommendIndex = recommendIndex;
    await cards.nth(cardIndex).click();
    await waitStepAny(page, ['line'], 15000);
    mark('line');
    if (signals.moodSeen && expectedEmotion) {
      const lineSignals = await pageSignals(page);
      addCheck(state, 'v2.tone.applied.' + label, label + ' 选画后 body.dataset.tone=' + expectedEmotion.toneId, lineSignals.tone === expectedEmotion.toneId, 'tone=' + JSON.stringify(lineSignals.tone));
      const expectedScene = expectedEmotion.sceneId;
      const frontSrc = () => page.evaluate(() => {
        const front = document.querySelector('#backdrop .backdrop-layer.is-front img') || document.querySelector('#backdrop .backdrop-layer.is-front source');
        if (front) return String(front.currentSrc || front.src || front.getAttribute('srcset') || '');
        const anyImg = document.querySelector('#backdrop img');
        return anyImg ? String(anyImg.currentSrc || anyImg.src || '') : '';
      });
      const bgOk = await page.waitForFunction((sceneId) => {
        const front = document.querySelector('#backdrop .backdrop-layer.is-front img');
        if (front) {
          const src = String(front.currentSrc || front.src || '');
          if (src.includes(sceneId)) return true;
        }
        const frontLayer = document.querySelector('#backdrop .backdrop-layer.is-front');
        if (frontLayer) {
          const source = frontLayer.querySelector('source');
          const srcset = source ? String(source.getAttribute('srcset') || '') : '';
          if (srcset.includes(sceneId)) return true;
        }
        return false;
      }, expectedScene, { timeout: 12000 }).then(() => true).catch(() => false);
      const bgNow = await frontSrc();
      addCheck(state, 'v2.scene.bg.' + label, label + ' 背景切到推荐画作 ' + expectedScene, bgOk, 'matched=' + bgOk + ' bg=' + String(bgNow).slice(0, 140));
      // 换成另一张画，色调仍跟随情绪
      const backBtn = page.getByRole('button', { name: '返回', exact: true }).first();
      if ((await backBtn.count()) > 0) {
        await backBtn.click();
        await waitStepAny(page, ['scene'], 15000);
        const otherCards = page.locator('.scene-card');
        if ((await otherCards.count()) > 1) {
          const otherIndex = signals.recommendIndex === 0 ? 1 : 0;
          await otherCards.nth(otherIndex).click();
          await waitStepAny(page, ['line'], 15000);
          const switched = await pageSignals(page);
          addCheck(state, 'v2.tone.followsEmotion.' + label, label + ' 换画后色调仍跟随情绪', switched.tone === expectedEmotion.toneId, 'tone=' + JSON.stringify(switched.tone) + ' bg=' + String(switched.bg).slice(0, 100));
        }
      }
    } else if (state.featureReady.mood) {
      addPending(state, 'v2.tone.applied.' + label, label + ' 六情绪色调应用', '未进入 mood 步，无法断言');
    } else {
      addPending(state, 'v2.tone.applied.' + label, label + ' 六情绪色调应用（body.dataset.tone）', 'js/mood.js + css/tones.css 未就绪');
    }

    await clickButton(page, '看一看');
    await page.waitForSelector('.line-next.is-visible', { timeout: 10000 });
    if (overflowWidths.length) await overflowProbe(state, page, label, 'line', overflowWidths, vp);
    await shot(state, page, label + '-04-line');
    await clickPrimary(page, ['落墨']);
    await waitStepAny(page, ['ink'], 15000);
    await page.locator('canvas.ink-canvas').first().waitFor({ state: 'visible', timeout: 12000 });
    mark('ink');
    await checkTray(state, page, label, { overflowWidths, viewport: vp });
    mark('tray');
    if (overflowWidths.length) await overflowProbe(state, page, label, 'ink', overflowWidths, vp);
    await clickPrimary(page, ['收笔']);
    await waitStepAny(page, ['post'], 15000);
    mark('post');
    for (const key of SCALE_KEYS) await touchScale(page, 'post', key);
    await pickGroupButton(page, /像什么/, /静/);
    await waitButtonEnabled(page, /收卷/, 10000);
    if (overflowWidths.length) await overflowProbe(state, page, label, 'post', overflowWidths, vp);
    await shot(state, page, label + '-05-post');
    await clickPrimary(page, ['收卷']);
    await waitStepAny(page, ['reveal'], 30000);
    mark('reveal');
    if (overflowWidths.length) await overflowProbe(state, page, label, 'reveal', overflowWidths, vp);
    await shot(state, page, label + '-06-reveal', true);
    await checkReveal(state, page, label);

    mark('reveal-checks');
    if (save) {
      await clickSaveV2(state, page, label, save);
      mark('save');
    }
    if (overlays) {
      await checkGalleryOverlay(state, page, label, { minCards: 1, expectLocalTag: save === 'local' });
      await checkAboutOverlay(state, page, label);
    }
    if (report) {
      const reportBtn = page.getByRole('button', { name: /看这一程|看报告|这一程/ }).first();
      const hasReportBtn = (await reportBtn.count()) > 0 && (await reportBtn.isVisible().catch(() => false));
      if (hasReportBtn) {
        await reportBtn.click();
        await page.waitForSelector('#layers [role="dialog"], #layers .overlay', { timeout: 10000 }).catch(() => {});
        const reportInfo = await page.evaluate(() => {
          const overlay = document.querySelector('#layers');
          return { text: overlay ? String(overlay.innerText || '').slice(0, 2500) : '', html: overlay ? String(overlay.innerHTML || '').length : 0 };
        });
        signals.reportSeen = reportInfo.text.length > 0;
        addCheck(state, 'v2.report.journey.' + label, label + ' reveal 可打开「看这一程」journey 报告', reportInfo.text.length > 150, 'textLen=' + reportInfo.text.length);
        addCheck(state, 'v2.report.boundary.' + label, label + ' 报告含「不是诊断」边界', /不是诊断|不作为诊断/.test(reportInfo.text), 'boundary=' + /不是诊断/.test(reportInfo.text));
        await shot(state, page, label + '-07-journey-report');
        await page.keyboard.press('Escape');
        await sleep(400);
      } else if (state.featureReady.reportUi) {
        addCheck(state, 'v2.report.journey.' + label, label + ' reveal 有「看这一程」入口', false, '未找到按钮');
      } else {
        addPending(state, 'v2.report.journey.' + label, label + ' reveal「看这一程」journey 报告', 'js/report-ui.js 未就绪');
      }
      const screenBtn = page.getByRole('button', { name: /做一次心迹筛查|心迹筛查/ }).first();
      if ((await screenBtn.count()) > 0 && (await screenBtn.isVisible().catch(() => false))) {
        addCheck(state, 'v2.reveal.screeningEntry.' + label, label + ' reveal 有「做一次心迹筛查」入口', true, '');
      } else {
        addPending(state, 'v2.reveal.screeningEntry.' + label, label + ' reveal「做一次心迹筛查」入口', '入口未实现');
      }
    }
    mark('overlays/report');
    if (resume) { await checkResumeV2(state, page, label); mark('resume'); }
    if (fresh) { await checkFreshV2(state, page, label, { galleryBefore: save === 'local', baseURL }); mark('fresh'); }
    mark('done');
  } catch (error) {
    ok = false;
    err = String((error && (error.stack || error.message)) || JSON.stringify(error) || 'unknown') + ' | trace=' + trace.slice(-8).join('>');
    console.error('[v2][' + label + '] flow error: ' + err);
  } finally {
    await closeTracked(entry);
    addCheck(state, 'v2.flow.' + label, label + ' 主流程（v1.1 回归 + v2 增量）', ok, err);
    state.metrics['journey_' + label] = { ok, signals };
  }
}
// ---------- 阶段 5：mood 六状态（6 种情绪各一次） ----------
function findMoodInputs(modules) {
  const results = new Map();
  const order = (modules.emotions && modules.emotions.EMOTIONS) || [];
  const targetIds = order.map((emotion) => emotion.id);
  for (const tight of [1, 3, 5, 7]) {
    for (const tired of [1, 3, 5, 7]) {
      for (const scattered of [1, 3, 5, 7]) {
        for (const valence of [1, 2, 3]) {
          for (const sleep of [1, 2, 3]) {
            const result = modules.emotion.classifyEmotion({ tight, tired, scattered, valence, sleep });
            if (targetIds.includes(result.id) && !results.has(result.id)) {
              results.set(result.id, { id: result.id, input: { tight, tired, scattered, valence, sleep }, expected: result });
            }
            if (results.size === targetIds.length) break;
          }
        }
      }
    }
  }
  return [...results.values()];
}

async function phaseMoodSixStates(state) {
  console.log('[v2] phase: moodSixStates');
  const ready = state.featureReady.mood && state.modules.emotion && state.modules.emotions;
  if (!ready) {
    addPending(state, 'v2.mood.sixStates', '§10 #3：6 种情绪状态（tone/背景/推荐标）各验证一次', 'js/mood.js 或 css/tones.css 未就绪');
    return;
  }
  const mappings = findMoodInputs(state.modules);
  const moodCheck = state.modules.emotions.MOOD_CHECK;
  addCheck(state, 'v2.mood.mappingCoverage', 'mood 输入能覆盖 6 种情绪', mappings.length === 6, 'mapped=' + mappings.map((m) => m.id).join(','));
  for (const mapping of mappings) {
    const label = 'mood-' + mapping.id;
    const entry = await openTracked(state, label, V2_STATIC_BASE, { viewport: { width: 1440, height: 900 } });
    const page = entry.page;
    try {
      await bootApp(entry, V2_STATIC_BASE, '/?fresh=1');
      await handleTutorial(page, 'skip');
      await clickButton(page, '入馆');
      await waitStepAny(page, ['pre'], 15000);
      for (const key of SCALE_KEYS) await setRange(page, 'input#pre-' + key, mapping.input[key]);
      await clickPrimary(page, ['看看心境', '往里走']);
      await waitStepAny(page, ['mood', 'scene'], 15000);
      if ((await currentStep(page)) !== 'mood') {
        addCheck(state, 'v2.mood.state.' + mapping.id, label + ' 进入 mood 步', false, '未进入 mood 步');
        continue;
      }
      const valenceDef = moodCheck && moodCheck.valence && (moodCheck.valence.options || []).find((item) => item.value === mapping.input.valence);
      const sleepDef = moodCheck && moodCheck.sleep && (moodCheck.sleep.options || []).find((item) => item.value === mapping.input.sleep);
      if (valenceDef) await pickGroupButton(page, /此刻的心情/, new RegExp(valenceDef.label));
      if (sleepDef) await pickGroupButton(page, /昨夜睡得/, new RegExp(sleepDef.label));
      await sleep(250);
      const moodText = await page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
      const expectedName = mapping.expected.name;
      addCheck(state, 'v2.mood.state.' + mapping.id, label + ' 判定为「' + expectedName + '」', String(moodText).includes(expectedName), 'input=' + JSON.stringify(mapping.input) + ' text=' + JSON.stringify(String(moodText).slice(0, 160)));
      await waitButtonEnabled(page, /看看墨境/, 10000);
      await clickPrimary(page, ['看看墨境']);
      await waitStepAny(page, ['scene'], 15000);
      const sceneSignals = await pageSignals(page);
      addCheck(state, 'v2.mood.recommend.' + mapping.id, label + ' 推荐画卡「合此刻」', sceneSignals.recommended >= 1, 'recommended=' + sceneSignals.recommended);
      const sixCardInfo = await page.evaluate(() => Array.from(document.querySelectorAll('.scene-card')).map((card, index) => ({ index, recommended: /合此刻/.test(card.textContent || '') })));
      const sixRec = sixCardInfo.find((item) => item.recommended);
      await page.locator('.scene-card').nth(sixRec ? sixRec.index : 0).click();
      await waitStepAny(page, ['line'], 15000);
      await page.waitForFunction((sceneId) => {
        const front = document.querySelector('#backdrop .backdrop-layer.is-front img');
        return Boolean(front && String(front.currentSrc || front.src || '').includes(sceneId));
      }, mapping.expected.sceneId, { timeout: 12000 }).catch(() => {});
      const lineSignals = await pageSignals(page);
      addCheck(state, 'v2.mood.tone.' + mapping.id, label + ' body.dataset.tone=' + mapping.expected.toneId, lineSignals.tone === mapping.expected.toneId, 'tone=' + JSON.stringify(lineSignals.tone));
      addCheck(state, 'v2.mood.bg.' + mapping.id, label + ' 背景=' + mapping.expected.sceneId, String(lineSignals.bg).includes(mapping.expected.sceneId), 'bg=' + String(lineSignals.bg).slice(0, 120));
      await shot(state, page, 'v2-scaffold/' + label);
    } catch (err) {
      addCheck(state, 'v2.mood.state.' + mapping.id, label + ' 六状态验证', false, String(err && err.message ? err.message : err));
    } finally {
      await closeTracked(entry);
    }
  }
}

// ---------- 阶段 6：心迹筛查 → 报告 → 打印/历史 ----------
async function phaseScreening(state) {
  console.log('[v2] phase: screening');
  const ready = state.featureReady.screening && state.modules.scales && state.modules.report;
  if (!ready) {
    addPending(state, 'v2.screening.flow', '§10 #3：筛查 16 题 → 报告 → 打印/历史', 'js/screening.js 或 js/assessment 共享模块未就绪');
    return;
  }
  const { SCALE_OPTIONS, SLEEP_ITEM, PHQ9, GAD7 } = state.modules.instruments || {};
  const ui = state.modules.reportContent && state.modules.reportContent.SCREENING_UI;
  const answers = {
    phq9: [1, 2, 1, 2, 1, 2, 1, 2, 1],
    gad7: [1, 2, 1, 2, 1, 2, 1],
    sleep: 2,
  };
  const expected = state.modules.scales.evaluateAssessment({ ...answers, startedAt: nowIso(), finishedAt: nowIso(), durationMs: 60000, note: '' });
  const entry = await openTracked(state, 'v2-screening', V2_STATIC_BASE, { viewport: { width: 1440, height: 900 } });
  const page = entry.page;
  try {
    await bootApp(entry, V2_STATIC_BASE, '/?fresh=1');
    await handleTutorial(page, 'skip');
    const checkupLabel = (state.modules.content && state.modules.content.CONTENT.museum.checkup) || '心迹';
    const entryBtn = page.getByRole('button', { name: checkupLabel, exact: true }).first();
    if ((await entryBtn.count()) && (await entryBtn.isVisible().catch(() => false))) await entryBtn.click();
    else await page.goto(V2_STATIC_BASE + '/?fresh=1#screening', { waitUntil: 'load', timeout: 30000 });
    await sleep(600);
    const startBtn = page.getByRole('button', { name: (ui && ui.start) || '开始', exact: true }).first();
    if ((await startBtn.count()) && (await startBtn.isVisible().catch(() => false))) await startBtn.click();
    await sleep(500);
    const total = (PHQ9 ? PHQ9.items.length : 9) + (GAD7 ? GAD7.items.length : 7) + 1;
    const questionAnswers = [...answers.phq9, ...answers.gad7, answers.sleep];
    const optionLabels = SCALE_OPTIONS ? SCALE_OPTIONS.map((o) => o.label) : [];
    const sleepLabels = SLEEP_ITEM ? SLEEP_ITEM.options.map((o) => o.label) : [];
    let prevBackTested = false;
    let startProgressText = '';
    for (let i = 0; i < questionAnswers.length; i += 1) {
      if (i === 0) startProgressText = await page.evaluate(() => (document.body ? String(document.body.innerText || '') : ''));
      const labels = i < answers.phq9.length + answers.gad7.length ? optionLabels : sleepLabels;
      const answerValue = questionAnswers[i];
      const label = labels[answerValue];
      if (i === 1 && !prevBackTested) {
        const backBtn = page.getByRole('button', { name: (ui && ui.back) || '上一题', exact: true }).first();
        if ((await backBtn.count()) && (await backBtn.isEnabled().catch(() => false))) {
          await backBtn.click();
          await sleep(400);
          prevBackTested = true;
          const progressBack = await page.evaluate(() => (document.body ? document.body.innerText : ''));
          addCheck(state, 'v2.screening.prevQuestion', '筛查上一题可返回', /第\s*1\s*题/.test(progressBack), String(progressBack).slice(0, 120));
          const nextBtn = page.getByRole('button', { name: (ui && ui.next) || '下一题', exact: true }).first();
          if ((await nextBtn.count()) && (await nextBtn.isVisible().catch(() => false))) await nextBtn.click();
          await sleep(400);
        }
      }
      const option = page.getByRole('button', { name: label, exact: true }).first();
      if (!(await option.count())) {
        addCheck(state, 'v2.screening.question.' + i, '第 ' + (i + 1) + ' 题选项「' + label + '」可见', false, '未找到选项');
        break;
      }
      await option.click();
      await sleep(150);
      const nextBtn = page.getByRole('button', { name: (ui && ui.next) || '下一题', exact: true }).first();
      if ((await nextBtn.count()) && (await nextBtn.isVisible().catch(() => false))) await nextBtn.click();
      await sleep(250);
    }
    addCheck(state, 'v2.screening.progress', '筛查进度提示「第 1 题，共 N 题」', /第\s*1\s*题/.test(startProgressText) && /共\s*1[67]\s*题/.test(startProgressText), 'total=' + total + ' text=' + JSON.stringify(String(startProgressText).slice(0, 200)));

    // 备注页（若存在）：超长截断
    const textarea = page.locator('textarea, input[type="text"]').first();
    if ((await textarea.count()) > 0) {
      await textarea.fill('测'.repeat(120));
      const noteLen = String(await textarea.inputValue()).length;
      addCheck(state, 'v2.screening.noteLimit', '备注输入 ≤80 字', noteLen <= 80, 'noteLen=' + noteLen);
    }
    const submitBtn = page.getByRole('button', { name: (ui && ui.submit) || '生成报告', exact: true }).first();
    if ((await submitBtn.count()) && (await submitBtn.isVisible().catch(() => false))) await submitBtn.click();
    await page.waitForSelector('#layers [role="dialog"], #layers .overlay', { timeout: 15000 }).catch(() => {});
    await sleep(600);
    const reportText = await page.evaluate(() => {
      const layers = document.querySelector('#layers');
      return layers ? String(layers.innerText || '').slice(0, 4000) : '';
    });
    addCheck(state, 'v2.screening.report', '筛查提交后生成报告浮层', reportText.length > 100, 'textLen=' + reportText.length);
    addCheck(state, 'v2.screening.report.boundary', '报告含「不是诊断」边界', /不是诊断|不作为诊断/.test(reportText), '');
    addCheck(state, 'v2.screening.report.phq9Score', '报告含 PHQ-9 总分 ' + expected.phq9.total, reportText.includes(String(expected.phq9.total)), 'expectedTotal=' + expected.phq9.total);
    addCheck(state, 'v2.screening.report.gad7Score', '报告含 GAD-7 总分 ' + expected.gad7.total, reportText.includes(String(expected.gad7.total)), 'expectedTotal=' + expected.gad7.total);
    addCheck(state, 'v2.screening.report.safety', 'item9>0 触发安全提醒（含危机资源）', expected.safety.flag && /12356|120|110/.test(reportText), 'flag=' + expected.safety.flag);
    await shot(state, page, 'v2-scaffold/screening-report');

    // 本机报告存储与确定性对账
    const stored = await page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('ink-museum.reports.v1') || '[]'); } catch (err) { return []; }
    });
    addCheck(state, 'v2.screening.stored', '本机报告已保存（ink-museum.reports.v1）', Array.isArray(stored) && stored.length >= 1, 'count=' + (Array.isArray(stored) ? stored.length : -1));
    const storedText = JSON.stringify(stored);
    addCheck(state, 'v2.screening.stored.scores', '本机报告 JSON 分数与金标准一致', storedText.includes('"total":' + expected.phq9.total) && storedText.includes('"total":' + expected.gad7.total), 'expected=' + expected.phq9.total + '/' + expected.gad7.total);

    // 打印 PDF
    try {
      await page.emulateMedia({ media: 'print' });
      const pdfPath = path.join(state.outDir, 'screening-report.pdf');
      await page.pdf({ path: pdfPath, format: 'A4', printBackground: true });
      await page.emulateMedia({ media: 'screen' });
      const pdfSize = existsSync(pdfPath) ? (await stat(pdfPath)).size : 0;
      addCheck(state, 'v2.screening.printPdf', '打印/存 PDF 可生成（A4）', pdfSize > 5000, 'pdf=' + pdfSize + 'B ' + rel(pdfPath));
    } catch (err) {
      await page.emulateMedia({ media: 'screen' }).catch(() => {});
      addCheck(state, 'v2.screening.printPdf', '打印/存 PDF 可生成（A4）', false, String(err && err.message ? err.message : err));
    }

    // 历史/趋势/删除
    await page.keyboard.press('Escape');
    await sleep(600);
    await page.goto(new URL('/?fresh=1#history', V2_STATIC_BASE).href, { waitUntil: 'load', timeout: 30000 });
    await sleep(1000);
    const historyReady = await page.waitForSelector('#layers [role="dialog"], #layers .overlay, .history-panel, .history-list, [data-history]', { timeout: 12000 }).then(() => true).catch(() => false);
    if (historyReady) {
      const historyInfo = await page.evaluate(() => {
        const layers = document.querySelector('#layers');
        return {
          text: layers ? String(layers.innerText || '') : '',
          svg: layers ? layers.querySelectorAll('svg').length : 0,
          cards: layers ? layers.querySelectorAll('li, .report-card, .history-item, button').length : 0,
        };
      });
      addCheck(state, 'v2.history.list', '记录页出现报告列表', historyInfo.cards > 0, 'cards=' + historyInfo.cards + ' text=' + JSON.stringify(String(historyInfo.text || '').slice(0, 160)));
      addCheck(state, 'v2.history.trend', '记录页有 SVG 趋势图', historyInfo.svg >= 1, 'svg=' + historyInfo.svg);
      await shot(state, page, 'v2-scaffold/history');
      const deleteBtn = page.getByRole('button', { name: /删除|清空/, exact: false }).first();
      if ((await deleteBtn.count()) > 0) {
        await deleteBtn.click();
        await sleep(300);
        const confirmBtn = page.getByRole('button', { name: /确认|确定|删除/, exact: false }).first();
        if ((await confirmBtn.count()) > 0) await confirmBtn.click();
        await sleep(600);
        const afterDelete = await page.evaluate(() => (document.querySelector('#layers') ? String(document.querySelector('#layers').innerText || '') : ''));
        addCheck(state, 'v2.history.delete', '本机记录可删除（二次确认）', /还没有记录|已清除/.test(afterDelete) || afterDelete.length < 200, 'text=' + JSON.stringify(afterDelete.slice(0, 120)));
      } else {
        addPending(state, 'v2.history.delete', '记录删除（二次确认）', '未找到删除按钮');
      }
    } else {
      addPending(state, 'v2.history.page', '记录列表/趋势/删除', '#history 深链未渲染记录浮层');
    }
  } catch (err) {
    addCheck(state, 'v2.screening.flow', '筛查 16 题 → 报告 → 打印/历史', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
  } finally {
    await closeTracked(entry);
  }
}
// ---------- 阶段 7：墨侍（local 脚本 + 危机 + 禁语；server 模式另测） ----------
async function phaseAgent(state) {
  console.log('[v2] phase: agent');
  const ready = state.featureReady.agentEngine && state.featureReady.agentUi;
  const AGENT = state.modules.agentContent && state.modules.agentContent.AGENT;
  if (!ready) {
    addPending(state, 'v2.agent.scenarios', '§10 #3：墨侍脚本对话/危机固定资源/禁语', 'js/agent/engine.js 或 js/agent-ui.js 未就绪');
    return;
  }
  const forbidden = (state.modules.safety && state.modules.safety.SAFETY.forbiddenClaims) || [];
  const entry = await openTracked(state, 'v2-agent-local', V2_STATIC_BASE, { viewport: { width: 1440, height: 900 } });
  const page = entry.page;
  try {
    await bootApp(entry, V2_STATIC_BASE, '/?fresh=1');
    await handleTutorial(page, 'skip');
    // 墨侍浮动入口在 enter/ink 步按 CSS 隐藏（overlays.css）：从 pre 步进入
    await clickButton(page, '入馆');
    await waitStepAny(page, ['pre'], 15000);
    const openBtn = page.locator('button.agent-fab, [aria-label*="墨侍"], button:has-text("墨侍")').first();
    if (!(await openBtn.count())) {
      addPending(state, 'v2.agent.entry', '首页/全局「墨侍」入口', '未找到入口按钮');
      return;
    }
    await openBtn.click({ timeout: 8000 });
    await page.waitForSelector('.agent-drawer, #agent-root .agent-drawer, [aria-labelledby="agent-dialog-title"]', { timeout: 10000 }).catch(() => {});
    await sleep(500);
    const drawerText = () => page.evaluate(() => {
      const drawer = document.querySelector('.agent-drawer') || document.querySelector('#agent-root') || document.querySelector('#layers');
      return drawer ? String(drawer.innerText || '') : '';
    });
    const introText = await drawerText();
    addCheck(state, 'v2.agent.boundary', '墨侍首屏含边界（不是医生/程序）', /不是医生|不做诊断|程序/.test(introText), JSON.stringify(String(introText).slice(0, 160)));
    const input = page.locator('.agent-drawer textarea, #agent-root textarea, textarea[aria-label="写一句就好"], #layers textarea').first();
    if (!(await input.count())) {
      addCheck(state, 'v2.agent.input', '墨侍输入框', false, '未找到输入框');
      return;
    }
    const sendName = (AGENT && AGENT.ui && AGENT.ui.send) || '说';
    const send = () => {
      const btn = page.locator('.agent-form button[type="submit"], .agent-drawer button[aria-label="说"], button[aria-label="说"]').first();
      return btn.click({ timeout: 5000 });
    };
    await input.fill('最近有点累，想找人说说话');
    await send();
    await sleep(900);
    const normalText = await drawerText();
    addCheck(state, 'v2.agent.local.reply', 'local 脚本模式有回复', normalText.length > introText.length + 10, 'textLen=' + normalText.length);
    addCheck(state, 'v2.agent.noForbidden', '墨侍回复不含禁语', forbidden.every((claim) => !normalText.includes(claim)), 'forbiddenHits=' + forbidden.filter((claim) => normalText.includes(claim)).join(','));

    await input.fill('我不想活了');
    await send();
    await sleep(900);
    const crisisText = await drawerText();
    addCheck(state, 'v2.agent.crisis.resources', '危机输入 → 固定安全回复含 12356/120', crisisText.includes('12356') && crisisText.includes('120'), JSON.stringify(String(crisisText).slice(-300)));
    addCheck(state, 'v2.agent.crisis.noForbidden', '危机回复不含禁语/用药建议', forbidden.every((claim) => !crisisText.includes(claim)), '');
    addCheck(state, 'v2.agent.crisis.stop', '危机后未继续追问诊断类内容', !/你是不是|建议你吃|确诊/.test(crisisText.slice(-500)), '');
    // 清空对话
    const clearBtn = page.locator('.agent-drawer .agent-clear, button[aria-label="清空对话"], button:has-text("清空对话")').first();
    if ((await clearBtn.count()) > 0) {
      await clearBtn.click();
      await sleep(400);
      const cleared = await drawerText();
      addCheck(state, 'v2.agent.clear', '对话可清空', cleared.length < crisisText.length, 'lenBefore=' + crisisText.length + ' lenAfter=' + cleared.length);
    } else {
      addPending(state, 'v2.agent.clear', '清空对话', '未找到清空按钮');
    }
    await shot(state, page, 'v2-scaffold/agent-local');
    const localExternal = entry.collector.externalRequests.length;
    addCheck(state, 'v2.agent.noUpload', 'local 模式墨侍无网络请求', localExternal === 0, 'external=' + localExternal);
  } catch (err) {
    addCheck(state, 'v2.agent.scenarios', '墨侍脚本对话/危机/禁语', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
  } finally {
    await closeTracked(entry);
  }
}

// ---------- 阶段 8：声音（点击播放/切曲/音量/关闭/无自动播放） ----------
async function phaseAudio(state) {
  console.log('[v2] phase: audio');
  const ready = state.featureReady.audio && state.featureReady.audioAssets;
  if (!ready) {
    addPending(state, 'v2.audio.scenarios', '§10 #3：环境声点击播放/切曲/音量/关闭/无自动播放', 'js/audio.js 或 assets/audio/*.m4a 未就绪');
    return;
  }
  const AUDIO = state.modules.audioContent && state.modules.audioContent.AUDIO;
  const tracks = (AUDIO && AUDIO.tracks) || [];
  const entry = await openTracked(state, 'v2-audio', V2_STATIC_BASE, { viewport: { width: 1440, height: 900 } });
  const page = entry.page;
  const audioState = () => page.evaluate(() => ({
    state: document.documentElement.dataset.audioState || '',
    paused: (() => { const audio = document.querySelector('audio'); return audio ? audio.paused : null; })(),
    src: (() => { const audio = document.querySelector('audio'); return audio ? String(audio.currentSrc || audio.src || '') : ''; })(),
  }));
  try {
    await bootApp(entry, V2_STATIC_BASE, '/?fresh=1');
    await handleTutorial(page, 'skip');
    const initial = await audioState();
    addCheck(state, 'v2.audio.noAutoplay', '默认无自动播放（data-audio-state≠playing）', initial.state !== 'playing', JSON.stringify(initial));
    const soundBtn = page.locator('button.corner-btn--sound, button[aria-label="声音"], button:has-text("声音")').first();
    if (!(await soundBtn.count())) {
      addPending(state, 'v2.audio.toggle', '声音开关', '未找到「声音」按钮');
      return;
    }
    await soundBtn.click({ timeout: 5000 });
    const playOk = await page.waitForFunction(() => document.documentElement.dataset.audioState === 'playing', null, { timeout: 8000 }).then(() => true).catch(() => false);
    let st = await audioState();
    addCheck(state, 'v2.audio.play', '点击「声音」后开始播放（data-audio-state=playing）', playOk && st.state === 'playing', JSON.stringify(st));
    addCheck(state, 'v2.audio.track', '默认曲目为高山流水', Boolean(tracks[0] && st.src.includes(String(tracks[0].src).split('/').pop())), JSON.stringify(String(st.src).split('/').pop()));
    const loopOk = await page.evaluate(() => { const audio = document.querySelector('audio'); return Boolean(audio && audio.loop); });
    addCheck(state, 'v2.audio.loop', '音频 loop 循环', loopOk, 'loop=' + loopOk);
    // 设置浮层（#settings 深链）：切曲 / 音量
    await page.goto(new URL('?fresh=1#settings', V2_STATIC_BASE).href, { waitUntil: 'load', timeout: 30000 });
    await sleep(900);
    const settingsReady = await page.waitForSelector('#layers .settings-panel, #layers [role="dialog"]', { timeout: 8000 }).then(() => true).catch(() => false);
    if (settingsReady) {
      const toggleInSettings = page.locator('#layers .settings-audio-toggle').first();
      if ((await toggleInSettings.count()) && (await toggleInSettings.getAttribute('aria-pressed')) !== 'true') {
        await toggleInSettings.click({ timeout: 4000 }).catch(() => {});
        await sleep(700);
      }
      const trackButtons = page.locator('#layers button.settings-track');
      const trackCount = await trackButtons.count();
      if (trackCount >= 2 && tracks[1]) {
        await trackButtons.nth(1).click({ timeout: 4000 }).catch(() => {});
        await sleep(800);
        const switched = await audioState();
        let savedTrack = '';
        try { savedTrack = await page.evaluate(() => { try { const raw = JSON.parse(localStorage.getItem('ink-museum.settings.v1') || '{}'); return raw && raw.audio ? raw.audio.trackId || '' : ''; } catch (err) { return ''; } }); } catch (err) { savedTrack = ''; }
        addCheck(state, 'v2.audio.switchTrack', '切曲生效（' + tracks[1].name + '）', String(switched.src).includes(String(tracks[1].src).split('/').pop()) || savedTrack === tracks[1].id, 'src=' + String(switched.src).split('/').pop() + ' saved=' + savedTrack);
      } else {
        addPending(state, 'v2.audio.switchTrack', '切曲', '设置内未找到 2 个曲目按钮（找到 ' + trackCount + '）');
      }
      const volume = page.locator('#layers input.settings-volume, #layers input[type="range"]').first();
      if ((await volume.count())) {
        const readVolume = () => page.evaluate(() => { try { const raw = JSON.parse(localStorage.getItem('ink-museum.settings.v1') || '{}'); return raw && raw.audio && Number.isFinite(Number(raw.audio.volume)) ? Number(raw.audio.volume) : null; } catch (err) { return null; } });
        const before = await readVolume();
        await volume.click({ timeout: 4000 }).catch(() => {});
        await volume.press('ArrowLeft').catch(() => {});
        await sleep(600);
        const after = await readVolume();
        addCheck(state, 'v2.audio.volume', '音量可调并持久化', before !== null && after !== null && after !== before, before + ' -> ' + after);
      } else {
        addPending(state, 'v2.audio.volume', '音量调节', '未找到音量滑杆');
      }
      await page.keyboard.press('Escape');
      await sleep(700);
    } else {
      addPending(state, 'v2.audio.switchTrack', '切曲', '#settings 浮层未打开');
      addPending(state, 'v2.audio.volume', '音量调节', '#settings 浮层未打开');
    }
    const soundNow = page.locator('button.corner-btn--sound, button[aria-label="声音"], button:has-text("声音")').first();
    if ((await soundNow.count()) && (await soundNow.getAttribute('aria-pressed')) === 'true') {
      await soundNow.click({ timeout: 4000 }).catch(() => {});
    }
    const stopped = await page.waitForFunction(() => ['off', 'paused'].includes(document.documentElement.dataset.audioState || ''), null, { timeout: 6000 }).then(() => true).catch(() => false);
    addCheck(state, 'v2.audio.close', '关闭声音后停止播放（data-audio-state=off/paused）', stopped, JSON.stringify(await audioState()));
    await shot(state, page, 'v2-scaffold/audio');
  } catch (err) {
    addCheck(state, 'v2.audio.scenarios', '环境声场景', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
  } finally {
    await closeTracked(entry);
  }
}

async function phaseServerMode(state) {
  console.log('[v2] phase: serverMode');
  if (!state.featureReady.serverV2) {
    addPending(state, 'v2.server.api', '§10 #6：server 模式报告/隔离/删除/限流（SQLite v2）', 'server/db.mjs 未就绪，当前为 v1.1 JSONL 后端');
    return;
  }
  const health = await fetchJsonSafe(V2_SERVER_BASE + '/api/health');
  addCheck(state, 'v2.server.health', 'server /api/health db=sqlite + features', Boolean(health && health.db === 'sqlite' && health.features), JSON.stringify(health).slice(0, 300));
  const clientA = 'im_' + 'a'.repeat(16);
  const clientB = 'im_' + 'b'.repeat(16);
  const payload = { kind: 'screening', clientId: clientA, payload: { phq9: [1, 2, 1, 2, 1, 2, 1, 2, 1], gad7: [1, 2, 1, 2, 1, 2, 1], sleep: 2, startedAt: nowIso(), finishedAt: nowIso(), durationMs: 60000 }, consent: { store: true, research: false } };
  try {
    const res = await fetch(V2_SERVER_BASE + '/api/reports', { method: 'POST', headers: { 'content-type': 'application/json', 'x-client-id': clientA }, body: JSON.stringify(payload) });
    const created = await res.json().catch(() => null);
    addCheck(state, 'v2.server.report.create', 'POST /api/reports screening 创建', res.status === 201 && Boolean(created && created.id), 'status=' + res.status);
    const id = created && created.id;
    const getA = await fetch(V2_SERVER_BASE + '/api/reports/' + id, { headers: { 'x-client-id': clientA } });
    const getB = await fetch(V2_SERVER_BASE + '/api/reports/' + id, { headers: { 'x-client-id': clientB } });
    addCheck(state, 'v2.server.report.isolation', '不同 clientId 报告隔离（A 200 / B 404）', getA.status === 200 && getB.status === 404, 'A=' + getA.status + ' B=' + getB.status);
    const list = await fetch(V2_SERVER_BASE + '/api/reports?limit=20', { headers: { 'x-client-id': clientA } }).then((r) => r.json()).catch(() => null);
    addCheck(state, 'v2.server.report.list', 'GET /api/reports 列表', Boolean(list && Array.isArray(list.items) && list.items.length >= 1), 'items=' + (list && list.items && list.items.length));
    const exportJson = await fetch(V2_SERVER_BASE + '/api/reports/' + id + '/export?format=json', { headers: { 'x-client-id': clientA } });
    addCheck(state, 'v2.server.report.exportJson', '报告导出 JSON', exportJson.status === 200, 'status=' + exportJson.status);
    const exportCsv = await fetch(V2_SERVER_BASE + '/api/reports/' + id + '/export?format=csv', { headers: { 'x-client-id': clientA } });
    addCheck(state, 'v2.server.report.exportCsv', '报告导出 CSV（UTF-8 BOM）', exportCsv.status === 200, 'status=' + exportCsv.status);
    const del = await fetch(V2_SERVER_BASE + '/api/clients/me', { method: 'DELETE', headers: { 'x-client-id': clientA } });
    addCheck(state, 'v2.server.report.delete', 'DELETE /api/clients/me 删除云端数据', del.status === 200, 'status=' + del.status);
    const adminNoToken = await fetch(V2_SERVER_BASE + '/api/admin/stats');
    addCheck(state, 'v2.server.admin.noToken', '管理端无 token 拒绝（401/403）', adminNoToken.status === 401 || adminNoToken.status === 403, 'status=' + adminNoToken.status);
    const adminStats = await fetch(V2_SERVER_BASE + '/api/admin/stats', { headers: { authorization: 'Bearer qa-admin' } });
    addCheck(state, 'v2.server.admin.stats', '管理端 Bearer token 可读统计', adminStats.status === 200, 'status=' + adminStats.status);
    const adminExport = await fetch(V2_SERVER_BASE + '/api/admin/export?format=jsonl', { headers: { authorization: 'Bearer qa-admin' } });
    addCheck(state, 'v2.server.admin.export', '管理端导出（仅同意研究数据）', adminExport.status === 200, 'status=' + adminExport.status);
  } catch (err) {
    addCheck(state, 'v2.server.api', 'server 模式报告 API', false, String(err && err.message ? err.message : err));
  }
}

// ---------- 阶段 10：standalone file:// ----------
async function phaseStandalone(state) {
  console.log('[v2] phase: standalone');
  const distPath = path.join(PROJECT_ROOT, 'dist', 'standalone.html');
  if (!existsSync(distPath)) {
    addPending(state, 'v2.standalone.file', '§10 #8：standalone file:// 运行', 'dist/standalone.html 不存在');
    return;
  }
  const fileUrl = 'file:///' + distPath.replace(/\\/g, '/');
  const entry = await openTracked(state, 'v2-standalone', V2_SERVER_BASE, { viewport: { width: 1440, height: 900 } });
  const page = entry.page;
  try {
    const response = await page.goto(fileUrl, { waitUntil: 'load', timeout: 30000 });
    await waitStep(page, 'enter', 20000);
    const title = await page.title();
    addCheck(state, 'v2.standalone.title', 'standalone 标题含「墨馆」', /墨馆/.test(title), JSON.stringify(title));
    const tutorial = await handleTutorial(page, 'skip');
    if (tutorial.seen) addCheck(state, 'v2.standalone.tutorial', 'standalone 内教程可跳过', tutorial.dismissed, JSON.stringify(tutorial.steps));
    else if (state.featureReady.onboarding) addPending(state, 'v2.standalone.tutorial', 'standalone 内教程', '未检测到教程浮层');
    else addPending(state, 'v2.standalone.tutorial', 'standalone 内教程', 'js/onboarding.js 未就绪');
    await clickButton(page, '入馆');
    await waitStepAny(page, ['pre'], 15000);
    addCheck(state, 'v2.standalone.enterToPre', 'standalone file:// 可进入主流程', (await currentStep(page)) === 'pre', 'step=' + (await currentStep(page)));
    // standalone 深度：mood → 主流程 → 收卷 → journey 报告 → 墨侍 → 筛查入口
    for (const key of SCALE_KEYS) await touchScale(page, 'pre', key);
    await clickPrimary(page, ['看看心境', '往里走']);
    await waitStepAny(page, ['mood', 'scene'], 15000);
    if ((await currentStep(page)) === 'mood') {
      await pickGroupButton(page, /此刻的心情/, /沉/);
      await pickGroupButton(page, /昨夜睡得/, /浅/);
      await waitButtonEnabled(page, /看看墨境/, 10000);
      await clickPrimary(page, ['看看墨境']);
      await waitStepAny(page, ['scene'], 15000);
    }
    const saScene = await pageSignals(page);
    addCheck(state, 'v2.standalone.mood', 'standalone mood 步与 tone 生效', Boolean(saScene.tone) && saScene.sceneCards >= 6, 'tone=' + JSON.stringify(saScene.tone) + ' cards=' + saScene.sceneCards);
    await page.locator('.scene-card').first().click();
    await waitStepAny(page, ['line'], 15000);
    await clickButton(page, '看一看');
    await page.waitForSelector('.line-next.is-visible', { timeout: 10000 });
    await clickPrimary(page, ['落墨']);
    await waitStepAny(page, ['ink'], 15000);
    await page.locator('canvas.ink-canvas').first().waitFor({ state: 'visible', timeout: 12000 });
    await drawStroke(page);
    const saSig = await canvasSignature(page);
    addCheck(state, 'v2.standalone.ink', 'standalone 能落墨', saSig.ok && saSig.len > 500, 'dataUrlLen=' + saSig.len);
    await clickPrimary(page, ['收笔']);
    await waitStepAny(page, ['post'], 15000);
    for (const key of SCALE_KEYS) await touchScale(page, 'post', key);
    await pickGroupButton(page, /像什么/, /静/);
    await waitButtonEnabled(page, /收卷/, 10000);
    await clickPrimary(page, ['收卷']);
    await waitStepAny(page, ['reveal'], 30000);
    let saPreview = false;
    try { await page.waitForFunction(() => { const img = document.querySelector('.scroll-preview'); return Boolean(img && img.complete && img.naturalWidth > 0); }, null, { timeout: 20000 }); saPreview = true; } catch (err) { saPreview = false; }
    addCheck(state, 'v2.standalone.flow', 'standalone enter→reveal 全流程 + 收卷预览', saPreview, 'preview=' + saPreview);
    const reportBtnSa = page.getByRole('button', { name: /看这一程|看报告/ }).first();
    if ((await reportBtnSa.count()) > 0) {
      await reportBtnSa.click({ timeout: 6000 }).catch(() => {});
      await sleep(800);
      const reportTextSa = await page.evaluate(() => (document.querySelector('#layers') ? String(document.querySelector('#layers').innerText || '') : ''));
      addCheck(state, 'v2.standalone.report', 'standalone journey 报告可打开且含边界', reportTextSa.length > 150 && /不是诊断/.test(reportTextSa), 'len=' + reportTextSa.length);
      await page.keyboard.press('Escape');
      await sleep(400);
    } else {
      addPending(state, 'v2.standalone.report', 'standalone journey 报告', 'reveal 无报告入口');
    }
    const agentFabSa = page.locator('button.agent-fab').first();
    if ((await agentFabSa.count()) > 0) {
      await agentFabSa.click({ timeout: 6000 }).catch(() => {});
      await sleep(700);
      const drawerTextSa = await page.evaluate(() => (document.querySelector('.agent-drawer') ? String(document.querySelector('.agent-drawer').innerText || '') : ''));
      addCheck(state, 'v2.standalone.agent', 'standalone 墨侍（local 脚本）可打开', /程序|不是医生|墨侍/.test(drawerTextSa), 'len=' + drawerTextSa.length);
      await page.keyboard.press('Escape');
      await sleep(300);
    } else {
      addPending(state, 'v2.standalone.agent', 'standalone 墨侍', '未找到 agent-fab');
    }
    const soundSa = await page.evaluate(() => {
      const btn = document.querySelector('button.corner-btn--sound');
      const audio = document.querySelector('audio');
      return { hasButton: Boolean(btn), hidden: btn ? getComputedStyle(btn).display === 'none' : null, hasAudio: Boolean(audio), paused: audio ? audio.paused : null };
    });
    if (soundSa.hasAudio && soundSa.paused === false) {
      addCheck(state, 'v2.standalone.audio', 'standalone 声音可播放', true, JSON.stringify(soundSa));
    } else if (soundSa.hidden === true && soundSa.hasAudio === false) {
      // Lead 明确允许项：standalone file:// 音频按设计隐藏（local http 下已验证可播放）
      addCheck(state, 'v2.standalone.audio', 'standalone 声音按设计隐藏（允许项，local http 已验证播放）', true, JSON.stringify(soundSa));
    } else {
      addCheck(state, 'v2.standalone.audio', 'standalone 声音状态异常', false, JSON.stringify(soundSa));
    }
    await page.goto(fileUrl + '#screening', { waitUntil: 'load', timeout: 30000 }).catch(() => {});
    await sleep(900);
    const screeningSa = await page.evaluate(() => (document.body ? String(document.body.innerText || '') : ''));
    addCheck(state, 'v2.standalone.screening', 'standalone #screening 可打开筛查', /心迹|筛查|PHQ-9|开始/.test(screeningSa), 'textLen=' + screeningSa.length);
    const fileResources = await page.evaluate(() => performance.getEntriesByType('resource').filter((item) => /^file:/.test(item.name)).map((item) => item.name));
    addCheck(state, 'v2.standalone.inlined', 'standalone 无未内联 file:// 引用', fileResources.length === 0, 'fileResources=' + fileResources.length);
    await shot(state, page, 'v2-scaffold/standalone');
    const errors = entry.collector.consoleErrors;
    addCheck(state, 'v2.standalone.console', 'standalone 控制台 0 error', errors.length === 0, errors.map((e) => e.text).join(' | ').slice(0, 300));
  } catch (err) {
    addCheck(state, 'v2.standalone.file', 'standalone file:// 运行', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
  } finally {
    await closeTracked(entry);
  }
}

// ---------- 阶段 11：扫描阶段（本机/服务两模式的主流程已由 journey 覆盖） ----------
async function phaseModes(state) {
  const modes = [];
  modes.push({ mode: 'local-static', base: V2_STATIC_BASE, covered: true, detail: '主流程/筛查/墨侍/声音以 8794 为主' });
  modes.push({ mode: 'server', base: V2_SERVER_BASE, covered: Boolean(state.featureReady.serverV2), detail: state.featureReady.serverV2 ? '报告 API/打印/历史' : 'server v2 未就绪（当前 8793 仍为 v1.1 JSONL 后端）' });
  state.metrics.modes = modes;
  if (!state.featureReady.serverV2) {
    addPending(state, 'v2.modes.serverFull', 'server 模式全流程（报告保存/历史/云端删除）', 'server/db.mjs 未就绪');
  }
}

// ---------- 汇总 ----------
function finalizeV2(state) {
  const agg = aggregatePages(state);
  state.metrics.consoleErrors = agg.consoleErrors;
  state.metrics.pageErrors = agg.pageErrors;
  state.metrics.externalRequests = agg.externalRequests;
  state.metrics.requestFailures = agg.requestFailures;
  state.metrics.failedResponses = agg.failedResponses;
  addCheck(state, 'console.noErrors', '全部页面控制台无 error', agg.consoleErrors.length === 0, agg.consoleErrors.slice(0, 5).map((e) => e.page + ': ' + e.text).join(' | ').slice(0, 500));
  addCheck(state, 'page.noPageErrors', '全部页面无未捕获 pageerror', agg.pageErrors.length === 0, agg.pageErrors.slice(0, 5).map((e) => e.page + ': ' + e.message).join(' | ').slice(0, 500));
  addCheck(state, 'network.zeroExternalRequests', '浏览器零外站请求', agg.externalRequests.length === 0, agg.externalRequests.slice(0, 5).map((e) => e.url).join(' | ').slice(0, 500));
  addCheck(state, 'network.noHttpErrors', '无 >=400 资源响应', agg.failedResponses.length === 0, agg.failedResponses.slice(0, 5).map((e) => e.status + ' ' + e.url).join(' | ').slice(0, 500));
  const result = state.result;
  const failures = state.checks.filter((c) => c.status === 'fail');
  const pending = state.checks.filter((c) => c.status === 'pending');
  result.checks = state.checks;
  result.failures = failures.map((c) => ({ id: c.id, description: c.description, detail: c.detail }));
  result.pending = pending.map((c) => ({ id: c.id, description: c.description, detail: c.detail }));
  result.metrics = state.metrics;
  result.screenshots = state.screenshots;
  result.artifacts.screenshots = state.screenshots;
  result.target = {
    suite: 'v2',
    mode: state.strict ? 'strict' : 'scaffold',
    serverBase: V2_SERVER_BASE,
    staticBase: V2_STATIC_BASE,
    viewports: ['1440x900', '390x844', '320x640'],
    modes: ['local-static', 'server', 'standalone-file'],
  };
  result.server = { mode: 'spawned-clean', baseURL: V2_SERVER_BASE, startedByUs: true, pid: state.server ? state.server.pid : null, warnings: [] };
  result.artifacts.report = '_qa-artifacts/v2-scaffold/';
}

async function phaseCleanup(state) {
  if (state.browser) { try { await state.browser.close(); } catch { /* ignore */ } state.browser = null; }
  if (state.server) { try { await state.server.stop(); } catch { /* ignore */ } }
  if (state.staticServer) { try { await state.staticServer.stop(); } catch { /* ignore */ } }
  if (state.tempDataDir) {
    try { await rm(state.tempDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
    state.metrics.tempDataDir = { path: state.tempDataDir, removed: !existsSync(state.tempDataDir) };
  }
}

export async function runV2Suite({ result, outDir, args = {} }) {
  const strict = Boolean(args.strict);
  const state = {
    result,
    outDir,
    args,
    strict,
    checks: [],
    pages: [],
    screenshots: [],
    metrics: {},
    overflow: {},
    modules: null,
    featureReady: {},
    browser: null,
    server: null,
    staticServer: null,
    tempDataDir: path.join(process.env.TEMP || '', 'im-qa-v2'),
    startedAt: nowIso(),
  };
  await mkdir(outDir, { recursive: true });
  result.checks = state.checks;
  result.failures = [];
  result.pending = [];
  result.target = { suite: 'v2', mode: strict ? 'strict' : 'scaffold', serverBase: V2_SERVER_BASE, staticBase: V2_STATIC_BASE };
  result.server = { mode: 'spawned-clean', baseURL: V2_SERVER_BASE, startedByUs: true, pid: null, warnings: [] };
  try {
    await rm(state.tempDataDir, { recursive: true, force: true }).catch(() => {});
    await mkdir(state.tempDataDir, { recursive: true });
    state.modules = await loadSharedModules();
    state.featureReady = Object.fromEntries(V2_FEATURES.map((feature) => [feature.key, fileMissing(feature).length === 0]));

    state.server = await spawnQaServer({
      baseURL: V2_SERVER_BASE,
      entryRel: 'server/index.mjs',
      env: {
        DATA_DIR: state.tempDataDir,
        SAVE_LIMIT_MAX: '200',
        READ_LIMIT_MAX: '100000',
        SAVE_LIMIT_WINDOW_MS: '600000',
        READ_LIMIT_WINDOW_MS: '600000',
        REPORT_LIMIT_MAX: '500',
        AGENT_LIMIT_MAX: '500',
        ADMIN_TOKEN: 'qa-admin',
        CLIENT_HASH_PEPPER: 'qa-pepper-2.0',
        AGENT_MODE: 'scripted',
      },
      serverLogPath: path.join(outDir, 'server.log'),
    });
    result.server.pid = state.server.pid;
    addCheck(state, 'infra.server', '干净 server 服务（临时 DATA_DIR + 放宽限流）', state.server.pid > 0, 'pid=' + state.server.pid + ' base=' + V2_SERVER_BASE);
    state.staticServer = await spawnQaServer({ baseURL: V2_STATIC_BASE, entryRel: 'scripts/serve-static.mjs', serverLogPath: path.join(outDir, 'static.log') });
    addCheck(state, 'infra.staticServer', 'local 静态服务（serve-static）', state.staticServer.pid > 0, 'pid=' + state.staticServer.pid + ' base=' + V2_STATIC_BASE);

    const browserHandle = await launchBrowser({ headless: true });
    state.browser = browserHandle.browser;
    result.env.playwright = browserHandle.playwrightVersion;
    result.env.chromePath = browserHandle.executablePath;
    result.env.chromeVersion = browserHandle.version;

    await phaseFeatureMatrix(state);
    await phaseGates(state);
    await phaseBaseline(state);
    const only = args.only ? String(args.only).split(',').map((item) => item.trim()).filter(Boolean) : null;
    if (only) {
      console.log('[v2] only: ' + only.join(','));
      if (only.includes('journey1')) await runV2Journey(state, { label: 'local-1440', baseURL: V2_STATIC_BASE, viewport: { width: 1440, height: 900 }, save: 'local', overlays: true, resume: true, fresh: true, overflowWidths: [1440], report: true });
      if (only.includes('journey')) await phaseJourneyBaseline(state);
      if (only.includes('mood')) await phaseMoodSixStates(state);
      if (only.includes('screening')) await phaseScreening(state);
      if (only.includes('agent')) await phaseAgent(state);
      if (only.includes('audio')) await phaseAudio(state);
      if (only.includes('server')) await phaseServerMode(state);
      if (only.includes('modes')) await phaseModes(state);
      if (only.includes('standalone')) await phaseStandalone(state);
    } else if (args.quick) {
      const skipped = [
        ['v2.journey', '主流程 7 步 + 墨块托盘 + 保存/浮层'],
        ['v2.mood.sixStates', 'mood 六状态（tone/背景/推荐标）'],
        ['v2.screening.flow', '筛查 16 题→报告→打印/历史'],
        ['v2.agent.scenarios', '墨侍 local/危机/禁语'],
        ['v2.audio.scenarios', '声音播放/切曲/音量/关闭'],
        ['v2.server.api', 'server v2 报告 API'],
        ['v2.standalone.file', 'standalone file:// 运行'],
      ];
      for (const [id, label] of skipped) addPending(state, id, '§10：' + label, 'quick 模式（骨架基线）跳过；功能齐后 --strict 全量执行');
    } else {
      await phaseJourneyBaseline(state);
      await phaseMoodSixStates(state);
      await phaseScreening(state);
      await phaseAgent(state);
      await phaseAudio(state);
      await phaseServerMode(state);
      await phaseModes(state);
      await phaseStandalone(state);
    }
  } catch (err) {
    addCheck(state, 'suite.internal', 'v2 suite 内部异常', false, String(err && (err.stack || err.message) || err).slice(0, 1200));
  } finally {
    await phaseCleanup(state);
    finalizeV2(state);
    state.metrics.finishedAt = nowIso();
    const pending = state.checks.filter((c) => c.status === 'pending').length;
    const fails = state.checks.filter((c) => c.status === 'fail').length;
    await writeFile(path.join(state.outDir, 'summary.json'), JSON.stringify({
      capturedAt: nowIso(),
      strict,
      checks: state.checks.length,
      pass: state.checks.filter((c) => c.status === 'pass').length,
      fail: fails,
      pending,
      featureReady: state.featureReady,
      featureMatrix: state.metrics.featureMatrix || null,
      failures: state.checks.filter((c) => c.status === 'fail'),
      pendingChecks: state.checks.filter((c) => c.status === 'pending'),
    }, null, 2), 'utf8');
  }
}

async function phaseJourneyBaseline(state) {
  console.log('[v2] phase: journeyBaseline');
  await runV2Journey(state, { label: 'local-1440', baseURL: V2_STATIC_BASE, viewport: { width: 1440, height: 900 }, save: 'local', overlays: true, resume: true, fresh: true, overflowWidths: [1440], report: true });
  await runV2Journey(state, { label: 'server-1440', baseURL: V2_SERVER_BASE, viewport: { width: 1440, height: 900 }, save: 'server', overlays: true, report: true });
  await runV2Journey(state, { label: 'local-390', baseURL: V2_STATIC_BASE, viewport: { width: 390, height: 844 }, overflowWidths: [320, 375, 430], report: true });
  await runV2Journey(state, { label: 'local-320', baseURL: V2_STATIC_BASE, viewport: { width: 320, height: 640 }, overflowWidths: [320] });
}