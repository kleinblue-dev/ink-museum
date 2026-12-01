// audio.js — v2 环境声播放器（content/audio.js 的 2 首，程序化合成，无第三方录音）。
// 默认关；只有用户点开才播（自动播放策略）；支持切曲/音量/关闭/持久化/1.2s 淡入淡出；
// 文件缺失或设备不支持时静默隐藏（不抛错、不 console.error）。持久化走 state.js 的 settings。

import { AUDIO } from '../content/audio.js';
import { loadSettings, resolveStorage, saveSettings } from './state.js';
import { reducedMotion } from './ui.js';

const AUDIO_FADE_MS = 1200;
const AUDIO_FADE_STEP_MS = 40;

export function audioTracks() {
  return Array.isArray(AUDIO.tracks) ? AUDIO.tracks.slice() : [];
}

export function audioTrackById(id) {
  const tracks = audioTracks();
  for (let i = 0; i < tracks.length; i += 1) {
    if (tracks[i].id === id) return tracks[i];
  }
  return null;
}

export function audioDefaultTrackId() {
  const tracks = audioTracks();
  if (AUDIO.defaultTrack && audioTrackById(AUDIO.defaultTrack)) return AUDIO.defaultTrack;
  return tracks.length ? tracks[0].id : null;
}

export function audioNormalizeVolume(value, fallback) {
  const base = Number.isFinite(Number(fallback)) && fallback !== null && fallback !== undefined && fallback !== ''
    ? Number(fallback)
    : 0.4;
  const invalid = value === null || value === undefined || value === '';
  const n = invalid ? NaN : Number(value);
  if (!Number.isFinite(n)) return Math.min(1, Math.max(0, base));
  return Math.min(1, Math.max(0, n));
}

export function audioSettingsState(settings) {
  const cfg = settings || loadSettings(null);
  const audio = cfg && cfg.audio ? cfg.audio : {};
  const trackId = audio.trackId && audioTrackById(audio.trackId) ? audio.trackId : audioDefaultTrackId();
  const track = audioTrackById(trackId);
  return {
    enabled: audio.enabled === true,
    trackId,
    volume: audioNormalizeVolume(audio.volume, track ? track.volume : 0.42)
  };
}

