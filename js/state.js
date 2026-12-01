// state.js — 会话状态（schema 2.0.0）、localStorage 持久化、步骤迁移守卫、delta/feedback 纯逻辑，
// 以及 v2 的本机报告（ink-museum.reports.v1）/ 设置 / 教程完成态存储。本模块不依赖 DOM：storage 可注入，
// 便于 node --test（tests/unit/web-*.test.mjs）。v1 session（schema 1.0.0）会就地迁移，保留匿名编号。

export const SCHEMA_VERSION = '2.0.0';
export const LEGACY_SCHEMA_VERSIONS = ['1.0.0'];
export const SESSION_KEY = 'ink-museum.session.v1';
export const LOCAL_GALLERY_KEY = 'ink-museum.gallery.v1';
export const REPORTS_KEY = 'ink-museum.reports.v1';
export const SETTINGS_KEY = 'ink-museum.settings.v1';
export const TUTORIAL_KEY = 'ink-museum.onboarded.v2';
export const AGENT_KEY = 'ink-museum.agent.v1';
export const REPORTS_MAX = 20;
// v2 动线：pre 之后插入 mood（心情 / 昨夜睡眠 → 六情绪状态 → 推荐墨境）
export const STEPS = ['enter', 'pre', 'mood', 'scene', 'line', 'ink', 'post', 'reveal'];
export const SCALE_KEYS = ['tight', 'tired', 'scattered'];
export const SCALE_MIN = 1;
export const SCALE_MAX = 7;
export const MOOD_LEVEL_MIN = 1;
export const MOOD_LEVEL_MAX = 3;

export function nowIso() {
  return new Date().toISOString();
}

export function stepIndex(step) {
  return STEPS.indexOf(step);
}

export function newClientId() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  let buffer = null;
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    buffer = new Uint8Array(16);
    cryptoObj.getRandomValues(buffer);
  }
  for (let i = 0; i < 16; i += 1) {
    const n = buffer ? buffer[i] % alphabet.length : Math.floor(Math.random() * alphabet.length);
    out += alphabet[n];
  }
  return 'im_' + out;
}

export function isClientId(value) {
  return typeof value === 'string' && /^im_[a-z0-9]{8,32}$/.test(value);
}

export function isIsoDate(value) {
  if (typeof value !== 'string' || value.length < 10) return false;
  const time = Date.parse(value);
  return Number.isFinite(time);
}

export function normalizeScale(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < SCALE_MIN || n > SCALE_MAX) return null;
  return n;
}

export function normalizeScales(raw) {
  const out = { tight: null, tired: null, scattered: null };
  if (!raw || typeof raw !== 'object') return out;
  for (let i = 0; i < SCALE_KEYS.length; i += 1) {
    out[SCALE_KEYS[i]] = normalizeScale(raw[SCALE_KEYS[i]]);
  }
  return out;
}

export function normalizeMood(value, allowedKeys) {
  if (typeof value !== 'string') return null;
  if (!Array.isArray(allowedKeys) || allowedKeys.length === 0) return null;
  return allowedKeys.indexOf(value) >= 0 ? value : null;
}

export function normalizeAnswer(value, allowedKeys) {
  if (typeof value !== 'string') return null;
  if (!Array.isArray(allowedKeys) || allowedKeys.length === 0) return null;
  return allowedKeys.indexOf(value) >= 0 ? value : null;
}

// 心情 沉/平/明 与昨夜睡眠 浅/中/沉：只接受 1..3 的整数
export function normalizeMoodLevel(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < MOOD_LEVEL_MIN || n > MOOD_LEVEL_MAX) return null;
  return n;
}

export function normalizeEmotionId(value, allowedIds) {
  if (typeof value !== 'string' || !value) return null;
  if (!Array.isArray(allowedIds) || allowedIds.length === 0) return null;
  return allowedIds.indexOf(value) >= 0 ? value : null;
}

export function normalizeInkStats(raw) {
  const out = { strokes: 0, stamps: 0, ms: 0 };
  if (!raw || typeof raw !== 'object') return out;
  const fields = ['strokes', 'stamps', 'ms'];
  for (let i = 0; i < fields.length; i += 1) {
    const n = Math.round(Number(raw[fields[i]]));
    out[fields[i]] = Number.isFinite(n) && n >= 0 ? n : 0;
  }
  return out;
}

