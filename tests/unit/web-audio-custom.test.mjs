// web-audio-custom.test.mjs — 本机自定义音乐：校验/元数据/IndexedDB 降级 + 播放器接入（不依赖真实浏览器）。
// Node 里没有 IndexedDB → saveCustomAudio/loadCustomAudio 走「静默降级」分支，正好覆盖失败路径。

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CUSTOM_AUDIO_DB,
  CUSTOM_AUDIO_KEY,
  CUSTOM_AUDIO_MAX_BYTES,
  CUSTOM_AUDIO_STORE,
  clearCustomAudio,
  customAudioDisplayName,
  customAudioError,
  customAudioMeta,
  loadCustomAudio,
  saveCustomAudio
} from '../../js/audio-custom.js';
import { AUDIO } from '../../content/audio.js';
import { audioDefaultTrackId, createAudioPlayer } from '../../js/audio.js';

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

// Node 的 Blob 没有 name 字段：包一层最小 File 形状
function makeFile(name, type, size) {
  const blob = new Blob([new Uint8Array(Math.max(1, Math.min(size, 4096)))], { type });
  Object.defineProperty(blob, 'name', { value: name });
  Object.defineProperty(blob, 'size', { value: size });
  return blob;
}

test('audio-custom：常量与 IndexedDB 名称固定（存储契约）', () => {
  assert.equal(CUSTOM_AUDIO_DB, 'ink-museum.audio');
  assert.equal(CUSTOM_AUDIO_STORE, 'files');
  assert.equal(CUSTOM_AUDIO_KEY, 'custom');
  assert.equal(CUSTOM_AUDIO_MAX_BYTES, 12 * 1024 * 1024);
});

test('customAudioError：只收 audio/*、>0 且 <= 12MB', () => {
  assert.equal(customAudioError(makeFile('a.m4a', 'audio/mp4', 1024)), null);
  assert.equal(customAudioError(makeFile('a.mp3', 'audio/mpeg', CUSTOM_AUDIO_MAX_BYTES)), null);
  assert.equal(customAudioError(makeFile('a.mp3', 'audio/mpeg', CUSTOM_AUDIO_MAX_BYTES + 1)), 'limit');
  assert.equal(customAudioError(makeFile('a.txt', 'text/plain', 1024)), 'unsupported');
  assert.equal(customAudioError(makeFile('a.mp3', '', 1024)), 'unsupported');
  assert.equal(customAudioError(makeFile('a.mp3', 'audio/mpeg', 0)), 'unsupported');
  assert.equal(customAudioError(null), 'unsupported');
  assert.equal(customAudioError(undefined), 'unsupported');
  assert.equal(customAudioError({ type: 'audio/mpeg' }), 'unsupported');
});

test('customAudioMeta / customAudioDisplayName：文件名截断与大小取整', () => {
  const meta = customAudioMeta(makeFile('兰亭集序-钢琴版.m4a', 'audio/mp4', 2048));
  assert.deepEqual(meta, { name: '兰亭集序-钢琴版.m4a', size: 2048, sizeKb: 2, type: 'audio/mp4' });
  assert.equal(customAudioMeta(makeFile('a.mp3', 'audio/mpeg', 500)).sizeKb, 1);
  assert.equal(customAudioMeta(null), null);
  assert.equal(customAudioDisplayName(''), '');
  assert.equal(customAudioDisplayName('  x  '), 'x');
  const long = 'a'.repeat(80) + '.m4a';
  const clipped = customAudioDisplayName(long, 42);
  assert.equal(clipped.length, 42);
  assert.ok(clipped.endsWith('…'));
  assert.equal(customAudioDisplayName('b'.repeat(60)), 'b'.repeat(41) + '…');
});

test('IndexedDB 不可用：save/load/clear 静默降级，不抛', async () => {
  const file = makeFile('a.m4a', 'audio/mp4', 1024);
  assert.equal(await saveCustomAudio(file), null);
  assert.equal(await loadCustomAudio(), null);
  assert.equal(await clearCustomAudio(), false);
  // 非法文件同样返回 null（先校验，不碰 IDB）
  assert.equal(await saveCustomAudio(makeFile('a.txt', 'text/plain', 10)), null);
});

