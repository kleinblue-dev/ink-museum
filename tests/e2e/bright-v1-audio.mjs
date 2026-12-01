// 墨馆 v2.1 改版验收 · 音频（QA 独立）：ffprobe/响度/接缝/许可/浏览器播放
// 用法：node tests/e2e/bright-v1-audio.mjs   产物：_qa-artifacts/bright-audio-v1/audio.json
import path from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { PROJECT_ROOT, spawnQaServer, launchBrowser, createCollector, allowedOriginsFor, nowIso, rel, sleep } from './harness.mjs';

const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'bright-audio-v1');
const STATIC = 'http://127.0.0.1:8796';
const FFMPEG = 'E:\\AI\\bin\\ffmpeg.exe';
const FFPROBE = 'E:\\AI\\bin\\ffprobe.exe';
const TRACK = path.join(PROJECT_ROOT, 'assets', 'audio', 'gaoshan-water.m4a');
const STREAM = path.join(PROJECT_ROOT, 'assets', 'audio', 'stream.m4a');
const checks = [];
function check(id, pass, detail) { checks.push({ id, status: pass ? 'pass' : 'fail', detail: detail === undefined ? '' : String(detail).slice(0, 900) }); return pass; }
function run(cmd, args, timeout = 120000) {
  const res = spawnSync(cmd, args, { encoding: 'buffer', timeout, maxBuffer: 128 * 1024 * 1024 });
  return { status: res.status, stdout: res.stdout || Buffer.alloc(0), stderr: (res.stderr || Buffer.alloc(0)).toString('utf8'), error: res.error ? String(res.error.message) : null };
}

await mkdir(OUT, { recursive: true });
const result = { kind: 'ink-museum-audio-v1', capturedAt: nowIso(), checks };

// ---------- 1) ffprobe ----------
const probe = spawnSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration,bit_rate,size,format_name:stream=codec_name,sample_rate,channels,bit_rate', '-of', 'json', TRACK], { encoding: 'utf8', timeout: 60000 });
let info = null;
try { info = JSON.parse(probe.stdout); } catch { info = null; }
const stream = info && info.streams && info.streams[0] ? info.streams[0] : {};
const format = info && info.format ? info.format : {};
const duration = Number(format.duration || 0);
const sizeBytes = Number(format.size || 0);
const bitrate = Number(format.bit_rate || 0);
result.audio = { duration, sizeBytes, bitrate, codec: stream.codec_name, sampleRate: Number(stream.sample_rate || 0), channels: Number(stream.channels || 0) };
check('audio.ffprobe', probe.status === 0 && info !== null, 'ffprobe exit=' + probe.status + ' ' + JSON.stringify(result.audio));
check('audio.duration90', Math.abs(duration - 90) <= 0.5, '时长=' + duration + 's（期望 90±0.5）');
check('audio.sampleRate', result.audio.sampleRate === 48000, '采样率=' + result.audio.sampleRate + '（期望 48000）');
check('audio.channels2', result.audio.channels === 2, '声道=' + result.audio.channels);
check('audio.codecAac', result.audio.codec === 'aac', 'codec=' + result.audio.codec);
check('audio.bitrate', bitrate >= 80000 && bitrate <= 140000, '码率=' + Math.round(bitrate / 1000) + 'kbps');
check('audio.size', sizeBytes > 0 && sizeBytes <= 1.6 * 1024 * 1024 && existsSync(TRACK), '大小=' + sizeBytes + 'B（' + (sizeBytes / 1024 / 1024).toFixed(2) + 'MB，上限 1.6MB）');
check('audio.streamProgrammatic', existsSync(STREAM), '溪山程序合成文件存在 ' + (existsSync(STREAM) ? (await import('node:fs')).statSync(STREAM).size + 'B' : 'missing'));

// ---------- 2) 响度（loudnorm print_format=json） ----------
const loud = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', TRACK, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8', timeout: 120000 });
const loudText = (loud.stderr || '') + (loud.stdout || '');
let loudJson = null;
try {
  const start = loudText.lastIndexOf('{'); const end = loudText.lastIndexOf('}');
  loudJson = JSON.parse(loudText.slice(start, end + 1));
} catch { loudJson = null; }
const integrated = loudJson ? Number(loudJson.input_i) : null;
const truePeak = loudJson ? Number(loudJson.input_tp) : null;
result.loudness = { integrated, truePeak, raw: loudJson };
check('audio.loudness', integrated !== null && integrated >= -21 && integrated <= -19, '响度 I=' + integrated + ' LUFS（期望 −20±1）');
check('audio.truePeak', truePeak !== null && truePeak <= -3, '真峰 TP=' + truePeak + ' dBFS（期望 ≤−3）');