// 落墨页停留时长（报告「停留 N 分钟」的数据源）：由 journey 在离开 ink 步时写入。
// 刷新恢复会丢（墨迹本来就不恢复），不报错。
export function setInkDwell(session, startedAtMs, nowMs) {
  if (!session || typeof session !== 'object') return session;
  if (!session.ink || typeof session.ink !== 'object') session.ink = { strokes: 0, stamps: 0, ms: 0 };
  const start = Number(startedAtMs);
  const end = Number(nowMs);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return session;
  session.ink.ms = Math.max(0, Math.round(end - start));
  return session;
}

export function createSession(timeSeed) {
  return {
    schemaVersion: SCHEMA_VERSION,
    clientId: newClientId(),
    startedAt: typeof timeSeed === 'string' ? timeSeed : nowIso(),
    finishedAt: null,
    step: 'enter',
    sceneId: null,
    pre: { tight: null, tired: null, scattered: null },
    post: { tight: null, tired: null, scattered: null, mood: null },
    // v2：来时心境（mood 步）→ emotionPre；收卷时用 post 三滑杆 + valence/sleep 复算 → emotionPost
    valence: null,
    sleep: null,
    emotionPre: null,
    emotionPost: null,
    line: { answer: null, round: 0 },
    ink: { strokes: 0, stamps: 0, ms: 0 },
    flags: { sound: false },
    tutorialVersion: null,
    reportId: null,
    // SPEC §2.2 允许把最近一次 journey 报告缓存在 session 里（避免重复点击生成多份）
    journeyReport: null
  };
}

export function isPreComplete(session) {
  if (!session || !session.pre) return false;
  return SCALE_KEYS.every((key) => normalizeScale(session.pre[key]) !== null);
}

// mood 步完成 = 心情与睡眠都选了
export function isMoodComplete(session) {
  if (!session) return false;
  return normalizeMoodLevel(session.valence) !== null && normalizeMoodLevel(session.sleep) !== null;
}

export function isPostComplete(session) {
  if (!session || !session.post) return false;
  return (
    SCALE_KEYS.every((key) => normalizeScale(session.post[key]) !== null) &&
    typeof session.post.mood === 'string' &&
    session.post.mood.length > 0
  );
}

// 一致性守卫：根据已有数据判断某个 step 是否成立；不成立则回退到最近的可用 step。
export function guardStep(session, step) {
  let next = STEPS.indexOf(step) >= 0 ? step : 'enter';
  if (stepIndex(next) >= stepIndex('mood') && !isPreComplete(session)) next = 'pre';
  if (stepIndex(next) >= stepIndex('scene') && !isMoodComplete(session)) next = 'mood';
  if (stepIndex(next) >= stepIndex('line') && !session.sceneId) next = 'scene';
  if (stepIndex(next) >= stepIndex('ink') && !session.line.answer) next = 'line';
  if (stepIndex(next) >= stepIndex('post') && !session.line.answer) next = 'line';
  return next;
}

// 恢复守卫（纯函数）：
// 输入 localStorage 原始对象，输出 { session, note }；
// note = null | 'reset'（数据不可用，重开）| 'dryInk'（墨迹不恢复，回 scene）。
// v1.0.0 的 session 会迁移到 2.0.0：保留编号/来时/选择，mood 未答则回到 mood 步。
export function migrateSession(raw, env) {
  const cfg = env || {};
  const now = typeof cfg.now === 'string' ? cfg.now : nowIso();
  const sceneIds = Array.isArray(cfg.sceneIds) ? cfg.sceneIds : [];
  const moodKeys = Array.isArray(cfg.moodKeys) ? cfg.moodKeys : [];
  const answerKeys = Array.isArray(cfg.answerKeys) ? cfg.answerKeys : [];
  const emotionIds = Array.isArray(cfg.emotionIds) ? cfg.emotionIds : [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { session: createSession(now), note: 'reset' };
  }

  const isLegacy = LEGACY_SCHEMA_VERSIONS.indexOf(raw.schemaVersion) >= 0;
  if (raw.schemaVersion !== SCHEMA_VERSION && !isLegacy) {
    const fresh = createSession(now);
    if (isClientId(raw.clientId)) fresh.clientId = raw.clientId;
    return { session: fresh, note: 'reset' };
  }

  const session = createSession(now);
  session.clientId = isClientId(raw.clientId) ? raw.clientId : session.clientId;
  session.startedAt = isIsoDate(raw.startedAt) ? raw.startedAt : session.startedAt;
  session.finishedAt = isIsoDate(raw.finishedAt) ? raw.finishedAt : null;
  session.flags = { sound: Boolean(raw.flags && raw.flags.sound === true) };
  session.pre = normalizeScales(raw.pre);
  session.post = normalizeScales(raw.post);
  session.post.mood = normalizeMood(raw.post && raw.post.mood, moodKeys);
  session.line = {
    answer: normalizeAnswer(raw.line && raw.line.answer, answerKeys),
    round: raw.line && raw.line.round === 1 ? 1 : 0
  };
  session.ink = normalizeInkStats(raw.ink);
  session.sceneId = sceneIds.indexOf(raw.sceneId) >= 0 ? raw.sceneId : null;
  session.valence = normalizeMoodLevel(raw.valence);
  session.sleep = normalizeMoodLevel(raw.sleep);
  session.emotionPre = normalizeEmotionId(raw.emotionPre, emotionIds);
  session.emotionPost = normalizeEmotionId(raw.emotionPost, emotionIds);
  session.tutorialVersion = typeof raw.tutorialVersion === 'string' && raw.tutorialVersion ? raw.tutorialVersion : null;
  session.reportId = typeof raw.reportId === 'string' && raw.reportId ? raw.reportId : null;
  session.journeyReport = raw.journeyReport && typeof raw.journeyReport === 'object' && !Array.isArray(raw.journeyReport)
    ? raw.journeyReport
    : null;

  let step = STEPS.indexOf(raw.step) >= 0 ? raw.step : 'enter';
  let note = STEPS.indexOf(raw.step) >= 0 ? null : 'reset';

  // 落墨之后的墨迹无法从 localStorage 恢复：提示「墨已干」并回到择境。
  if (stepIndex(step) >= stepIndex('ink')) {
    note = 'dryInk';
    session.sceneId = null;
    session.line = { answer: null, round: 0 };
    session.post = { tight: null, tired: null, scattered: null, mood: null };
    session.ink = { strokes: 0, stamps: 0, ms: 0 };
    session.finishedAt = null;
    session.emotionPost = null;
    session.journeyReport = null;
    step = 'scene';
  }

  step = guardStep(session, step);
  session.step = step;
  return { session, note };
}

