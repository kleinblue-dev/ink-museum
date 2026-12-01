// web-v2-state.test.mjs — v2 本机存储单测：报告（≤20 倒序/去重/删除）、设置、教程完成态、清空边界。

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  REPORTS_KEY,
  REPORTS_MAX,
  SETTINGS_KEY,
  SESSION_KEY,
  LOCAL_GALLERY_KEY,
  TUTORIAL_KEY,
  AGENT_KEY,
  clearAll,
  clearReports,
  defaultSettings,
  deleteReport,
  findReport,
  loadReports,
  loadSettings,
  makeReportId,
  markTutorialDone,
  needsTutorial,
  normalizeSettings,
  readTutorialVersion,
  saveReport,
  saveSettings,
  setInkDwell
} from '../../js/state.js';

function makeStorage() {
  const map = new Map();
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    }
  };
}

function report(id, generatedAt, kind) {
  return {
    id,
    kind: kind || 'screening',
    generatedAt,
    title: '报告',
    scales: { phq9: { total: 3, band: { label: '无或极轻' } }, gad7: { total: 2, band: { label: '无或极轻' } } },
    safety: { flag: false },
    narrative: { paragraphs: ['a'] }
  };
}

test('makeReportId：默认 local 前缀，可指定前缀，含时间与随机段', () => {
  const plain = makeReportId();
  assert.match(plain, /^local-[a-z0-9]+-[a-z0-9]{1,8}$/);
  const journey = makeReportId('journey');
  assert.match(journey, /^journey-[a-z0-9]+-[a-z0-9]{1,8}$/);
  assert.notEqual(makeReportId('x'), makeReportId('x'));
});

test('报告存储：空 → []；写入按 generatedAt 倒序', () => {
  const storage = makeStorage();
  assert.deepEqual(loadReports(storage), []);
  saveReport(storage, report('r-a', '2026-01-01T00:00:00.000Z'));
  saveReport(storage, report('r-c', '2026-03-01T00:00:00.000Z'));
  saveReport(storage, report('r-b', '2026-02-01T00:00:00.000Z'));
  const items = loadReports(storage);
  assert.deepEqual(items.map((item) => item.id), ['r-c', 'r-b', 'r-a']);
  // 完整 report 原样存，不另包一层
  assert.equal(items[0].scales.phq9.total, 3);
  assert.ok(items[0].narrative);
});