test('播放器：setCustomFile 加入 custom 曲目、切过去并返回元数据', async () => {
  const storage = makeStorage();
  const player = createAudioPlayer({ storage });
  assert.equal(player.getCustom(), null);
  assert.deepEqual(player.tracks().map((t) => t.id), ['gaoshan', 'stream']);

  const file = makeFile('兰亭集序-钢琴版.m4a', 'audio/mpeg', 4096);
  const result = await player.setCustomFile(file);
  assert.equal(result.ok, true);
  assert.equal(result.persisted, false); // Node 无 IDB → 本次会话可用、刷新不保留
  assert.equal(result.name, '兰亭集序-钢琴版.m4a');
  assert.equal(result.size, 4096);
  assert.equal(result.error, undefined);

  const custom = player.getCustom();
  assert.equal(custom.id, 'custom');
  assert.equal(custom.name, '兰亭集序-钢琴版.m4a');
  assert.equal(custom.size, 4096);
  assert.equal(player.getState().trackId, 'custom');
  assert.equal(player.getState().customName, '兰亭集序-钢琴版.m4a');
  assert.deepEqual(player.tracks().map((t) => t.id), ['gaoshan', 'stream', 'custom']);
  // 设置落盘：trackId=custom（下次启动会尝试恢复）
  assert.equal(storage.getItem('ink-museum.settings.v1').includes('"trackId":"custom"'), true);
  player.destroy();
});

test('播放器：切曲轮换包含 custom；非法文件不影响当前曲目', async () => {
  const player = createAudioPlayer({ storage: makeStorage() });
  await player.setCustomFile(makeFile('mine.mp3', 'audio/mpeg', 1024));
  assert.equal(player.getState().trackId, 'custom');
  assert.equal(player.cycleTrack().trackId, audioDefaultTrackId());
  assert.equal(player.setTrack('custom').trackId, 'custom');

  const before = player.getState().trackId;
  const bad = await player.setCustomFile(makeFile('notes.txt', 'text/plain', 10));
  assert.deepEqual({ ok: bad.ok, error: bad.error }, { ok: false, error: 'unsupported' });
  assert.equal(player.getState().trackId, before);
  const big = await player.setCustomFile(makeFile('huge.mp3', 'audio/mpeg', CUSTOM_AUDIO_MAX_BYTES + 1));
  assert.equal(big.error, 'limit');
  player.destroy();
});

test('播放器：removeCustom 回默认曲目并清空自定义状态', async () => {
  const player = createAudioPlayer({ storage: makeStorage() });
  await player.setCustomFile(makeFile('mine.mp3', 'audio/mpeg', 1024));
  const removed = await player.removeCustom();
  assert.equal(removed.ok, true);
  assert.equal(removed.trackId, audioDefaultTrackId());
  assert.equal(player.getCustom(), null);
  assert.equal(player.getState().trackId, audioDefaultTrackId());
  assert.equal(player.getState().customName, null);
  assert.deepEqual(player.tracks().map((t) => t.id), ['gaoshan', 'stream']);
  player.destroy();
});

test('播放器：restoreCustom 在没有 IDB 时返回 false；destroy 可重复调用', async () => {
  const player = createAudioPlayer({ storage: makeStorage() });
  assert.equal(await player.restoreCustom(), false);
  player.destroy();
  player.destroy();
});

test('文案走 content：custom 标签存在且不硬编码在 audio.js', async () => {
  for (const key of ['custom', 'customHint', 'chooseFile', 'changeFile', 'removeCustom', 'customLimit', 'customUnsupported', 'customSaved', 'customRemoved', 'customFailed', 'customPlaying']) {
    assert.equal(typeof AUDIO.labels[key], 'string', key);
    assert.ok(AUDIO.labels[key].length > 0, key);
  }
});