export function resolveStorage() {
  try {
    const storage = typeof globalThis !== 'undefined' ? globalThis.localStorage : null;
    return storage || null;
  } catch (err) {
    return null;
  }
}

export function loadRawSession(storage) {
  const store = storage || resolveStorage();
  if (!store) return null;
  try {
    const text = store.getItem(SESSION_KEY);
    if (!text) return null;
    return JSON.parse(text);
  } catch (err) {
    return null;
  }
}

export function saveSession(storage, session) {
  const store = storage || resolveStorage();
  if (!store) return false;
  try {
    store.setItem(SESSION_KEY, JSON.stringify(session));
    return true;
  } catch (err) {
    return false;
  }
}

export function clearSession(storage) {
  const store = storage || resolveStorage();
  if (!store) return;
  try {
    store.removeItem(SESSION_KEY);
  } catch (err) {
    /* ignore */
  }
}

export function loadLocalGallery(storage) {
  const store = storage || resolveStorage();
  if (!store) return [];
  try {
    const text = store.getItem(LOCAL_GALLERY_KEY);
    if (!text) return [];
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

export function saveLocalGallery(storage, items) {
  const store = storage || resolveStorage();
  if (!store) return false;
  try {
    store.setItem(LOCAL_GALLERY_KEY, JSON.stringify(items));
    return true;
  } catch (err) {
    return false;
  }
}

// ---------- v2 本机报告存储（ink-museum.reports.v1；与 frontend-report 共用） ----------
// 契约：数组、按 generatedAt 倒序、最多 REPORTS_MAX 份；元素就是 js/assessment/report.js 的输出对象。

// 报告编号：'<prefix>-<timestamp36>-<rand6>'；默认前缀 local，与 frontend-report / 后端约定一致。
export function makeReportId(prefix) {
  const head = typeof prefix === 'string' && prefix ? prefix : 'local';
  const stamp = Date.now().toString(36);
  let tail = '';
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    cryptoObj.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i += 1) tail += (bytes[i] % 36).toString(36);
  } else {
    tail = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  }
  return head + '-' + stamp + '-' + tail;
}

export function reportTimeValue(report) {
  if (!report || typeof report !== 'object') return 0;
  const time = Date.parse(report.generatedAt);
  return Number.isFinite(time) ? time : 0;
}

export function sortReportsNewestFirst(items) {
  const list = Array.isArray(items) ? items.slice() : [];
  return list.sort((a, b) => reportTimeValue(b) - reportTimeValue(a));
}

export function normalizeReportEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : '';
  const kind = typeof raw.kind === 'string' && raw.kind ? raw.kind : '';
  if (!kind) return null;
  const entry = Object.assign({}, raw);
  entry.id = id || makeReportId(kind);
  entry.generatedAt = isIsoDate(raw.generatedAt) ? raw.generatedAt : nowIso();
  return entry;
}