// 播放器：一个 <audio loop>，切曲用淡出→换 src→淡入；不可用时 available=false。
export function createAudioPlayer(options) {
  const opts = options || {};
  const storage = opts.storage || resolveStorage();
  const onStateChange = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
  const settings = loadSettings(storage);
  const initial = audioSettingsState(settings);
  let trackId = initial.trackId;
  let volume = initial.volume;
  let enabled = false; // 页面加载后不自动播放；偏好记在 settings.audio.enabled，首次交互再恢复
  let wantedEnabled = initial.enabled;
  // 单文件 standalone（file://）里音频文件没有内联，按「设备放不出声音」处理：静默隐藏，不报错。
  const fileProtocol = typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';
  let available = !fileProtocol;
  let element = null;
  let fadeTimer = null;
  let destroyed = false;

  // 可观测态：<html data-audio-state="playing|paused|off">，供 E2E/无头断言（不改播放逻辑）
  function syncObservable() {
    if (typeof document === 'undefined' || !document.documentElement) return;
    let value = 'off';
    if (enabled) {
      value = element && element.paused ? 'paused' : element ? 'playing' : 'paused';
    }
    document.documentElement.dataset.audioState = value;
  }

  function handlePlayState() {
    syncObservable();
    emit();
  }

  function emit() {
    syncObservable();
    if (!onStateChange) return;
    try {
      onStateChange(getState());
    } catch (err) {
      /* ignore */
    }
  }

  function persist() {
    const next = loadSettings(storage);
    next.audio = { enabled: wantedEnabled, trackId, volume };
    saveSettings(storage, next);
  }

  function getState() {
    return {
      enabled: Boolean(enabled),
      wanted: Boolean(wantedEnabled),
      trackId,
      volume,
      available,
      playing: Boolean(element && !element.paused && enabled)
    };
  }

  function fadeMs(ms) {
    return reducedMotion() ? 0 : ms;
  }

  function stopFade() {
    if (fadeTimer !== null) {
      window.clearInterval(fadeTimer);
      fadeTimer = null;
    }
  }

  function fadeTo(target, durationMs, done) {
    if (!element) {
      if (done) done();
      return;
    }
    stopFade();
    const total = fadeMs(durationMs);
    const from = Number(element.volume) || 0;
    const to = Math.min(1, Math.max(0, target));
    if (total <= 0) {
      element.volume = to;
      if (done) done();
      return;
    }
    const startedAt = Date.now();
    fadeTimer = window.setInterval(() => {
      if (!element || destroyed) {
        stopFade();
        return;
      }
      const ratio = Math.min(1, (Date.now() - startedAt) / total);
      element.volume = Math.min(1, Math.max(0, from + (to - from) * ratio));
      if (ratio >= 1) {
        stopFade();
        if (done) done();
      }
    }, AUDIO_FADE_STEP_MS);
  }

  function ensureElement() {
    if (element || !available) return element;
    if (typeof Audio !== 'function') {
      available = false;
      emit();
      return null;
    }
    try {
      element = new Audio();
    } catch (err) {
      element = null;
    }
    if (!element) {
      available = false;
      emit();
      return null;
    }
    element.loop = true;
    element.preload = 'none';
    element.volume = 0;
    element.hidden = true;
    element.setAttribute('aria-hidden', 'true');
    element.setAttribute('data-audio-element', '1');
    element.addEventListener('error', handleError);
    element.addEventListener('playing', handlePlayState);
    element.addEventListener('pause', handlePlayState);
    element.addEventListener('ended', handlePlayState);
    if (typeof document !== 'undefined') {
      const host = document.getElementById('layers') || document.body;
      if (host && host.appendChild) host.appendChild(element);
    }
    return element;
  }

  function handleError() {
    available = false;
    enabled = false;
    wantedEnabled = false;
    stopFade();
    if (element) {
      try {
        element.pause();
      } catch (err) {
        /* ignore */
      }
    }
    persist();
    emit();
  }

  function syncVolume() {
    if (!element) return;
    element.volume = enabled ? volume : 0;
  }

  function startPlayback() {
    const el = ensureElement();
    if (!el) return false;
    const track = audioTrackById(trackId);
    if (!track || typeof track.src !== 'string' || !track.src) {
      handleError();
      return false;
    }
    try {
      const resolved = new URL(track.src, window.location.href).href;
      if (el.src !== resolved) el.src = resolved;
    } catch (err) {
      el.src = track.src;
    }
    const promise = el.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch((err) => {
        // 自动播放被拦截：保持「关」，等用户再次点击；不是文件错误，不隐藏。
        if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
          enabled = false;
          syncVolume();
          emit();
          return;
        }
        if (err && err.name === 'NotSupportedError') handleError();
      });
    }
    enabled = true;
    el.volume = 0;
    fadeTo(volume, AUDIO_FADE_MS);
    emit();
    return true;
  }

  function stopPlayback() {
    enabled = false;
    if (!element) {
      emit();
      return;
    }
    fadeTo(0, Math.round(AUDIO_FADE_MS * 0.7), () => {
      if (!element || enabled) return;
      try {
        element.pause();
      } catch (err) {
        /* ignore */
      }
    });
    emit();
  }

  function setEnabled(next) {
    wantedEnabled = Boolean(next);
    persist();
    if (wantedEnabled) startPlayback();
    else stopPlayback();
    return getState();
  }

  function toggle() {
    return setEnabled(!wantedEnabled);
  }

  function setTrack(nextId) {
    const track = audioTrackById(nextId);
    if (!track) return getState();
    if (track.id === trackId) return getState();
    const wasWanted = wantedEnabled;
    trackId = track.id;
    persist();
    if (!wasWanted || !enabled) {
      emit();
      return getState();
    }
    // 切曲交叉淡化：先淡出旧曲，再换源淡入新曲
    fadeTo(0, Math.round(AUDIO_FADE_MS * 0.6), () => {
      if (!element || !wantedEnabled) return;
      const el = ensureElement();
      if (!el) return;
      const target = audioTrackById(trackId);
      if (!target) return;
      try {
        el.src = new URL(target.src, window.location.href).href;
      } catch (err) {
        el.src = target.src;
      }
      el.volume = 0;
      const promise = el.play();
      if (promise && typeof promise.catch === 'function') promise.catch(() => {});
      fadeTo(volume, Math.round(AUDIO_FADE_MS * 0.8));
    });
    emit();
    return getState();
  }

  function setVolume(next) {
    volume = audioNormalizeVolume(next, volume);
    if (enabled) syncVolume();
    persist();
    emit();
    return getState();
  }

  function cycleTrack() {
    const tracks = audioTracks();
    if (tracks.length < 2) return getState();
    let index = 0;
    for (let i = 0; i < tracks.length; i += 1) {
      if (tracks[i].id === trackId) index = i;
    }
    return setTrack(tracks[(index + 1) % tracks.length].id);
  }

  // 偏好为开但页面加载时不自动播放：首次真实交互（点击/按键）后恢复。
  function resumeOnGesture() {
    if (destroyed || !wantedEnabled || enabled) return;
    startPlayback();
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', resumeOnGesture, { once: true, capture: true });
    document.addEventListener('keydown', resumeOnGesture, { once: true, capture: true });
  }
  syncObservable();

  function destroy() {
    destroyed = true;
    stopFade();
    if (element) {
      element.removeEventListener('error', handleError);
      element.removeEventListener('playing', handlePlayState);
      element.removeEventListener('pause', handlePlayState);
      element.removeEventListener('ended', handlePlayState);
      try {
        element.pause();
      } catch (err) {
        /* ignore */
      }
      if (element.parentNode) element.parentNode.removeChild(element);
      element = null;
    }
  }

  return {
    getState,
    setEnabled,
    toggle,
    setTrack,
    setVolume,
    cycleTrack,
    isAvailable() {
      return available;
    },
    tracks: audioTracks,
    labels: AUDIO.labels || {},
    destroy
  };
}