test('报告存储：同 id 覆盖不重复；缺 id 自动补；缺 generatedAt 补当前时间', () => {
  const storage = makeStorage();
  saveReport(storage, report('r-a', '2026-01-01T00:00:00.000Z'));
  saveReport(storage, report('r-a', '2026-01-02T00:00:00.000Z'));
  const items = loadReports(storage);
  assert.equal(items.length, 1);
  assert.equal(items[0].generatedAt, '2026-01-02T00:00:00.000Z');

  const auto = saveReport(storage, { kind: 'journey', title: 'x' });
  assert.equal(auto.ok, true);
  const created = loadReports(storage).find((item) => item.kind === 'journey');
  assert.ok(created);
  assert.match(created.id, /^journey-/);
  assert.match(created.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('报告存储：最多 20 份，超出丢最旧', () => {
  const storage = makeStorage();
  for (let i = 0; i < 25; i += 1) {
    const day = String(i + 1).padStart(2, '0');
    saveReport(storage, report('r-' + i, '2026-01-' + day + 'T00:00:00.000Z'));
  }
  const items = loadReports(storage);
  assert.equal(items.length, REPORTS_MAX);
  assert.equal(items[0].id, 'r-24');
  assert.equal(items[REPORTS_MAX - 1].id, 'r-5');
  assert.equal(items.some((item) => item.id === 'r-0'), false);
});

test('报告存储：find / delete / clear', () => {
  const storage = makeStorage();
  saveReport(storage, report('r-a', '2026-01-01T00:00:00.000Z'));
  saveReport(storage, report('r-b', '2026-01-02T00:00:00.000Z'));
  assert.equal(findReport(storage, 'r-a').id, 'r-a');
  assert.equal(findReport(storage, 'nope'), null);
  assert.equal(findReport(storage, ''), null);
  const deleted = deleteReport(storage, 'r-a');
  assert.equal(deleted.ok, true);
  assert.deepEqual(deleted.items.map((item) => item.id), ['r-b']);
  clearReports(storage);
  assert.deepEqual(loadReports(storage), []);
  assert.equal(storage.getItem(REPORTS_KEY), null);
});

test('报告存储：坏 JSON / 非数组 / 坏条目都不抛', () => {
  const storage = makeStorage();
  storage.setItem(REPORTS_KEY, '{broken');
  assert.deepEqual(loadReports(storage), []);
  storage.setItem(REPORTS_KEY, JSON.stringify({ a: 1 }));
  assert.deepEqual(loadReports(storage), []);
  storage.setItem(REPORTS_KEY, JSON.stringify([null, 3, { id: 'x' }, report('ok', '2026-01-01T00:00:00.000Z')]));
  const items = loadReports(storage);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'ok');
});

test('报告存储：配额异常时降级（逐份丢/最终 false）', () => {
  let calls = 0;
  const failing = {
    getItem() {
      return null;
    },
    setItem() {
      calls += 1;
      throw new Error('quota');
    },
    removeItem() {}
  };
  const result = saveReport(failing, report('r-q', '2026-01-01T00:00:00.000Z'));
  assert.equal(result.ok, false);
  assert.ok(calls >= 1);
});

test('设置：默认关闭声音；normalize 夹紧音量；存取往返', () => {
  const storage = makeStorage();
  const empty = loadSettings(storage);
  assert.equal(empty.audio.enabled, false);
  assert.equal(empty.audio.volume, 0.42);
  assert.equal(empty.audio.trackId, null);

  assert.equal(normalizeSettings({ audio: { enabled: true, volume: 9 } }).audio.volume, 1);
  assert.equal(normalizeSettings({ audio: { enabled: true, volume: -1 } }).audio.volume, 0);
  assert.equal(normalizeSettings({ audio: { enabled: 1 } }).audio.enabled, false);
  assert.equal(normalizeSettings({ audio: { trackId: 'stream' } }).audio.trackId, 'stream');
  assert.equal(normalizeSettings({ audio: { trackId: 5 } }).audio.trackId, null);

  const settings = defaultSettings();
  settings.audio = { enabled: true, trackId: 'stream', volume: 0.3 };
  assert.equal(saveSettings(storage, settings), true);
  const loaded = loadSettings(storage);
  assert.equal(loaded.audio.enabled, true);
  assert.equal(loaded.audio.trackId, 'stream');
  assert.equal(loaded.audio.volume, 0.3);

  storage.setItem(SETTINGS_KEY, '{broken');
  assert.equal(loadSettings(storage).audio.enabled, false);
});

test('教程完成态：首次需要 → 标记后不再需要 → 坏值仍视为需要', () => {
  const storage = makeStorage();
  assert.equal(readTutorialVersion(storage), null);
  assert.equal(needsTutorial(storage), true);
  assert.equal(markTutorialDone(storage, '2.0.0'), true);
  assert.equal(readTutorialVersion(storage), '2.0.0');
  assert.equal(needsTutorial(storage), false);
  assert.equal(needsTutorial(storage, '3.0.0'), true);
  storage.setItem(TUTORIAL_KEY, '');
  assert.equal(readTutorialVersion(storage), null);
  assert.equal(needsTutorial(storage), true);
});

test('清空本机记录：删 session/画卷/报告/对话，保留教程完成态与设置', () => {
  const storage = makeStorage();
  storage.setItem(SESSION_KEY, '{}');
  storage.setItem(LOCAL_GALLERY_KEY, '[]');
  storage.setItem(REPORTS_KEY, '[]');
  storage.setItem(AGENT_KEY, '[]');
  storage.setItem(TUTORIAL_KEY, '2.0.0');
  storage.setItem(SETTINGS_KEY, '{}');
  clearAll(storage);
  assert.equal(storage.getItem(SESSION_KEY), null);
  assert.equal(storage.getItem(LOCAL_GALLERY_KEY), null);
  assert.equal(storage.getItem(REPORTS_KEY), null);
  assert.equal(storage.getItem(AGENT_KEY), null);
  assert.equal(storage.getItem(TUTORIAL_KEY), '2.0.0');
  assert.equal(storage.getItem(SETTINGS_KEY), '{}');
});
test('setInkDwell：离开落墨页时写入停留毫秒（报告「停留」数据源）', () => {
  const session = { ink: { strokes: 3, stamps: 1, ms: 0 } };
  setInkDwell(session, 1000, 61000);
  assert.equal(session.ink.ms, 60000);
  assert.equal(session.ink.strokes, 3);
  assert.equal(session.ink.stamps, 1);

  // 小于 1 秒也保留毫秒（报告侧自己决定分钟取整）
  setInkDwell(session, 5000, 7200);
  assert.equal(session.ink.ms, 2200);

  // 负数/非法 → 0 或不动，不抛
  setInkDwell(session, 9000, 1000);
  assert.equal(session.ink.ms, 0);
  setInkDwell(session, 'x', 1000);
  assert.equal(session.ink.ms, 0);
  setInkDwell(null, 0, 1000);
  assert.equal(setInkDwell(undefined, 0, 1), undefined);

  // 没有 ink 字段时自动补一个
  const bare = {};
  setInkDwell(bare, 0, 45000);
  assert.deepEqual(bare.ink, { strokes: 0, stamps: 0, ms: 45000 });
});