export function loadReports(storage) {
  const store = storage || resolveStorage();
  if (!store) return [];
  let parsed = null;
  try {
    const text = store.getItem(REPORTS_KEY);
    if (!text) return [];
    parsed = JSON.parse(text);
  } catch (err) {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out = [];
  for (let i = 0; i < parsed.length; i += 1) {
    const entry = normalizeReportEntry(parsed[i]);
    if (entry) out.push(entry);
  }
  return sortReportsNewestFirst(out).slice(0, REPORTS_MAX);
}

// 保存一份报告（存在同 id 则覆盖）：返回 { ok, items, dropped }。
export function saveReport(storage, report) {
  const store = storage || resolveStorage();
  const entry = normalizeReportEntry(report);
  if (!store || !entry) return { ok: false, items: loadReports(store), dropped: 0 };
  const existing = loadReports(store);
  let kept = 0;
  const next = [entry];
  for (let i = 0; i < existing.length; i += 1) {
    if (existing[i].id === entry.id) continue;
    next.push(existing[i]);
    kept += 1;
  }
  const ordered = sortReportsNewestFirst(next);
  const items = ordered.slice(0, REPORTS_MAX);
  const dropped = Math.max(0, ordered.length - items.length);
  try {
    store.setItem(REPORTS_KEY, JSON.stringify(items));
    return { ok: true, items, dropped };
  } catch (err) {
    // 配额不足：逐份丢最旧再试
    let trimmed = items.slice();
    while (trimmed.length > 0) {
      try {
        store.setItem(REPORTS_KEY, JSON.stringify(trimmed));
        return { ok: true, items: trimmed, dropped: Math.max(dropped, kept + 1 - trimmed.length) };
      } catch (err2) {
        trimmed = trimmed.slice(0, trimmed.length - 1);
      }
    }
    return { ok: false, items: [], dropped: 0 };
  }
}

export function findReport(storage, id) {
  if (typeof id !== 'string' || !id) return null;
  const items = loadReports(storage);
  for (let i = 0; i < items.length; i += 1) {
    if (items[i].id === id) return items[i];
  }
  return null;
}

export function deleteReport(storage, id) {
  const store = storage || resolveStorage();
  if (!store || typeof id !== 'string' || !id) return { ok: false, items: loadReports(store) };
  const items = loadReports(store).filter((entry) => entry.id !== id);
  try {
    if (items.length === 0) store.removeItem(REPORTS_KEY);
    else store.setItem(REPORTS_KEY, JSON.stringify(items));
    return { ok: true, items };
  } catch (err) {
    return { ok: false, items: loadReports(store) };
  }
}

export function clearReports(storage) {
  const store = storage || resolveStorage();
  if (!store) return;
  try {
    store.removeItem(REPORTS_KEY);
  } catch (err) {
    /* ignore */
  }
}

// ---------- v2 设置（声音等偏好；ink-museum.settings.v1） ----------

export function defaultSettings() {
  return {
    schemaVersion: SCHEMA_VERSION,
    audio: { enabled: false, trackId: null, volume: 0.42 },
    tutorialVersion: null
  };
}

export function normalizeSettings(raw) {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const audio = raw.audio && typeof raw.audio === 'object' ? raw.audio : {};
  base.audio.enabled = audio.enabled === true;
  base.audio.trackId = typeof audio.trackId === 'string' && audio.trackId ? audio.trackId : null;
  const volume = Number(audio.volume);
  base.audio.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : base.audio.volume;
  base.tutorialVersion = typeof raw.tutorialVersion === 'string' && raw.tutorialVersion ? raw.tutorialVersion : null;
  return base;
}

export function loadSettings(storage) {
  const store = storage || resolveStorage();
  if (!store) return defaultSettings();
  try {
    const text = store.getItem(SETTINGS_KEY);
    if (!text) return defaultSettings();
    return normalizeSettings(JSON.parse(text));
  } catch (err) {
    return defaultSettings();
  }
}

export function saveSettings(storage, settings) {
  const store = storage || resolveStorage();
  if (!store) return false;
  try {
    store.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings)));
    return true;
  } catch (err) {
    return false;
  }
}

// ---------- v2 新手教程完成态（ink-museum.onboarded.v2） ----------

export function readTutorialVersion(storage) {
  const store = storage || resolveStorage();
  if (!store) return null;
  try {
    const value = store.getItem(TUTORIAL_KEY);
    return typeof value === 'string' && value ? value : null;
  } catch (err) {
    return null;
  }
}

