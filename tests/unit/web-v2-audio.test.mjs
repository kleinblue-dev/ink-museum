// web-v2-audio.test.mjs — 环境声播放器纯逻辑：曲目表 / 默认曲 / 音量夹紧 / 设置回写 / 无音频环境降级。

import test from 'node:test';
import assert from 'node:assert/strict';

import { AUDIO } from '../../content/audio.js';
import {
  audioDefaultTrackId,
  audioNormalizeVolume,
  audioSettingsState,
  audioTrackById,
  audioTracks,
  createAudioPlayer
} from '../../js/audio.js';
import { loadSettings } from '../../js/state.js';

function makeStorage() {
  const map = new Map();
  return {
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

test('曲目表来自 content/audio.js：2 首、默认高山流水', () => {
  const tracks = audioTracks();
  assert.equal(tracks.length, 2);
  assert.equal(tracks.length, AUDIO.tracks.length);
  assert.equal(audioDefaultTrackId(), 'gaoshan');
  assert.equal(audioTrackById('gaoshan').name, '高山流水');
  assert.equal(audioTrackById('stream').name, '溪山');
  assert.equal(audioTrackById('nope'), null);
  assert.ok(audioTrackById('gaoshan').src.indexOf('assets/audio/') === 0);
});

test('audioNormalizeVolume：0..1 夹紧，非法值回落', () => {
  assert.equal(audioNormalizeVolume(0.5), 0.5);
  assert.equal(audioNormalizeVolume(2), 1);
  assert.equal(audioNormalizeVolume(-3), 0);
  assert.equal(audioNormalizeVolume('0.25'), 0.25);
  assert.equal(audioNormalizeVolume('x', 0.3), 0.3);
  assert.equal(audioNormalizeVolume(null, 0.3), 0.3);
  assert.equal(audioNormalizeVolume(undefined), 0.4);
});

test('audioSettingsState：默认关 + 默认曲 + 曲目自带音量；未知曲目回落默认', () => {
  const storage = makeStorage();
  const state = audioSettingsState(loadSettings(storage));
  assert.equal(state.enabled, false);
  assert.equal(state.trackId, 'gaoshan');
  assert.equal(state.volume, 0.42);
  const custom = audioSettingsState({ audio: { enabled: true, trackId: 'nope', volume: 0.9 } });
  assert.equal(custom.trackId, 'gaoshan');
  assert.equal(custom.enabled, true);
  assert.equal(custom.volume, 0.9);
});

test('createAudioPlayer：Node 无 Audio 环境静默降级，不抛', () => {
  const storage = makeStorage();
  const player = createAudioPlayer({ storage });
  const state = player.getState();
  assert.equal(state.enabled, false);
  assert.equal(state.available, true);
  assert.equal(state.trackId, 'gaoshan');
  assert.equal(state.volume, 0.42);

  const afterVolume = player.setVolume(2);
  assert.equal(afterVolume.volume, 1);
  assert.equal(loadSettings(storage).audio.volume, 1);

  const afterTrack = player.setTrack('stream');
  assert.equal(afterTrack.trackId, 'stream');
  assert.equal(loadSettings(storage).audio.trackId, 'stream');

  // 没有 <audio> 实现：打开声音不会抛，只是标记不可用
  const afterPlay = player.setEnabled(true);
  assert.equal(afterPlay.enabled, false);
  assert.equal(afterPlay.available, false);
  assert.equal(player.isAvailable(), false);
  player.destroy();
});