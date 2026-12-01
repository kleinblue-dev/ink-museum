// 墨馆 v2.1 · 本机自定义音乐验收（task-22）：选择/播放/刷新/移除/拒绝/零上传/CSP/blob/server 模式
// 用法：node tests/e2e/custom-music-v1.mjs
// 产物：_qa-artifacts/custom-music-v1/（screens/result.json/请求日志）
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT, spawnQaServer, findChrome, createCollector, allowedOriginsFor, nowIso, rel, sleep } from './harness.mjs';

const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'custom-music-v1');
const SCREENS = path.join(OUT, 'screens');
const STATIC = 'http://127.0.0.1:8798';
const SERVER = 'http://127.0.0.1:8797';
const TEST_FILE = path.join(PROJECT_ROOT, '_cache', 'test-custom.m4a');
const checks = [];
let reqSnapshot = [];
function check(id, pass, detail) { checks.push({ id, status: pass ? 'pass' : 'fail', detail: detail === undefined ? '' : String(detail).slice(0, 900) }); return pass; }
const shot = async (page, name) => { const file = path.join(SCREENS, name + '.png'); await page.screenshot({ path: file }); return rel(file); };

async function newPage(browser, width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', colorScheme: 'light' });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  return { ctx, page };
}
async function skipTutorial(page) {
  try { await page.waitForSelector('[data-testid="onboarding"]', { timeout: 5000 }); const skip = page.getByRole('button', { name: /跳过/, exact: false }).first(); if ((await skip.count()) > 0) await skip.click({ timeout: 4000 }); await sleep(700); return true; } catch (err) { return false; }
}
async function openSettings(page, base) {
  await page.goto(base + '/?fresh=1#settings', { waitUntil: 'load', timeout: 40000 });
  await page.waitForSelector('#layers .settings-panel, #layers [role="dialog"]', { timeout: 12000 });
  await skipTutorial(page);
  await sleep(500);
}
async function openHome(page, base) {
  await page.goto(base + '/?fresh=1', { waitUntil: 'load', timeout: 40000 });
  await page.waitForSelector('body[data-step="enter"]', { timeout: 20000 });
  await skipTutorial(page);
  await sleep(300);
}
const audioInfo = (page) => page.evaluate(() => {
  const audioEl = document.querySelector('audio');
  const nameNode = document.querySelector('.settings-custom-name');
  return {
    track: document.documentElement.dataset.audioTrack || '',
    state: document.documentElement.dataset.audioState || '',
    src: audioEl ? String(audioEl.currentSrc || audioEl.src || '') : '',
    paused: audioEl ? audioEl.paused : null,
    customName: nameNode ? String(nameNode.textContent || '').trim() : '',
    hasRemove: Boolean(document.querySelector('.settings-custom-remove')),
    chooseLabel: (() => { const b = document.querySelector('.settings-custom-choose'); return b ? String(b.textContent || '').trim() : ''; })(),
    hint: (() => { const h = document.querySelector('.settings-custom-hint'); return h ? String(h.textContent || '').trim() : ''; })(),
  };
});
const idbRecord = (page) => page.evaluate(() => new Promise((resolve) => {
  try {
    const req = indexedDB.open('ink-museum.audio', 1);
    req.onupgradeneeded = () => { try { const db = req.result; if (!db.objectStoreNames.contains('files')) db.createObjectStore('files'); } catch (err) { /* ignore */ } };
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('files')) { db.close(); resolve(null); return; }
      const tx = db.transaction('files', 'readonly');
      const get = tx.objectStore('files').get('custom');
      get.onsuccess = () => { const r = get.result; db.close(); resolve(r ? { name: r.name, size: r.size, type: r.type, savedAt: r.savedAt, blobSize: r.blob && r.blob.size, blobType: r.blob && r.blob.type } : null); };
      get.onerror = () => { db.close(); resolve(null); };
    };
  } catch (err) { resolve(null); }
}));
const toastText = (page) => page.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map((n) => String(n.textContent || '').trim()).filter(Boolean).join(' | '));
const waitState = (page, state, timeout = 8000) => page.waitForFunction((s) => document.documentElement.dataset.audioState === s, state, { timeout }).then(() => true).catch(() => false);
const waitTrack = (page, track, timeout = 10000) => page.waitForFunction((t) => document.documentElement.dataset.audioTrack === t, track, { timeout }).then(() => true).catch(() => false);
const httpRequests = (collector) => (collector.events.requests || []).filter((r) => r.protocol === 'http:' || r.protocol === 'https:');
function assertNoNetworkEscape(collector, idPrefix, uploadLabel) {
  const reqs = httpRequests(collector);
  const posts = reqs.filter((r) => !['GET', 'HEAD'].includes(String(r.method).toUpperCase()));
  const externals = (collector.externalRequests || []).filter((r) => r.protocol === 'http:' || r.protocol === 'https:');
  const api = reqs.filter((r) => /\/api\//.test(r.url));
  const fileProbe = reqs.filter((r) => /test-custom|\.m4a/.test(r.url) && /_cache/.test(r.url));
  check(idPrefix + '.noPost', posts.length === 0, uploadLabel + '：0 非 GET 请求（无上传）' + (posts.length ? '；' + posts.slice(0, 3).map((r) => r.method + ' ' + r.url).join(' | ') : ''));
  check(idPrefix + '.noExternal', externals.length === 0, '0 外站请求' + (externals.length ? '；' + externals.slice(0, 3).map((r) => r.url).join(' | ') : ''));
  const apiNonHealth = reqs.filter((r) => /\/api\//.test(r.url) && !/\/api\/health$/.test((() => { try { return new URL(r.url).pathname; } catch (err) { return ''; } })()));
  check(idPrefix + '.noApi', apiNonHealth.length === 0, '仅允许 GET /api/health 特性探测（产品正常探测），其它 /api 0 请求' + (apiNonHealth.length ? '；越界=' + apiNonHealth.slice(0, 3).map((r) => r.method + ' ' + r.url).join(' | ') : ''));
  check(idPrefix + '.noFileUpload', fileProbe.length === 0, '测试音频未以 HTTP 形式上传/请求（仅 blob: 本地对象）' + (fileProbe.length ? '；' + fileProbe.slice(0, 3).map((r) => r.url).join(' | ') : ''));
}

const staticServer = await spawnQaServer({ baseURL: STATIC, entryRel: 'scripts/serve-static.mjs', serverLogPath: path.join(OUT, 'static.log') });
const playwright = await import('playwright-core');
const browser = await playwright.chromium.launch({
  executablePath: findChrome(),
  headless: true,
  args: ['--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required'],
});
const result = { kind: 'ink-museum-custom-music-v1', capturedAt: nowIso(), checks, screenshots: [], idb: {}, network: {}, csp: {} };
try {
  await mkdir(SCREENS, { recursive: true });
  // ================= A. local 静态模式（1440） =================
  const a = await newPage(browser, 1440, 900);
  const ca = createCollector(a.page, { allowedOrigins: allowedOriginsFor(STATIC) });
  const fileBuffer = await readFile(TEST_FILE);
  // 教程自动弹
  await a.page.goto(STATIC + '/?fresh=1', { waitUntil: 'load', timeout: 40000 });
  await a.page.waitForSelector('body[data-step="enter"]', { timeout: 20000 });
  const tutorialSeen = await skipTutorial(a.page);
  check('custom.tutorialAuto', tutorialSeen, '教程自动弹（回归抽样）=' + tutorialSeen);
  // 设置页初始态
  await openSettings(a.page, STATIC);
  result.screenshots.push(await shot(a.page, 'settings-empty-1440'));
  const emptyInfo = await audioInfo(a.page);
  result.idb.empty = await idbRecord(a.page);
  check('custom.settingsSection', /本机音乐/.test(await a.page.evaluate(() => document.body.innerText)) && emptyInfo.chooseLabel.includes('选择本机音频'), '设置声音区有「本机音乐」小节与选择按钮；label=' + JSON.stringify(emptyInfo.chooseLabel));
  check('custom.localOnlyHint', /只存在这台设备|不会上传/.test(emptyInfo.hint), '提示明确本机存储不上传：' + JSON.stringify(emptyInfo.hint));
  check('custom.idbEmptyBefore', result.idb.empty === null, '选择前 IDB 无 custom 记录');
  // 选择合法音频
  await a.page.locator('input.settings-custom-file').setInputFiles({ name: 'test-custom.m4a', mimeType: 'audio/mp4', buffer: fileBuffer });
  const playedAfterChoose = await waitState(a.page, 'playing', 10000);
  const chosenInfo = await audioInfo(a.page);
  result.idb.afterChoose = await idbRecord(a.page);
  const toastChosen = await toastText(a.page);
  result.screenshots.push(await shot(a.page, 'settings-custom-1440'));
  check('custom.chooseOk', /test-custom\.m4a/.test(chosenInfo.customName) && chosenInfo.hasRemove, '选择后显示文件名与「恢复默认」：' + JSON.stringify(chosenInfo.customName));
  check('custom.trackCustom', chosenInfo.track === 'custom', 'data-audio-track=custom；track=' + chosenInfo.track);
  check('custom.playingAfterChoose', playedAfterChoose && chosenInfo.state === 'playing', '选择后播放 data-audio-state=playing；' + JSON.stringify({ state: chosenInfo.state, paused: chosenInfo.paused }));
  check('custom.blobSrc', chosenInfo.src.startsWith('blob:') || chosenInfo.src.startsWith('data:'), '音频源为页面本地对象（blob:/data:）；src=' + chosenInfo.src.slice(0, 40));
  check('custom.idbSaved', Boolean(result.idb.afterChoose) && Number(result.idb.afterChoose.size) === fileBuffer.length && result.idb.afterChoose.blobSize === fileBuffer.length, 'IDB 已存 custom：' + JSON.stringify(result.idb.afterChoose));
  check('custom.toastSaved', /已换成本机音乐/.test(toastChosen), '保存提示：' + JSON.stringify(toastChosen));
  result.network.localChoose = httpRequests(ca).map((r) => r.method + ' ' + r.url);
  assertNoNetworkEscape(ca, 'custom.network.choose', '选择/播放过程');
  // 刷新：仍在但不自动播
  await a.page.reload({ waitUntil: 'load' });
  await a.page.waitForSelector('body[data-step="enter"]', { timeout: 20000 });
  const restored = await waitTrack(a.page, 'custom', 12000);
  await sleep(600);
  const afterReload = await audioInfo(a.page);
  check('custom.persistAfterReload', restored, '刷新后自定义曲目仍在 data-audio-track=custom');
  check('custom.noAutoplayAfterReload', afterReload.state !== 'playing', '刷新后不自动播放：state=' + afterReload.state);
  // 打开设置确认 UI，再点声音角标播放
  await openSettings(a.page, STATIC);
  const reloadUi = await audioInfo(a.page);
  result.idb.afterReload = await idbRecord(a.page);
  result.screenshots.push(await shot(a.page, 'settings-restored-1440'));
  check('custom.restoreUi', /test-custom\.m4a/.test(reloadUi.customName) && reloadUi.hasRemove, '刷新后设置页仍显示自定义文件与恢复默认');
  await a.page.keyboard.press('Escape');
  await a.page.waitForFunction(() => document.querySelectorAll('#layers > *').length === 0, null, { timeout: 3000 }).catch(() => {});
  await sleep(900);
  // 刷新后首次交互可能按保存的偏好自动恢复播放（enabled=true）；若已播放则直接断言，未播放才点开关
  let playAfterClick = (await audioInfo(a.page)).state === 'playing';
  if (!playAfterClick) {
    const soundBtn = a.page.locator('button.corner-btn--sound').first();
    await soundBtn.click({ timeout: 6000 }).catch(() => {});
    playAfterClick = await waitState(a.page, 'playing', 8000);
  }
  const playInfo = await audioInfo(a.page);
  check('custom.playAfterReload', playAfterClick && playInfo.track === 'custom', '刷新后首交互/点击可播放自定义曲目（track=custom, state=playing）；' + JSON.stringify({ track: playInfo.track, state: playInfo.state }));
  check('custom.playBlob', playInfo.src.startsWith('blob:') || playInfo.src.startsWith('data:'), '刷新后播放源仍为本地对象：' + playInfo.src.slice(0, 40));
  // 移除回默认
  await openSettings(a.page, STATIC);
  await a.page.locator('.settings-custom-remove').click();
  const removedToast = await toastText(a.page);
  const removedState = await waitState(a.page, 'playing', 5000).then(() => 'playing').catch(() => 'not-playing');
  await sleep(500);
  const removedInfo = await audioInfo(a.page);
  result.idb.afterRemove = await idbRecord(a.page);
  const removedToastAll = removedToast + ' | ' + (await toastText(a.page));
  result.screenshots.push(await shot(a.page, 'settings-after-remove-1440'));
  check('custom.removeBackToDefault', removedInfo.track === 'gaoshan', '移除后回默认曲目 data-audio-track=' + removedInfo.track);
  check('custom.idbCleared', result.idb.afterRemove === null, '移除后 IDB custom 记录已清空');
  check('custom.removeUi', !/test-custom\.m4a/.test(removedInfo.customName) || removedInfo.customName === '', '移除后设置页不再显示自定义文件名；name=' + JSON.stringify(removedInfo.customName));
  check('custom.removeToast', /已恢复默认音乐/.test(removedToastAll), '移除提示：' + JSON.stringify(removedToastAll.slice(0, 120)));
  result.network.localRemove = httpRequests(ca).map((r) => r.method + ' ' + r.url);
  // 拒绝路径 1：非法类型
  await openSettings(a.page, STATIC);
  await a.page.locator('input.settings-custom-file').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('this is not audio') });
  await sleep(900);
  const badToast = await toastText(a.page);
  const badInfo = await audioInfo(a.page);
  result.idb.afterBadType = await idbRecord(a.page);
  result.screenshots.push(await shot(a.page, 'reject-unsupported-1440'));
  check('custom.rejectBadType', /读不了本机音频|换一个试试/.test(badToast), '非法类型拒绝提示：' + JSON.stringify(badToast.slice(0, 120)));
  check('custom.rejectBadTypeNoWrite', result.idb.afterBadType === null && badInfo.track !== 'custom', '非法类型不写 IDB、不切曲；track=' + badInfo.track);
  // 拒绝路径 2：>12MB（13MB 音频类型）
  const big = Buffer.alloc(13 * 1024 * 1024, 0);
  await a.page.locator('input.settings-custom-file').setInputFiles({ name: 'too-big.m4a', mimeType: 'audio/mp4', buffer: big });
  await sleep(900);
  const bigToast = await toastText(a.page);
  result.idb.afterOverLimit = await idbRecord(a.page);
  result.screenshots.push(await shot(a.page, 'reject-limit-1440'));
  check('custom.rejectOverLimit', /不要超过 12MB/.test(bigToast), '>12MB 拒绝提示：' + JSON.stringify(bigToast.slice(0, 120)));
  check('custom.rejectOverLimitNoWrite', result.idb.afterOverLimit === null, '>12MB 不写 IDB');
  const localConsole = ca.consoleErrors.map((e) => e.text);
  const localPageErrors = ca.pageErrors.map((e) => e.message);
  check('custom.local.noConsoleErrors', localConsole.length === 0, 'local 模式 0 console error' + (localConsole.length ? ': ' + localConsole.slice(0, 3).join(' | ') : ''));
  check('custom.local.noPageErrors', localPageErrors.length === 0, 'local 模式 0 pageerror' + (localPageErrors.length ? ': ' + localPageErrors.slice(0, 3).join(' | ') : ''));
  await a.ctx.close();

  // ================= B. 390 设置页截图（含自定义曲目） =================
  const b = await newPage(browser, 390, 844);
  const cb = createCollector(b.page, { allowedOrigins: allowedOriginsFor(STATIC) });
  await openHome(b.page, STATIC);
  await openSettings(b.page, STATIC);
  await b.page.locator('input.settings-custom-file').setInputFiles({ name: 'test-custom.m4a', mimeType: 'audio/mp4', buffer: fileBuffer });
  await waitState(b.page, 'playing', 8000).catch(() => {});
  await sleep(700);
  result.screenshots.push(await shot(b.page, 'settings-custom-390'));
  const overflow390 = await b.page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth }));
  check('custom.mobileSettings', /本机音乐/.test(await b.page.evaluate(() => document.body.innerText)), '390 设置页显示本机音乐节');
  check('custom.mobileNoOverflow', overflow390.scrollWidth <= overflow390.innerWidth + 1, '390 无横向溢出：' + JSON.stringify(overflow390));
  check('custom.mobile.noConsoleErrors', cb.consoleErrors.length === 0, '390 0 console error' + (cb.consoleErrors.length ? ': ' + cb.consoleErrors.slice(0, 3).map((e) => e.text).join(' | ') : ''));
  await b.ctx.close();

  // ================= C. server 模式（8797 新实例）：CSP + blob 播放 + 零上传 =================
  const server = await spawnQaServer({
    baseURL: SERVER, entryRel: 'server/index.mjs',
    env: { DATA_DIR: path.join(OUT, 'data-server'), SAVE_LIMIT_MAX: '200', READ_LIMIT_MAX: '100000', SAVE_LIMIT_WINDOW_MS: '600000', READ_LIMIT_WINDOW_MS: '600000' },
    serverLogPath: path.join(OUT, 'server.log'),
  });
  try {
    const c = await newPage(browser, 1440, 900);
    const cc = createCollector(c.page, { allowedOrigins: allowedOriginsFor(SERVER) });
    const resp = await c.page.goto(SERVER + '/?fresh=1', { waitUntil: 'load', timeout: 40000 });
    const headers = resp ? resp.headers() : {};
    const csp = String(headers['content-security-policy'] || '');
    result.csp.server = csp;
    check('custom.csp.mediaBlob', /media-src 'self' data: blob:/.test(csp), 'server CSP 含 media-src blob:');
    check('custom.csp.baseUri', /base-uri 'none'/.test(csp), 'server CSP 含 base-uri none');
    check('custom.csp.formAction', /form-action 'none'/.test(csp), 'server CSP 含 form-action none');
    await c.page.waitForSelector('body[data-step="enter"]', { timeout: 20000 });
    await skipTutorial(c.page);
    await openSettings(c.page, SERVER);
    await c.page.locator('input.settings-custom-file').setInputFiles({ name: 'test-custom.m4a', mimeType: 'audio/mp4', buffer: fileBuffer });
    const serverPlaying = await waitState(c.page, 'playing', 10000);
    const serverInfo = await audioInfo(c.page);
    result.idb.server = await idbRecord(c.page);
    result.screenshots.push(await shot(c.page, 'server-settings-custom-1440'));
    check('custom.server.blobPlay', serverPlaying && serverInfo.track === 'custom' && (serverInfo.src.startsWith('blob:') || serverInfo.src.startsWith('data:')), 'server 模式本机音乐 blob 播放：' + JSON.stringify({ track: serverInfo.track, state: serverInfo.state, src: serverInfo.src.slice(0, 30) }));
    result.network.serverChoose = httpRequests(cc).map((r) => r.method + ' ' + r.url);
    assertNoNetworkEscape(cc, 'custom.network.server', 'server 模式选择/播放');
    const serverCspErrors = cc.consoleErrors.filter((e) => /Content Security Policy|CSP/i.test(e.text)).map((e) => e.text);
    check('custom.server.noCspViolation', serverCspErrors.length === 0, 'server 模式无 CSP 违规 console error' + (serverCspErrors.length ? ': ' + serverCspErrors.slice(0, 2).join(' | ') : ''));
    check('custom.server.noConsoleErrors', cc.consoleErrors.length === 0, 'server 模式 0 console error' + (cc.consoleErrors.length ? ': ' + cc.consoleErrors.slice(0, 3).map((e) => e.text).join(' | ') : ''));
    await c.ctx.close();
  } finally {
    await server.stop();
  }
  // 静态服务 CSP
  const staticCsp = await (async () => {
    const p = await newPage(browser, 800, 600);
    try { const r = await p.page.goto(STATIC + '/?fresh=1', { waitUntil: 'load', timeout: 30000 }); return r ? String(r.headers()['content-security-policy'] || '') : ''; } finally { await p.ctx.close(); }
  })();
  result.csp.static = staticCsp;
  check('custom.csp.staticBlob', /media-src 'self' data: blob:/.test(staticCsp), '静态服务 CSP 亦含 media-src blob:（防止 blob 播放被拦）');
} catch (err) {
  check('custom.internal', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
} finally {
  await browser.close();
  await staticServer.stop();
}
result.summary = { checks: checks.length, pass: checks.filter((c) => c.status === 'pass').length, fail: checks.filter((c) => c.status === 'fail').length };
await writeFile(path.join(OUT, 'result.json'), JSON.stringify(result, null, 2), 'utf8');
console.log('[custom-music] checks=' + result.summary.checks + ' pass=' + result.summary.pass + ' fail=' + result.summary.fail);
for (const item of checks.filter((c) => c.status !== 'pass')) console.log('[custom-music][FAIL] ' + item.id + ' :: ' + item.detail.slice(0, 400));
console.log('[custom-music] screenshots=' + result.screenshots.length + ' idb=' + JSON.stringify({ afterChoose: result.idb.afterChoose, afterRemove: result.idb.afterRemove }) + ' JSON=' + rel(path.join(OUT, 'result.json')));
process.exitCode = result.summary.fail > 0 ? 1 : 0;