export function markTutorialDone(storage, version) {
  const store = storage || resolveStorage();
  if (!store) return false;
  try {
    store.setItem(TUTORIAL_KEY, version || SCHEMA_VERSION);
    return true;
  } catch (err) {
    return false;
  }
}

export function needsTutorial(storage, version) {
  const expected = version || SCHEMA_VERSION;
  return readTutorialVersion(storage) !== expected;
}

export function clearAll(storage) {
  const store = storage || resolveStorage();
  if (store) {
    const keys = [SESSION_KEY, LOCAL_GALLERY_KEY, REPORTS_KEY, AGENT_KEY];
    for (let i = 0; i < keys.length; i += 1) {
      try {
        store.removeItem(keys[i]);
      } catch (err) {
        /* ignore */
      }
    }
  }
  try {
    const cacheStore = typeof globalThis !== 'undefined' ? globalThis.caches : null;
    if (cacheStore && typeof cacheStore.keys === 'function') {
      cacheStore
        .keys()
        .then((keys) => Promise.all(keys.map((key) => cacheStore.delete(key))))
        .catch(() => {});
    }
  } catch (err) {
    /* ignore */
  }
}

// ---------- 步骤迁移（前进/后退守卫） ----------

export function isValidTransition(from, to) {
  const a = stepIndex(from);
  const b = stepIndex(to);
  if (a < 0 || b < 0) return false;
  if (from === 'reveal') return false;
  return b === a + 1 || b === a - 1;
}

export function canGoBack(step) {
  return stepIndex(step) > 0 && step !== 'reveal';
}

export function backStep(step) {
  if (!canGoBack(step)) return null;
  return STEPS[stepIndex(step) - 1];
}

export function nextStepOf(step) {
  const i = stepIndex(step);
  if (i < 0 || i >= STEPS.length - 1) return null;
  return STEPS[i + 1];
}

// 重走一厅：保留匿名编号与「来时」（含 mood 心境），清空此后的一切。
export function resetForReplay(session) {
  const fresh = createSession();
  fresh.clientId = session.clientId;
  fresh.startedAt = nowIso();
  fresh.flags = { sound: Boolean(session.flags && session.flags.sound) };
  fresh.pre = normalizeScales(session.pre);
  fresh.valence = normalizeMoodLevel(session.valence);
  fresh.sleep = normalizeMoodLevel(session.sleep);
  fresh.emotionPre = typeof session.emotionPre === 'string' ? session.emotionPre : null;
  fresh.tutorialVersion = typeof session.tutorialVersion === 'string' ? session.tutorialVersion : null;
  fresh.step = isMoodComplete(fresh) ? 'scene' : 'mood';
  return fresh;
}

// 完全重开（清空本机记录后）：回到入馆。
export function resetAll(session) {
  const fresh = createSession();
  fresh.clientId = session.clientId;
  return fresh;
}

// ---------- 前后变化：delta / 三墨点 / feedback ----------

export function computeDelta(pre, post) {
  const out = { tight: 0, tired: 0, scattered: 0, total: 0, known: 0, maxAbs: 0 };
  for (let i = 0; i < SCALE_KEYS.length; i += 1) {
    const key = SCALE_KEYS[i];
    const before = normalizeScale(pre && pre[key]);
    const after = normalizeScale(post && post[key]);
    if (before === null || after === null) continue;
    const diff = before - after; // 正数 = 松了一点
    out[key] = diff;
    out.total += diff;
    out.known += 1;
    out.maxAbs = Math.max(out.maxAbs, Math.abs(diff));
  }
  return out;
}

export function feedbackKey(total) {
  if (total > 0) return 'better';
  if (total < 0) return 'worse';
  return 'same';
}

export function hashSeed(text) {
  const source = String(text || '');
  let h = 2166136261;
  for (let i = 0; i < source.length; i += 1) {
    h ^= source.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function pickFeedback(delta, feedbackContent, seedText) {
  const total = delta && Number.isFinite(Number(delta.total)) ? Number(delta.total) : 0;
  const key = feedbackKey(total);
  const groups = feedbackContent || {};
  let list = groups[key];
  if (!Array.isArray(list) || list.length === 0) list = groups.same;
  if (!Array.isArray(list) || list.length === 0) return '';
  const seed = hashSeed(seedText);
  return list[seed % list.length];
}

export function dotPlan(pre, post) {
  const delta = computeDelta(pre, post);
  return SCALE_KEYS.map((key) => {
    const diff = delta[key];
    let tone = 'same';
    if (diff > 0) tone = 'better';
    else if (diff < 0) tone = 'worse';
    return { key, delta: diff, tone };
  });
}