// ---------- 3) 循环接缝：首 2s 与尾 2s RMS 差 ≤1dB ----------
function decodeRms(ssArgs) {
  const args = ['-v', 'error', ...ssArgs, '-i', TRACK, '-f', 'f32le', '-ac', '1', '-ar', '48000', '-'];
  const res = spawnSync(FFMPEG, args, { timeout: 120000, maxBuffer: 256 * 1024 * 1024 });
  if (res.status !== 0 || !res.stdout) return null;
  const buf = res.stdout;
  const samples = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
  return samples.length ? Math.sqrt(sum / samples.length) : null;
}
const rmsHead = decodeRms(['-ss', '0', '-t', '2']);
const rmsTail = decodeRms(['-ss', '88', '-t', '2']);
const seamDb = (rmsHead && rmsTail) ? 20 * Math.log10(rmsTail / rmsHead) : null;
result.seam = { rmsHead, rmsTail, diffDb: seamDb };
check('audio.seam', seamDb !== null && Math.abs(seamDb) <= 1, '首尾 2s 能量差=' + (seamDb === null ? 'n/a' : seamDb.toFixed(2)) + ' dB（期望 |Δ|≤1；报告 +0.17）');

// ---------- 4) 许可与署名 ----------
const creditsMd = await readFile(path.join(PROJECT_ROOT, 'CREDITS.md'), 'utf8');
const creditsJsonRaw = await readFile(path.join(PROJECT_ROOT, 'assets', 'CREDITS.json'), 'utf8');
const contentAudio = await readFile(path.join(PROJECT_ROOT, 'content', 'audio.js'), 'utf8');
const licenseChecks = {
  charlie: /Charlie\s*Huang/i.test(creditsMd) && /Charlie\s*Huang/i.test(creditsJsonRaw),
  ccBy25: /CC BY 2\.5/i.test(creditsMd) && /CC BY 2\.5/i.test(creditsJsonRaw),
  commonsFile: /commons\.wikimedia\.org\/wiki\/File:Liu_Shui\.ogg/i.test(creditsMd),
  edited: /ink-museum/i.test(creditsMd) && /(edited|剪辑|循环)/i.test(creditsMd),
  creditInContent: /Charlie\s*Huang/i.test(contentAudio) && /CC BY 2\.5/i.test(contentAudio) && /(古琴|流水)/.test(contentAudio),
  streamSynthetic: /程序合成|自合成/.test(creditsMd),
};
result.license = licenseChecks;
check('audio.license', Object.values(licenseChecks).every(Boolean), JSON.stringify(licenseChecks));

// ---------- 5) 浏览器实测（local http） ----------
const server = await spawnQaServer({ baseURL: STATIC, entryRel: 'scripts/serve-static.mjs', serverLogPath: path.join(OUT, 'audio-static.log') });
const { browser } = await launchBrowser({ headless: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await ctx.newPage(); page.setDefaultTimeout(12000);
  const collector = createCollector(page, { allowedOrigins: allowedOriginsFor(STATIC) });
  const audioState = () => page.evaluate(() => ({
    state: document.documentElement.dataset.audioState || '',
    paused: (() => { const a = document.querySelector('audio'); return a ? a.paused : null; })(),
    src: (() => { const a = document.querySelector('audio'); return a ? String(a.currentSrc || a.src || '') : ''; })(),
  }));
  await page.goto(STATIC + '/?fresh=1', { waitUntil: 'load', timeout: 40000 });
  await page.waitForSelector('body[data-step="enter"]', { timeout: 20000 });
  try { await page.waitForSelector('[data-testid="onboarding"]', { timeout: 4000 }); await page.getByRole('button', { name: /跳过/, exact: false }).first().click({ timeout: 4000 }); await sleep(600); } catch (err) { /* ignore */ }
  const fileRes = await fetch(STATIC + '/assets/audio/gaoshan-water.m4a');
  const servedBytes = (await fileRes.arrayBuffer()).byteLength;
  check('audio.served', fileRes.status === 200 && servedBytes === sizeBytes, 'local http 提供音频 status=' + fileRes.status + ' bytes=' + servedBytes + '（文件 ' + sizeBytes + '）');
  const initial = await audioState();
  check('audio.noAutoplay', initial.state !== 'playing', '默认无自动播放：' + JSON.stringify(initial));
  const soundBtn = page.locator('button.corner-btn--sound').first();
  await soundBtn.click({ timeout: 5000 });
  const playing = await page.waitForFunction(() => document.documentElement.dataset.audioState === 'playing', null, { timeout: 8000 }).then(() => true).catch(() => false);
  check('audio.statePlaying', playing, '点击后 data-audio-state=playing；' + JSON.stringify(await audioState()));
  const defaultTrackOk = (await audioState()).src.includes('gaoshan-water.m4a');
  check('audio.defaultTrack', defaultTrackOk, '默认曲目=古琴《流水》文件；src=' + String((await audioState()).src).split('/').pop());
  // #settings：切曲 + 音量
  await page.goto(STATIC + '/?fresh=1#settings', { waitUntil: 'load', timeout: 40000 });
  await sleep(1000);
  const settingsReady = await page.waitForSelector('#layers .settings-panel, #layers [role="dialog"]', { timeout: 8000 }).then(() => true).catch(() => false);
  let switched = null; let volume = null;
  if (settingsReady) {
    const toggle = page.locator('#layers .settings-audio-toggle').first();
    if ((await toggle.count()) && (await toggle.getAttribute('aria-pressed')) !== 'true') { await toggle.click({ timeout: 4000 }).catch(() => {}); await sleep(700); }
    const tracks = page.locator('#layers button.settings-track');
    if ((await tracks.count()) >= 2) { await tracks.nth(1).click({ timeout: 4000 }).catch(() => {}); await sleep(700); }
    switched = await page.evaluate(() => ({ src: (() => { const a = document.querySelector('audio'); return a ? String(a.currentSrc || a.src || '') : ''; })(), saved: (() => { try { const raw = JSON.parse(localStorage.getItem('ink-museum.settings.v1') || '{}'); return raw && raw.audio ? raw.audio.trackId || '' : ''; } catch (e) { return ''; } })() }));
    const vol = page.locator('#layers input.settings-volume, #layers input[type="range"]').first();
    if ((await vol.count())) {
      const readVol = () => page.evaluate(() => { try { const raw = JSON.parse(localStorage.getItem('ink-museum.settings.v1') || '{}'); return raw && raw.audio && Number.isFinite(Number(raw.audio.volume)) ? Number(raw.audio.volume) : null; } catch (e) { return null; } });
      const before = await readVol(); await vol.click({ timeout: 4000 }).catch(() => {}); await vol.press('ArrowLeft').catch(() => {}); await sleep(500); const after = await readVol();
      volume = { before, after };
    }
    check('audio.switchTrack', Boolean(switched && (String(switched.src).includes('stream.m4a') || switched.saved === 'stream')), '切曲到溪山：' + JSON.stringify(switched));
    check('audio.volumePersist', Boolean(volume && volume.before !== null && volume.after !== null && volume.before !== volume.after), '音量调低并持久化：' + JSON.stringify(volume));
    await page.keyboard.press('Escape'); await sleep(600);
  } else {
    check('audio.switchTrack', false, '#settings 未打开');
    check('audio.volumePersist', false, '#settings 未打开');
  }
  // 关闭
  const soundNow = page.locator('button.corner-btn--sound').first();
  if ((await soundNow.count()) && (await soundNow.getAttribute('aria-pressed')) === 'true') await soundNow.click({ timeout: 4000 }).catch(() => {});
  const offState = await page.waitForFunction(() => ['off', 'paused'].includes(document.documentElement.dataset.audioState || ''), null, { timeout: 6000 }).then(() => true).catch(() => false);
  check('audio.offState', offState, '关闭后 data-audio-state=off/paused；' + JSON.stringify(await audioState()));
  result.browser = { initial, switched, volume, final: await audioState(), consoleErrors: collector.consoleErrors.map((e) => e.text), external: collector.externalRequests.map((e) => e.url), httpErrors: collector.failedResponses.map((e) => ({ status: e.status, url: e.url })) };
  check('audio.browserConsole', collector.consoleErrors.length === 0, '0 console error' + (collector.consoleErrors.length ? ': ' + collector.consoleErrors.slice(0, 3).map((e) => e.text).join(' | ') : ''));
  check('audio.browserExternal', collector.externalRequests.length === 0, '0 外站请求' + (collector.externalRequests.length ? ': ' + collector.externalRequests.slice(0, 3).map((e) => e.url).join(' | ') : ''));
  check('audio.browserHttpErrors', collector.failedResponses.length === 0, '0 个 ≥400 响应' + (collector.failedResponses.length ? ': ' + collector.failedResponses.slice(0, 3).map((e) => e.status + ' ' + e.url).join(' | ') : ''));
  await ctx.close();
} catch (err) {
  check('audio.internal', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
} finally {
  await browser.close();
  await server.stop();
}

result.summary = { checks: checks.length, pass: checks.filter((c) => c.status === 'pass').length, fail: checks.filter((c) => c.status === 'fail').length };
await writeFile(path.join(OUT, 'audio.json'), JSON.stringify(result, null, 2), 'utf8');
console.log('[audio] checks=' + result.summary.checks + ' pass=' + result.summary.pass + ' fail=' + result.summary.fail);
for (const item of checks.filter((c) => c.status !== 'pass')) console.log('[audio][FAIL] ' + item.id + ' :: ' + item.detail.slice(0, 400));
console.log('[audio] ffprobe=' + JSON.stringify(result.audio) + ' loudness=' + integrated + '/' + truePeak + ' seam=' + (seamDb === null ? 'n/a' : seamDb.toFixed(2)) + 'dB');
console.log('[audio] JSON=' + rel(path.join(OUT, 'audio.json')));
process.exitCode = result.summary.fail > 0 ? 1 : 0;